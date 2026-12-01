/** Local-first D1 repository; not yet connected to a Worker, queue or API. */
export type JobStatus = 'pending' | 'scheduled' | 'processing' | 'completed' | 'failed' | 'cancelled' | 'dead_letter';
export interface JobRow {
  id: string; job_type: string; status: JobStatus; priority: number; payload_json: string;
  scheduled_at: string | null; started_at: string | null; completed_at: string | null;
  attempts: number; max_attempts: number; idempotency_key: string;
  error_code: string | null; error_message: string | null; created_at: string; updated_at: string;
}
export interface NewJob {
  id: string; jobType: string; payloadJson: string; idempotencyKey: string;
  now: string; scheduledAt: string | null; priority: number; maxAttempts: number;
}
/** Minimal structural D1 API. SQL statement parameters are always bound separately. */
export interface DbStatement {
  bind(...values: (string | number | null)[]): DbStatement;
  first<T>(): Promise<T | null>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface Database { prepare(sql: string): DbStatement }

export class JobsRepository {
  constructor(private readonly db: Database) {}

  /** Prepare the insert only; accepted jobs must be committed with an outbox event. */
  prepareCreate(job: NewJob): DbStatement {
    return this.db.prepare(`INSERT INTO jobs
      (id, job_type, status, priority, payload_json, scheduled_at, attempts, max_attempts, idempotency_key, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?) ON CONFLICT(idempotency_key) DO NOTHING`)
      .bind(job.id, job.jobType, job.scheduledAt ? 'scheduled' : 'pending', job.priority,
        job.payloadJson, job.scheduledAt, job.maxAttempts, job.idempotencyKey, job.now, job.now);
  }

  async get(id: string): Promise<JobRow | null> {
    return this.db.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first<JobRow>();
  }

  async getByIdempotencyKey(key: string): Promise<JobRow | null> {
    return this.db.prepare('SELECT * FROM jobs WHERE idempotency_key = ?').bind(key).first<JobRow>();
  }

  /** Atomic compare-and-set: rejects stale writers; the DB trigger rejects illegal transitions. */
  async transition(id: string, from: JobStatus, to: JobStatus, now: string): Promise<boolean> {
    const result = await this.db.prepare('UPDATE jobs SET status = ?, updated_at = ? WHERE id = ? AND status = ?')
      .bind(to, now, id, from).run();
    return result.meta.changes > 0;
  }
}
