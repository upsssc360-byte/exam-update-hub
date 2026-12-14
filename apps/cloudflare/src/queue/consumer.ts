import type { AtomicDatabase } from '../outbox/create';
import { validateQueueMessage } from './message';

type Decision = 'ack' | 'retry' | 'dead_letter';
interface JobView { id: string; job_type: string; payload_json: string; status: string; attempts: number; max_attempts: number }
export class PermanentJobError extends Error {}
export interface NoopHandler { run(): Promise<void> }
export type HandlerRegistry = { 'foundation.noop': NoopHandler };
const defaultHandlers: HandlerRegistry = { 'foundation.noop': { async run() {} } };
export interface ProcessingLease { jobId: string; token: string }
export type QueueHandlers = Record<string, {run(payloadJson: string, lease: ProcessingLease): Promise<void>}>;

async function auditRejection(db: AtomicDatabase, now: string, code: string): Promise<void> {
  // No raw input or exception is ever persisted.
  await db.prepare(`INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
    VALUES(?, 'system','consumer','queue_message_rejected','queue_message',?,'rejected','{}',?)`)
    .bind(crypto.randomUUID(),code,now).run();
}
/** Recover only one verified event's expired source lease, in one D1 transaction.
 * The unique marker makes every subsequent step conditional on THIS recovery,
 * even if a concurrent invocation changed the job after our initial read.
 */
