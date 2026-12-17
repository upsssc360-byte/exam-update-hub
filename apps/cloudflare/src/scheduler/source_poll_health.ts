/** Read-only bounded existence checks for unresolved source.poll delivery failures. */
import type { AtomicDatabase } from '../outbox/create';

export async function inspectSourcePollHealth(db:AtomicDatabase,now:Date):Promise<{jobIssue:boolean;outboxIssue:boolean}> {
  const time=now.toISOString(),cutoff=new Date(now.getTime()-300_000).toISOString();
  // LIMIT/EXISTS expose only booleans. No payload, URL, secret or user data is logged.
  const result=await db.prepare(`SELECT
    EXISTS(SELECT 1 FROM jobs j LEFT JOIN job_processing_leases l ON l.job_id=j.id
      WHERE j.job_type='source.poll' AND (
        j.status IN ('dead_letter','failed') OR
        (j.status='processing' AND (j.started_at IS NULL OR j.started_at<=?)
          AND (l.job_id IS NULL OR l.lease_expires_at<=?))
      ) LIMIT 1) AS job_issue,
    EXISTS(SELECT 1 FROM outbox_events e JOIN jobs j ON j.id=e.job_id
      WHERE j.job_type='source.poll' AND (
        e.status='dead_letter' OR
        (e.status='pending' AND e.available_at<=?) OR
        (e.status='leased' AND e.lease_expires_at<=?) OR
        (e.status='dispatched' AND e.dispatched_at<=? AND j.status IN ('pending','scheduled')
          AND (j.scheduled_at IS NULL OR j.scheduled_at<=?))
      ) LIMIT 1) AS outbox_issue`)
    .bind(cutoff,time,cutoff,time,cutoff,time).first<{job_issue:number;outbox_issue:number}>();
  if(!result) throw new Error('SOURCE_HEALTH_QUERY_FAILED');
  return {jobIssue:result.job_issue===1,outboxIssue:result.outbox_issue===1};
}

/** Fail closed before new scheduling on terminal or stuck source work.
 * Recoverable pending/outbox dispatch leases are excluded so the dispatcher can heal them. */
export async function inspectBlockingSourcePollFailures(db:AtomicDatabase,now:Date):Promise<{jobIssue:boolean;outboxIssue:boolean}> {
  const time=now.toISOString(),cutoff=new Date(now.getTime()-300_000).toISOString();
  const result=await db.prepare(`SELECT
    EXISTS(SELECT 1 FROM jobs j LEFT JOIN job_processing_leases l ON l.job_id=j.id
      WHERE j.job_type='source.poll' AND (j.status IN ('dead_letter','failed') OR
        (j.status='processing' AND (j.started_at IS NULL OR j.started_at<=?)
          AND (l.job_id IS NULL OR l.lease_expires_at<=?))) LIMIT 1) AS job_issue,
    EXISTS(SELECT 1 FROM outbox_events e JOIN jobs j ON j.id=e.job_id
      WHERE j.job_type='source.poll' AND e.status='dead_letter' LIMIT 1) AS outbox_issue`)
    .bind(cutoff,time).first<{job_issue:number;outbox_issue:number}>();
  if(!result)throw new Error('SOURCE_BLOCKER_QUERY_FAILED');
  return {jobIssue:result.job_issue===1,outboxIssue:result.outbox_issue===1};
}
