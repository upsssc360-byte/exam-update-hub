import type { Database, DbStatement } from '../repositories/jobs';

type IssueCode = 'PENDING_OVERDUE' | 'EXPIRED_LEASE' | 'MISSING_OUTBOX' | 'MISSING_JOB' |
  'STUCK_PROCESSING' | 'EXHAUSTED_OUTBOX' | 'DISPATCHED_PENDING_JOB';
export interface ReconciliationIssue { code: IssueCode; resourceId: string; action: 'manual' | 'recover_lease' }
interface ListStatement extends DbStatement { all<T>(): Promise<{results:T[]}> }
interface Row { id: string }
/** Bounded read-only detection plus sanitized audit; no scheduler or automatic repair is installed. */
export async function inspectReconciliation(db: Database, now: Date): Promise<ReconciliationIssue[]> {
  const time = now.toISOString(); const cutoff = new Date(now.getTime() - 300_000).toISOString();
  const specs: Array<{code: IssueCode; query: string; time: string; action: ReconciliationIssue['action']}> = [
    {code:'PENDING_OVERDUE', query:"SELECT id FROM outbox_events WHERE status='pending' AND available_at<=? ORDER BY available_at LIMIT 10",time:cutoff,action:'manual'},
    {code:'EXPIRED_LEASE', query:"SELECT id FROM outbox_events WHERE status='leased' AND lease_expires_at<=? ORDER BY lease_expires_at LIMIT 10",time,action:'recover_lease'},
    {code:'MISSING_OUTBOX', query:"SELECT j.id FROM jobs j LEFT JOIN outbox_events e ON e.job_id=j.id AND e.event_type='job.ready' WHERE e.id IS NULL AND j.created_at<=? ORDER BY j.created_at LIMIT 10",time:cutoff,action:'manual'},
    {code:'MISSING_JOB', query:"SELECT e.id FROM outbox_events e LEFT JOIN jobs j ON j.id=e.job_id WHERE j.id IS NULL AND e.created_at<=? ORDER BY e.created_at LIMIT 10",time:cutoff,action:'manual'},
    {code:'STUCK_PROCESSING', query:"SELECT id FROM jobs WHERE status='processing' AND (started_at IS NULL OR started_at<=?) ORDER BY started_at LIMIT 10",time:cutoff,action:'manual'},
    {code:'EXHAUSTED_OUTBOX', query:"SELECT id FROM outbox_events WHERE (status='dead_letter' OR (status='pending' AND attempts>=max_attempts)) AND updated_at<=? ORDER BY updated_at LIMIT 10",time,action:'manual'},
    {code:'DISPATCHED_PENDING_JOB', query:"SELECT e.id FROM outbox_events e JOIN jobs j ON j.id=e.job_id WHERE e.status='dispatched' AND e.dispatched_at<=? AND j.status IN ('pending','scheduled') ORDER BY e.dispatched_at LIMIT 10",time:cutoff,action:'manual'},
  ];
  const issues: ReconciliationIssue[] = [];
  for (const spec of specs) {
    const stmt = db.prepare(spec.query).bind(spec.time) as ListStatement;
    const rows = (await stmt.all<Row>()).results;
    for (const row of rows) {
      await db.prepare(`INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
        VALUES(?,'system','reconciliation','reconciliation_detected',?,?,?,'{}',?)`)
        .bind(crypto.randomUUID(),spec.code,row.id,spec.action,time).run();
      issues.push({code:spec.code,resourceId:row.id,action:spec.action});
    }
  }
  return issues;
}