async function recoverExpiredSourceLease(db: AtomicDatabase, jobId: string, timestamp: string): Promise<void> {
  const marker=`RECOVER_${crypto.randomUUID().replace(/-/g,'')}`;
  await db.batch([
    db.prepare(`UPDATE jobs SET status=CASE WHEN attempts>=max_attempts THEN 'dead_letter' ELSE 'failed' END,
      error_code=?,error_message=NULL,updated_at=? WHERE id=? AND job_type='source.poll' AND status='processing'
      AND EXISTS(SELECT 1 FROM job_processing_leases l WHERE l.job_id=jobs.id AND l.lease_expires_at<=?)`)
      .bind(marker,timestamp,jobId,timestamp),
    db.prepare(`INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
      SELECT ?,'system','source_consumer','source_lease_recovered','job',id,'success','{}',?
      FROM jobs WHERE id=? AND job_type='source.poll' AND error_code=? AND status IN ('failed','dead_letter')`)
      .bind(crypto.randomUUID(),timestamp,jobId,marker),
    db.prepare(`DELETE FROM job_processing_leases WHERE job_id=? AND lease_expires_at<=?
      AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND job_type='source.poll' AND error_code=? AND status IN ('failed','dead_letter'))`)
      .bind(jobId,timestamp,jobId,marker),
    db.prepare(`UPDATE jobs SET status='pending',error_code='PROCESSING_LEASE_EXPIRED',updated_at=?
      WHERE id=? AND job_type='source.poll' AND status='failed' AND error_code=?`)
      .bind(timestamp,jobId,marker),
    db.prepare(`UPDATE jobs SET error_code='PROCESSING_LEASE_EXPIRED',updated_at=?
      WHERE id=? AND job_type='source.poll' AND status='dead_letter' AND error_code=?`)
      .bind(timestamp,jobId,marker),
  ]);
}
/** Caller must call ack/retry only after this promise resolves; never log raw errors. */
export async function consumeQueueJob(db: AtomicDatabase, raw: unknown, now: Date, handlers: QueueHandlers, options: { allowSourceLeaseRecovery?: boolean } = {}): Promise<Decision> {
  const timestamp = now.toISOString();
  const message = validateQueueMessage(raw);
  if (!message) { await auditRejection(db,timestamp,'INVALID_MESSAGE'); return 'ack'; }
  let job = await db.prepare(`SELECT j.* FROM jobs j JOIN outbox_events e ON e.job_id=j.id
    WHERE j.id=? AND e.id=? AND e.event_type=? AND e.correlation_id=? AND e.created_at=?`)
    .bind(message.jobId,message.eventId,message.eventType,message.correlationId,message.createdAt).first<JobView>();
  if (!job) { await auditRejection(db,timestamp,'EVENT_NOT_FOUND'); return 'ack'; }
  if (job.status === 'dead_letter') return 'dead_letter';
  if (['completed','cancelled'].includes(job.status)) return 'ack';
  // A stale source handler may still run. Its D1 writes are token-fenced, but
  // recovery remains explicitly opt-in until Queue, DLQ and staging validation.
  if (job.status === 'processing' && job.job_type === 'source.poll' && options.allowSourceLeaseRecovery === true) {
    await recoverExpiredSourceLease(db,job.id,timestamp);
    const refreshed=await db.prepare('SELECT * FROM jobs WHERE id=?').bind(job.id).first<JobView>();
    if(!refreshed) return 'retry';
    job=refreshed;
    if(job.status==='dead_letter')return 'dead_letter';
    if(['completed','cancelled'].includes(job.status))return 'ack';
  }
  if (job.status !== 'pending' && job.status !== 'scheduled') return 'retry';
  const token = crypto.randomUUID(); const expires = new Date(now.getTime()+60_000).toISOString();
  // Serialize source.poll claims across jobs as well: a later hourly job must
  // not overlap a possibly stuck earlier one. D1 batch serializes this claim.
  const lease = db.prepare(`INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at)
    SELECT id,?,?,? FROM jobs WHERE id=? AND status IN ('pending','scheduled') AND attempts<max_attempts
    AND (scheduled_at IS NULL OR scheduled_at<=?)
    AND (job_type<>'source.poll' OR NOT EXISTS
      (SELECT 1 FROM jobs active WHERE active.job_type='source.poll' AND active.status='processing'))
    ON CONFLICT(job_id) DO NOTHING`)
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
    const handler=handlers[job.job_type];
    if (!handler) throw new PermanentJobError();
    await handler.run(job.payload_json, { jobId: job.id, token });
  } catch (err) { failure = err instanceof PermanentJobError ? 'permanent' : 'retryable'; }
  const terminal = failure === 'permanent' || (failure === 'retryable' && current.attempts >= current.max_attempts);
  const next = !failure ? 'completed' : terminal ? 'dead_letter' : 'failed';
  const finalize = db.prepare(`UPDATE jobs SET status=?,completed_at=?,error_code=?,error_message=NULL,updated_at=?
    WHERE id=? AND status='processing' AND EXISTS(SELECT 1 FROM job_processing_leases WHERE job_id=? AND lease_token=?)`)
    .bind(next, !failure ? timestamp : null, failure ? (failure==='permanent'?'HANDLER_PERMANENT':terminal?'HANDLER_RETRIES_EXHAUSTED':'HANDLER_RETRYABLE') : null,
      timestamp, job.id,job.id,token);
  const toPending = db.prepare(`UPDATE jobs SET status='pending',updated_at=? WHERE id=? AND status='failed'
    AND EXISTS(SELECT 1 FROM job_processing_leases WHERE job_id=? AND lease_token=?)`)
    .bind(timestamp,job.id,job.id,token);
  const release = db.prepare('DELETE FROM job_processing_leases WHERE job_id=? AND lease_token=?').bind(job.id,token);
  const result = await db.batch(failure && !terminal ? [finalize,toPending,release] : [finalize,release]);
  if (result[0].meta.changes === 0) return 'retry';
  return failure ? (terminal ? 'dead_letter' : 'retry') : 'ack';
}

/** Compatibility wrapper for the local noop tests. */
export async function consumeNoop(db: AtomicDatabase, raw: unknown, now: Date, handlers: HandlerRegistry = defaultHandlers): Promise<Decision> {
  const result=await consumeQueueJob(db,raw,now,handlers);
  return result==='dead_letter'?'ack':result;
}
