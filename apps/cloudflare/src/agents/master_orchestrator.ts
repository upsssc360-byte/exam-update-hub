import { requireSourceCollectionReady } from '../collection/source_hold';
/**
 * Phase 3 — Dependency-Aware Master Orchestrator wiring all 14 specialized agents.
 * Manages lifecycle state (RUNNING / PAUSED / STOPPED), locks, retries, failure isolation,
 * D1 execution audit, manual retry, and private-group Telegram monitoring notifications.
 */

import { verifyNoticeWithOptionalAi, type AiCompletionTransport } from '../ai/verifier';
import { assessCentralEnvironment } from '../config/environment';
import { extractPdfContent } from '../extraction/pdf_extractor';
import { buildDeduplicationKey, computeContentHash, type ExamUpdateRecord } from '../models/exam_update';
import type { AtomicDatabase } from '../outbox/create';
import { dispatchOne, recoverOneExpired, type QueueProducer } from '../outbox/dispatcher';
import { inspectReconciliation } from '../outbox/reconcile';
import { enqueueSourceIntelligenceJob, writeSanitizedAuditLog } from '../outbox/source_jobs';
import { evaluateXIntegrationStatus } from '../social/x_intelligence';
import { parseHtmlSectionFixture } from '../sources/adapters';
import { validateSourceProfile, type SourceProfile, type SourceSectionKey } from '../sources/registry';
import { dispatchMonitoringNotification, type MonitoringDispatchResult } from '../telegram/monitoring';
import { publishUpdateToTelegram, type TelegramApiTransport } from '../telegram/publisher';
import { renderTelegramPostHtml } from '../telegram/templates';
import { evaluateDeduplication, transitionLifecycleState } from '../verification/engine';
import { ensureAll14AgentsRegistered, type AgentHealthStatus, type AgentId } from './registry';

export type OrchestratorLifecycle = 'RUNNING' | 'PAUSED' | 'STOPPED';

export interface OrchestratorStateSnapshot {
  readonly lifecycle_state: OrchestratorLifecycle;
  readonly active_cycle_id: string | null;
  readonly lock_expires_at: string | null;
  readonly last_cycle_started_at: string | null;
  readonly last_cycle_completed_at: string | null;
  readonly last_cycle_outcome: string | null;
}

export interface AgentStepOutcome {
  readonly agentId: AgentId;
  readonly status: 'SUCCEEDED' | 'FAILED' | 'BLOCKED' | 'SKIPPED';
  readonly durationMs: number;
  readonly result: string;
  readonly error: string | null;
}

export interface MasterCycleResult {
  readonly cycleId: string;
  readonly executed: boolean;
  readonly overallStatus: 'SUCCEEDED' | 'DEGRADED' | 'FAILED' | 'BLOCKED_OR_PAUSED';
  readonly stepOutcomes: readonly AgentStepOutcome[];
  readonly monitoringNotifications: readonly MonitoringDispatchResult[];
  readonly publicChannelSent: boolean;
}

export async function getOrchestratorState(db: AtomicDatabase, nowIso: string): Promise<OrchestratorStateSnapshot> {
  await db.prepare(`INSERT INTO orchestrator_state (id, lifecycle_state, updated_at)
    VALUES ('singleton', 'STOPPED', ?) ON CONFLICT(id) DO NOTHING`)
    .bind(nowIso)
    .run();
  const row = await db.prepare('SELECT lifecycle_state, active_cycle_id, lock_expires_at, last_cycle_started_at, last_cycle_completed_at, last_cycle_outcome FROM orchestrator_state WHERE id = ?')
    .bind('singleton')
    .first<OrchestratorStateSnapshot>();
  return row!;
}

