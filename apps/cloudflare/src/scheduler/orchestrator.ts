/**
 * Agent 10 — Bounded Scheduler & End-to-End Queue Orchestrator.
 * Integrates source polling, extraction, classification, verification, approval,
 * Telegram delivery, and reconciliation directly onto the Phase 2A outbox/D1 tables.
 */

import { requireSourceCollectionReady } from '../collection/source_hold';
import { scheduleReviewedSourcePolls } from './reviewed_source_scheduler';
import { verifyNoticeWithOptionalAi, type AiCompletionTransport } from '../ai/verifier';
import { extractPdfContent } from '../extraction/pdf_extractor';
import { buildDeduplicationKey, computeContentHash, type ExamUpdateRecord } from '../models/exam_update';
import type { AtomicDatabase } from '../outbox/create';
import { dispatchOne, recoverOneExpired, type QueueProducer } from '../outbox/dispatcher';
import { inspectReconciliation } from '../outbox/reconcile';
import { inspectBlockingSourcePollFailures, inspectSourcePollHealth } from './source_poll_health';
import { enqueueSourceIntelligenceJob, writeSanitizedAuditLog } from '../outbox/source_jobs';
import { parseHtmlSectionFixture } from '../sources/adapters';
import type { SourceProfile, SourceSectionKey } from '../sources/registry';
import { publishUpdateToTelegram, type TelegramApiTransport } from '../telegram/publisher';
import { evaluateDeduplication, transitionLifecycleState } from '../verification/engine';

export interface SchedulerCycleResult {
  readonly runId: string;
  readonly correlationId: string;
  readonly sourcesScanned: number;
  readonly jobsEnqueued: number;
  readonly skippedDisabledOrDegraded: number;
  readonly skippedDueToOverlap: boolean;
}

/**
 * Bounded scheduler: prevents overlapping runs within a 5-minute window and creates
 * at most `maxJobsPerTick` idempotent `source.poll` jobs for enabled, non-degraded sources.
 */
export async function runBoundedSchedulerCycle(params: {
  db: AtomicDatabase;
  profiles: readonly SourceProfile[];
  now: Date;
  maxJobsPerTick?: number;
}): Promise<SchedulerCycleResult> {
  requireSourceCollectionReady();
  const { db, profiles, now } = params;
  const maxJobs = Math.min(25, Math.max(1, params.maxJobsPerTick ?? 10));
  const runId = crypto.randomUUID();
  const correlationId = crypto.randomUUID();
  const timeIso = now.toISOString();
  const overlapCutoff = new Date(now.getTime() - 300_000).toISOString();
  const hourBucket = timeIso.slice(0, 13); // hourly idempotency bucket

  const activeRun = await db.prepare(`SELECT id FROM scheduler_runs WHERE status = 'running' AND started_at > ? LIMIT 1`)
    .bind(overlapCutoff)
    .first<{ id: string }>();
  if (activeRun) {
    return { runId: activeRun.id, correlationId, sourcesScanned: 0, jobsEnqueued: 0, skippedDisabledOrDegraded: 0, skippedDueToOverlap: true };
  }

  await db.prepare(`INSERT INTO scheduler_runs (id, correlation_id, started_at, completed_at, sources_scanned, jobs_enqueued, status)
    VALUES (?, ?, ?, NULL, 0, 0, 'running')`)
    .bind(runId, correlationId, timeIso)
    .run();

  let scanned = 0;
  let enqueued = 0;
  let skipped = 0;

  try {
    for (const profile of profiles) {
      if (enqueued >= maxJobs) break;
      scanned++;
      if (!profile.enabled || profile.verificationStatus === 'DEGRADED' || profile.verificationStatus === 'PENDING_ACCESS') {
        skipped++;
        continue;
      }
      const res = await enqueueSourceIntelligenceJob(db, {
        jobType: 'source.poll',
        payload: { sourceId: profile.id },
        idempotencyKey: `poll:${profile.id}:${hourBucket}`,
      }, now);
      if (res.kind === 'created') enqueued++;
    }

    await db.prepare(`UPDATE scheduler_runs SET completed_at = ?, sources_scanned = ?, jobs_enqueued = ?, status = 'completed' WHERE id = ?`)
      .bind(now.toISOString(), scanned, enqueued, runId)
      .run();
  } catch (err) {
    await db.prepare(`UPDATE scheduler_runs SET completed_at = ?, status = 'failed' WHERE id = ?`)
      .bind(now.toISOString(), runId)
      .run();
    throw err;
  }

  return { runId, correlationId, sourcesScanned: scanned, jobsEnqueued: enqueued, skippedDisabledOrDegraded: skipped, skippedDueToOverlap: false };
}

