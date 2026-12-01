import { JobsRepository, type Database, type DbStatement, type JobRow } from '../repositories/jobs';
import { validateJobRequest } from '../validation/job';

export interface AtomicDatabase extends Database {
  batch(statements: DbStatement[]): Promise<Array<{ meta: { changes: number } }>>;
}
export type CreateResult = { kind: 'created' | 'duplicate'; job: JobRow };
/** Local-only acceptance. D1 batch() commits all statements together, or rolls all back. */
export async function createJobWithOutbox(db: AtomicDatabase, input: unknown, now: Date): Promise<CreateResult> {
  const request = validateJobRequest(input);
  const time = now.toISOString();
  const jobId = crypto.randomUUID(); const eventId = crypto.randomUUID(); const correlationId = crypto.randomUUID();
  const repo = new JobsRepository(db);
  const job = { id: jobId, jobType: request.jobType, payloadJson: JSON.stringify(request.payload),
    idempotencyKey: request.idempotencyKey, now: time, scheduledAt: request.scheduledAt,
    priority: request.priority, maxAttempts: request.maxAttempts };
  const insertEvent = db.prepare(`INSERT INTO outbox_events
    (id,job_id,event_type,payload_json,correlation_id,status,attempts,max_attempts,available_at,created_at,updated_at)
    SELECT ?,id,'job.ready','{}',?,'pending',0,3,?,?,? FROM jobs WHERE id = ?`)
    .bind(eventId, correlationId, request.scheduledAt ?? time, time, time, jobId);
  const results = await db.batch([repo.prepareCreate(job), insertEvent]);
  const stored = await repo.getByIdempotencyKey(request.idempotencyKey);
  if (!stored) throw new Error('JOB_LOOKUP_FAILED');
  if (stored.job_type !== request.jobType || stored.payload_json !== job.payloadJson ||
      stored.scheduled_at !== request.scheduledAt || stored.priority !== request.priority ||
      stored.max_attempts !== request.maxAttempts) throw new Error('IDEMPOTENCY_CONFLICT');
  if (results[0].meta.changes > 0 && results[1].meta.changes === 0) throw new Error('OUTBOX_INSERT_FAILED');
  return {kind: results[0].meta.changes > 0 ? 'created' : 'duplicate', job: stored};
}