export async function setOrchestratorLifecycle(
  db: AtomicDatabase,
  lifecycle: OrchestratorLifecycle,
  now: Date,
  options?: { monitorChatId?: string | null; telegramTransport?: TelegramApiTransport; dryRun?: boolean }
): Promise<OrchestratorStateSnapshot> {
  const nowIso = now.toISOString();
  await ensureAll14AgentsRegistered(db, nowIso);
  await getOrchestratorState(db, nowIso);
  await db.prepare('UPDATE orchestrator_state SET lifecycle_state = ?, updated_at = ? WHERE id = ?')
    .bind(lifecycle, nowIso, 'singleton')
    .run();
  if (lifecycle === 'RUNNING' && options) {
    await dispatchMonitoringNotification({
      db,
      payload: {
        type: 'SYSTEM_STARTED',
        environment: 'STAGING',
        agentsCount: 14,
        monitoringStatus: options.monitorChatId ? 'CONNECTED' : 'NOT_CONFIGURED',
      },
      monitorChatId: options.monitorChatId ?? null,
      dryRun: options.dryRun ?? true,
      now,
      transport: options.telegramTransport,
    });
  }
  return getOrchestratorState(db, nowIso);
}

async function runTrackedAgent<T>(params: {
  db: AtomicDatabase;
  cycleId: string;
  agentId: AgentId;
  taskName: string;
  startedAt: Date;
  maxRetries?: number;
  fn: () => Promise<{ ok: true; value: T; summary: string; health?: AgentHealthStatus } | { ok: false; error: string; status: 'FAILED' | 'BLOCKED' | 'SKIPPED'; health: AgentHealthStatus }>;
}): Promise<{ outcome: AgentStepOutcome; value?: T }> {
  const { db, cycleId, agentId, taskName, startedAt } = params;
  const maxRetries = params.maxRetries ?? 1;
  const startIso = startedAt.toISOString();
  const execId = crypto.randomUUID();

  await db.prepare(`INSERT INTO agent_executions (id, cycle_id, agent_id, task_name, status, attempt, started_at)
    VALUES (?, ?, ?, ?, 'RUNNING', 1, ?)`)
    .bind(execId, cycleId, agentId, taskName, startIso)
    .run();
  await db.prepare(`UPDATE agent_registry SET execution_status = 'RUNNING', last_started_at = ?, execution_count = execution_count + 1, updated_at = ? WHERE agent_id = ?`)
    .bind(startIso, startIso, agentId)
    .run();

  let attempt = 0;
  let lastErr = 'UNKNOWN_ERROR';
  let finalStatus: AgentStepOutcome['status'] = 'FAILED';
  let finalHealth: AgentHealthStatus = 'DEGRADED';

  while (attempt < maxRetries) {
    attempt++;
    const t0 = Date.now();
    try {
      const res = await params.fn();
      const dur = Math.max(1, Date.now() - t0);
      const doneIso = new Date(startedAt.getTime() + dur).toISOString();
      if (res.ok) {
        const health = res.health ?? 'HEALTHY';
        await db.batch([
          db.prepare(`UPDATE agent_executions SET status = 'SUCCEEDED', attempt = ?, duration_ms = ?, result_summary = ?, completed_at = ? WHERE id = ?`)
            .bind(attempt, dur, res.summary.slice(0, 400), doneIso, execId),
          db.prepare(`UPDATE agent_registry SET health_status = ?, execution_status = 'SUCCEEDED', last_completed_at = ?, last_error = NULL, last_result = ?, success_count = success_count + 1, updated_at = ? WHERE agent_id = ?`)
            .bind(health, doneIso, res.summary.slice(0, 400), doneIso, agentId),
        ]);
        return {
          outcome: { agentId, status: 'SUCCEEDED', durationMs: dur, result: res.summary, error: null },
          value: res.value,
        };
      }
      lastErr = res.error.slice(0, 300);
      finalStatus = res.status;
      finalHealth = res.health;
      if (res.status === 'BLOCKED' || res.status === 'SKIPPED') break;
    } catch (err) {
      lastErr = (err instanceof Error ? err.message : 'EXECUTION_THROWN').slice(0, 300);
      finalStatus = 'FAILED';
      finalHealth = 'DEGRADED';
    }
  }

  const endIso = new Date(startedAt.getTime() + 1).toISOString();
  const isFailure = finalStatus === 'FAILED';
  await db.batch([
    db.prepare(`UPDATE agent_executions SET status = ?, attempt = ?, duration_ms = 1, error_summary = ?, completed_at = ? WHERE id = ?`)
      .bind(finalStatus, attempt, lastErr, endIso, execId),
    db.prepare(`UPDATE agent_registry SET health_status = ?, execution_status = ?, last_completed_at = ?, last_error = ?, failure_count = failure_count + ?, updated_at = ? WHERE agent_id = ?`)
      .bind(finalHealth, finalStatus, endIso, lastErr, isFailure ? 1 : 0, endIso, agentId),
  ]);

  return {
    outcome: { agentId, status: finalStatus, durationMs: 1, result: '', error: lastErr },
  };
}

