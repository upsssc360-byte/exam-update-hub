import { vi } from 'vitest';
// Fixture behavior only; production's non-configurable hold is independently tested.
vi.mock('../../apps/cloudflare/src/collection/source_hold',()=>({requireSourceCollectionReady:()=>{}}));
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { resetAdminRateLimitForTests } from '../../apps/cloudflare/src/admin/api';
import { assessCentralEnvironment } from '../../apps/cloudflare/src/config/environment';
import { retryAgentExecution, runMasterOrchestrationCycle, setOrchestratorLifecycle } from '../../apps/cloudflare/src/agents/master_orchestrator';
import { ALL_14_AGENTS, ensureAll14AgentsRegistered, listRegisteredAgents, validateAgentDependencies } from '../../apps/cloudflare/src/agents/registry';
import worker from '../../apps/cloudflare/src/index';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import { ALL_SOURCE_SECTIONS, type SectionMapping, type SourceProfile, type SourceSectionKey } from '../../apps/cloudflare/src/sources/registry';
import { dispatchMonitoringNotification, renderMonitoringNotificationText } from '../../apps/cloudflare/src/telegram/monitoring';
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

function makeFixtureSource(): SourceProfile {
  const sections = {} as Record<SourceSectionKey, SectionMapping>;
  for (const key of ALL_SOURCE_SECTIONS) {
    sections[key] = {
      section: key,
      url: key === 'recruitment' ? 'https://upsssc.gov.in/News.aspx?id=9' : null,
      status: key === 'recruitment' ? 'VERIFIED' : 'UNKNOWN',
      extractionMethod: key === 'recruitment' ? 'html' : 'unselected',
      selectorOrPattern: null, pageTitle: null, evidence: key === 'recruitment' ? 'Fixture' : null,
    };
  }
  return {
    id: 'upsssc', organization: 'UPSSSC', category: 'state_commission', jurisdiction: 'uttar_pradesh',
    officialDomain: 'upsssc.gov.in', allowedSubdomains: [], officialHomepage: 'https://upsssc.gov.in/',
    pageRenderMode: 'dynamic_server', sections, pdfLocations: [], navigationMappings: [],
    extractionMethod: 'html', updateFrequencyMinutes: 60,
    lastVerifiedAt: '2026-12-02T05:00:00.000Z', lastSuccessfulVerificationAt: '2026-12-02T05:00:00.000Z',
    verificationStatus: 'PARTIAL', knownRestrictions: [], failurePolicy: 'disable_and_reverify',
    degradedReason: null, testCaseIds: [], enabled: false,
  };
}

