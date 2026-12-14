/**
 * Phase 2B Outbox Integration Contracts.
 * Reuses the Phase 2A jobs + outbox_events + audit_logs pipeline without creating
 * a second job system. Live publishing remains disabled in Phase 2B.
 */

import { JobsRepository, type DbStatement, type JobRow } from '../repositories/jobs';
import type { AtomicDatabase } from './create';
import { JobValidationError } from '../validation/job';
import { redactSensitiveText } from '../config/environment';

export type SourceIntelligenceJobType =
  | 'source.discover'
  | 'source.poll'
  | 'document.parse'
  | 'update.verify'
  | 'update.deduplicate'
  | 'update.approve'
  | 'update.publish_dryrun'
  | 'update.publish_live';

const ALLOWED_JOB_TYPES: ReadonlySet<SourceIntelligenceJobType> = new Set([
  'source.discover',
  'source.poll',
  'document.parse',
  'update.verify',
  'update.deduplicate',
  'update.approve',
  'update.publish_dryrun',
  'update.publish_live',
]);

export interface SourceJobRequest {
  readonly jobType: SourceIntelligenceJobType;
  readonly payload: Readonly<{
    sourceId: string;
    targetId?: string;
    dryRun?: boolean;
  }>;
  readonly idempotencyKey: string;
  readonly scheduledAt?: string | null;
  readonly priority?: number;
  readonly maxAttempts?: number;
}

export interface ValidatedSourceJobRequest {
  readonly jobType: SourceIntelligenceJobType;
  readonly payload: { sourceId: string; targetId?: string; dryRun: boolean };
  readonly idempotencyKey: string;
  readonly scheduledAt: string | null;
  readonly priority: number;
  readonly maxAttempts: number;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

export function validateSourceJobRequest(input: unknown): ValidatedSourceJobRequest {
  if (!isPlainObject(input)) throw new JobValidationError();
  const allowedTop = new Set(['jobType', 'payload', 'idempotencyKey', 'scheduledAt', 'priority', 'maxAttempts']);
  if (Object.keys(input).some(k => !allowedTop.has(k))) throw new JobValidationError();
  if (typeof input.jobType !== 'string' || !ALLOWED_JOB_TYPES.has(input.jobType as SourceIntelligenceJobType)) {
    throw new JobValidationError();
  }
  if (!isPlainObject(input.payload) || typeof input.payload.sourceId !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(input.payload.sourceId)) {
    throw new JobValidationError();
  }
  if (input.payload.targetId !== undefined && (typeof input.payload.targetId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(input.payload.targetId))) {
    throw new JobValidationError();
  }
  // Live publishing requires explicit update.publish_live jobType; dryrun types forbid dryRun=false.
  if (input.jobType !== 'update.publish_live' && input.payload.dryRun === false) {
    throw new JobValidationError();
  }
  if (typeof input.idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(input.idempotencyKey)) {
    throw new JobValidationError();
  }
  const scheduledAt = input.scheduledAt === undefined ? null : input.scheduledAt;
  if (scheduledAt !== null && (typeof scheduledAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(scheduledAt) ||
      Number.isNaN(Date.parse(scheduledAt)) || new Date(scheduledAt).toISOString() !== scheduledAt)) {
    throw new JobValidationError();
  }
  const priority = input.priority === undefined ? 0 : input.priority;
  const maxAttempts = input.maxAttempts === undefined ? 3 : input.maxAttempts;
  if (typeof priority !== 'number' || !Number.isInteger(priority) || priority < 0 || priority > 9 ||
      typeof maxAttempts !== 'number' || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
    throw new JobValidationError();
  }

  return {
    jobType: input.jobType as SourceIntelligenceJobType,
    payload: {
      sourceId: input.payload.sourceId,
      ...(input.payload.targetId ? { targetId: input.payload.targetId } : {}),
      dryRun: input.jobType === 'update.publish_live' ? false : true,
    },
    idempotencyKey: input.idempotencyKey,
    scheduledAt,
    priority,
    maxAttempts,
  };
}

/**
 * Enqueues a Phase 2B Source Intelligence job atomically into the Phase 2A
 * `jobs` + `outbox_events` tables using D1 `batch()`.
 */
export async function enqueueSourceIntelligenceJob(
  db: AtomicDatabase,
  input: unknown,
  now: Date
): Promise<{ kind: 'created' | 'duplicate'; job: JobRow }> {
  const req = validateSourceJobRequest(input);
  const time = now.toISOString();
  const jobId = crypto.randomUUID();
  const eventId = crypto.randomUUID();
  const correlationId = crypto.randomUUID();
  const payloadJson = JSON.stringify(req.payload);

  const repo = new JobsRepository(db);
  const insertEvent: DbStatement = db.prepare(`INSERT INTO outbox_events
    (id,job_id,event_type,payload_json,correlation_id,status,attempts,max_attempts,available_at,created_at,updated_at)
    SELECT ?,id,'job.ready','{}',?,'pending',0,3,?,?,? FROM jobs WHERE id = ?`)
    .bind(eventId, correlationId, req.scheduledAt ?? time, time, time, jobId);

  const results = await db.batch([
    repo.prepareCreate({
      id: jobId,
      jobType: req.jobType,
      payloadJson,
      idempotencyKey: req.idempotencyKey,
      now: time,
      scheduledAt: req.scheduledAt,
      priority: req.priority,
      maxAttempts: req.maxAttempts,
    }),
    insertEvent,
  ]);

  const stored = await repo.getByIdempotencyKey(req.idempotencyKey);
  if (!stored) throw new Error('JOB_LOOKUP_FAILED');
  if (stored.job_type !== req.jobType || stored.payload_json !== payloadJson ||
      stored.scheduled_at !== req.scheduledAt || stored.priority !== req.priority ||
      stored.max_attempts !== req.maxAttempts) {
    throw new Error('IDEMPOTENCY_CONFLICT');
  }
  if (results[0].meta.changes > 0 && results[1].meta.changes === 0) {
    throw new Error('OUTBOX_INSERT_FAILED');
  }
  return { kind: results[0].meta.changes > 0 ? 'created' : 'duplicate', job: stored };
}

/**
 * Writes a sanitized audit log entry without persisting raw secrets, tokens, or stack traces.
 */
export async function writeSanitizedAuditLog(
  db: AtomicDatabase,
  entry: {
    actorType: string;
    actorId: string;
    action: string;
    resourceType: string;
    resourceId: string;
    result: string;
    metadata?: Record<string, string | number | boolean | null>;
    now: Date;
  },
  knownSecrets: readonly string[] = []
): Promise<void> {
  const sanitizedMeta: Record<string, string | number | boolean | null> = {};
  if (entry.metadata) {
    for (const [k, v] of Object.entries(entry.metadata)) {
      sanitizedMeta[k] = typeof v === 'string' ? redactSensitiveText(v, knownSecrets) : v;
    }
  }
  const metaJson = JSON.stringify(sanitizedMeta).slice(0, 2048);
  await db.prepare(`INSERT INTO audit_logs
    (id, actor_type, actor_id, action, resource_type, resource_id, result, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(
      crypto.randomUUID(),
      entry.actorType.slice(0, 40),
      entry.actorId.slice(0, 128),
      entry.action.slice(0, 100),
      entry.resourceType.slice(0, 40),
      redactSensitiveText(entry.resourceId, knownSecrets).slice(0, 128),
      entry.result.slice(0, 40),
      metaJson,
      entry.now.toISOString()
    )
    .run();
}
