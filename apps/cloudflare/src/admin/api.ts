/**
 * Agent 9 — Secure Administrative Control API.
 * Enforces bearer token authentication, constant-time token compare, origin/CSRF check,
 * bounded rate limiting, and sanitized audit logging. Zero secrets ever returned.
 */

import { handleReviewApproval, handlePublicationObservation, handlePublicationCancellation, handleResolution, handleManualPublicationSend, handleRereview, handleSuccessor } from '../security/review_api';
import { inspectPublicationHealth } from '../telegram/reconciliation';
import { getOrchestratorState, retryAgentExecution, runMasterOrchestrationCycle, setOrchestratorLifecycle } from '../agents/master_orchestrator';
import { ensureAll14AgentsRegistered, listRegisteredAgents, type AgentId } from '../agents/registry';
import { assessCentralEnvironment } from '../config/environment';
import { computeContentHash, type ExamUpdateCategory, type ExamUpdateLifecycleState, type ExamUpdateRecord } from '../models/exam_update';
import type { AtomicDatabase } from '../outbox/create';
import { enqueueSourceIntelligenceJob, writeSanitizedAuditLog } from '../outbox/source_jobs';
import type { DbStatement } from '../repositories/jobs';
import { handleScheduledTick } from '../scheduler/orchestrator';
import { ALL_SOURCE_SECTIONS, isOfficialDomainUrl, type SectionMapping, type SourceProfile, type SourceSectionKey } from '../sources/registry';
import { decorateSourceInventoryRow } from '../live/expansion_monitor_policy';
import { EXPANSION_REGISTRY_METADATA, EXPANSION_SOURCES } from '../live/expansion_portals';
import { createHttpTelegramTransport, DEFAULT_EXAM_ALERT_CHANNEL, publishUpdateToTelegram } from '../telegram/publisher';

export interface WorkerRuntimeEnv extends Record<string, unknown> {
  DB?: AtomicDatabase;
  JOBS_QUEUE?: { send(msg: unknown): Promise<void> };
  JOBS_DLQ?: { send(msg: unknown): Promise<void> };
  /** Trusted egress service binding; must independently pin and police outbound connections. */
  SOURCE_EGRESS?: { fetch(request: Request): Promise<Response> };
  SOURCE_RIGHTS_EXPIRY_RECONCILIATION_ENABLED?: string;
  SOURCE_POLL_CONSUMER_ENABLED?: string;
  SOURCE_POLL_LEASE_RECOVERY_ENABLED?: string;
  SOURCE_POLL_SCHEDULER_ENABLED?: string;
  SOURCE_POLL_DEPLOYMENT_VERIFIED?: string;
  PUBLICATION_SENDER_ENABLED?: string;
  PUBLICATION_SENDER_DEPLOYMENT_VERIFIED?: string;
  PUBLICATION_RECONCILIATION_ENABLED?: string;
  PUBLICATION_RECONCILIATION_DEPLOYMENT_VERIFIED?: string;
  REVIEW_APPROVAL_ENABLED?: string;
  REVIEW_ACCESS_ISSUER?: string;
  REVIEW_ACCESS_AUDIENCE?: string;
  REVIEW_ACCESS_SUBJECTS?: string;
  SAFETY_ALERTS_ENABLED?: string;
  SAFETY_ALERTS_DEPLOYMENT_VERIFIED?: string;
  SAFETY_ALERT_WEBHOOK_URL?: string;
  SAFETY_PROBE_ENABLED?: string;
  SAFETY_PROBE_PERIMETER_VERIFIED?: string;
  SAFETY_PROBE_TOKEN?: string;
  ADMIN_API_TOKEN?: string;
  EXAM_HUB_ENV?: string;
  ALLOWED_ADMIN_ORIGIN?: string;
  TELEGRAM_EXAM_ALERT_BOT_TOKEN?: string;
  TELEGRAM_EXAM_CHAT_ID?: string;
  TELEGRAM_MONITOR_CHAT_ID?: string;
  LIVE_MODEL_A_ENABLED?: string;
  ENABLE_AUTOMATED_COLLECTION?: string;
  PUBLISH_PUBLIC_CHANNEL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEY_1?: string;
  GEMINI_API_KEY_2?: string;
  GROQ_API_KEY?: string;
  GROQ_API_KEY_2?: string;
  GH_PERSONAL_ACCESS_TOKEN?: string;
  TELEGRAM_ADMIN_CHAT_ID?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
}

interface ListDbStatement extends DbStatement {
  all<T>(): Promise<{ results: T[] }>;
}

function timingSafeEqualString(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

const rateBucket = new Map<string, { windowStart: number; count: number }>();

export function resetAdminRateLimitForTests(): void {
  rateBucket.clear();
}

function checkRateLimit(key: string, nowMs: number, limit = 60, windowMs = 60_000): boolean {
  if (rateBucket.size > 100) {
    for (const [k, v] of rateBucket) {
      if (nowMs - v.windowStart >= windowMs) rateBucket.delete(k);
    }
  }
  const existing = rateBucket.get(key);
  if (!existing || nowMs - existing.windowStart >= windowMs) {
    rateBucket.set(key, { windowStart: nowMs, count: 1 });
    return true;
  }
  if (existing.count >= limit) return false;
  existing.count++;
  return true;
}

function checkCsrfOrigin(request: Request, env: WorkerRuntimeEnv): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  const origin = request.headers.get('Origin');
  if (!origin) return true; // Non-browser API client using Bearer token
  const reqOrigin = new URL(request.url).origin;
  const allowed = typeof env.ALLOWED_ADMIN_ORIGIN === 'string' && env.ALLOWED_ADMIN_ORIGIN.trim()
    ? env.ALLOWED_ADMIN_ORIGIN.trim() : reqOrigin;
  return origin === reqOrigin || origin === allowed;
}