/**
 * Worker scheduled() helper: opt-in reviewed-source scheduling and bounded
 * source.poll outbox dispatch. Defaults to a safety hold; no no-op Queue fallback.
 */
export async function handleScheduledTick(params: {
  db?: AtomicDatabase;
  queue?: QueueProducer;
  profiles?: readonly SourceProfile[];
  now?: Date;
  reviewedSourcePollingEnabled?: boolean;
  consumerEnabled?: boolean;
  deploymentVerified?: boolean;
}): Promise<{ executed: boolean; reason: string; dispatched: number; recovered: number; issues: number }> {
  const now = params.now ?? new Date();
  if (!params.db) {
    return { executed: false, reason: 'BINDINGS_NOT_CONFIGURED', dispatched: 0, recovered: 0, issues: 0 };
  }
  // Explicit deploymentVerified must be set only after DLQ, budgets, reviewed
  // source config and staging are independently verified. It is not evidence itself.
  if (!params.queue || !params.reviewedSourcePollingEnabled || !params.consumerEnabled || !params.deploymentVerified) {
    return { executed: false, reason: 'SOURCE_POLL_SAFETY_HOLD', dispatched: 0, recovered: 0, issues: 0 };
  }
  try { requireSourceCollectionReady(); } catch {
    return { executed: false, reason: 'SOURCE_POLL_SAFETY_HOLD', dispatched: 0, recovered: 0, issues: 0 };
  }
  const runId=crypto.randomUUID(), timestamp=now.toISOString();
  await params.db.prepare(`INSERT INTO scheduler_runs(id,correlation_id,started_at,sources_scanned,jobs_enqueued,status)
    VALUES(?,?,?,0,0,'running')`).bind(runId,crypto.randomUUID(),timestamp).run();
  try {
    // Do not enqueue more work while a prior source job is terminal or stuck.
    // Recoverable pending/outbox leases are intentionally not blockers here.
    const blockers=await inspectBlockingSourcePollFailures(params.db,now);
    if(blockers.jobIssue || blockers.outboxIssue) {
      const completedAt=new Date().toISOString();
      await params.db.batch([
        params.db.prepare("UPDATE scheduler_runs SET completed_at=?,status='failed' WHERE id=? AND status='running'")
          .bind(completedAt,runId),
        params.db.prepare(`INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
          VALUES(?,'system','source_scheduler','scheduler_degraded','scheduler_run',?,'failed',?,?)`)
          .bind(crypto.randomUUID(),runId,JSON.stringify({reason:'SOURCE_POLL_UNRESOLVED_FAILURES',jobIssue:blockers.jobIssue,outboxIssue:blockers.outboxIssue}),completedAt),
      ]);
      return {executed:false,reason:'SOURCE_POLL_UNRESOLVED_FAILURES',dispatched:0,recovered:0,
        issues:Number(blockers.jobIssue)+Number(blockers.outboxIssue)};
    }
    const result=await scheduleReviewedSourcePolls(params.db,params.queue,now);
    const health=await inspectSourcePollHealth(params.db,now);
    const issueCount=Number(result.eligible===0)+Number(result.degraded)+Number(health.jobIssue)+Number(health.outboxIssue);
    const failed=issueCount>0;
    const reason=result.eligible===0?'NO_REVIEWED_SOURCES':result.degraded?'QUEUE_DISPATCH_DEGRADED':
      health.jobIssue || health.outboxIssue?'SOURCE_POLL_UNRESOLVED_FAILURES':'SOURCE_POLL_TICK_COMPLETE';
    const completedAt=new Date().toISOString();
    const update=params.db.prepare(`UPDATE scheduler_runs SET completed_at=?,sources_scanned=?,jobs_enqueued=?,status=? WHERE id=? AND status='running'`)
      .bind(completedAt,result.eligible,result.enqueued,failed?'failed':'completed',runId);
    if(failed) {
      const audit=params.db.prepare(`INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
        VALUES(?,'system','source_scheduler','scheduler_degraded','scheduler_run',?,'failed',?,?)`)
        .bind(crypto.randomUUID(),runId,JSON.stringify({reason,jobIssue:health.jobIssue,outboxIssue:health.outboxIssue}),completedAt);
      await params.db.batch([update,audit]);
    } else await update.run();
    return {executed:!failed,reason,dispatched:result.dispatched,recovered:result.recovered,issues:issueCount};
  } catch(error) {
    await params.db.prepare("UPDATE scheduler_runs SET completed_at=?,status='failed' WHERE id=? AND status='running'")
      .bind(new Date().toISOString(),runId).run();
    throw error;
  }
}

