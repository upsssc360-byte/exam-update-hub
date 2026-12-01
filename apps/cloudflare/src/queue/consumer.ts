import type { AtomicDatabase } from '../outbox/create';
import { validateQueueMessage } from './message';

type Decision = 'ack' | 'retry';
interface JobView { id: string; job_type: string; status: string; attempts: number; max_attempts: number }
export class PermanentJobError extends Error {}
export interface NoopHandler { run(): Promise<void> }
export type HandlerRegistry = { 'foundation.noop': NoopHandler };
const defaultHandlers: HandlerRegistry = { 'foundation.noop': { async run() {} } };

async function auditRejection(db: AtomicDatabase, now: string, code: string): Promise<void> {
  // No raw input or exception is ever persisted.
  await db.prepare(`INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
    VALUES(?, 'system','consumer','queue_message_rejected','queue_message',?,'rejected','{}',?)`)
    .bind(crypto.randomUUID(),code,now).run();
}
/** Caller must call ack/retry only after this promise resolves; never log raw errors. */
export async function consumeNoop(db: AtomicDatabase, raw: unknown, now: Date, handlers: HandlerRegistry = defaultHandlers): Promise<Decision> {
  const timestamp = now.toISOString();
  const message = validateQueueMessage(raw);
  if (!message) { await auditRejection(db,timestamp,'INVALID_MESSAGE'); return 'ack'; }
  const job = await db.prepare(`SELECT j.* FROM jobs j JOIN outbox_events e ON e.job_id=j.id
    WHERE j.id=? AND e.id=? AND e.event_type=? AND e.correlation_id=? AND e.created_at=?`)
    .bind(message.jobId,message.eventId,message.eventType,message.correlationId,message.createdAt).first<JobView>();
  if (!job) { await auditRejection(db,timestamp,'EVENT_NOT_FOUND'); return 'ack'; }
  if (['completed','cancelled','dead_letter'].includes(job.status)) return 'ack';
  if (job.status !== 'pending' && job.status !== 'scheduled') return 'retry';
  const token = crypto.randomUUID(); const expires = new Date(now.getTime()+60_000).toISOString();
  const lease = db.prepare(`INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at)
    SELECT id,?,?,? FROM jobs WHERE id=? AND status IN ('pending','scheduled') AND attempts<max_attempts
    AND (scheduled_at IS NULL OR scheduled_at<=?) ON CONFLICT(job_id) DO NOTHING`)
    .bind(token,expires,timestamp,job.id,timestamp);
  const start = db.prepare(`UPDATE jobs SET status='processing', attempts=attempts+1,started_at=?,updated_at=?
    WHERE id=? AND status IN ('pending','scheduled') AND attempts<max_attempts
    AND EXISTS(SELECT 1 FROM job_processing_leases WHERE job_id=? AND lease_token=?)`)
    .bind(timestamp,timestamp,job.id,job.id,token);
  const claimed = await db.batch([lease,start]);
  if (claimed[0].meta.changes === 0 || claimed[1].meta.changes === 0) return 'retry';
  // Re-read after the claim: the earlier lookup may predate another failed attempt.
  const current = await db.prepare(`SELECT j.attempts,j.max_attempts FROM jobs j JOIN job_processing_leases l ON l.job_id=j.id
    WHERE j.id=? AND j.status='processing' AND l.lease_token=?`).bind(job.id,token)
    .first<{attempts:number; max_attempts:number}>();
  if (!current) return 'retry';
  let failure: 'permanent' | 'retryable' | null = null;
  try {
    if (job.job_type !== 'foundation.noop') throw new PermanentJobError();
    await handlers['foundation.noop'].run();
  } catch (err) { failure = err instanceof PermanentJobError ? 'permanent' : 'retryable'; }
  const terminal = failure === 'permanent' || (failure === 'retryable' && current.attempts >= current.max_attempts);
  const next = !failure ? 'completed' : terminal ? 'dead_letter' : 'failed';
  const finalize = db.prepare(`UPDATE jobs SET status=?,completed_at=?,error_code=?,error_message=NULL,updated_at=?
    WHERE id=? AND status='processing' AND EXISTS(SELECT 1 FROM job_processing_leases WHERE job_id=? AND lease_token=?)`)
    .bind(next, !failure ? timestamp : null, failure ? (terminal?'HANDLER_PERMANENT':'HANDLER_RETRYABLE') : null,
      timestamp, job.id,job.id,token);
  const toPending = db.prepare(`UPDATE jobs SET status='pending',updated_at=? WHERE id=? AND status='failed'
    AND EXISTS(SELECT 1 FROM job_processing_leases WHERE job_id=? AND lease_token=?)`)
    .bind(timestamp,job.id,job.id,token);
  const release = db.prepare('DELETE FROM job_processing_leases WHERE job_id=? AND lease_token=?').bind(job.id,token);
  const result = await db.batch(failure && !terminal ? [finalize,toPending,release] : [finalize,release]);
  if (result[0].meta.changes === 0) return 'retry';
  return failure && !terminal ? 'retry' : 'ack';
}
