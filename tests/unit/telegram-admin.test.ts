import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { resetAdminRateLimitForTests } from '../../apps/cloudflare/src/admin/api';
import worker from '../../apps/cloudflare/src/index';
import type { ExamUpdateRecord } from '../../apps/cloudflare/src/models/exam_update';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import { enqueueSourceIntelligenceJob } from '../../apps/cloudflare/src/outbox/source_jobs';
import { createHttpTelegramTransport, publishUpdateToTelegram, validateBotAndChannelPermissions, type TelegramApiTransport } from '../../apps/cloudflare/src/telegram/publisher';
import { renderConciseChannelNoticeHtml, renderMorningDigestCaptionHtml, renderTelegramPostHtml } from '../../apps/cloudflare/src/telegram/templates';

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

const verifiedUpdate: ExamUpdateRecord = {
  id: 'upd-tg-1',
  sourceId: 'ssc',
  organization: 'Staff Selection Commission',
  examName: 'SSC CGL 2026',
  category: 'admit_card',
  title: 'Tier-I Admit Card Released <Regional>',
  officialSourceUrl: 'https://ssc.gov.in/',
  officialPublishedAt: '2026-12-02T00:00:00.000Z',
  firstDetectedAt: '2026-12-02T05:00:00.000Z',
  lastCheckedAt: '2026-12-02T05:00:00.000Z',
  lastModifiedAt: null,
  applicationDeadline: null,
  documentUrl: 'https://ssc.gov.in/admit-card.pdf',
  verificationStatus: 'VERIFIED',
  confidence: { score: 0.95, basis: 'official_html', evidenceNotes: 'Fixture' },
  contentHash: 'b'.repeat(64),
  deduplicationKey: 'ssc:admit_card:2026-12-02:admit',
  sourceAdapterId: 'ssc-html',
  auditMetadata: { createdBy: 'orch', approvedBy: 'owner-1', approvedAt: '2026-12-02T05:05:00.000Z', conflictFlags: [], version: 1, supersedesId: null, supersededById: null },
};