export interface PipelineFixtureInput {
  readonly profile: SourceProfile;
  readonly section: SourceSectionKey;
  readonly html: string;
  readonly expectedMarker: string;
  readonly pdfBytesByUrl?: Readonly<Record<string, Uint8Array>>;
  readonly aiTransport?: AiCompletionTransport;
  readonly geminiConfigured?: boolean;
  readonly groqConfigured?: boolean;
  readonly telegramTransport?: TelegramApiTransport;
  readonly telegramChatId: string;
  readonly dryRun: boolean;
  readonly autoApproveActorId?: string;
}

export interface PipelineRunResult {
  readonly discoveredCount: number;
  readonly persistedIds: readonly string[];
  readonly deduplicatedCount: number;
  readonly pendingApprovalIds: readonly string[];
  readonly publishedIds: readonly string[];
  readonly deliveryStatuses: readonly string[];
  readonly reconciliationIssuesCount: number;
}

/**
 * Executes the complete end-to-end orchestration pipeline over Phase 2A/2B D1 tables
 * using fixture inputs or approved transports. Never sends live messages unless dryRun=false
 * with an approved human actor and valid transport.
 */
export async function executeOrchestratedPipelineCycle(params: {
  db: AtomicDatabase;
  queue: QueueProducer;
  input: PipelineFixtureInput;
  now: Date;
}): Promise<PipelineRunResult> {
  if (params.input.profile.enabled) requireSourceCollectionReady();
  const { db, queue, input, now } = params;
  const timeIso = now.toISOString();
  const { profile, section } = input;

  // Step 1: Ensure source_profiles row exists cleanly
  await db.prepare(`INSERT INTO source_profiles
    (id, organization, jurisdiction, official_domain, official_homepage, page_render_mode, extraction_method, verification_status, failure_policy, sections_json, last_verified_at, last_successful_verification_at, enabled, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at`)
    .bind(
      profile.id,
      profile.organization,
      profile.jurisdiction,
      profile.officialDomain,
      profile.officialHomepage,
      profile.pageRenderMode,
      profile.extractionMethod,
      profile.verificationStatus,
      profile.failurePolicy,
      JSON.stringify(profile.sections),
      profile.lastVerifiedAt,
      profile.lastSuccessfulVerificationAt,
      profile.enabled ? 1 : 0,
      timeIso,
      timeIso
    )
    .run();

  // Step 2: Enqueue & dispatch poll job through Phase 2A transactional outbox
  const enq = await enqueueSourceIntelligenceJob(db, {
    jobType: 'source.poll',
    payload: { sourceId: profile.id, targetId: section },
    idempotencyKey: `pipeline:${profile.id}:${section}:${timeIso.slice(0, 13)}`,
  }, now);
  await dispatchOne(db, queue, () => now);
  await recoverOneExpired(db, () => now);

  // Step 3: Parse HTML fixture
  const parsed = await parseHtmlSectionFixture(profile, section, input.html, {
    expectedMarker: input.expectedMarker,
    defaultCategory: 'recruitment_announcement',
  }, timeIso);

  await db.prepare(`INSERT INTO source_snapshots
    (id, source_id, section_key, checked_at, http_status, extraction_status, degraded_reason, snapshot_hash, items_discovered)
    VALUES (?, ?, ?, ?, 200, ?, ?, NULL, ?)`)
    .bind(crypto.randomUUID(), profile.id, section, timeIso, parsed.status, parsed.degradedReason, parsed.candidates.length)
    .run();

  const existingRecords: ExamUpdateRecord[] = [];
  const persistedIds: string[] = [];
  const pendingApprovalIds: string[] = [];
  const publishedIds: string[] = [];
  const deliveryStatuses: string[] = [];
  let deduplicatedCount = 0;

  for (const candidate of parsed.candidates) {
    let pdfMeta = null;
    if (candidate.documentUrl && input.pdfBytesByUrl?.[candidate.documentUrl]) {
      pdfMeta = await extractPdfContent(profile, candidate.documentUrl, input.pdfBytesByUrl[candidate.documentUrl], timeIso);
    }

    const officialPublishedAt = pdfMeta?.officialPublishedAt ?? candidate.officialPublishedAt;
    const deadline = pdfMeta?.applicationDeadline ?? null;
    const contentHash = await computeContentHash({
      sourceId: profile.id,
      title: candidate.title,
      officialSourceUrl: candidate.sourceUrl,
      documentUrl: candidate.documentUrl,
      officialPublishedAt,
      rawBody: pdfMeta?.extractedText ?? '',
    });

    const draft: ExamUpdateRecord = {
      id: `upd-${contentHash.slice(0, 16)}`,
      sourceId: profile.id,
      organization: profile.organization,
      examName: candidate.title.slice(0, 80),
      category: candidate.category,
      title: candidate.title,
      officialSourceUrl: candidate.sourceUrl,
      officialPublishedAt,
      firstDetectedAt: timeIso,
      lastCheckedAt: timeIso,
      lastModifiedAt: null,
      applicationDeadline: deadline,
      documentUrl: candidate.documentUrl,
      verificationStatus: 'VERIFICATION_PENDING',
      confidence: { score: pdfMeta?.validPdf ? 0.92 : 0.8, basis: pdfMeta?.validPdf ? 'official_pdf' : 'official_html', evidenceNotes: candidate.evidence },
      contentHash,
      deduplicationKey: buildDeduplicationKey({
        sourceId: profile.id,
        category: candidate.category,
        title: candidate.title,
        documentUrl: candidate.documentUrl,
        officialPublishedAt,
      }),
      sourceAdapterId: `${profile.id}-${profile.extractionMethod}`,
      auditMetadata: {
        createdBy: 'orchestrator',
        approvedBy: null,
        approvedAt: null,
        conflictFlags: [],
        version: 1,
        supersedesId: null,
        supersededById: null,
      },
    };

    const dedup = evaluateDeduplication(draft, existingRecords);
    if (dedup.action === 'duplicate_merged') {
      deduplicatedCount++;
      continue;
    }

    const aiRes = await verifyNoticeWithOptionalAi({
      record: draft,
      officialDomain: profile.officialDomain ?? '',
      sourceText: pdfMeta?.extractedText || candidate.title,
      geminiConfigured: Boolean(input.geminiConfigured),
      groqConfigured: Boolean(input.groqConfigured),
      transport: input.aiTransport,
    });

    let current = draft;
    if (input.autoApproveActorId) {
      current = transitionLifecycleState(current, 'VERIFIED', {
        actorId: input.autoApproveActorId,
        timestamp: timeIso,
        humanApproved: true,
      });
    }

    await db.prepare(`INSERT INTO exam_updates
      (id, source_id, organization, exam_name, category, title, official_source_url, document_url, official_published_at, first_detected_at, last_checked_at, last_modified_at, application_deadline, verification_status, confidence_score, content_hash, deduplication_key, source_adapter_id, supersedes_id, superseded_by_id, conflict_flags_json, approved_by, approved_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)
      ON CONFLICT(content_hash) DO NOTHING`)
      .bind(
        current.id, current.sourceId, current.organization, current.examName, current.category,
        current.title, current.officialSourceUrl, current.documentUrl, current.officialPublishedAt,
        current.firstDetectedAt, current.lastCheckedAt, current.lastModifiedAt, current.applicationDeadline,
        current.verificationStatus, aiRes.confidenceScore, current.contentHash, current.deduplicationKey,
        current.sourceAdapterId, JSON.stringify(current.auditMetadata.conflictFlags),
        current.auditMetadata.approvedBy, current.auditMetadata.approvedAt, timeIso, timeIso
      )
      .run();

    await db.prepare(`INSERT INTO ai_verification_assessments
      (id, exam_update_id, provider, hindi_summary, english_summary, extracted_dates_json, contradictions_json, missing_fields_json, confidence_score, requires_manual_review, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(
        crypto.randomUUID(), current.id, aiRes.providerUsed, aiRes.hindiSummary, aiRes.englishSummary,
        JSON.stringify(aiRes.extractedDates), JSON.stringify(aiRes.contradictions),
        JSON.stringify(aiRes.missingFields), aiRes.confidenceScore, aiRes.requiresManualReview ? 1 : 0, timeIso
      )
      .run();

    existingRecords.push(current);
    persistedIds.push(current.id);

    if (current.verificationStatus === 'VERIFIED' && current.auditMetadata.approvedBy) {
      await db.prepare(`INSERT INTO approvals (id, resource_type, resource_id, approval_status, approved_by, reviewed_at, created_at)
        VALUES (?, 'exam_update', ?, 'approved', ?, ?, ?)`)
        .bind(crypto.randomUUID(), current.id, current.auditMetadata.approvedBy, timeIso, timeIso)
        .run();

      const tgOutcome = await publishUpdateToTelegram({
        db,
        jobId: enq.job.id,
        templateInput: {
          record: current,
          hindiSummary: aiRes.hindiSummary,
          totalVacancies: pdfMeta?.totalVacancies ?? null,
          qualification: pdfMeta?.eligibilitySummary ?? null,
          applicationStartDate: pdfMeta?.applicationStartDate ?? null,
          examDateOrShift: pdfMeta?.examDate ?? null,
        },
        chatId: input.telegramChatId,
        dryRun: input.dryRun,
        now,
        transport: input.telegramTransport,
      });
      deliveryStatuses.push(tgOutcome.status);

      if (tgOutcome.status === 'delivered') {
        const pub = transitionLifecycleState(current, 'PUBLISHED', {
          actorId: current.auditMetadata.approvedBy,
          timestamp: timeIso,
          humanApproved: true,
        });
        await db.prepare(`UPDATE exam_updates SET verification_status = 'PUBLISHED', updated_at = ? WHERE id = ?`)
          .bind(timeIso, pub.id)
          .run();
        publishedIds.push(pub.id);
      }
    } else {
      await db.prepare(`INSERT INTO approvals (id, resource_type, resource_id, approval_status, approved_by, reviewed_at, created_at)
        VALUES (?, 'exam_update', ?, 'pending', NULL, NULL, ?)`)
        .bind(crypto.randomUUID(), current.id, timeIso)
        .run();
      pendingApprovalIds.push(current.id);
    }
  }

  await writeSanitizedAuditLog(db, {
    actorType: 'system',
    actorId: 'orchestrator',
    action: 'pipeline_cycle_completed',
    resourceType: 'source',
    resourceId: profile.id,
    result: 'success',
    metadata: { discovered: parsed.candidates.length, persisted: persistedIds.length },
    now,
  });

  const issues = await inspectReconciliation(db, now);

  return {
    discoveredCount: parsed.candidates.length,
    persistedIds,
    deduplicatedCount,
    pendingApprovalIds,
    publishedIds,
    deliveryStatuses,
    reconciliationIssuesCount: issues.length,
  };
}