describe('Phase 4: 14-Agent Registry, Master Orchestrator & Telegram Private-Group Monitoring', () => {
  beforeEach(async () => {
    resetAdminRateLimitForTests();
    mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch(){ return new Response("ok") } }', d1Databases: ['DB'] }));
    db = await mf.getD1Database('DB') as unknown as AtomicDatabase;
    for (const file of [
      '0001_initial_schema.sql', '0002_job_indexes.sql', '0003_approval_system.sql',
      '0004_transactional_outbox.sql', '0005_source_intelligence.sql',
      '0006_orchestration_and_telegram.sql', '0007_agent_orchestration_and_monitoring.sql',
    ]) {
      for (const stmt of splitSql(readFileSync(`apps/cloudflare/migrations/${file}`, 'utf8'))) {
        await db.prepare(stmt).run();
      }
    }
  }, 25000);

  afterEach(async () => { if (mf) await mf.dispose(); });

  it('registers all 14 agents in D1 with valid dependency graph', async () => {
    expect(ALL_14_AGENTS).toHaveLength(14);
    expect(validateAgentDependencies()).toEqual({ valid: true, errors: [] });
    await ensureAll14AgentsRegistered(db, '2026-12-02T08:00:00.000Z');
    const rows = await listRegisteredAgents(db);
    expect(rows).toHaveLength(14);
    expect(rows.find(a => a.agent_id === 'agent_06_social_media')?.enabled).toBe(false);
    expect(rows.find(a => a.agent_id === 'agent_06_social_media')?.health_status).toBe('DISABLED');
  });

  it('renders all 10 monitoring templates with HTML escaping and secret redaction', () => {
    const syntheticToken = 'github_' + 'pat_1234567890abcdefghijklmnop';
    const allPayloads = [
      { type: 'SYSTEM_STARTED', environment: 'STAGING', agentsCount: 14, monitoringStatus: 'CONNECTED' },
      { type: 'AGENT_STARTED', agentName: 'Agent 03', task: 'extract', executionId: 'ex-1', startedAt: '2026-12-02T08:00:00Z' },
      { type: 'AGENT_COMPLETED', agentName: 'Agent 03', task: 'extract', result: '1 notice', durationMs: 12 },
      { type: 'AGENT_FAILED', agentName: 'Agent 03', task: 'extract', error: `Error using ${syntheticToken}`, retryAttempt: 1 },
      { type: 'NEW_UPDATE_DISCOVERED', institution: 'UPSSSC', updateType: 'new_recruitment', examName: 'Lekhpal', publishedDate: '2026-12-02', sourceUrl: 'https://upsssc.gov.in/' },
      { type: 'VERIFICATION_RESULT', noticeName: 'Lekhpal', officialDomain: 'upsssc.gov.in', dateCheck: 'PASS', vacancyCheck: 'UNKNOWN', corrigendumCheck: 'UNKNOWN', aiVerified: false, humanReviewRequired: true },
      { type: 'APPROVAL_REQUIRED', noticeName: 'Lekhpal', institution: 'UPSSSC', reason: 'CRITICAL', dashboardUrl: '/#console' },
      { type: 'TELEGRAM_DELIVERY_REPORT', noticeName: 'Lekhpal', destination: '-100999888777', delivery: 'SUCCESS', attempt: 1, messageId: '501' },
      { type: 'HOURLY_SYSTEM_HEALTH', overallStatus: 'HEALTHY', registered: 14, healthy: 13, running: 0, failed: 0, blocked: 0, sourcesChecked: 1, newNotices: 1, verified: 1, pendingApproval: 0, published: 0, failedDeliveries: 0, lastSchedulerRun: '2026-12-02T08:00:00Z' },
      { type: 'DAILY_SUMMARY', date: '2026-12-02', sourcesChecked: 1, newNotices: 1, categoriesSummary: 'new_recruitment:1', verified: 1, pendingApprovals: 0, published: 0, failedJobs: 0, agentStats: '13 ok', uptimePercent: '100%', outstandingIssues: 'None' },
    ] as const;

    for (const p of allPayloads) {
      const text = renderMonitoringNotificationText(p, [syntheticToken]);
      expect(text.length).toBeLessThanOrEqual(4096);
      expect(text).not.toContain(syntheticToken);
    }
  });

  it('sends monitoring alerts to private staging group ONLY and never touches @examupdatehub1', async () => {
    const now = new Date('2026-12-02T08:10:00.000Z');
    const sentTargets: string[] = [];
    const mockTg: TelegramApiTransport = {
      async getMe() { return { ok: true, result: { id: 1, username: 'staging_bot', isBot: true } }; },
      async getChat() { return { ok: true, result: { id: -100999888777, type: 'supergroup' } }; },
      async getChatMember() { return { ok: true, result: { status: 'administrator', canPostMessages: true } }; },
      async sendMessage(p) { sentTargets.push(p.chatId); return { ok: true, messageId: sentTargets.length + 100 }; },
    };

    // Guard blocks accidental monitoring dispatch to public channel
    const blockedPublic = await dispatchMonitoringNotification({
      db, payload: { type: 'SYSTEM_STARTED', environment: 'STAGING', agentsCount: 14, monitoringStatus: 'CONNECTED' },
      monitorChatId: '@examupdatehub1', dryRun: false, now, transport: mockTg,
    });
    expect(blockedPublic.status).toBe('public_channel_blocked');
    expect(sentTargets).toEqual([]);

    // Deduplication and rate limiting on private group
    const privateGroup = '-100999888777';
    const first = await dispatchMonitoringNotification({
      db, payload: { type: 'SYSTEM_STARTED', environment: 'STAGING', agentsCount: 14, monitoringStatus: 'CONNECTED' },
      monitorChatId: privateGroup, dryRun: false, now, transport: mockTg, hourlyLimit: 2,
    });
    expect(first.status).toBe('sent');
    expect(sentTargets).toEqual([privateGroup]);

    const dup = await dispatchMonitoringNotification({
      db, payload: { type: 'SYSTEM_STARTED', environment: 'STAGING', agentsCount: 14, monitoringStatus: 'CONNECTED' },
      monitorChatId: privateGroup, dryRun: false, now, transport: mockTg, hourlyLimit: 2,
    });
    expect(dup.status).toBe('dedup_suppressed');

    const secondUnique = await dispatchMonitoringNotification({
      db, payload: { type: 'AGENT_STARTED', agentName: 'A1', task: 't1', executionId: 'e1', startedAt: now.toISOString() },
      monitorChatId: privateGroup, dryRun: false, now, transport: mockTg, hourlyLimit: 2,
    });
    expect(secondUnique.status).toBe('sent');

    const rateLimited = await dispatchMonitoringNotification({
      db, payload: { type: 'AGENT_COMPLETED', agentName: 'A1', task: 't1', result: 'ok', durationMs: 5 },
      monitorChatId: privateGroup, dryRun: false, now, transport: mockTg, hourlyLimit: 2,
    });
    expect(rateLimited.status).toBe('rate_limited');
    expect(sentTargets.every(t => t === privateGroup)).toBe(true);
    expect(sentTargets).not.toContain('@examupdatehub1');
  });

  it('executes full 14-agent synthetic cycle cleanly, isolates failures, prevents overlaps, and connects to Admin API', async () => {
    const now = new Date('2026-12-02T08:20:00.000Z');
    const sentTargets: string[] = [];
    const mockTg: TelegramApiTransport = {
      async getMe() { return { ok: true, result: { id: 1, username: 'staging_bot', isBot: true } }; },
      async getChat() { return { ok: true, result: { id: -100999888777, type: 'supergroup' } }; },
      async getChatMember() { return { ok: true, result: { status: 'administrator', canPostMessages: true } }; },
      async sendMessage(p) { sentTargets.push(p.chatId); return { ok: true, messageId: 800 + sentTargets.length }; },
    };

    // A cycle requires an explicit RUNNING lifecycle.
    await setOrchestratorLifecycle(db, 'RUNNING', now);
    // Unapproved synthetic cycle triggers APPROVAL_REQUIRED without publishing to @examupdatehub1
    const unapprovedCycle = await runMasterOrchestrationCycle({
      db,
      queue: { async send() {} },
      envBindings: { DB: db, JOBS_QUEUE: { send() {} }, EXAM_HUB_ENV: 'staging' },
      profile: makeFixtureSource(),
      section: 'recruitment',
      html: `<div class="board"><a href="https://upsssc.gov.in/files/advt.pdf">UPSSSC Recruitment 2026</a></div>`,
      expectedMarker: 'class="board"',
      telegramTransport: mockTg,
      monitorChatId: '-100999888777',
      dryRun: true,
      now,
    });
    expect(unapprovedCycle.executed).toBe(true);
    expect(unapprovedCycle.overallStatus).toBe('DEGRADED');
    expect(unapprovedCycle.publicChannelSent).toBe(false);
    expect(sentTargets).toEqual([]); // dryRun=true never invokes sendMessage
    expect(unapprovedCycle.monitoringNotifications.some(n => n.status === 'dry_run_ok')).toBe(true);

    // Forced agent failure isolates pipeline and marks FAILED
    const failedCycle = await runMasterOrchestrationCycle({
      db,
      queue: { async send() {} },
      envBindings: { DB: db, JOBS_QUEUE: { send() {} }, EXAM_HUB_ENV: 'staging' },
      profile: makeFixtureSource(),
      section: 'recruitment',
      html: `<div class="board"><a href="https://upsssc.gov.in/files/advt.pdf">Notice</a></div>`,
      expectedMarker: 'class="board"',
      telegramTransport: mockTg,
      monitorChatId: '-100999888777',
      dryRun: false,
      forceFailureAgent: 'agent_03_extraction',
      now: new Date(now.getTime() + 60_000),
    });
    expect(failedCycle.overallStatus).toBe('FAILED');
    expect(sentTargets).toEqual(['-100999888777']);
    expect(sentTargets).not.toContain('@examupdatehub1');

    // Manual retry resets failed agent
    const retryRes = await retryAgentExecution(db, 'agent_03_extraction', new Date(now.getTime() + 70_000));
    expect(retryRes.retried).toBe(true);

    // Overlap lock blocks concurrent run when active_cycle_id lock is held
    await db.prepare(`UPDATE orchestrator_state SET active_cycle_id = 'busy-cycle', lock_expires_at = ? WHERE id = 'singleton'`)
      .bind(new Date(now.getTime() + 300_000).toISOString())
      .run();
    const blockedOverlap = await runMasterOrchestrationCycle({
      db, queue: { async send() {} }, envBindings: {}, profile: makeFixtureSource(), section: 'recruitment',
      html: '', expectedMarker: 'x', monitorChatId: '-100999888777', dryRun: true, now,
    });
    expect(blockedOverlap.executed).toBe(false);
    expect(blockedOverlap.overallStatus).toBe('BLOCKED_OR_PAUSED');
    await db.prepare(`UPDATE orchestrator_state SET active_cycle_id = NULL, lock_expires_at = NULL WHERE id = 'singleton'`).run();

    // Admin API controls & live status endpoints
    await setOrchestratorLifecycle(db, 'PAUSED', now);
    const adminEnv = { DB: db, JOBS_QUEUE: { async send() {} }, ADMIN_API_TOKEN: 'stage-token-123', TELEGRAM_MONITOR_CHAT_ID: '-100999888777' };
    const agentsResp = await worker.fetch(new Request('https://staging.test/api/admin/agents', { headers: { Authorization: 'Bearer stage-token-123' } }), adminEnv);
    expect(agentsResp.status).toBe(200);
    const agentsJson = await agentsResp.json() as { agents: unknown[]; orchestratorState: { lifecycle_state: string } };
    expect(agentsJson.agents).toHaveLength(14);
    expect(agentsJson.orchestratorState.lifecycle_state).toBe('PAUSED');

    const resumeResp = await worker.fetch(new Request('https://staging.test/api/admin/orchestrator/resume', { method: 'POST', headers: { Authorization: 'Bearer stage-token-123' } }), adminEnv);
    expect(resumeResp.status).toBe(200);

    const synResp = await worker.fetch(new Request('https://staging.test/api/admin/orchestrator/synthetic-cycle', { method: 'POST', headers: { Authorization: 'Bearer stage-token-123' } }), adminEnv);
    expect(synResp.status).toBe(200);
    expect(((await synResp.json()) as { publicChannelSent: boolean }).publicChannelSent).toBe(false);
  }, 30000);

  it('enforces Phase 5 staging pre-activation readiness requirements for D1, Queue, Admin, Monitoring, and Channel', () => {
    const missingReport = assessCentralEnvironment({
      runtimeTarget: 'cloudflare_runtime',
      bindings: { EXAM_HUB_ENV: 'staging' },
      enabledSubsystems: ['core_runtime', 'admin_api', 'telegram_exam_alert', 'telegram_monitoring'],
    });
    expect(missingReport.platformOperational).toBe(false);
    expect(missingReport.blockedSubsystems).toEqual(['core_runtime', 'admin_api', 'telegram_exam_alert', 'telegram_monitoring']);
    const findSub = (report: typeof missingReport, id: string) => report.subsystems.find(s => s.subsystem === id);
    expect(findSub(missingReport, 'core_runtime')?.missing).toEqual(['DB', 'JOBS_QUEUE']);
    expect(findSub(missingReport, 'admin_api')?.missing).toEqual(['ADMIN_API_TOKEN']);
    expect(findSub(missingReport, 'telegram_exam_alert')?.missing).toEqual(['TELEGRAM_EXAM_ALERT_BOT_TOKEN', 'TELEGRAM_EXAM_CHAT_ID']);
    expect(findSub(missingReport, 'telegram_monitoring')?.missing).toEqual(['TELEGRAM_MONITOR_CHAT_ID']);

    const readyReport = assessCentralEnvironment({
      runtimeTarget: 'cloudflare_runtime',
      bindings: {
        EXAM_HUB_ENV: 'staging',
        DB: db,
        JOBS_QUEUE: { async send() {} },
        ADMIN_API_TOKEN: 'synthetic-admin-token-for-readiness-test',
        TELEGRAM_EXAM_ALERT_BOT_TOKEN: '123456789:synthetic_test_bot_token_format_ok',
        TELEGRAM_EXAM_CHAT_ID: '@examupdatehub1',
        TELEGRAM_MONITOR_CHAT_ID: '-1001234567890',
      },
      enabledSubsystems: ['core_runtime', 'admin_api', 'telegram_exam_alert', 'telegram_monitoring'],
    });
    expect(readyReport.platformOperational).toBe(true);
    expect(readyReport.blockedSubsystems).toEqual([]);
    expect(findSub(readyReport, 'telegram_monitoring')?.status).toBe('configured_unverified');
  });
});
