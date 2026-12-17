import { vi } from 'vitest';
// Fixture behavior only; production's non-configurable hold is independently tested.
vi.mock('../../apps/cloudflare/src/collection/source_hold',()=>({requireSourceCollectionReady:()=>{}}));
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { resetAdminRateLimitForTests } from '../../apps/cloudflare/src/admin/api';
import worker from '../../apps/cloudflare/src/index';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import { executeOrchestratedPipelineCycle } from '../../apps/cloudflare/src/scheduler/orchestrator';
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

function makeStagingFixtureProfile(): SourceProfile {
  const sections = {} as Record<SourceSectionKey, SectionMapping>;
  for (const key of ALL_SOURCE_SECTIONS) {
    sections[key] = {
      section: key,
      url: key === 'recruitment' ? 'https://www.upsc.gov.in/active-examinations/' : null,
      status: key === 'recruitment' ? 'VERIFIED' : 'UNKNOWN',
      extractionMethod: key === 'recruitment' ? 'html' : 'unselected',
      selectorOrPattern: null,
      pageTitle: null,
      evidence: key === 'recruitment' ? 'Staging fixture' : null,
    };
  }
  return {
    id: 'upsc',
    organization: 'Union Public Service Commission',
    category: 'central_commission',
    jurisdiction: 'central',
    officialDomain: 'upsc.gov.in',
    allowedSubdomains: [],
    officialHomepage: 'https://www.upsc.gov.in/',
    pageRenderMode: 'dynamic_server',
    sections,
    pdfLocations: ['https://www.upsc.gov.in/sites/default/files/'],
    navigationMappings: [],
    extractionMethod: 'html',
    updateFrequencyMinutes: 60,
    lastVerifiedAt: '2026-12-02T05:02:00.000Z',
    lastSuccessfulVerificationAt: '2026-12-02T05:02:00.000Z',
    verificationStatus: 'PARTIAL',
    knownRestrictions: [],
    failurePolicy: 'disable_and_reverify',
    degradedReason: null,
    testCaseIds: [],
    enabled: false,
  };
}

describe('Phase 3 Staging Dry-Run Isolation (no live Telegram sendMessage)', () => {
  beforeEach(async () => {
    resetAdminRateLimitForTests();
    mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch(){ return new Response("ok") } }', d1Databases: ['DB'] }));
    db = await mf.getD1Database('DB') as unknown as AtomicDatabase;
    for (const file of ['0001_initial_schema.sql', '0002_job_indexes.sql', '0003_approval_system.sql', '0004_transactional_outbox.sql', '0005_source_intelligence.sql', '0006_orchestration_and_telegram.sql']) {
      for (const stmt of splitSql(readFileSync(`apps/cloudflare/migrations/${file}`, 'utf8'))) {
        await db.prepare(stmt).run();
      }
    }
  }, 25000);

  afterEach(async () => { if (mf) await mf.dispose(); });

  it('runs complete isolated staging dry-run flow and guarantees sendMessage is never invoked', async () => {
    const now = new Date('2026-12-02T08:00:00.000Z');
    const profile = makeStagingFixtureProfile();
    const html = `
      <div class="active-exams">
        <a href="https://www.upsc.gov.in/sites/default/files/CSE_2026_Notification.pdf">Civil Services Examination 2026 Notification dated 2026-12-02</a>
      </div>
    `;
    const pdfBytes = new TextEncoder().encode(
      '%PDF-1.7\n1 0 obj << /Title (UPSC CSE 2026) /CreationDate (D:20261202070000) >> endobj\nBT (Notification No.: 01/2026-CSP Last Date: 2026-12-22 Total Vacancies: 980) Tj ET\n%%EOF'
    );

    let sendMessageCalls = 0;
    const guardedTransport: TelegramApiTransport = {
      async getMe() { return { ok: true, result: { id: 1, username: 'staging_bot', isBot: true } }; },
      async getChat() { return { ok: true, result: { id: 2, username: 'examupdatehub1', type: 'channel' } }; },
      async getChatMember() { return { ok: true, result: { status: 'administrator', canPostMessages: true } }; },
      async sendMessage() {
        sendMessageCalls++;
        throw new Error('LIVE_SEND_MUST_NEVER_BE_CALLED_IN_DRY_RUN');
      },
    };

    const result = await executeOrchestratedPipelineCycle({
      db,
      queue: { async send() {} },
      input: {
        profile,
        section: 'recruitment',
        html,
        expectedMarker: 'class="active-exams"',
        pdfBytesByUrl: { 'https://www.upsc.gov.in/sites/default/files/CSE_2026_Notification.pdf': pdfBytes },
        geminiConfigured: false,
        groqConfigured: false,
        telegramTransport: guardedTransport,
        telegramChatId: '@examupdatehub1',
        dryRun: true,
        autoApproveActorId: 'staging-reviewer',
      },
      now,
    });

    expect(sendMessageCalls).toBe(0);
    expect(result.discoveredCount).toBe(1);
    expect(result.persistedIds).toHaveLength(1);
    expect(result.publishedIds).toHaveLength(0); // dry-run must not mark record PUBLISHED
    expect(result.deliveryStatuses).toEqual(['dry_run_ok']);

    const stagingEnv = { DB: db, ADMIN_API_TOKEN: 'staging-only-admin-token', EXAM_HUB_ENV: 'staging', TELEGRAM_EXAM_CHAT_ID: '@examupdatehub1' };
    const overviewResp = await worker.fetch(new Request('https://staging.example.test/api/admin/overview', {
      headers: { Authorization: 'Bearer staging-only-admin-token' },
    }), stagingEnv);
    expect(overviewResp.status).toBe(200);
    const overview = await overviewResp.json() as { telegramChannel: string; disabledSources: number };
    expect(overview.telegramChannel).toBe('@examupdatehub1');
    expect(overview.disabledSources).toBe(1);

    const delivResp = await worker.fetch(new Request('https://staging.example.test/api/admin/deliveries', {
      headers: { Authorization: 'Bearer staging-only-admin-token' },
    }), stagingEnv);
    expect(delivResp.status).toBe(200);
    const delivJson = await delivResp.json() as { deliveries: Array<{ delivery_status: string; error_message: string }> };
    expect(delivJson.deliveries).toHaveLength(1);
    expect(delivJson.deliveries[0].delivery_status).toBe('pending');
    expect(delivJson.deliveries[0].error_message).toBe('DRY_RUN_ONLY');

    const auditResp = await worker.fetch(new Request('https://staging.example.test/api/admin/audit', {
      headers: { Authorization: 'Bearer staging-only-admin-token' },
    }), stagingEnv);
    expect(auditResp.status).toBe(200);
    expect(((await auditResp.json()) as { auditLogs: unknown[] }).auditLogs.length).toBeGreaterThan(0);
  });
});
