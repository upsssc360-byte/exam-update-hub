import { vi } from 'vitest';
// Fixture behavior only; production's non-configurable hold is independently tested.
vi.mock('../../apps/cloudflare/src/collection/source_hold',()=>({requireSourceCollectionReady:()=>{}}));
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import type { AiCompletionTransport } from '../../apps/cloudflare/src/ai/verifier';
import worker from '../../apps/cloudflare/src/index';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import { executeOrchestratedPipelineCycle, runBoundedSchedulerCycle } from '../../apps/cloudflare/src/scheduler/orchestrator';
import { ALL_SOURCE_SECTIONS, type SectionMapping, type SourceProfile, type SourceSectionKey } from '../../apps/cloudflare/src/sources/registry';
import type { TelegramApiTransport } from '../../apps/cloudflare/src/telegram/publisher';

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

function makeE2EProfile(): SourceProfile {
  const sections = {} as Record<SourceSectionKey, SectionMapping>;
  for (const key of ALL_SOURCE_SECTIONS) {
    sections[key] = {
      section: key,
      url: key === 'recruitment' ? 'https://upsssc.gov.in/News.aspx?id=9' : null,
      status: key === 'recruitment' ? 'VERIFIED' : 'UNKNOWN',
      extractionMethod: key === 'recruitment' ? 'html' : 'unselected',
      selectorOrPattern: null,
      pageTitle: null,
      evidence: key === 'recruitment' ? 'Fixture verified' : null,
    };
  }
  return {
    id: 'upsssc',
    organization: 'UPSSSC',
    category: 'state_commission',
    jurisdiction: 'uttar_pradesh',
    officialDomain: 'upsssc.gov.in',
    allowedSubdomains: [],
    officialHomepage: 'https://upsssc.gov.in/',
    pageRenderMode: 'dynamic_server',
    sections,
    pdfLocations: ['https://upsssc.gov.in/files/'],
    navigationMappings: [],
    extractionMethod: 'html',
    updateFrequencyMinutes: 60,
    lastVerifiedAt: '2026-12-02T05:00:00.000Z',
    lastSuccessfulVerificationAt: '2026-12-02T05:00:00.000Z',
    verificationStatus: 'PARTIAL',
    knownRestrictions: [],
    failurePolicy: 'disable_and_reverify',
    degradedReason: null,
    testCaseIds: [],
    enabled: true,
  };
}

