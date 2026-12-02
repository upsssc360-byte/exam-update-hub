import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { JobsRepository, type Database, type DbStatement } from '../../apps/cloudflare/src/repositories/jobs';

// Real local SQLite SQL/constraints; async D1 transport is a fake, not Cloudflare D1.
function repository() {
  const db = new DatabaseSync(':memory:');
  for (const file of ['0001_initial_schema.sql', '0002_job_indexes.sql', '0003_approval_system.sql']) {
    db.exec(readFileSync(`apps/cloudflare/migrations/${file}`, 'utf8'));
  }
  const adapter: Database = { prepare(sql: string): DbStatement {
    const stmt = db.prepare(sql); let args: (string | number | null)[] = [];
    return {
      bind(...v) { args = v; return this; },
      async first<T>() { return (stmt.get(...args) as T | undefined) ?? null; },
      async run() { return { meta: { changes: Number(stmt.run(...args).changes) } }; },
    };
  }};
  return { repo: new JobsRepository(adapter), db };
}
const job = { id:'j-1', jobType:'test', payloadJson:'{}', idempotencyKey:'same', now:'2026-12-01T00:00:00.000Z', scheduledAt:null, priority:0, maxAttempts:3 };
describe('job repository with real SQLite and simulated D1 transport', () => {
  it('creates and loads a job, refusing duplicate idempotency keys', async () => {
    const { repo, db } = repository();
    expect(await repo.prepareCreate(job).run().then(r => r.meta.changes === 1)).toBe(true);
    expect(await repo.prepareCreate({ ...job, id:'j-2' }).run().then(r => r.meta.changes === 1)).toBe(false);
    expect((await repo.getByIdempotencyKey('same'))?.id).toBe('j-1');
    expect(await repo.get('j-2')).toBeNull(); db.close();
  });
  it('uses a compare-and-set transition and rejects invalid transitions', async () => {
    const { repo, db } = repository(); await repo.prepareCreate(job).run().then(r => r.meta.changes === 1);
    expect(await repo.transition('j-1','pending','processing',job.now)).toBe(true);
    expect(await repo.transition('j-1','pending','cancelled',job.now)).toBe(false);
    await expect(repo.transition('j-1','processing','scheduled',job.now)).rejects.toThrow();
    expect(await repo.transition('j-1','processing','completed',job.now)).toBe(true);
    db.close();
  });
  it('binds lookup values rather than interpreting SQL injection', async () => {
    const { repo, db } = repository(); await repo.prepareCreate(job).run().then(r => r.meta.changes === 1);
    expect(await repo.get("j-1' OR 1=1 --")).toBeNull();
    expect((await repo.get('j-1'))?.id).toBe('j-1'); db.close();
  });
  it('rejects invalid JSON at the database boundary', async () => {
    const { repo, db } = repository();
    await expect(repo.prepareCreate({ ...job, payloadJson:'not-json' }).run()).rejects.toThrow();
    expect(await repo.get('j-1')).toBeNull(); db.close();
  });
});
