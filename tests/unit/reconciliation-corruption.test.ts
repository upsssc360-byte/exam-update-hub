import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inspectReconciliation } from '../../apps/cloudflare/src/outbox/reconcile';
import type { Database, DbStatement } from '../../apps/cloudflare/src/repositories/jobs';

describe('corruption detection with local SQLite and simulated D1 transport', () => {
  it('reports a dangling event if foreign-key integrity has been corrupted', async () => {
    const raw = new DatabaseSync(':memory:');
    for (const f of ['0001_initial_schema.sql','0002_job_indexes.sql','0003_approval_system.sql','0004_transactional_outbox.sql'])
      raw.exec(readFileSync(`apps/cloudflare/migrations/${f}`,'utf8'));
    // Deliberately create corruption; Cloudflare D1 normally enforces foreign keys.
    raw.exec('PRAGMA foreign_keys=OFF');
    const t='2026-12-01T00:00:00.000Z'; const event='96b07e54-5ae1-4ddb-b7fa-c8b8b6c0e48e';
    raw.prepare(`INSERT INTO outbox_events(id,job_id,event_type,correlation_id,status,max_attempts,available_at,created_at,updated_at)
      VALUES(?,?,'job.ready',?,'pending',3,?,?,?)`).run(event,'missing','98a65069-1dca-4ae5-8f9d-f4f67a9d4efa',t,t,t);
    const db: Database = {prepare(query:string):DbStatement {
      const statement=raw.prepare(query);let values:(string|number|null)[]=[];
      return {bind(...args){values=args;return this;}, async first<T>(){return (statement.get(...values) as T|undefined)??null;},
        async run(){return {meta:{changes:Number(statement.run(...values).changes)}};},
        async all<T>(){return {results:statement.all(...values) as T[]};}} as DbStatement;
    }};
    const issues=await inspectReconciliation(db,new Date('2026-12-01T00:06:00.000Z'));
    expect(issues).toContainEqual({code:'MISSING_JOB',resourceId:event,action:'manual'});
    expect(raw.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='reconciliation_detected'").get()).toMatchObject({n:2});
    raw.close();
  });
});
