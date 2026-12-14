import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import { enqueueSourceIntelligenceJob, writeSanitizedAuditLog } from '../../apps/cloudflare/src/outbox/source_jobs';

let mf: Miniflare;
let db: AtomicDatabase;

function splitSql(source: string): string[] {
  const list: string[] = [];
  let cur = '';
  let trigger = false;
  for (const line of source.split('\n')) {
    if (line.trim().startsWith('--')) continue;
    cur += line + '\n';
    if (/^\s*CREATE TRIGGER\b/i.test(cur)) trigger = true;
    if ((!trigger && /;\s*$/.test(line)) || (trigger && /END;\s*$/.test(line))) {
      if (cur.trim()) list.push(cur.trim());
      cur = '';
      trigger = false;
    }
  }
  return list;
}

describe('Phase 2B outbox integration & migration 0005', () => {
  beforeEach(async () => {
    mf = new Miniflare(convertV4MiniflareOptions({
      modules: true,
      script: 'export default { fetch(){ return new Response("ok") } }',
      d1Databases: ['DB'],
    }));
    db = await mf.getD1Database('DB') as unknown as AtomicDatabase;
    for (const file of [
      '0001_initial_schema.sql',
      '0002_job_indexes.sql',
      '0003_approval_system.sql',
      '0004_transactional_outbox.sql',
      '0005_source_intelligence.sql',
    ]) {
      const content = readFileSync(`apps/cloudflare/migrations/${file}`, 'utf8');
      for (const stmt of splitSql(content)) {
        await db.prepare(stmt).run();
      }
    }
  }, 25000);

  afterEach(async () => {
    if (mf) await mf.dispose();
  });

  it('atomically creates Phase 2B source polling job + outbox event and enforces dryRun=true', async () => {
    const now = new Date('2026-12-02T05:00:00.000Z');
    const created = await enqueueSourceIntelligenceJob(db, {
      jobType: 'source.poll',
      payload: { sourceId: 'ssc' },
      idempotencyKey: 'poll-ssc-2026-12-02',
    }, now);
    expect(created.kind).toBe('created');
    expect(created.job.job_type).toBe('source.poll');

    const dup = await enqueueSourceIntelligenceJob(db, {
      jobType: 'source.poll',
      payload: { sourceId: 'ssc' },
      idempotencyKey: 'poll-ssc-2026-12-02',
    }, now);
    expect(dup.kind).toBe('duplicate');

    await expect(enqueueSourceIntelligenceJob(db, {
      jobType: 'update.publish_dryrun',
      payload: { sourceId: 'ssc', dryRun: false },
      idempotencyKey: 'live-blocked',
    }, now)).rejects.toThrow();
  });

  it('redacts secrets before persisting audit log entries', async () => {
    const now = new Date('2026-12-02T05:00:00.000Z');
    const syntheticPat = 'github_' + 'pat_1234567890abcdefghijklmnop';
    const syntheticGem = 'AQ.' + 'Ab8RN6FAKEKEY1234567890abcdef';
    await writeSanitizedAuditLog(db, {
      actorType: 'system',
      actorId: 'env-audit',
      action: 'config_checked',
      resourceType: 'provider',
      resourceId: `gemini:${syntheticGem}`,
      result: 'ok',
      metadata: { note: `Token ${syntheticPat} rejected` },
      now,
    }, ['myCustomSecret999']);

    const row = await db.prepare('SELECT resource_id, metadata_json FROM audit_logs LIMIT 1')
      .first<{ resource_id: string; metadata_json: string }>();
    expect(row?.resource_id).not.toContain('Ab8RN6');
    expect(row?.metadata_json).not.toContain(syntheticPat);
    expect(row?.metadata_json).toContain('[REDACTED]');
  });
});
