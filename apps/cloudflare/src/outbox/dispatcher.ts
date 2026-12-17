import type { Database } from '../repositories/jobs';
import type { QueueMessage } from '../queue/message';

interface EventRow {
  id: string; job_id: string; correlation_id: string; created_at: string;
  attempts: number; max_attempts: number; lease_owner: string;
}
export interface QueueProducer { send(message: QueueMessage): Promise<void> }
export type Clock = () => Date;
const plus = (date: Date, milliseconds: number) => new Date(date.getTime() + milliseconds).toISOString();

/** A single CAS claim per call; caller bounds how often it invokes the dispatcher. */
export async function dispatchOne(db: Database, queue: QueueProducer, clock: Clock,
  afterSend?: () => Promise<void>, onlyJobType: string | null = null): Promise<'empty' | 'sent' | 'retry' | 'dead_letter' | 'lease_lost'> {
  const now = clock(); const token = crypto.randomUUID();
  const event = await db.prepare(`UPDATE outbox_events SET status='leased', lease_owner=?, lease_expires_at=?,
      attempts=attempts+1, updated_at=? WHERE id=(SELECT id FROM outbox_events
      WHERE status='pending' AND available_at<=? AND attempts<max_attempts
      AND (? IS NULL OR job_id IN (SELECT id FROM jobs WHERE job_type=?)) ORDER BY available_at,id LIMIT 1)
      AND status='pending' AND attempts<max_attempts RETURNING *`)
    .bind(token, plus(now, 60_000), now.toISOString(), now.toISOString(), onlyJobType, onlyJobType).first<EventRow>();
  if (!event) return 'empty';
  const message: QueueMessage = {schemaVersion:1,eventId:event.id,eventType:'job.ready',jobId:event.job_id,
    createdAt:event.created_at,correlationId:event.correlation_id};
  try { await queue.send(message); }
  catch {
    const failed = clock(); const exhausted = event.attempts >= event.max_attempts;
    // Bounded deterministic jitter from event ID; no randomness needed for reproducible tests.
    const jitterMs = (parseInt(event.id.slice(0, 4), 16) % 1000);
    const delay = Math.min(300_000, 15_000 * 2 ** (event.attempts - 1)) + jitterMs;
    const result = await db.prepare(`UPDATE outbox_events SET status=?, lease_owner=NULL, lease_expires_at=NULL,
       available_at=?, last_error_code='QUEUE_SEND_FAILED', last_error_message=NULL, updated_at=?
       WHERE id=? AND status='leased' AND lease_owner=? AND lease_expires_at>?`)
      .bind(exhausted?'dead_letter':'pending',plus(failed,delay),failed.toISOString(),event.id,token,failed.toISOString()).run();
    return result.meta.changes > 0 ? (exhausted ? 'dead_letter' : 'retry') : 'lease_lost';
  }
  // Test injection only: simulates process termination after send, before durable confirmation.
  if (afterSend) await afterSend();
  const done = clock();
  const result = await db.prepare(`UPDATE outbox_events SET status='dispatched', lease_owner=NULL, lease_expires_at=NULL,
    dispatched_at=?, updated_at=? WHERE id=? AND status='leased' AND lease_owner=? AND lease_expires_at>?`)
    .bind(done.toISOString(),done.toISOString(),event.id,token,done.toISOString()).run();
  return result.meta.changes > 0 ? 'sent' : 'lease_lost';
}

/** Expired claims are made pending (or dead-lettered) with one durable audited update. */
export async function recoverOneExpired(db: Database, clock: Clock, onlyJobType: string | null = null): Promise<boolean> {
  const time = clock().toISOString();
  const result = await db.prepare(`UPDATE outbox_events SET status=CASE WHEN attempts>=max_attempts THEN 'dead_letter' ELSE 'pending' END,
    lease_owner=NULL,lease_expires_at=NULL,available_at=?,last_error_code='LEASE_EXPIRED',last_error_message=NULL,updated_at=?
    WHERE id=(SELECT id FROM outbox_events WHERE status='leased' AND lease_expires_at<=?
      AND (? IS NULL OR job_id IN (SELECT id FROM jobs WHERE job_type=?)) ORDER BY lease_expires_at,id LIMIT 1)
    AND status='leased' AND lease_expires_at<=?`).bind(time,time,time,onlyJobType,onlyJobType,time).run();
  return result.meta.changes > 0;
}
