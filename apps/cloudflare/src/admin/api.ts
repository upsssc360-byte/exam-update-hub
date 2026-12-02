/**
 * Agent 9 — Secure Administrative Control API.
 * Enforces bearer token authentication, constant-time token compare, origin/CSRF check,
 * bounded rate limiting, and sanitized audit logging. Zero secrets ever returned.
 */

import { getOrchestratorState, retryAgentExecution, runMasterOrchestrationCycle, setOrchestratorLifecycle } from '../agents/master_orchestrator';
import { ensureAll14AgentsRegistered, listRegisteredAgents, type AgentId } from '../agents/registry';
import { assessCentralEnvironment } from '../config/environment';
import type { AtomicDatabase } from '../outbox/create';
import { enqueueSourceIntelligenceJob, writeSanitizedAuditLog } from '../outbox/source_jobs';
import type { DbStatement } from '../repositories/jobs';
import { handleScheduledTick } from '../scheduler/orchestrator';
import { ALL_SOURCE_SECTIONS, type SectionMapping, type SourceProfile, type SourceSectionKey } from '../sources/registry';
import { DEFAULT_EXAM_ALERT_CHANNEL } from '../telegram/publisher';

export interface WorkerRuntimeEnv extends Record<string, unknown> {
  DB?: AtomicDatabase;
  JOBS_QUEUE?: { send(msg: unknown): Promise<void> };
  ADMIN_API_TOKEN?: string;
  EXAM_HUB_ENV?: string;
  ALLOWED_ADMIN_ORIGIN?: string;
  TELEGRAM_EXAM_ALERT_BOT_TOKEN?: string;
  TELEGRAM_EXAM_CHAT_ID?: string;
  TELEGRAM_MONITOR_CHAT_ID?: string;
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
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
  const actorId = request.headers.get('X-Admin-Actor')?.trim().slice(0, 64) || 'admin-operator';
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
    const rows = await listQuery(db, 'SELECT id, organization, jurisdiction, official_domain, verification_status, degraded_reason, last_verified_at, enabled FROM source_profiles ORDER BY id LIMIT 100');
    return Response.json({ sources: rows });
  }

  const srcAction = path.match(/^\/api\/admin\/sources\/([a-z0-9_]+)\/(pause|resume|degrade)$/);
  if (request.method === 'POST' && srcAction) {
    const [, sourceId, action] = srcAction;
    if (action === 'pause') {
      await db.prepare('UPDATE source_profiles SET enabled = 0, updated_at = ? WHERE id = ?').bind(timeIso, sourceId).run();
    } else if (action === 'degrade') {
      await db.prepare("UPDATE source_profiles SET enabled = 0, verification_status = 'DEGRADED', degraded_reason = 'MANUAL_ADMIN_DEGRADE', updated_at = ? WHERE id = ?").bind(timeIso, sourceId).run();
    } else {
      const row = await db.prepare('SELECT verification_status FROM source_profiles WHERE id = ?').bind(sourceId).first<{ verification_status: string }>();
      if (!row || (row.verification_status !== 'VERIFIED' && row.verification_status !== 'PARTIAL')) {
        return Response.json({ error: 'SOURCE_REQUIRES_VERIFICATION_BEFORE_RESUME' }, { status: 400 });
      }
      await db.prepare('UPDATE source_profiles SET enabled = 1, degraded_reason = NULL, updated_at = ? WHERE id = ?').bind(timeIso, sourceId).run();
    }
    await writeSanitizedAuditLog(db, {
      actorType: 'admin', actorId, action: `source_${action}`, resourceType: 'source', resourceId: sourceId, result: 'success', now,
    });
    return Response.json({ ok: true, sourceId, action });
  }

  // 3. Updates list & approve / reject / edit-summary
  if (request.method === 'GET' && path === '/api/admin/updates') {
    const rows = await listQuery(db, 'SELECT id, source_id, organization, exam_name, category, title, official_source_url, document_url, official_published_at, first_detected_at, verification_status, confidence_score, approved_by FROM exam_updates ORDER BY first_detected_at DESC LIMIT 100');
    return Response.json({ updates: rows });
  }

  const updAction = path.match(/^\/api\/admin\/updates\/([A-Za-z0-9_-]+)\/(approve|reject|edit-summary)$/);
  if (request.method === 'POST' && updAction) {
    const [, updateId, action] = updAction;
    if (action === 'approve' || action === 'reject') {
      const nextStatus = action === 'approve' ? 'VERIFIED' : 'REJECTED';
      const apprStatus = action === 'approve' ? 'approved' : 'rejected';
      await db.batch([
        db.prepare('UPDATE exam_updates SET verification_status = ?, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?')
          .bind(nextStatus, actorId, timeIso, timeIso, updateId),
        db.prepare(`UPDATE approvals SET approval_status = ?, approved_by = ?, reviewed_at = ? WHERE resource_type = 'exam_update' AND resource_id = ?`)
          .bind(apprStatus, actorId, timeIso, updateId),
      ]);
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
    const [, jobId] = replayMatch;
    const job = await db.prepare('SELECT id, job_type, payload_json FROM jobs WHERE id = ?').bind(jobId).first<{ id: string; job_type: string; payload_json: string }>();
    if (!job) return Response.json({ error: 'JOB_NOT_FOUND' }, { status: 404 });
    const parsed = JSON.parse(job.payload_json) as { sourceId?: string };
    const enq = await enqueueSourceIntelligenceJob(db, {
      jobType: 'source.poll',
      payload: { sourceId: parsed.sourceId ?? 'ssc', targetId: `replay:${job.id}`, dryRun: true },
      idempotencyKey: `replay:${job.id}:${timeIso.slice(0, 16).replace(/:/g, '-')}`,
    }, now);
    await writeSanitizedAuditLog(db, {
      actorType: 'admin', actorId, action: 'job_replayed', resourceType: 'job', resourceId: job.id, result: 'success', now,
    });
    return Response.json({ ok: true, replayedJobId: enq.job.id });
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
    const updated = await setOrchestratorLifecycle(db, next, now, { monitorChatId, dryRun: true });
    await writeSanitizedAuditLog(db, {
      actorType: 'admin', actorId, action: `orchestrator_${orchAction[1]}`, resourceType: 'orchestrator', resourceId: 'singleton', result: 'success', now,
    });
    return Response.json({ ok: true, orchestratorState: updated });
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
    return Response.json(tick);
  }

  return new Response('Not found', { status: 404 });
}