export interface MasterCycleInput {
  readonly db: AtomicDatabase;
  readonly queue: QueueProducer;
  readonly envBindings: Readonly<Record<string, unknown>>;
  readonly profile: SourceProfile;
  readonly section: SourceSectionKey;
  readonly html: string;
  readonly expectedMarker: string;
  readonly pdfBytesByUrl?: Readonly<Record<string, Uint8Array>>;
  readonly aiTransport?: AiCompletionTransport;
  readonly telegramTransport?: TelegramApiTransport;
  readonly monitorChatId: string | null;
  readonly publicChannelId?: string;
  readonly dryRun: boolean;
  readonly humanApprovedBy?: string;
  readonly forceFailureAgent?: AgentId;
  readonly now: Date;
}

export async function runMasterOrchestrationCycle(input: MasterCycleInput): Promise<MasterCycleResult> {
  if (input.profile.enabled) requireSourceCollectionReady();
  const { db, queue, profile, section, now } = input;
  const nowIso = now.toISOString();
  const cycleId = crypto.randomUUID();
  const stepOutcomes: AgentStepOutcome[] = [];
  const monitoringNotifications: MonitoringDispatchResult[] = [];
  let publicChannelSent = false;

  await ensureAll14AgentsRegistered(db, nowIso);
  const state = await getOrchestratorState(db, nowIso);
  if (state.lifecycle_state !== 'RUNNING') {
    return { cycleId, executed: false, overallStatus: 'BLOCKED_OR_PAUSED', stepOutcomes, monitoringNotifications, publicChannelSent };
  }
  if (state.active_cycle_id && state.lock_expires_at && state.lock_expires_at > nowIso) {
    return { cycleId, executed: false, overallStatus: 'BLOCKED_OR_PAUSED', stepOutcomes, monitoringNotifications, publicChannelSent };
  }

  const lockUntil = new Date(now.getTime() + 120_000).toISOString();
  const claim = await db.prepare(`UPDATE orchestrator_state SET active_cycle_id = ?, lock_expires_at = ?, last_cycle_started_at = ?, updated_at = ?
    WHERE id = 'singleton' AND lifecycle_state = 'RUNNING' AND (active_cycle_id IS NULL OR lock_expires_at IS NULL OR lock_expires_at <= ?)`)
    .bind(cycleId, lockUntil, nowIso, nowIso, nowIso)
    .run();
  if (claim.meta.changes === 0) {
    return { cycleId, executed: false, overallStatus: 'BLOCKED_OR_PAUSED', stepOutcomes, monitoringNotifications, publicChannelSent };
  }

  const notify = async (payload: Parameters<typeof dispatchMonitoringNotification>[0]['payload']) => {
    const r = await dispatchMonitoringNotification({
      db,
      payload,
      monitorChatId: input.monitorChatId,
      publicChannelId: input.publicChannelId,
      dryRun: input.dryRun,
      now,
      transport: input.telegramTransport,
    });
    monitoringNotifications.push(r);
  };

  try {
    // 1. Agent 12 — Security & Compliance
    const secRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_12_security', taskName: 'env_and_policy_audit', startedAt: now,
      fn: async () => {
        if (input.forceFailureAgent === 'agent_12_security') return { ok: false, error: 'FORCED_SECURITY_FAILURE', status: 'FAILED', health: 'BLOCKED' };
        const report = assessCentralEnvironment({
          runtimeTarget: 'cloudflare_runtime',
          bindings: input.envBindings,
          enabledSubsystems: ['core_runtime', 'telegram_monitoring', 'ai_gemini', 'ai_groq'],
        });
        return { ok: true, value: report, summary: `Env assessed; blocked=${report.blockedSubsystems.length}` };
      },
    });
    stepOutcomes.push(secRes.outcome);
    if (secRes.outcome.status === 'FAILED' || secRes.outcome.status === 'BLOCKED') {
      throw new Error('PIPELINE_ABORTED_AT_SECURITY');
    }

    // 2. Agent 14 — DevOps & Release Manager
    const devopsRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_14_devops', taskName: 'staging_readiness_check', startedAt: now,
      fn: async () => {
        const hasDb = Boolean(input.envBindings.DB ?? db);
        const hasQueue = Boolean(input.envBindings.JOBS_QUEUE ?? queue);
        return { ok: true, value: { hasDb, hasQueue }, summary: `DB=${hasDb}, Queue=${hasQueue}` };
      },
    });
    stepOutcomes.push(devopsRes.outcome);

    // 3. Agent 06 — Social Media Intelligence (kept disabled until X API configured)
    const socialRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_06_social_media', taskName: 'x_policy_gate_check', startedAt: now,
      fn: async () => {
        const xStatus = evaluateXIntegrationStatus({
          bearerTokenPresent: Boolean(input.envBindings.X_API_BEARER_TOKEN),
          paidAccessApproved: false,
        });
        return { ok: false, error: xStatus.reason, status: 'SKIPPED', health: 'DISABLED' };
      },
    });
    stepOutcomes.push(socialRes.outcome);

    // 4. Agent 10 — Scheduler & Execution Manager
    const schedRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_10_scheduler', taskName: 'enqueue_and_dispatch_outbox', startedAt: now,
      fn: async () => {
        const enq = await enqueueSourceIntelligenceJob(db, {
          jobType: 'source.poll',
          payload: { sourceId: profile.id, targetId: section },
          idempotencyKey: `master:${cycleId}:${profile.id}`,
        }, now);
        const recovered = await recoverOneExpired(db, () => now);
        const dispatched = await dispatchOne(db, queue, () => now);
        return { ok: true, value: { jobId: enq.job.id, dispatched, recovered }, summary: `job=${enq.kind}, dispatch=${dispatched}` };
      },
    });
    stepOutcomes.push(schedRes.outcome);

    // 5. Agent 02 — Government Source Intelligence
    const intelRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_02_source_intel', taskName: 'validate_official_source_profile', startedAt: now,
      fn: async () => {
        if (input.forceFailureAgent === 'agent_02_source_intel') return { ok: false, error: 'SOURCE_PROFILE_ERROR', status: 'FAILED', health: 'DEGRADED' };
        const v = validateSourceProfile(profile);
        if (!v.valid) return { ok: false, error: v.errors.join('; '), status: 'FAILED', health: 'DEGRADED' };
        await db.prepare(`INSERT INTO source_profiles
          (id, organization, jurisdiction, official_domain, official_homepage, page_render_mode, extraction_method, verification_status, failure_policy, sections_json, last_verified_at, last_successful_verification_at, enabled, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at`)
          .bind(profile.id, profile.organization, profile.jurisdiction, profile.officialDomain, profile.officialHomepage, profile.pageRenderMode, profile.extractionMethod, profile.verificationStatus, profile.failurePolicy, JSON.stringify(profile.sections), profile.lastVerifiedAt, profile.lastSuccessfulVerificationAt, profile.enabled ? 1 : 0, nowIso, nowIso)
          .run();
        return { ok: true, value: profile, summary: `Validated ${profile.id} (${profile.officialDomain})` };
      },
    });
    stepOutcomes.push(intelRes.outcome);

    if (!intelRes.value) {
      await notify({ type: 'AGENT_FAILED', agentName: 'Agent 02 — Source Intelligence', task: 'validate_official_source_profile', error: intelRes.outcome.error ?? 'FAILED', retryAttempt: 1 });
      throw new Error('PIPELINE_ABORTED_AT_SOURCE_INTEL');
    }

    // 6. Agent 03 — Website & Document Extraction
    const extractRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_03_extraction', taskName: 'extract_html_and_pdf', startedAt: now, maxRetries: 2,
      fn: async () => {
        if (input.forceFailureAgent === 'agent_03_extraction') return { ok: false, error: 'EXTRACTION_PARSER_ERROR', status: 'FAILED', health: 'DEGRADED' };
        const htmlOut = await parseHtmlSectionFixture(profile, section, input.html, {
          expectedMarker: input.expectedMarker,
          defaultCategory: 'new_recruitment',
        }, nowIso);
        if (htmlOut.status === 'degraded') return { ok: false, error: htmlOut.degradedReason ?? 'DEGRADED', status: 'FAILED', health: 'DEGRADED' };
        const first = htmlOut.candidates[0];
        if (!first) return { ok: false, error: 'NO_CANDIDATES_EXTRACTED', status: 'FAILED', health: 'DEGRADED' };
        const pdfBytes = first.documentUrl ? input.pdfBytesByUrl?.[first.documentUrl] : undefined;
        const pdfMeta = pdfBytes && first.documentUrl ? await extractPdfContent(profile, first.documentUrl, pdfBytes, nowIso) : null;
        if (pdfMeta && !pdfMeta.validPdf) return { ok: false, error: pdfMeta.failureReason ?? 'INVALID_PDF', status: 'FAILED', health: 'DEGRADED' };
        return { ok: true, value: { htmlOut, first, pdfMeta }, summary: `Extracted ${htmlOut.candidates.length} notice(s)` };
      },
    });
    stepOutcomes.push(extractRes.outcome);

    if (!extractRes.value) {
      await notify({ type: 'AGENT_FAILED', agentName: 'Agent 03 — Extraction', task: 'extract_html_and_pdf', error: extractRes.outcome.error ?? 'FAILED', retryAttempt: 2 });
      throw new Error('PIPELINE_ABORTED_AT_EXTRACTION');
    }

    const { first, pdfMeta } = extractRes.value;
    const officialPublishedAt = pdfMeta?.officialPublishedAt ?? first.officialPublishedAt;
    const deadline = pdfMeta?.applicationDeadline ?? null;

    // 7. Agent 04 — Classification & Deduplication
    const classRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_04_classification', taskName: 'classify_and_deduplicate', startedAt: now,
      fn: async () => {
        const hash = await computeContentHash({
          sourceId: profile.id, title: first.title, officialSourceUrl: first.sourceUrl,
          documentUrl: first.documentUrl, officialPublishedAt, rawBody: pdfMeta?.extractedText ?? '',
        });
        const record: ExamUpdateRecord = {
          id: `upd-${hash.slice(0, 16)}`, sourceId: profile.id, organization: profile.organization,
          examName: first.title.slice(0, 80), category: first.category, title: first.title,
          officialSourceUrl: first.sourceUrl, officialPublishedAt, firstDetectedAt: nowIso, lastCheckedAt: nowIso,
          lastModifiedAt: null, applicationDeadline: deadline, documentUrl: first.documentUrl,
          verificationStatus: 'VERIFICATION_PENDING',
          confidence: { score: pdfMeta?.validPdf ? 0.92 : 0.8, basis: pdfMeta?.validPdf ? 'official_pdf' : 'official_html', evidenceNotes: first.evidence },
          contentHash: hash,
          deduplicationKey: buildDeduplicationKey({ sourceId: profile.id, category: first.category, title: first.title, documentUrl: first.documentUrl, officialPublishedAt }),
          sourceAdapterId: `${profile.id}-${profile.extractionMethod}`,
          auditMetadata: { createdBy: 'agent_04_classification', approvedBy: null, approvedAt: null, conflictFlags: [], version: 1, supersedesId: null, supersededById: null },
        };
        const dedup = evaluateDeduplication(record, []);
        return { ok: true, value: { record: dedup.primary, dedup }, summary: `category=${record.category}, dedup=${dedup.action}` };
      },
    });
    stepOutcomes.push(classRes.outcome);
    let currentRecord = classRes.value!.record;

    await notify({
      type: 'NEW_UPDATE_DISCOVERED',
      institution: currentRecord.organization,
      updateType: currentRecord.category,
      examName: currentRecord.examName,
      publishedDate: currentRecord.officialPublishedAt,
      sourceUrl: currentRecord.officialSourceUrl,
    });

    // 8. Agent 05 — AI Verification & Fact Checking
    const aiRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_05_ai_verification', taskName: 'verify_facts_and_dates', startedAt: now,
      fn: async () => {
        const res = await verifyNoticeWithOptionalAi({
          record: currentRecord,
          officialDomain: profile.officialDomain ?? '',
          sourceText: pdfMeta?.extractedText || currentRecord.title,
          geminiConfigured: Boolean(input.envBindings.GEMINI_API_KEY),
          groqConfigured: Boolean(input.envBindings.GROQ_API_KEY),
          transport: input.aiTransport,
        });
        return { ok: true, value: res, summary: `provider=${res.providerUsed}, aiVerified=${res.aiVerified}` };
      },
    });
    stepOutcomes.push(aiRes.outcome);
    const aiData = aiRes.value!;

    await notify({
      type: 'VERIFICATION_RESULT',
      noticeName: currentRecord.examName,
      officialDomain: profile.officialDomain ?? 'UNKNOWN',
      dateCheck: aiData.contradictions.some(c => c.includes('DATE')) ? 'FAIL' : 'PASS',
      vacancyCheck: pdfMeta?.totalVacancies ? 'PASS' : 'UNKNOWN',
      corrigendumCheck: currentRecord.category === 'corrigendum' ? 'PASS' : 'UNKNOWN',
      aiVerified: aiData.aiVerified,
      humanReviewRequired: aiData.requiresManualReview,
    });

    // 9. Agent 09 — Human Approval & Admin Control
    const apprRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_09_approval_admin', taskName: 'enforce_approval_gate', startedAt: now,
      fn: async () => {
        if (input.humanApprovedBy) {
          currentRecord = transitionLifecycleState(currentRecord, 'VERIFIED', {
            actorId: input.humanApprovedBy, timestamp: nowIso, humanApproved: true,
          });
        }
        await db.prepare(`INSERT INTO exam_updates
          (id, source_id, organization, exam_name, category, title, official_source_url, document_url, official_published_at, first_detected_at, last_checked_at, last_modified_at, application_deadline, verification_status, confidence_score, content_hash, deduplication_key, source_adapter_id, supersedes_id, superseded_by_id, conflict_flags_json, approved_by, approved_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)
          ON CONFLICT(content_hash) DO NOTHING`)
          .bind(currentRecord.id, currentRecord.sourceId, currentRecord.organization, currentRecord.examName, currentRecord.category, currentRecord.title, currentRecord.officialSourceUrl, currentRecord.documentUrl, currentRecord.officialPublishedAt, currentRecord.firstDetectedAt, currentRecord.lastCheckedAt, currentRecord.lastModifiedAt, currentRecord.applicationDeadline, currentRecord.verificationStatus, aiData.confidenceScore, currentRecord.contentHash, currentRecord.deduplicationKey, currentRecord.sourceAdapterId, JSON.stringify(currentRecord.auditMetadata.conflictFlags), currentRecord.auditMetadata.approvedBy, currentRecord.auditMetadata.approvedAt, nowIso, nowIso)
          .run();

        await db.prepare(`INSERT INTO approvals (id, resource_type, resource_id, approval_status, approved_by, reviewed_at, created_at)
          VALUES (?, 'exam_update', ?, ?, ?, ?, ?)`)
          .bind(crypto.randomUUID(), currentRecord.id, input.humanApprovedBy ? 'approved' : 'pending', input.humanApprovedBy ?? null, input.humanApprovedBy ? nowIso : null, nowIso)
          .run();

        if (!input.humanApprovedBy) {
          return { ok: false, error: 'WAITING_FOR_HUMAN_APPROVAL', status: 'BLOCKED', health: 'HEALTHY' };
        }
        return { ok: true, value: true, summary: `Approved by ${input.humanApprovedBy}` };
      },
    });
    stepOutcomes.push(apprRes.outcome);

    if (!input.humanApprovedBy) {
      await notify({
        type: 'APPROVAL_REQUIRED',
        noticeName: currentRecord.examName,
        institution: currentRecord.organization,
        reason: 'CRITICAL_CATEGORY_REQUIRES_APPROVAL',
        dashboardUrl: '/#console',
      });
    }

    // 10. Agent 08 — Telegram Content Designer
    const designRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_08_telegram_designer', taskName: 'render_hindi_template', startedAt: now,
      fn: async () => {
        const html = renderTelegramPostHtml({
          record: currentRecord,
          hindiSummary: aiData.hindiSummary,
          totalVacancies: pdfMeta?.totalVacancies ?? null,
          qualification: pdfMeta?.eligibilitySummary ?? null,
          applicationStartDate: pdfMeta?.applicationStartDate ?? null,
          examDateOrShift: pdfMeta?.examDate ?? null,
        });
        return { ok: true, value: html, summary: `Rendered ${html.length} chars` };
      },
    });
    stepOutcomes.push(designRes.outcome);

    // 11. Agent 07 — Telegram Publisher (isolated from public channel in staging synthetic runs!)
    const pubRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_07_telegram_publisher', taskName: 'deliver_staging_or_dryrun', startedAt: now,
      fn: async () => {
        const targetChat = input.monitorChatId || '@staging_unconfigured';
        const pub = await publishUpdateToTelegram({
          db,
          jobId: schedRes.value!.jobId,
          templateInput: { record: currentRecord, hindiSummary: aiData.hindiSummary },
          chatId: targetChat,
          dryRun: input.dryRun,
          now,
          transport: input.telegramTransport,
        });
        if (pub.status === 'delivered') {
          if (targetChat.toLowerCase() === '@examindiano1' || targetChat === '-1005639528588' || targetChat.toLowerCase() === '@examupdatehub1') publicChannelSent = true;
        }
        if (pub.status !== 'delivered' && pub.status !== 'dry_run_ok') {
          return { ok: false, error: pub.reason, status: 'BLOCKED', health: 'BLOCKED' };
        }
        return { ok: true, value: pub, summary: `status=${pub.status}`, health: input.monitorChatId ? 'HEALTHY' : 'BLOCKED' };
      },
    });
    stepOutcomes.push(pubRes.outcome);

    if (pubRes.value) {
      const deliveryLabel = pubRes.value.status === 'delivered' ? 'SUCCESS' : (pubRes.value.status === 'ambiguous_unknown' ? 'UNKNOWN' : 'FAILED');
      await notify({
        type: 'TELEGRAM_DELIVERY_REPORT',
        noticeName: currentRecord.examName,
        destination: input.monitorChatId ?? 'UNCONFIGURED',
        delivery: pubRes.value.status === 'dry_run_ok' ? 'SUCCESS' : deliveryLabel,
        attempt: 1,
        messageId: pubRes.value.telegramMessageId ?? (pubRes.value.status === 'dry_run_ok' ? 'DRY_RUN' : null),
      });
    }

    // 12. Agent 13 — Testing & Reliability
    const testRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_13_testing', taskName: 'reconcile_and_audit_cycle', startedAt: now,
      fn: async () => {
        const issues = await inspectReconciliation(db, now);
        return { ok: true, value: issues, summary: `Reconciliation issues=${issues.length}` };
      },
    });
    stepOutcomes.push(testRes.outcome);

    // 13. Agent 11 — Dashboard & Frontend
    const dashRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_11_dashboard', taskName: 'refresh_operational_snapshot', startedAt: now,
      fn: async () => ({ ok: true, value: true, summary: 'Operational D1 state ready for Admin API' }),
    });
    stepOutcomes.push(dashRes.outcome);

    // 14. Agent 01 — Architect & Master Orchestrator
    const hasFailures = stepOutcomes.some(s => s.status === 'FAILED' || s.status === 'BLOCKED');
    const overallStatus: MasterCycleResult['overallStatus'] = hasFailures ? 'DEGRADED' : 'SUCCEEDED';
    const archRes = await runTrackedAgent({
      db, cycleId, agentId: 'agent_01_architect', taskName: 'finalize_cycle', startedAt: now,
      fn: async () => {
        if (hasFailures) return { ok: false, error: 'ONE_OR_MORE_AGENTS_FAILED', status: 'FAILED', health: 'DEGRADED' };
        return { ok: true, value: true, summary: `Cycle ${cycleId.slice(0, 8)} completed (${stepOutcomes.length} steps)` };
      },
    });
    stepOutcomes.push(archRes.outcome);

    await db.prepare(`UPDATE orchestrator_state SET active_cycle_id = NULL, lock_expires_at = NULL, last_cycle_completed_at = ?, last_cycle_outcome = ?, updated_at = ? WHERE id = 'singleton' AND active_cycle_id = ?`)
      .bind(nowIso, overallStatus, nowIso, cycleId)
      .run();

    await writeSanitizedAuditLog(db, {
      actorType: 'system', actorId: 'master_orchestrator', action: 'master_cycle_completed',
      resourceType: 'orchestrator', resourceId: cycleId, result: overallStatus.toLowerCase(), now,
    });

    return { cycleId, executed: true, overallStatus, stepOutcomes, monitoringNotifications, publicChannelSent };
  } catch (err) {
    const endIso = now.toISOString();
    const safeErr = (err instanceof Error ? err.message : 'CYCLE_FAILED').slice(0, 240);
    await db.prepare(`UPDATE orchestrator_state SET active_cycle_id = NULL, lock_expires_at = NULL, last_cycle_completed_at = ?, last_cycle_outcome = ?, updated_at = ? WHERE id = 'singleton' AND active_cycle_id = ?`)
      .bind(endIso, `FAILED:${safeErr}`, endIso, cycleId)
      .run();

    // Mark Agent 01 FAILED so pipeline never silently reports success
    await runTrackedAgent({
      db, cycleId, agentId: 'agent_01_architect', taskName: 'finalize_cycle', startedAt: now,
      fn: async () => ({ ok: false, error: safeErr, status: 'FAILED', health: 'DEGRADED' }),
    }).then(r => stepOutcomes.push(r.outcome));

    return { cycleId, executed: true, overallStatus: 'FAILED', stepOutcomes, monitoringNotifications, publicChannelSent };
  }
}

export async function retryAgentExecution(db: AtomicDatabase, agentId: AgentId, now: Date): Promise<{ retried: boolean; agentId: AgentId }> {
  const nowIso = now.toISOString();
  await ensureAll14AgentsRegistered(db, nowIso);
  await db.prepare(`UPDATE agent_registry SET execution_status = 'IDLE', health_status = 'UNKNOWN', last_error = NULL, updated_at = ? WHERE agent_id = ?`)
    .bind(nowIso, agentId)
    .run();
  await writeSanitizedAuditLog(db, {
    actorType: 'admin', actorId: 'operator', action: 'agent_manual_retry_queued', resourceType: 'agent', resourceId: agentId, result: 'success', now,
  });
  return { retried: true, agentId };
}