describe('Milestone 8: End-to-End Orchestration Pipeline (Fixtures + Mock Telegram)', () => {
  beforeEach(async () => {
    mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch(){ return new Response("ok") } }', d1Databases: ['DB'] }));
    db = await mf.getD1Database('DB') as unknown as AtomicDatabase;
    for (const file of ['0001_initial_schema.sql', '0002_job_indexes.sql', '0003_approval_system.sql', '0004_transactional_outbox.sql', '0005_source_intelligence.sql', '0006_orchestration_and_telegram.sql']) {
      for (const stmt of splitSql(readFileSync(`apps/cloudflare/migrations/${file}`, 'utf8'))) {
        await db.prepare(stmt).run();
      }
    }
  }, 25000);

  afterEach(async () => { if (mf) await mf.dispose(); });

  it('runs discovery -> PDF extraction -> classification -> AI verification -> dedup -> approval -> dry-run & mocked Telegram delivery -> audit', async () => {
    const now = new Date('2026-12-02T06:00:00.000Z');
    const profile = makeE2EProfile();
    const disabledProfile: SourceProfile = { ...profile, id: 'ssc', enabled: false };

    const sched = await runBoundedSchedulerCycle({ db, profiles: [profile, disabledProfile], now, maxJobsPerTick: 5 });
    expect(sched.jobsEnqueued).toBe(1);
    expect(sched.skippedDisabledOrDegraded).toBe(1);

    const html = `
      <div class="notice-board">
        <a href="https://upsssc.gov.in/files/Advt_02_2026.pdf">Recruitment Advt No. 02/2026 Junior Assistant dated 2026-12-01</a>
        <a href="https://upsssc.gov.in/files/Advt_02_2026.pdf">Recruitment Advt No. 02/2026 Junior Assistant dated 2026-12-01</a>
      </div>
    `;
    const pdfBytes = new TextEncoder().encode(
      '%PDF-1.7\n1 0 obj << /Title (Junior Assistant 2026) /CreationDate (D:20261201080000) >> endobj\nBT (Advt. No.: 02/2026 Start Date: 2026-12-05 Last Date: 2026-12-28 Total Vacancies: 1200 Essential Qualification: Intermediate + CCC) Tj ET\n%%EOF'
    );
    const aiTransport: AiCompletionTransport = {
      async complete() {
        return {
          provider: 'gemini',
          text: JSON.stringify({
            hindiSummary: 'UPSSSC ने Junior Assistant भर्ती (विज्ञापन 02/2026) के लिए 1200 पदों पर सूचना जारी की है।',
            englishSummary: 'UPSSSC released Junior Assistant Advt 02/2026 for 1200 posts.',
            extractedDates: ['2026-12-05', '2026-12-28'],
            missingFields: [],
          }),
        };
      },
    };
    const sentMessages: string[] = [];
    const mockTelegram: TelegramApiTransport = {
      async getMe() { return { ok: true, result: { id: 1, username: 'examhub_bot', isBot: true } }; },
      async getChat() { return { ok: true, result: { id: 2, username: 'examupdatehub1', type: 'channel' } }; },
      async getChatMember() { return { ok: true, result: { status: 'administrator', canPostMessages: true } }; },
      async sendMessage(params) { sentMessages.push(params.text); return { ok: true, messageId: 9001 }; },
    };

    const queueMessages: unknown[] = [];
    const result = await executeOrchestratedPipelineCycle({
      db,
      queue: { async send(m) { queueMessages.push(m); } },
      input: {
        profile,
        section: 'recruitment',
        html,
        expectedMarker: 'class="notice-board"',
        pdfBytesByUrl: { 'https://upsssc.gov.in/files/Advt_02_2026.pdf': pdfBytes },
        aiTransport,
        geminiConfigured: true,
        telegramTransport: mockTelegram,
        telegramChatId: '@examupdatehub1',
        dryRun: false,
        autoApproveActorId: 'owner-reviewer',
      },
      now,
    });

    expect(result.discoveredCount).toBe(2);
    expect(result.deduplicatedCount).toBe(1);
    expect(result.persistedIds).toHaveLength(1);
    expect(result.publishedIds).toHaveLength(1);
    expect(result.deliveryStatuses).toEqual(['delivered']);
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0]).toContain('EXAM UPDATE HUB');
    expect(sentMessages[0]).toContain('1200');
    expect(sentMessages[0]).toContain('@examupdatehub1');
    expect(queueMessages).toHaveLength(1);

    // Verify Admin API can read the persisted update, delivery, and audit records
    const updatesResp = await worker.fetch(new Request('https://example.test/api/admin/updates', {
      headers: { Authorization: 'Bearer admin-test-secret' },
    }), { DB: db, ADMIN_API_TOKEN: 'admin-test-secret' });
    expect(updatesResp.status).toBe(200);
    const updatesJson = await updatesResp.json() as { updates: Array<{ verification_status: string }> };
    expect(updatesJson.updates[0].verification_status).toBe('PUBLISHED');

    // Verify scheduler overlap guard blocks concurrent run while an active 'running' run exists
    await db.prepare(`INSERT INTO scheduler_runs (id, correlation_id, started_at, completed_at, sources_scanned, jobs_enqueued, status) VALUES ('run-active', 'corr-1', ?, NULL, 0, 0, 'running')`)
      .bind(now.toISOString())
      .run();
    const overlap = await runBoundedSchedulerCycle({ db, profiles: [profile], now });
    expect(overlap.skippedDueToOverlap).toBe(true);
    expect(overlap.jobsEnqueued).toBe(0);

    // Verify Worker scheduled() handler executes cleanly
    await worker.scheduled({ cron: '0 * * * *' }, { DB: db, JOBS_QUEUE: { async send() {} } });
  });
});