function normalizeIsoTimestamp(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(s)) return s;
  const isoDate = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDate) return `${isoDate[1]}-${isoDate[2]}-${isoDate[3]}T00:00:00.000Z`;
  const dmy = s.match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}T00:00:00.000Z`;
  return null;
}

async function listQuery<T>(db: AtomicDatabase, sql: string, ...binds: (string | number | null)[]): Promise<T[]> {
  const stmt = db.prepare(sql).bind(...binds) as ListDbStatement;
  return (await stmt.all<T>()).results;
}

export async function handleAdminRequest(
  request: Request,
  env: WorkerRuntimeEnv,
  now: Date = new Date()
): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/admin/')) {
    return new Response('Not found', { status: 404 });
  }

  const configuredToken = typeof env.ADMIN_API_TOKEN === 'string' ? env.ADMIN_API_TOKEN.trim() : '';
  if (!configuredToken || /^(placeholder|change-me|changeme)$/i.test(configuredToken)) {
    return Response.json({ error: 'ADMIN_API_NOT_CONFIGURED' }, { status: 503 });
  }

  const authHeader = request.headers.get('Authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !timingSafeEqualString(match[1].trim(), configuredToken)) {
    return Response.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  if (!checkCsrfOrigin(request, env)) {
    return Response.json({ error: 'CSRF_ORIGIN_REJECTED' }, { status: 403 });
  }

  if (!checkRateLimit('admin', now.getTime())) {
    return Response.json({ error: 'RATE_LIMITED' }, { status: 429 });
  }

  const db = env.DB;
  if (!db) {
    return Response.json({ error: 'DATABASE_BINDING_MISSING' }, { status: 503 });
  }

  const path = url.pathname.replace(/\/+$/, '');
  // A shared bearer token does not authenticate a caller-supplied individual identity.
  const actorId = 'shared-admin';
  const timeIso = now.toISOString();

  // 1. Overview
  if (request.method === 'GET' && path === '/api/admin/overview') {
    const activeSources = await db.prepare('SELECT COUNT(*) AS n FROM source_profiles WHERE enabled = 1').first<{ n: number }>();
    const disabledSources = await db.prepare('SELECT COUNT(*) AS n FROM source_profiles WHERE enabled = 0').first<{ n: number }>();
    const pendingApprovals = await db.prepare("SELECT COUNT(*) AS n FROM approvals WHERE approval_status = 'pending'").first<{ n: number }>();
    const failedJobs = await db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('failed','dead_letter')").first<{ n: number }>();
    const failedDeliveries = await db.prepare("SELECT COUNT(*) AS n FROM deliveries WHERE delivery_status = 'failed'").first<{ n: number }>();
    const envReport = assessCentralEnvironment({
      runtimeTarget: 'cloudflare_runtime',
      bindings: env,
      enabledSubsystems: ['core_runtime', 'admin_api', 'telegram_exam_alert', 'ai_gemini', 'ai_groq', 'google_drive', 'x_social'],
    });
    return Response.json({
      activeSources: Number(activeSources?.n ?? 0),
      disabledSources: Number(disabledSources?.n ?? 0),
      pendingApprovals: Number(pendingApprovals?.n ?? 0),
      failedJobs: Number(failedJobs?.n ?? 0),
      failedDeliveries: Number(failedDeliveries?.n ?? 0),
      telegramChannel: (typeof env.TELEGRAM_EXAM_CHAT_ID === 'string' && env.TELEGRAM_EXAM_CHAT_ID.trim()) || DEFAULT_EXAM_ALERT_CHANNEL,
      subsystems: envReport.subsystems,
    });
  }

  // 2. Sources list & pause/resume/degrade
  if (request.method === 'GET' && path === '/api/admin/sources') {
    let inventoryMode: 'expanded' | 'legacy_fallback' | 'schema_unavailable' = 'expanded';
    let rows: Array<Record<string, unknown>> = [];
    try {
      rows = await listQuery<Record<string, unknown>>(
        db,
        `SELECT s.id, s.organization, s.jurisdiction, s.official_domain, s.verification_status,
                s.degraded_reason, s.last_verified_at, s.enabled,
                p.url AS live_portal_url, p.tier AS live_portal_tier, p.enabled AS live_portal_enabled,
                h.last_status AS health_last_status, h.links_found AS health_links_found,
                h.last_error AS health_last_error, h.consecutive_failures AS health_consecutive_failures,
                h.last_checked_at AS health_last_checked_at, h.last_ok_at AS health_last_ok_at
         FROM source_profiles s
         LEFT JOIN live_portals p ON p.id = s.id
         LEFT JOIN live_portal_health h ON h.portal_id = s.id
         ORDER BY s.id LIMIT 250`,
      );
    } catch {
      inventoryMode = 'legacy_fallback';
      try {
        rows = await listQuery<Record<string, unknown>>(
          db,
          'SELECT id, organization, jurisdiction, official_domain, verification_status, degraded_reason, last_verified_at, enabled FROM source_profiles ORDER BY id LIMIT 100',
        );
      } catch {
        rows = [];
        inventoryMode = 'schema_unavailable';
      }
    }
    const sourcesOut = rows.map((row) => decorateSourceInventoryRow(row));
    const expansionRows = sourcesOut.filter((row) => row.is_expansion === true);
    return Response.json({
      sources: sourcesOut,
      source_inventory: {
        mode: inventoryMode,
        total_returned: sourcesOut.length,
        expansion_registry: {
          id: EXPANSION_REGISTRY_METADATA.expansion_id,
          status: EXPANSION_REGISTRY_METADATA.status,
          verified_on: EXPANSION_REGISTRY_METADATA.verified_on,
          registry_source_count: EXPANSION_SOURCES.length,
          returned_in_db_inventory: expansionRows.length,
          operational_status: 'DISABLED',
          collection_status: 'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW',
          display_status: 'DISABLED_NOT_POLLED',
          enabled_for_polling: 0,
          healthy: 0,
          approved: 0,
          verified_canonical_not_approved_for_collection: expansionRows.filter(
            (row) => row.canonical_verification_status === 'VERIFIED',
          ).length,
        },
      },
    });
  }

  const srcAction = path.match(/^\/api\/admin\/sources\/([a-z0-9_]+)\/(pause|resume|degrade)$/);
  if (request.method === 'POST' && srcAction) {
    const [, sourceId, action] = srcAction;
    if (action === 'pause') {
      await db.prepare('UPDATE source_profiles SET enabled = 0, updated_at = ? WHERE id = ?').bind(timeIso, sourceId).run();
    } else if (action === 'degrade') {
      await db.prepare("UPDATE source_profiles SET enabled = 0, verification_status = 'DEGRADED', degraded_reason = 'MANUAL_ADMIN_DEGRADE', updated_at = ? WHERE id = ?").bind(timeIso, sourceId).run();
    } else {
      // Do not allow an allowlist/status flag to bypass the egress and rights hold.
      return Response.json({error:'SOURCE_COLLECTION_HARD_HOLD'}, {status:503});
    }
    await writeSanitizedAuditLog(db, {
      actorType: 'admin', actorId, action: `source_${action}`, resourceType: 'source', resourceId: sourceId, result: 'success', now,
    });
    return Response.json({ ok: true, sourceId, action });
  }

  // 3. Updates list & approve / reject / edit-summary
  if (request.method === 'GET' && path === '/api/admin/updates') {
    const rows = await listQuery(db, 'SELECT id, source_id, organization, exam_name, category, title, official_source_url, content_hash, document_url, official_published_at, first_detected_at, verification_status, confidence_score, approved_by FROM exam_updates ORDER BY first_detected_at DESC LIMIT 100');
    return Response.json({ updates: rows });
  }

  // Opt-in operator view; observations are human attestations, not independent proof.
  if (request.method === 'GET' && path === '/api/admin/publication-journal') {
    if (env.REVIEW_APPROVAL_ENABLED !== 'true') return Response.json({error:'REVIEW_NOT_ENABLED'},{status:503});
    try {
      const publications = await listQuery(db, `SELECT j.id,j.state,j.outcome_code,j.external_message_id,j.updated_at,
        u.title,r.reviewed_text,r.source_url,r.text_sha256,r.update_content_hash,r.reviewed_at,r.revoked_at, c.reason AS cancellation_reason,c.actor_id AS cancelled_by,c.cancelled_at FROM publication_journal j LEFT JOIN publication_cancellations c ON c.publication_id=j.id JOIN publication_reviews r ON r.id=j.review_id
        JOIN exam_updates u ON u.id=j.exam_update_id ORDER BY CASE j.state WHEN 'unknown' THEN 0 WHEN 'sending' THEN 1 WHEN 'rejected' THEN 2 WHEN 'pending' THEN 3 ELSE 4 END,j.updated_at DESC,j.id LIMIT 101`);
      const observations = await listQuery(db, `SELECT o.publication_id,o.external_message_id,o.observer_id,o.observed_at
        FROM publication_observations o WHERE o.publication_id IN
        (SELECT id FROM publication_journal ORDER BY CASE state WHEN 'unknown' THEN 0 WHEN 'sending' THEN 1 WHEN 'rejected' THEN 2 WHEN 'pending' THEN 3 ELSE 4 END,updated_at DESC,id LIMIT 100) ORDER BY o.observed_at DESC LIMIT 201`);
      const resolutions=await listQuery(db, `SELECT p.id,p.publication_id,p.finding,p.reason,p.evidence_ref,p.external_message_id,p.proposer_id,p.proposed_at,
        c.confirmer_id,c.confirmed_at FROM publication_resolution_proposals p LEFT JOIN publication_resolution_confirmations c ON c.proposal_id=p.id
        ORDER BY p.proposed_at DESC,p.id LIMIT 201`);
      const rereviews=await listQuery(db,`SELECT n.id,n.publication_id,n.reviewer_id,n.evidence_ref,n.reviewed_at,x.actor_id AS revoked_by,x.reason AS revocation_reason,x.revoked_at
        FROM publication_rereviews n LEFT JOIN publication_rereview_revocations x ON x.rereview_id=n.id ORDER BY n.reviewed_at DESC,n.id LIMIT 201`);
      const successors=await listQuery(db,`SELECT n.id,n.parent_id,n.proposal_id,n.confirmer_id,n.state,n.claimed_at,n.claim_day,n.external_message_id,n.outcome_code,n.created_at,n.updated_at,
        c.reason AS cancellation_reason,c.actor_id AS cancelled_by,c.cancelled_at FROM publication_successors n LEFT JOIN publication_successor_cancellations c ON c.successor_id=n.id
        ORDER BY n.created_at DESC,n.id LIMIT 201`);
      const successorProposals=await listQuery(db,`SELECT id,parent_id,reviewer_id,evidence_ref,reason,reviewed_at FROM publication_successor_proposals ORDER BY reviewed_at DESC,id LIMIT 201`);
      const health=await inspectPublicationHealth(db,now);
      return Response.json({publications:publications.slice(0,100),truncated:publications.length>100,
        observations:observations.slice(0,200),observationsTruncated:observations.length>200,
        resolutions:resolutions.slice(0,200),resolutionsTruncated:resolutions.length>200,
        rereviews:rereviews.slice(0,200),rereviewsTruncated:rereviews.length>200,successors:successors.slice(0,200),successorsTruncated:successors.length>200,
        successorProposals:successorProposals.slice(0,200),successorProposalsTruncated:successorProposals.length>200,health},{headers:{'cache-control':'no-store'}});
    } catch { return Response.json({error:'JOURNAL_UNAVAILABLE_OR_MIGRATION_MISSING'},{status:503}); }
  }
  // Per-intent, paged history avoids silently treating the bounded overview as complete.
  const history=path.match(/^\/api\/admin\/publications\/([A-Za-z0-9_-]+)\/history$/);
  if(request.method==='GET' && history) {
    if(env.REVIEW_APPROVAL_ENABLED!=='true')return Response.json({error:'REVIEW_NOT_ENABLED'},{status:503});
    const raw=url.searchParams.get('offset')??'0';
    if(!/^(0|[1-9][0-9]{0,5})$/.test(raw) || Number(raw)%100!==0)return Response.json({error:'INVALID_OFFSET'},{status:400});
    try {
      const id=history[1], offset=Number(raw);
      const detail=await db.prepare(`SELECT j.id,j.exam_update_id,j.destination,j.state,j.claimed_at,j.claim_day,j.outcome_code,
        j.external_message_id,j.created_at,j.updated_at,r.id AS review_id,r.update_content_hash,r.source_url,r.reviewer_id,
        r.reviewed_text,r.text_sha256,r.reviewed_at,r.revoked_at,c.reason AS cancellation_reason,c.actor_id AS cancelled_by,c.cancelled_at
        FROM publication_journal j JOIN publication_reviews r ON r.id=j.review_id
        LEFT JOIN publication_cancellations c ON c.publication_id=j.id WHERE j.id=?`).bind(id).first();
      if(!detail)return Response.json({error:'NOT_FOUND'},{status:404});
      const proposals=await listQuery(db,`SELECT p.*,c.confirmer_id,c.confirmed_at FROM publication_resolution_proposals p
        LEFT JOIN publication_resolution_confirmations c ON c.proposal_id=p.id WHERE p.publication_id=? ORDER BY p.proposed_at,p.id LIMIT 101 OFFSET ?`,id,offset);
      const rereviews=await listQuery(db,`SELECT n.*,x.actor_id AS revoked_by,x.reason AS revocation_reason,x.revoked_at FROM publication_rereviews n
        LEFT JOIN publication_rereview_revocations x ON x.rereview_id=n.id WHERE n.publication_id=? ORDER BY n.reviewed_at,n.id LIMIT 101 OFFSET ?`,id,offset);
      const successorProposals=await listQuery(db,`SELECT * FROM publication_successor_proposals WHERE parent_id=? ORDER BY reviewed_at,id LIMIT 101 OFFSET ?`,id,offset);
      const successors=await listQuery(db,`SELECT n.id,n.parent_id,n.proposal_id,n.confirmer_id,n.state,n.claimed_at,n.claim_day,n.external_message_id,n.outcome_code,n.created_at,n.updated_at,
        c.reason AS cancellation_reason,c.actor_id AS cancelled_by,c.cancelled_at FROM publication_successors n
        LEFT JOIN publication_successor_cancellations c ON c.successor_id=n.id WHERE n.parent_id=? ORDER BY n.created_at,n.id LIMIT 101 OFFSET ?`,id,offset);
      const observations=await listQuery(db,`SELECT * FROM publication_observations WHERE publication_id=? ORDER BY observed_at,id LIMIT 101 OFFSET ?`,id,offset);
      const audit=await listQuery(db,`SELECT id,actor_type,actor_id,action,result,metadata_json,created_at FROM audit_logs
        WHERE resource_type='publication' AND resource_id=? ORDER BY created_at,id LIMIT 101 OFFSET ?`,id,offset);
      return Response.json({detail,proposals:proposals.slice(0,100),rereviews:rereviews.slice(0,100),successorProposals:successorProposals.slice(0,100),successors:successors.slice(0,100),observations:observations.slice(0,100),audit:audit.slice(0,100),
        nextOffset:Math.max(proposals.length,rereviews.length,successorProposals.length,successors.length,observations.length,audit.length)>100?offset+100:null},{headers:{'cache-control':'no-store'}});
    }catch{return Response.json({error:'HISTORY_UNAVAILABLE'},{status:503});}
  }
  const successor=path.match(/^\/api\/admin\/publications\/([A-Za-z0-9_-]+)\/successor\/(propose|confirm|cancel)$/);
  if(request.method==='POST' && successor)return handleSuccessor(request,db,env,successor[1],successor[2] as 'propose'|'confirm'|'cancel',now);

  const rereview=path.match(/^\/api\/admin\/publications\/([A-Za-z0-9_-]+)\/rereview\/(review|revoke)$/);
  if(request.method==='POST' && rereview)return handleRereview(request,db,env,rereview[1],rereview[2] as 'review'|'revoke',now);

  const manualSend=path.match(/^\/api\/admin\/publications\/([A-Za-z0-9_-]+)\/send$/);
  if(request.method==='POST' && manualSend)return handleManualPublicationSend(request,db,env,manualSend[1],now);

  const resolution=path.match(/^\/api\/admin\/publications\/([A-Za-z0-9_-]+)\/resolution\/(propose|confirm)$/);
  if(request.method==='POST' && resolution) return handleResolution(request,db,env,resolution[1],resolution[2] as 'propose'|'confirm',now);

  const cancellation=path.match(/^\/api\/admin\/publications\/([A-Za-z0-9_-]+)\/cancel$/);
  if(request.method==='POST' && cancellation) return handlePublicationCancellation(request,db,env,cancellation[1],now);

  const observation=path.match(/^\/api\/admin\/publications\/([A-Za-z0-9_-]+)\/observe$/);
  if (request.method === 'POST' && observation) return handlePublicationObservation(request,db,env,observation[1],now);

  const signedReview=path.match(/^\/api\/admin\/updates\/([A-Za-z0-9_-]+)\/review$/);
  if(request.method==='POST' && signedReview) return handleReviewApproval(request,db,env,signedReview[1],now);

  const updAction = path.match(/^\/api\/admin\/updates\/([A-Za-z0-9_-]+)\/(approve|reject|edit-summary)$/);
  if (request.method === 'POST' && updAction) {
    const [, updateId, action] = updAction;
    if (action === 'approve') return Response.json({error:'INDIVIDUAL_REVIEW_REQUIRED'},{status:403});
    if (action === 'reject') {
      const current = await db.prepare('SELECT verification_status, conflict_flags_json FROM exam_updates WHERE id = ?')
        .bind(updateId).first<{ verification_status: string; conflict_flags_json: string }>();
      if (!current) return Response.json({ error: 'UPDATE_NOT_FOUND' }, { status: 404 });
      if (current.verification_status !== 'VERIFICATION_PENDING') {
        return Response.json({ error: 'INVALID_APPROVAL_STATE' }, { status: 409 });
      }
      const nextStatus = 'REJECTED';
      const apprStatus = 'rejected';
      const results = await db.batch([
        db.prepare(`UPDATE exam_updates SET verification_status = ?, approved_by = ?, approved_at = ?, updated_at = ?
          WHERE id = ? AND verification_status = 'VERIFICATION_PENDING'
            AND (? != 'approve' OR json_array_length(conflict_flags_json) = 0)`)
          .bind(nextStatus, actorId, timeIso, timeIso, updateId, action),
        db.prepare(`UPDATE approvals SET approval_status = ?, approved_by = ?, reviewed_at = ?
          WHERE resource_type = 'exam_update' AND resource_id = ? AND approval_status = 'pending'
            AND EXISTS (SELECT 1 FROM exam_updates WHERE id = ? AND verification_status = ? AND approved_by = ? AND approved_at = ?)`)
          .bind(apprStatus, actorId, timeIso, updateId, updateId, nextStatus, actorId, timeIso),
      ]);
      if (results[0].meta.changes === 0) return Response.json({ error: 'APPROVAL_STATE_CHANGED' }, { status: 409 });
    } else {
      let body: { hindiSummary?: unknown } = {};
      try { body = await request.json() as { hindiSummary?: unknown }; } catch { return Response.json({ error: 'INVALID_JSON' }, { status: 400 }); }
      if (typeof body.hindiSummary !== 'string' || !body.hindiSummary.trim()) {
        return Response.json({ error: 'INVALID_SUMMARY' }, { status: 400 });
      }
      await db.prepare('UPDATE ai_verification_assessments SET hindi_summary = ? WHERE exam_update_id = ?')
        .bind(body.hindiSummary.trim().slice(0, 1800), updateId)
        .run();
    }
    await writeSanitizedAuditLog(db, {
      actorType: 'admin', actorId, action: `update_${action}`, resourceType: 'exam_update', resourceId: updateId, result: 'success', now,
    });
    return Response.json({ ok: true, updateId, action });
  }

  // 4. Jobs & safe replay
  if (request.method === 'GET' && path === '/api/admin/jobs') {
    const rows = await listQuery(db, 'SELECT id, job_type, status, priority, attempts, max_attempts, error_code, created_at, updated_at FROM jobs ORDER BY created_at DESC LIMIT 100');
    return Response.json({ jobs: rows });
  }

  const replayMatch = path.match(/^\/api\/admin\/jobs\/([A-Za-z0-9_-]+)\/replay$/);
  if (request.method === 'POST' && replayMatch) {
    // The old handler made a new source.poll with a synthetic target that the
    // real consumer rejects. Do not claim a replay succeeded or enqueue junk.
    return Response.json({ error: 'SAFE_REPLAY_NOT_IMPLEMENTED' }, { status: 503 });
  }

  // 5. Deliveries, Audit Logs, Integrations (never expose secrets)
  if (request.method === 'GET' && path === '/api/admin/deliveries') {
    const rows = await listQuery(db, 'SELECT id, job_id, destination_type, destination_identifier, delivery_status, external_message_id, delivered_at, error_message, created_at FROM deliveries ORDER BY created_at DESC LIMIT 100');
    return Response.json({ deliveries: rows });
  }

  if (request.method === 'GET' && path === '/api/admin/audit') {
    const rows = await listQuery(db, 'SELECT id, actor_type, actor_id, action, resource_type, resource_id, result, metadata_json, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 100');
    return Response.json({ auditLogs: rows });
  }

  if (request.method === 'GET' && path === '/api/admin/integrations') {
    const envReport = assessCentralEnvironment({
      runtimeTarget: 'cloudflare_runtime',
      bindings: env,
      enabledSubsystems: ['core_runtime', 'admin_api', 'telegram_exam_alert', 'telegram_monitoring', 'ai_gemini', 'ai_groq', 'google_drive', 'x_social', 'news_api', 'gnews', 'newspaper_epaper'],
    });
    return Response.json({
      runtimeTarget: envReport.runtimeTarget,
      environment: envReport.environment,
      platformOperational: envReport.platformOperational,
      subsystems: envReport.subsystems,
      entries: envReport.entries, // status & names only, never raw values
    });
  }

  // 5b. System status for the dashboard: migration state, journal guards,
  // release gates and scheduler recency. Derived only from the local database
  // and configured runtime flags — never from user input, never exposing values.
  if (request.method === 'GET' && path === '/api/admin/system-status') {
    let migrationVersion: string | null = null;
    let migrationTablePresent = false;
    try {
      const row = await db.prepare('SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1').first<{ name: string }>();
      migrationVersion = row?.name ?? null;
      migrationTablePresent = true;
    } catch { migrationTablePresent = false; }

    const expectedGuards = [
      'phase8_publication_journal_insert_pending_only',
      'phase6_publication_journal_no_conflicting_insert',
      'phase6_telegram_attempt_no_update',
      'phase6_delivery_no_update',
      'publication_journal_immutable',
      'publication_journal_no_delete',
      'source_original_claim_fence',
      'audit_no_replace',
      'publication_source_binding_no_replace',
    ];
    const guardRows = await listQuery<{ name: string }>(
      db,
      `SELECT name FROM sqlite_master WHERE type='trigger' AND name IN (${expectedGuards.map(n => `'${n}'`).join(',')})`,
    );
    const presentGuards = guardRows.map(r => r.name);
    const insertGuard = presentGuards.includes('phase8_publication_journal_insert_pending_only');
    const replaceGuards = presentGuards.includes('phase6_publication_journal_no_conflicting_insert');
    const authorityFence = presentGuards.includes('source_original_claim_fence');
    const auditGuard = presentGuards.includes('audit_no_replace');
    const journalIntegrityStatus = insertGuard && replaceGuards && authorityFence && auditGuard
      ? 'PROTECTED' : 'DEGRADED';

    // Release gates. The independent-review gate is a fixed fact of record
    // (Phase 7 decision) and must not be closable through configuration.
    const egressVerified = env.SOURCE_POLL_DEPLOYMENT_VERIFIED === 'true';
    const collectionEnabled = egressVerified && env.SOURCE_POLL_SCHEDULER_ENABLED === 'true';
    const privateTelegramConfigured = Boolean(
      typeof env.TELEGRAM_EXAM_ALERT_BOT_TOKEN === 'string' && env.TELEGRAM_EXAM_ALERT_BOT_TOKEN.trim() &&
      typeof env.TELEGRAM_EXAM_CHAT_ID === 'string' && env.TELEGRAM_EXAM_CHAT_ID.trim());
    const publicSenderEnabled = env.PUBLICATION_SENDER_ENABLED === 'true' &&
      env.PUBLICATION_SENDER_DEPLOYMENT_VERIFIED === 'true';
    const deadManVerified = env.SAFETY_ALERTS_ENABLED === 'true' &&
      env.SAFETY_ALERTS_DEPLOYMENT_VERIFIED === 'true';

    const gates = [
      { gate: 'journal_integrity_0016_0019', status: journalIntegrityStatus === 'PROTECTED' ? 'PASS' : 'BLOCKED', detail: journalIntegrityStatus },
      { gate: 'controlled_source_egress', status: egressVerified ? 'PASS' : 'BLOCKED', detail: egressVerified ? 'deployment verified flag set' : 'DNS-pinned controlled egress not independently verified; hard hold active' },
      { gate: 'source_rights_and_collection', status: collectionEnabled ? 'UNVERIFIED' : 'BLOCKED', detail: collectionEnabled ? 'scheduler enabled; rights authenticity still requires independent evidence' : 'live collection disabled pending verified egress and source rights' },
      { gate: 'independent_security_review', status: 'BLOCKED', detail: 'Phase 7 decision: INDEPENDENT JOURNAL REVIEW FAILED OR INCOMPLETE; Phase 8 awaits a separate reviewer (fixed fact, not configurable)' },
      { gate: 'telegram_private_e2e', status: privateTelegramConfigured ? 'CONFIGURED_UNTESTED' : 'BLOCKED', detail: privateTelegramConfigured ? 'staging bot and chat configured; E2E not yet witnessed' : 'no verified private staging bot and chat configured' },
      { gate: 'public_telegram_publishing', status: publicSenderEnabled ? 'ENABLED' : 'DISABLED', detail: publicSenderEnabled ? 'explicitly enabled with verified deployment' : 'default-off; requires independent approval and release gates' },
      { gate: 'ambiguous_delivery_controls', status: 'BLOCKED', detail: 'Phase 5 H-2 direct Telegram retry behavior remains open' },
      { gate: 'monitoring_dead_man', status: deadManVerified ? 'CONFIGURED_UNTESTED' : 'BLOCKED', detail: deadManVerified ? 'safety alerts configured; independent acknowledgement not witnessed' : 'safety alert webhook/dead-man not configured and verified' },
      { gate: 'github_ci', status: 'PENDING_PUSH', detail: 'integration branch validated locally; CI runs after push' },
    ];
    const blocking = gates.filter(g => g.status === 'BLOCKED');

    let scheduler: { lifecycle: string; lastExecution: unknown; lastError: string | null } = {
      lifecycle: 'UNKNOWN', lastExecution: null, lastError: null,
    };
    try {
      const orch = await getOrchestratorState(db, timeIso);
      const last = await listQuery<{ agent_id: string; status: string; started_at: string; completed_at: string | null; error_summary: string | null }>(
        db, 'SELECT agent_id, status, started_at, completed_at, error_summary FROM agent_executions ORDER BY started_at DESC LIMIT 1');
      scheduler = {
        lifecycle: orch.lifecycle_state ?? 'STOPPED',
        lastExecution: last[0] ?? null,
        lastError: last[0]?.error_summary ?? null,
      };
    } catch { scheduler = { lifecycle: 'UNKNOWN', lastExecution: null, lastError: 'scheduler state unavailable' }; }

    return Response.json({
      environment: (typeof env.EXAM_HUB_ENV === 'string' && env.EXAM_HUB_ENV.trim()) || 'development',
      migration: { applied: migrationTablePresent, version: migrationVersion, expected: '0019_publication_journal_insert_state_guard.sql' },
      journalIntegrity: {
        status: journalIntegrityStatus,
        guardsPresent: presentGuards.length,
        guardsExpected: expectedGuards.length,
        insertGuard, replaceGuards, authorityFence, auditGuard,
      },
      collection: {
        enabled: collectionEnabled,
        status: collectionEnabled ? 'ENABLED' : 'BLOCKED',
        reason: collectionEnabled ? 'flags enabled' : 'controlled egress and source rights not independently verified — hard hold',
      },
      scheduler,
      telegram: {
        publicPublishing: publicSenderEnabled ? 'ENABLED' : 'DISABLED',
        privateStaging: privateTelegramConfigured ? 'CONFIGURED_UNTESTED' : 'NOT_CONFIGURED',
        destination: (typeof env.TELEGRAM_EXAM_CHAT_ID === 'string' && env.TELEGRAM_EXAM_CHAT_ID.trim()) ? 'configured_private_or_channel' : DEFAULT_EXAM_ALERT_CHANNEL,
        note: 'Bot tokens are never returned by this endpoint.',
      },
      gates,
      releaseReadiness: blocking.length === 0 ? 'READY_FOR_OWNER_DECISION' : 'BLOCKED',
      blockingGates: blocking.map(g => g.gate),
      unresolvedFindings: [
        { id: 'F-3', severity: 'LOW', status: 'RESOLVED_LOCALLY', summary: 'Duplicate insert-guard aborts now map to HTTP 409 INSERT_GUARD_CONFLICT; unknown storage failures stay 503 fail-closed' },
        { id: 'F-4', severity: 'INFO', status: 'OPEN', summary: 'NULL exam_update_id does not deduplicate the legacy attempt composite key (no reset vector)' },
        { id: 'F-5', severity: 'INFO', status: 'OPEN', summary: 'Unknown external writers of legacy delivery tables remain unverified' },
        { id: 'F-6', severity: 'LOW', status: 'OPEN', summary: 'Rereview time-window uniqueness is not database-enforced under concurrency' },
        { id: 'PHASE7-F-1', severity: 'CRITICAL', status: 'OPEN', summary: 'Independent review not established; separate reviewer required for Phase 6/8' },
        { id: 'PHASE8-REVIEW', severity: 'HIGH', status: 'OPEN', summary: 'F-2 remediated locally; independent verification of migration 0019 outstanding' },
      ],
    });
  }

  // 6. 14-Agent Registry, Master Orchestrator Controls & Synthetic Test Cycle
  if (request.method === 'GET' && path === '/api/admin/agents') {
    await ensureAll14AgentsRegistered(db, timeIso);
    const [orchState, agents, executions, monitoring] = await Promise.all([
      getOrchestratorState(db, timeIso),
      listRegisteredAgents(db),
      listQuery(db, 'SELECT id, cycle_id, agent_id, task_name, status, attempt, duration_ms, result_summary, error_summary, started_at, completed_at FROM agent_executions ORDER BY started_at DESC LIMIT 60'),
      listQuery(db, 'SELECT id, notification_type, severity, chat_id, status, telegram_message_id, error_summary, created_at FROM monitoring_notifications ORDER BY created_at DESC LIMIT 40'),
    ]);
    return Response.json({ orchestratorState: orchState, agents, executions, monitoringNotifications: monitoring });
  }

  const orchAction = path.match(/^\/api\/admin\/orchestrator\/(start|pause|resume)$/);
  if (request.method === 'POST' && orchAction) {
    const modeMap = { start: 'RUNNING', pause: 'PAUSED', resume: 'RUNNING' } as const;
    const next = modeMap[orchAction[1] as keyof typeof modeMap];
    const monitorChatId = typeof env.TELEGRAM_MONITOR_CHAT_ID === 'string' ? env.TELEGRAM_MONITOR_CHAT_ID : null;
    const botToken = typeof env.TELEGRAM_EXAM_ALERT_BOT_TOKEN === 'string' ? env.TELEGRAM_EXAM_ALERT_BOT_TOKEN.trim() : '';
    let reqOpts: { liveMonitoring?: boolean } = {};
    try {
      const txt = await request.text();
      if (txt.trim()) reqOpts = JSON.parse(txt) as { liveMonitoring?: boolean };
    } catch { /* ignore empty/non-json body */ }
    if (reqOpts.liveMonitoring === true) {
      return Response.json({ error: 'LIVE_MONITORING_NOT_READY' }, { status: 503 });
    }
    const canLiveMonitor = false;
    const updated = await setOrchestratorLifecycle(db, next, now, {
      monitorChatId,
      dryRun: !canLiveMonitor,
      telegramTransport: canLiveMonitor ? createHttpTelegramTransport(botToken) : undefined,
    });
    await writeSanitizedAuditLog(db, {
      actorType: 'admin', actorId, action: `orchestrator_${orchAction[1]}`, resourceType: 'orchestrator', resourceId: 'singleton', result: 'success', now,
    });
    return Response.json({ ok: true, orchestratorState: updated });
  }

  // 7. Live collector ingestion endpoint -> persists discovered notices/news into D1 with deduplication
  if (request.method === 'POST' && path === '/api/admin/ingest') {
    let payload: { items?: unknown[] } = {};
    try { payload = await request.json() as { items?: unknown[] }; } catch { return Response.json({ error: 'INVALID_JSON' }, { status: 400 }); }
    const items = Array.isArray(payload.items) ? payload.items.slice(0, 50) : [];
    if (items.some(item => item !== null && typeof item === 'object' &&
      (item as Record<string, unknown>).autoApprove === true)) {
      return Response.json({ error: 'COLLECTOR_AUTO_APPROVAL_FORBIDDEN' }, { status: 400 });
    }
    const inserted: Array<{ id: string; contentHash: string }> = [];
    let deduplicatedCount = 0;

    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      const sourceId = typeof item.sourceId === 'string' ? item.sourceId.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_') : '';
      const organization = typeof item.organization === 'string' ? item.organization.trim().slice(0, 120) : '';
      const title = typeof item.title === 'string' ? item.title.trim().slice(0, 300) : '';
      const sourceUrl = typeof item.sourceUrl === 'string' ? item.sourceUrl.trim() : '';
      const category = (typeof item.category === 'string' && item.category.trim() ? item.category.trim() : 'recruitment_announcement') as ExamUpdateCategory;
      const rawHash = typeof item.contentHash === 'string' ? item.contentHash.trim() : '';
      if (!sourceId || !organization || !title || !rawHash || !sourceUrl) continue;

      // Trust only a pre-existing, enabled, independently reviewed source profile.
      // A URL cannot establish its own authority by providing its own hostname.
      const profile = await db.prepare(`SELECT organization, official_domain, sections_json, verification_status, enabled, last_verified_at
        FROM source_profiles WHERE id = ?`).bind(sourceId).first<{
          organization: string; official_domain: string | null; sections_json: string;
          verification_status: string; enabled: number; last_verified_at: string | null;
        }>();
      if (!profile || profile.enabled !== 1 || !profile.official_domain || !profile.last_verified_at ||
          !['VERIFIED', 'PARTIAL'].includes(profile.verification_status)) continue;
      if (!isOfficialDomainUrl(sourceUrl, profile.official_domain) || new URL(sourceUrl).protocol !== 'https:') continue;
      let sections: unknown;
      try { sections = JSON.parse(profile.sections_json); } catch { continue; }
      if (!sections || typeof sections !== 'object' || Array.isArray(sections)) continue;
      const hasReviewedSection = Object.values(sections as Record<string, unknown>).some(value => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
        const section = value as Record<string, unknown>;
        return section.status === 'VERIFIED' && typeof section.url === 'string' &&
          typeof section.evidence === 'string' && Boolean(section.evidence.trim()) &&
          isOfficialDomainUrl(section.url, profile.official_domain!);
      });
      if (!hasReviewedSection) continue;

      const docUrl = typeof item.documentUrl === 'string' && item.documentUrl.trim() ? item.documentUrl.trim() : null;
      if (docUrl && (!isOfficialDomainUrl(docUrl, profile.official_domain) || new URL(docUrl).protocol !== 'https:')) continue;

      const pubAt = normalizeIsoTimestamp(item.officialPublishedAt);
      const deadline = normalizeIsoTimestamp(item.deadline);
      const contentHash = /^[a-f0-9]{64}$/i.test(rawHash)
        ? rawHash.toLowerCase()
        : await computeContentHash({
            sourceId,
            title,
            officialSourceUrl: sourceUrl,
            documentUrl: docUrl,
            officialPublishedAt: pubAt,
            rawBody: rawHash,
          });
      const dedupKey = `${sourceId}|${contentHash}`;
      const existing = await db.prepare('SELECT id FROM exam_updates WHERE content_hash = ? OR deduplication_key = ? LIMIT 1')
        .bind(contentHash, dedupKey)
        .first<{ id: string }>();
      if (existing) {
        deduplicatedCount++;
        continue;
      }

      const updateId = crypto.randomUUID();
      const status: ExamUpdateLifecycleState = 'VERIFICATION_PENDING';
      const approvedBy = null;
      const approvedAt = null;

      await db.batch([
        db.prepare(
          `INSERT INTO exam_updates
           (id, source_id, organization, exam_name, category, title, official_source_url, document_url, official_published_at, first_detected_at, last_checked_at, application_deadline, verification_status, confidence_score, content_hash, deduplication_key, source_adapter_id, approved_by, approved_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.85, ?, ?, 'live_collector_v1', ?, ?, ?, ?)`
        ).bind(updateId, sourceId, profile.organization, title.slice(0, 140), category, title, sourceUrl, docUrl, pubAt, timeIso, timeIso, deadline, status, contentHash, dedupKey, approvedBy, approvedAt, timeIso, timeIso),
        db.prepare(
          `INSERT INTO approvals (id, resource_type, resource_id, approval_status, approved_by, created_at, reviewed_at)
           VALUES (?, 'exam_update', ?, ?, ?, ?, ?)`
        ).bind(crypto.randomUUID(), updateId, 'pending', approvedBy, timeIso, approvedAt),
      ]);

      if (typeof item.hindiSummary === 'string' && item.hindiSummary.trim()) {
        await db.prepare(
          `INSERT INTO ai_verification_assessments (id, exam_update_id, provider, hindi_summary, confidence_score, requires_manual_review, created_at)
           VALUES (?, ?, 'deterministic', ?, 0.85, ?, ?)`
        ).bind(crypto.randomUUID(), updateId, item.hindiSummary.trim().slice(0, 1800), 1, timeIso).run();
      }
      inserted.push({ id: updateId, contentHash });
    }

    await writeSanitizedAuditLog(db, {
      actorType: 'admin', actorId, action: 'collector_ingest', resourceType: 'exam_updates', resourceId: `${inserted.length}_inserted`, result: 'success', now,
    });
    return Response.json({ ok: true, totalReceived: items.length, inserted, deduplicatedCount });
  }

  // 8. Publish a verified/approved update to Telegram (@examupdatehub1 or private monitor group)
  const publishMatch = path.match(/^\/api\/admin\/updates\/([A-Za-z0-9_-]+)\/publish$/);
  if (request.method === 'POST' && publishMatch) {
    const [, updateId] = publishMatch;
    let body: { target?: 'public' | 'monitor'; dryRun?: boolean } = {};
    try {
      const raw = await request.text();
      if (raw.trim()) body = JSON.parse(raw) as { target?: 'public' | 'monitor'; dryRun?: boolean };
    } catch { return Response.json({ error: 'INVALID_JSON' }, { status: 400 }); }

    const row = await db.prepare(
      `SELECT id, source_id, organization, exam_name, category, title, official_source_url, document_url, official_published_at,
              first_detected_at, last_checked_at, application_deadline, verification_status, confidence_score, content_hash,
              deduplication_key, source_adapter_id, approved_by, approved_at, conflict_flags_json
       FROM exam_updates WHERE id = ?`
    ).bind(updateId).first<{
      id: string; source_id: string; organization: string; exam_name: string; category: ExamUpdateCategory; title: string;
      official_source_url: string; document_url: string | null; official_published_at: string | null;
      first_detected_at: string; last_checked_at: string; application_deadline: string | null;
      verification_status: ExamUpdateLifecycleState; confidence_score: number; content_hash: string;
      deduplication_key: string; source_adapter_id: string; approved_by: string | null; approved_at: string | null; conflict_flags_json: string;
    }>();
    if (!row) return Response.json({ error: 'UPDATE_NOT_FOUND' }, { status: 404 });

    const aiRow = await db.prepare('SELECT hindi_summary FROM ai_verification_assessments WHERE exam_update_id = ? LIMIT 1')
      .bind(updateId)
      .first<{ hindi_summary: string | null }>();

    const target = body.target === 'monitor' ? 'monitor' : 'public';
    const dryRun = body.dryRun !== false;
    // A monitor destination may resolve to the public channel; block all live
    // delivery until destination isolation and recovery are verified.
    if (!dryRun) {
      return Response.json({ error: 'LIVE_DELIVERY_NOT_READY' }, { status: 503 });
    }
    const chatId = target === 'monitor'
      ? (typeof env.TELEGRAM_MONITOR_CHAT_ID === 'string' ? env.TELEGRAM_MONITOR_CHAT_ID.trim() : '')
      : (typeof env.TELEGRAM_EXAM_CHAT_ID === 'string' && env.TELEGRAM_EXAM_CHAT_ID.trim() ? env.TELEGRAM_EXAM_CHAT_ID.trim() : DEFAULT_EXAM_ALERT_CHANNEL);

    if (!chatId) return Response.json({ error: 'TARGET_CHAT_ID_NOT_CONFIGURED' }, { status: 400 });
    const botToken = typeof env.TELEGRAM_EXAM_ALERT_BOT_TOKEN === 'string' ? env.TELEGRAM_EXAM_ALERT_BOT_TOKEN.trim() : '';
    if (!dryRun && !botToken) return Response.json({ error: 'TELEGRAM_BOT_TOKEN_NOT_CONFIGURED' }, { status: 503 });

    let conflicts: unknown;
    try { conflicts = JSON.parse(row.conflict_flags_json); } catch { conflicts = null; }
    if (!Array.isArray(conflicts) || conflicts.some(flag => typeof flag !== 'string')) {
      return Response.json({ error: 'INVALID_CONFLICT_METADATA' }, { status: 409 });
    }
    const record: ExamUpdateRecord = {
      id: row.id,
      sourceId: row.source_id,
      organization: row.organization,
      examName: row.exam_name,
      category: row.category,
      title: row.title,
      officialSourceUrl: row.official_source_url,
      officialPublishedAt: row.official_published_at,
      firstDetectedAt: row.first_detected_at,
      lastCheckedAt: row.last_checked_at,
      lastModifiedAt: null,
      applicationDeadline: row.application_deadline,
      documentUrl: row.document_url,
      verificationStatus: row.verification_status,
      confidence: { score: row.confidence_score, basis: 'official_html', evidenceNotes: 'Persisted D1 update' },
      contentHash: row.content_hash,
      deduplicationKey: row.deduplication_key,
      sourceAdapterId: row.source_adapter_id,
      auditMetadata: {
        createdBy: 'admin_ingest',
        approvedBy: row.approved_by,
        approvedAt: row.approved_at,
        conflictFlags: conflicts as string[],
        version: 1,
        supersedesId: null,
        supersededById: null,
      },
    };

    const jobRes = await enqueueSourceIntelligenceJob(db, {
      jobType: dryRun ? 'update.publish_dryrun' : 'update.publish_live',
      payload: { sourceId: row.source_id, targetId: row.id, dryRun },
      idempotencyKey: `pub:${row.id}:${target}:${dryRun ? 'dry' : 'live'}:${timeIso.slice(0, 16).replace(/:/g, '-')}`,
    }, now);

    const outcome = await publishUpdateToTelegram({
      db,
      jobId: jobRes.job.id,
      templateInput: { record, hindiSummary: aiRow?.hindi_summary ?? null },
      chatId,
      dryRun,
      now,
      transport: dryRun ? undefined : createHttpTelegramTransport(botToken),
      knownSecrets: botToken ? [botToken] : [],
    });

    if (outcome.status === 'delivered' && target === 'public') {
      await db.prepare("UPDATE exam_updates SET verification_status = 'PUBLISHED', updated_at = ? WHERE id = ?")
        .bind(timeIso, updateId)
        .run();
    }

    await writeSanitizedAuditLog(db, {
      actorType: 'admin', actorId, action: `update_publish_${target}_${dryRun ? 'dry' : 'live'}`, resourceType: 'exam_update', resourceId: updateId, result: outcome.status, now,
    });
    return Response.json({ ok: outcome.status === 'delivered' || outcome.status === 'dry_run_ok', outcome });
  }

  if (request.method === 'POST' && path === '/api/admin/orchestrator/synthetic-cycle') {
    const sections = {} as Record<SourceSectionKey, SectionMapping>;
    for (const key of ALL_SOURCE_SECTIONS) {
      sections[key] = {
        section: key,
        url: key === 'recruitment' ? 'https://upsssc.gov.in/News.aspx?id=9' : null,
        status: key === 'recruitment' ? 'VERIFIED' : 'UNKNOWN',
        extractionMethod: key === 'recruitment' ? 'html' : 'unselected',
        selectorOrPattern: null, pageTitle: null, evidence: key === 'recruitment' ? 'Synthetic staging fixture' : null,
      };
    }
    const syntheticProfile: SourceProfile = {
      id: 'upsssc', organization: 'UPSSSC (Synthetic Fixture)', category: 'state_commission', jurisdiction: 'uttar_pradesh',
      officialDomain: 'upsssc.gov.in', allowedSubdomains: [], officialHomepage: 'https://upsssc.gov.in/', pageRenderMode: 'dynamic_server',
      sections, pdfLocations: [], navigationMappings: [], extractionMethod: 'html', updateFrequencyMinutes: 60,
      lastVerifiedAt: timeIso, lastSuccessfulVerificationAt: timeIso, verificationStatus: 'PARTIAL',
      knownRestrictions: [], failurePolicy: 'disable_and_reverify', degradedReason: null, testCaseIds: ['synthetic-cycle'], enabled: false,
    };
    const cycleRes = await runMasterOrchestrationCycle({
      db,
      queue: env.JOBS_QUEUE ?? { async send() {} },
      envBindings: env,
      profile: syntheticProfile,
      section: 'recruitment',
      html: `<div class="synthetic-board"><a href="https://upsssc.gov.in/files/synthetic-notice.pdf">Synthetic Test Notice dated ${timeIso.slice(0, 10)}</a></div>`,
      expectedMarker: 'class="synthetic-board"',
      monitorChatId: typeof env.TELEGRAM_MONITOR_CHAT_ID === 'string' ? env.TELEGRAM_MONITOR_CHAT_ID : null,
      dryRun: true,
      humanApprovedBy: actorId,
      now,
    });
    return Response.json(cycleRes);
  }

  const agentRetryMatch = path.match(/^\/api\/admin\/agents\/(agent_[0-9]{2}_[a-z_]+)\/retry$/);
  if (request.method === 'POST' && agentRetryMatch) {
    const res = await retryAgentExecution(db, agentRetryMatch[1] as AgentId, now);
    return Response.json(res);
  }

  if (request.method === 'POST' && path === '/api/admin/scheduler/tick') {
    const tick = await handleScheduledTick({ db, queue: env.JOBS_QUEUE, now });
    await writeSanitizedAuditLog(db, {
      actorType: 'admin', actorId, action: 'scheduler_tick_triggered', resourceType: 'scheduler', resourceId: 'bounded_cycle', result: tick.executed ? 'success' : 'skipped', now,
    });
    return Response.json(tick, { status: tick.executed ? 200 : 503 });
  }

  return new Response('Not found', { status: 404 });
}