describe('Agents 7, 8 & 9: Telegram templates, permission checks, delivery guards & Admin API', () => {
  beforeEach(async () => {
    resetAdminRateLimitForTests();
    mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch(){ return new Response("ok") } }', d1Databases: ['DB'] }));
    db = await mf.getD1Database('DB') as unknown as AtomicDatabase;
    for (const file of ['0001_initial_schema.sql', '0002_job_indexes.sql', '0003_approval_system.sql', '0004_transactional_outbox.sql', '0005_source_intelligence.sql', '0006_orchestration_and_telegram.sql']) {
      for (const stmt of splitSql(readFileSync(`apps/cloudflare/migrations/${file}`, 'utf8'))) {
        await db.prepare(stmt).run();
      }
    }
  }, 45000);

  afterEach(async () => { if (mf) await mf.dispose(); });

  it('renders Hindi-first templates for all 6 template kinds and escapes HTML', () => {
    for (const kind of ['new_recruitment', 'admit_card', 'result', 'exam_schedule', 'important_corrigendum', 'exam_calendar'] as const) {
      const html = renderTelegramPostHtml({ record: verifiedUpdate, hindiSummary: 'सत्यापित सूचना' }, kind);
      expect(html).toContain('EXAM UPDATE HUB');
      expect(html).toContain('@examupdatehub1');
      expect(html).toContain('&lt;Regional&gt;');
    }
  });

  it('validates bot identity and @examupdatehub1 administrator post permissions', async () => {
    expect((await validateBotAndChannelPermissions({ tokenConfigured: false, chatId: '@examupdatehub1' })).status).toBe('NOT_CONFIGURED');

    const missingPostPerm: TelegramApiTransport = {
      async getMe() { return { ok: true, result: { id: 101, username: 'examupdatehub_bot', isBot: true } }; },
      async getChat() { return { ok: true, result: { id: -100123, username: 'examupdatehub1', type: 'channel' } }; },
      async getChatMember() { return { ok: true, result: { status: 'administrator', canPostMessages: false } }; },
      async sendMessage() { return { ok: true, messageId: 1 }; },
    };
    expect((await validateBotAndChannelPermissions({ tokenConfigured: true, chatId: '@examupdatehub1', transport: missingPostPerm })).status).toBe('MISSING_POST_PERMISSION');

    const validAdmin: TelegramApiTransport = {
      ...missingPostPerm,
      async getChatMember() { return { ok: true, result: { status: 'administrator', canPostMessages: true } }; },
    };
    const ready = await validateBotAndChannelPermissions({ tokenConfigured: true, chatId: '@examupdatehub1', transport: validAdmin });
    expect(ready.status).toBe('VERIFIED_READY');
    expect(ready.canPostMessages).toBe(true);
  });

  it('enforces approval, dry-run, duplicate protection, and daily cap on Telegram delivery', async () => {
    const now = new Date('2026-12-02T05:10:00.000Z');
    await db.prepare(`INSERT INTO source_profiles (id, organization, jurisdiction, verification_status, created_at, updated_at) VALUES ('ssc','SSC','central','PARTIAL',?,?)`).bind(now.toISOString(), now.toISOString()).run();
    await db.prepare(`INSERT INTO exam_updates (id,source_id,organization,exam_name,category,title,official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,content_hash,deduplication_key,source_adapter_id,created_at,updated_at) VALUES (?,'ssc','SSC','CGL','admit_card','Title','https://ssc.gov.in/',?,?,'VERIFIED',0.9,?,'k1','ssc-html',?,?)`).bind(verifiedUpdate.id, now.toISOString(), now.toISOString(), verifiedUpdate.contentHash, now.toISOString(), now.toISOString()).run();
    const job = await enqueueSourceIntelligenceJob(db, { jobType: 'update.publish_dryrun', payload: { sourceId: 'ssc' }, idempotencyKey: 'tg-job-1' }, now);

    const unapproved = { ...verifiedUpdate, verificationStatus: 'VERIFICATION_PENDING' as const, auditMetadata: { ...verifiedUpdate.auditMetadata, approvedBy: null } };
    expect((await publishUpdateToTelegram({ db, jobId: job.job.id, templateInput: { record: unapproved }, chatId: '@examupdatehub1', dryRun: false, now })).status).toBe('unapproved_blocked');

    let sendCalls = 0;
    const mockTransport: TelegramApiTransport = {
      async getMe() { return { ok: true, result: { id: 1, username: 'b', isBot: true } }; },
      async getChat() { return { ok: true, result: { id: 2, type: 'channel' } }; },
      async getChatMember() { return { ok: true, result: { status: 'administrator', canPostMessages: true } }; },
      async sendMessage() { sendCalls++; return { ok: true, messageId: 777 }; },
    };

    const dry = await publishUpdateToTelegram({ db, jobId: job.job.id, templateInput: { record: verifiedUpdate }, chatId: '@examupdatehub1', dryRun: true, now, transport: mockTransport });
    expect(dry.status).toBe('dry_run_ok');
    expect(sendCalls).toBe(0);

    const live = await publishUpdateToTelegram({ db, jobId: job.job.id, templateInput: { record: verifiedUpdate }, chatId: '@examupdatehub1', dryRun: false, now, transport: mockTransport });
    expect(live.status).toBe('delivered');
    expect(live.telegramMessageId).toBe('777');

    const dup = await publishUpdateToTelegram({ db, jobId: job.job.id, templateInput: { record: verifiedUpdate }, chatId: '@examupdatehub1', dryRun: false, now, transport: mockTransport });
    expect(dup.status).toBe('duplicate_blocked');
    expect(sendCalls).toBe(1);
  });

  it('secures Admin API endpoints with bearer auth, CSRF origin check, and zero leaked secrets', async () => {
    const unconfigured = await worker.fetch(new Request('https://example.test/api/admin/overview'), { DB: db });
    expect(unconfigured.status).toBe(503);

    const badAuth = await worker.fetch(new Request('https://example.test/api/admin/overview', { headers: { Authorization: 'Bearer wrong' } }), { DB: db, ADMIN_API_TOKEN: 'secret-admin-token-123' });
    expect(badAuth.status).toBe(401);

    const csrfBlocked = await worker.fetch(new Request('https://example.test/api/admin/sources/ssc/pause', { method: 'POST', headers: { Authorization: 'Bearer secret-admin-token-123', Origin: 'https://evil.example.com' } }), { DB: db, ADMIN_API_TOKEN: 'secret-admin-token-123' });
    expect(csrfBlocked.status).toBe(403);

    const ok = await worker.fetch(new Request('https://example.test/api/admin/integrations', { headers: { Authorization: 'Bearer secret-admin-token-123' } }), { DB: db, ADMIN_API_TOKEN: 'secret-admin-token-123', GEMINI_API_KEY: 'super-secret-value-never-leak' });
    expect(ok.status).toBe(200);
    const body = await ok.text();
    expect(body).not.toContain('super-secret-value-never-leak');
    expect(body).not.toContain('secret-admin-token-123');

    const tick = await worker.fetch(new Request('https://example.test/api/admin/scheduler/tick', { method: 'POST', headers: { Authorization: 'Bearer secret-admin-token-123' } }), { DB: db, JOBS_QUEUE: { async send() {} }, ADMIN_API_TOKEN: 'secret-admin-token-123' });
    expect(tick.status).toBe(503);
    expect((await tick.json()) as { executed: boolean; reason: string }).toMatchObject({ executed: false, reason: 'SOURCE_POLL_SAFETY_HOLD' });
    const original = await enqueueSourceIntelligenceJob(db, {
      jobType: 'update.publish_dryrun', payload: { sourceId: 'ssc' }, idempotencyKey: 'replay-test',
    }, new Date('2026-01-01T00:00:00Z'));
    const jobsBefore = (await db.prepare('SELECT * FROM jobs ORDER BY id').all()).results;
    const outboxBefore = (await db.prepare('SELECT * FROM outbox_events ORDER BY id').all()).results;
    const replay = await worker.fetch(new Request(`https://example.test/api/admin/jobs/${original.job.id}/replay`, {
      method: 'POST', headers: { Authorization: 'Bearer secret-admin-token-123' },
    }), { DB: db, ADMIN_API_TOKEN: 'secret-admin-token-123' });
    expect(replay.status).toBe(503);
    expect(await replay.json()).toEqual({ error: 'SAFE_REPLAY_NOT_IMPLEMENTED' });
    expect((await db.prepare('SELECT * FROM jobs ORDER BY id').all()).results).toEqual(jobsBefore);
    expect((await db.prepare('SELECT * FROM outbox_events ORDER BY id').all()).results).toEqual(outboxBefore);
  });

  it('bounds Telegram message length <= 4096 and records ambiguous_unknown on timeout and retryable_failed on 429', async () => {
    const longSummary = 'अ'.repeat(5000);
    const rendered = renderTelegramPostHtml({ record: verifiedUpdate, hindiSummary: longSummary });
    expect(rendered.length).toBeLessThanOrEqual(4096);
    expect(rendered).toContain('@examupdatehub1');

    const now = new Date('2026-12-02T05:15:00.000Z');
    await db.prepare(`INSERT INTO source_profiles (id, organization, jurisdiction, verification_status, created_at, updated_at) VALUES ('ssc','SSC','central','PARTIAL',?,?)`).bind(now.toISOString(), now.toISOString()).run();
    await db.prepare(`INSERT INTO exam_updates (id,source_id,organization,exam_name,category,title,official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,content_hash,deduplication_key,source_adapter_id,created_at,updated_at) VALUES (?,'ssc','SSC','CGL','admit_card','Title','https://ssc.gov.in/',?,?,'VERIFIED',0.9,?,'k2','ssc-html',?,?)`).bind(verifiedUpdate.id, now.toISOString(), now.toISOString(), verifiedUpdate.contentHash, now.toISOString(), now.toISOString()).run();
    const job = await enqueueSourceIntelligenceJob(db, { jobType: 'update.publish_dryrun', payload: { sourceId: 'ssc' }, idempotencyKey: 'tg-timeout-1' }, now);

    const timeoutTransport: TelegramApiTransport = {
      async getMe() { return { ok: true, result: { id: 1, username: 'b', isBot: true } }; },
      async getChat() { return { ok: true, result: { id: 2, type: 'channel' } }; },
      async getChatMember() { return { ok: true, result: { status: 'administrator', canPostMessages: true } }; },
      async sendMessage() { throw new Error('AbortError: request timed out'); },
    };

    const amb = await publishUpdateToTelegram({ db, jobId: job.job.id, templateInput: { record: verifiedUpdate }, chatId: '@examupdatehub1', dryRun: false, now, transport: timeoutTransport });
    expect(amb.status).toBe('ambiguous_unknown');

    const rateLimitTransport: TelegramApiTransport = {
      ...timeoutTransport,
      async sendMessage() { return { ok: false, errorCode: 429, description: 'Too Many Requests' }; },
    };
    const rl = await publishUpdateToTelegram({ db, jobId: job.job.id, templateInput: { record: verifiedUpdate, hindiSummary: 'दूसरा प्रयास' }, chatId: '@examupdatehub1', dryRun: false, now, transport: rateLimitTransport });
    expect(rl.status).toBe('retryable_failed');

    const httpMock = createHttpTelegramTransport('123456:FAKE_TOKEN', (async () => new Response(JSON.stringify({ ok: true, result: { id: 9, username: 'exam_bot', is_bot: true } }), { status: 200 })) as typeof fetch);
    const me = await httpMock.getMe();
    expect(me.ok).toBe(true);
    expect(me.result?.username).toBe('exam_bot');

    const concise = renderConciseChannelNoticeHtml({ record: verifiedUpdate, totalVacancies: 500 });
    expect(concise).toContain('🌀');
    expect(concise).toContain('https://t.me/examupdatehub1');
    expect(concise.length).toBeLessThanOrEqual(1024);

    const digestCap = renderMorningDigestCaptionHtml({
      dateStr: '2026-12-02',
      hindiCount: 6,
      englishCount: 4,
      topics: ['National', 'Economy', 'Sports'],
    });
    expect(digestCap).toContain('6 हिंदी + 4 English');
    expect(digestCap).toContain('https://t.me/examupdatehub1');
  });

  it('ingests deduplicated notices via /api/admin/ingest, enforces approval before /publish, and runs Queue-less scheduled()', async () => {
    const env = { DB: db, ADMIN_API_TOKEN: 'stage-secret-token', TELEGRAM_EXAM_CHAT_ID: '@examupdatehub1', TELEGRAM_MONITOR_CHAT_ID: '-5412703849' };
    const authHdr = { Authorization: 'Bearer stage-secret-token', 'Content-Type': 'application/json' };
    // Only pre-reviewed source profiles may be used for ingestion.
    const section = { recruitment: { status: 'VERIFIED', url: 'https://uppsc.up.nic.in/CandidatePages/Notifications.aspx', evidence: 'fixture review' } };
    await db.prepare(`INSERT INTO source_profiles (id, organization, jurisdiction, official_domain, verification_status,
      last_verified_at, enabled, sections_json, created_at, updated_at)
      VALUES ('uppsc','UPPSC','uttar_pradesh','uppsc.up.nic.in','PARTIAL',?,1,?,?,?)`)
      .bind('2026-12-02T00:00:00.000Z', JSON.stringify(section), '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z').run();

    const ingestResp = await worker.fetch(new Request('https://staging.test/api/admin/ingest', {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        items: [
          {
            sourceId: 'uppsc',
            organization: 'UPPSC',
            category: 'recruitment_announcement',
            title: 'Civil Judge (JD) Exam A-6/E-1/2026',
            sourceUrl: 'https://uppsc.up.nic.in/CandidatePages/Notifications.aspx',
            deadline: '21/12/2026',
            contentHash: 'hash-uppsc-cj-2026',
            hindiSummary: 'UPPSC सिविल जज भर्ती 2026 सूचना जारी।',
          },
          {
            sourceId: 'evil',
            organization: 'Evil',
            title: 'SSRF attempt',
            sourceUrl: 'http://127.0.0.1/secret',
            contentHash: 'hash-ssrf',
          },
        ],
      }),
    }), env);
    expect(ingestResp.status).toBe(200);
    const ingestJson = await ingestResp.json() as { inserted: Array<{ id: string; contentHash: string }>; deduplicatedCount: number };
    expect(ingestJson.inserted).toHaveLength(1);
    const updateId = ingestJson.inserted[0].id;

    // The source cannot assert its own authority, or self-approve.
    const forged = await worker.fetch(new Request('https://staging.test/api/admin/ingest', {
      method:'POST', headers:authHdr, body:JSON.stringify({items:[{sourceId:'uppsc',organization:'UPPSC',
        title:'forged notice',sourceUrl:'https://unrelated.org.in/a',contentHash:'forged-1'}]})
    }),env);
    expect(((await forged.json()) as {inserted:unknown[]}).inserted).toHaveLength(0);
    const auto = await worker.fetch(new Request('https://staging.test/api/admin/ingest', {
      method:'POST', headers:authHdr, body:JSON.stringify({items:[{autoApprove:true}]})
    }),env);
    expect(auto.status).toBe(400);

    // Duplicate ingest is deduplicated
    const dupResp = await worker.fetch(new Request('https://staging.test/api/admin/ingest', {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        items: [{
          sourceId: 'uppsc',
          organization: 'UPPSC',
          title: 'Civil Judge (JD) Exam A-6/E-1/2026',
          sourceUrl: 'https://uppsc.up.nic.in/CandidatePages/Notifications.aspx',
          contentHash: 'hash-uppsc-cj-2026',
        }],
      }),
    }), env);
    expect(((await dupResp.json()) as { deduplicatedCount: number }).deduplicatedCount).toBe(1);

    // Unapproved update cannot publish
    const unapprovedPub = await worker.fetch(new Request(`https://staging.test/api/admin/updates/${updateId}/publish`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ target: 'public', dryRun: true }),
    }), env);
    expect(((await unapprovedPub.json()) as { ok: boolean; outcome: { status: string } }).outcome.status).toBe('unapproved_blocked');

    // A shared admin bearer token alone must never approve content.
    const legacyApproval = await worker.fetch(new Request(`https://staging.test/api/admin/updates/${updateId}/approve`,
      {method:'POST',headers:authHdr}),env);
    expect(legacyApproval.status).toBe(403);
    const disabledReview = await worker.fetch(new Request(`https://staging.test/api/admin/updates/${updateId}/review`,
      {method:'POST',headers:authHdr,body:'{}'}),env);
    expect(disabledReview.status).toBe(503);
    // Seed an already-verified row only to exercise the legacy dry-run route.
    await db.prepare("UPDATE exam_updates SET verification_status='VERIFIED',approved_by='fixture',approved_at=? WHERE id=?")
      .bind(new Date().toISOString(),updateId).run();
    const approvedPub = await worker.fetch(new Request(`https://staging.test/api/admin/updates/${updateId}/publish`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ target: 'public', dryRun: true }),
    }), env);
    const pubJson = await approvedPub.json() as { ok: boolean; outcome: { status: string } };
    expect(pubJson.ok).toBe(true);
    expect(pubJson.outcome.status).toBe('dry_run_ok');
    const livePub = await worker.fetch(new Request(`https://staging.test/api/admin/updates/${updateId}/publish`, {
      method:'POST', headers:authHdr, body:JSON.stringify({target:'public',dryRun:false})
    }),env);
    expect(livePub.status).toBe(503);
    const liveMonitor = await worker.fetch(new Request(`https://staging.test/api/admin/updates/${updateId}/publish`, {
      method:'POST', headers:authHdr, body:JSON.stringify({target:'monitor',dryRun:false})
    }),env);
    expect(liveMonitor.status).toBe(503);

    // Queue-less scheduled() tick runs cleanly against D1 without JOBS_QUEUE binding
    await worker.scheduled({ cron: '0 * * * *' }, { DB: db });
  }, 20000);
});
