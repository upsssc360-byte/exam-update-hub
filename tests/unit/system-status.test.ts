import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { handleAdminRequest, resetAdminRateLimitForTests } from '../../apps/cloudflare/src/admin/api';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';

let mf: Miniflare;
let db: AtomicDatabase;
const clock = new Date('2026-12-01T00:00:00.000Z');
const token = 'system-status-fixture-token';

function statements(source: string): string[] {
  const list: string[] = [];
  let current = '';
  let trigger = false;
  for (const line of source.split('\n')) {
    if (line.trim().startsWith('--')) continue;
    current += line + '\n';
    if (/^\s*CREATE TRIGGER\b/i.test(current)) trigger = true;
    if ((!trigger && /;\s*$/.test(line)) || (trigger && /END;\s*$/.test(line))) {
      if (current.trim()) list.push(current.trim());
      current = '';
      trigger = false;
    }
  }
  if (current.trim()) throw new Error('incomplete migration');
  return list;
}

const MIGRATIONS = [
  '0001_initial_schema.sql', '0002_job_indexes.sql', '0003_approval_system.sql',
  '0004_transactional_outbox.sql', '0005_source_intelligence.sql', '0006_orchestration_and_telegram.sql',
  '0008_publication_journal.sql', '0009_publication_observations.sql', '0011_publication_cancellations.sql',
  '0012_publication_resolutions.sql', '0014_publication_rereviews.sql', '0015_publication_successors.sql',
  '0016_source_lifecycle_and_audit.sql', '0017_source_authority_fences.sql',
  '0018_publication_integrity.sql', '0019_publication_journal_insert_state_guard.sql',
];

describe('GET /api/admin/system-status (local D1)', () => {
  beforeEach(async () => {
    resetAdminRateLimitForTests();
    mf = new Miniflare(convertV4MiniflareOptions({
      modules: true,
      script: 'export default {fetch(){return new Response("local")}}',
      d1Databases: ['DB'],
    }));
    db = await mf.getD1Database('DB') as unknown as AtomicDatabase;
    for (const file of MIGRATIONS) {
      for (const statement of statements(readFileSync(`apps/cloudflare/migrations/${file}`, 'utf8'))) {
        await db.prepare(statement).run();
      }
    }
    // Mirror wrangler's migration ledger so the endpoint can report a version.
    await db.prepare('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
    for (const file of MIGRATIONS) {
      await db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').bind(file).run();
    }
  });
  afterEach(async () => { if (mf) await mf.dispose(); });

  function get(path: string, bearer?: string) {
    return handleAdminRequest(
      new Request(`https://staging.test${path}`, bearer ? { headers: { Authorization: `Bearer ${bearer}` } } : {}),
      { DB: db, ADMIN_API_TOKEN: token },
      clock,
    );
  }

  it('rejects unauthenticated access', async () => {
    expect((await get('/api/admin/system-status')).status).toBe(401);
  });

  it('returns migration, journal guards, gates, findings and scheduler status without leaking secrets', async () => {
    const res = await get('/api/admin/system-status', token);
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, any>;

    // Migration state reflects the applied 0019 guard migration.
    expect(body.migration.applied).toBe(true);
    expect(body.migration.version).toBe('0019_publication_journal_insert_state_guard.sql');

    // All expected journal/audit/authority guards are present locally.
    expect(body.journalIntegrity.status).toBe('PROTECTED');
    expect(body.journalIntegrity.guardsPresent).toBe(body.journalIntegrity.guardsExpected);
    expect(body.journalIntegrity.insertGuard).toBe(true);
    expect(body.journalIntegrity.replaceGuards).toBe(true);
    expect(body.journalIntegrity.authorityFence).toBe(true);
    expect(body.journalIntegrity.auditGuard).toBe(true);

    // Blocked subsystems must be visible as blocked, never green.
    expect(body.releaseReadiness).toBe('BLOCKED');
    expect(body.collection.status).toBe('BLOCKED');
    expect(body.telegram.publicPublishing).toBe('DISABLED');
    const byGate = Object.fromEntries((body.gates as Array<{ gate: string; status: string }>).map(g => [g.gate, g.status]));
    expect(byGate.controlled_source_egress).toBe('BLOCKED');
    expect(byGate.source_rights_and_collection).toBe('BLOCKED');
    expect(byGate.independent_security_review).toBe('BLOCKED');
    expect(byGate.telegram_private_e2e).toBe('BLOCKED');
    expect(byGate.monitoring_dead_man).toBe('BLOCKED');
    expect(body.blockingGates).toContain('independent_security_review');

    // Open findings stay visible (F-3..F-6 and outstanding review gates).
    const ids = (body.unresolvedFindings as Array<{ id: string }>).map(f => f.id);
    for (const id of ['F-3', 'F-4', 'F-5', 'F-6', 'PHASE7-F-1', 'PHASE8-REVIEW']) expect(ids).toContain(id);

    // The independent-review gate must not be closable via configuration.
    const reviewGate = (body.gates as Array<{ gate: string; detail: string }>).find(g => g.gate === 'independent_security_review');
    expect(reviewGate?.detail).toContain('not configurable');

    // Scheduler block exists with a lifecycle value.
    expect(typeof body.scheduler.lifecycle).toBe('string');

    // Never leak the admin token or any token-shaped value.
    expect(JSON.stringify(body)).not.toContain(token);
    expect(JSON.stringify(body)).not.toMatch(/"[A-Za-z0-9_-]{43,}"/);
  });

  it('keeps the independent review gate blocked even when runtime flags claim verification', async () => {
    const res = await handleAdminRequest(
      new Request('https://staging.test/api/admin/system-status', { headers: { Authorization: `Bearer ${token}` } }),
      {
        DB: db, ADMIN_API_TOKEN: token,
        SOURCE_POLL_DEPLOYMENT_VERIFIED: 'true', SOURCE_POLL_SCHEDULER_ENABLED: 'true',
        PUBLICATION_SENDER_ENABLED: 'true', PUBLICATION_SENDER_DEPLOYMENT_VERIFIED: 'true',
        SAFETY_ALERTS_ENABLED: 'true', SAFETY_ALERTS_DEPLOYMENT_VERIFIED: 'true',
        TELEGRAM_EXAM_ALERT_BOT_TOKEN: 'x'.repeat(40), TELEGRAM_EXAM_CHAT_ID: '12345',
      },
      clock,
    );
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, any>;
    const byGate = Object.fromEntries((body.gates as Array<{ gate: string; status: string }>).map(g => [g.gate, g.status]));
    expect(byGate.independent_security_review).toBe('BLOCKED');
    expect(byGate.controlled_source_egress).toBe('PASS');
    expect(body.releaseReadiness).toBe('BLOCKED');
    expect(body.blockingGates).toContain('independent_security_review');
    // Configured values are reported as present but never echoed.
    expect(JSON.stringify(body)).not.toContain('x'.repeat(40));
  });
});
