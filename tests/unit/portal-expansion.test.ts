import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import { ALL_EXAM_PORTALS } from '../../apps/cloudflare/src/live/portals';
import {
  EXPANSION_ACTIVATION_PRECONDITIONS,
  EXPANSION_EVENT_MAPPING,
  EXPANSION_LIFECYCLE_STATES,
  EXPANSION_LIVE_PORTALS,
  EXPANSION_MONITORING_POLICY,
  EXPANSION_REGISTRY_METADATA,
  EXPANSION_SOURCES,
  EXPANSION_SOURCE_BY_ID,
} from '../../apps/cloudflare/src/live/expansion_portals';
import {
  buildConditionalRequestHeaders,
  canRetryExpansionRequest,
  computeExpansionDocumentFingerprint,
  computeRetryDelaySeconds,
  decorateSourceInventoryRow,
  detectExpansionDocumentChange,
  disabledExpansionHealthView,
  evaluateExpansionHealth,
  evaluateExpansionRedirect,
  expansionTierIntervalMinutes,
  getExpansionEgressGuardPolicy,
  isExpansionCacheFresh,
  isExpansionCollectionEnabled,
  isExpansionSleepWindow,
  isExpansionSourceBlocked,
  isExpansionSourceDue,
  parseExpansionCacheMaxAgeSeconds,
  type ExpansionDocumentFingerprint,
  type ExpansionHealthState,
} from '../../apps/cloudflare/src/live/expansion_monitor_policy';
import {
  getLiveMonitorStatus,
  loadDynamicPortals,
  seedDisabledExpansionPortals,
} from '../../apps/cloudflare/src/live/model_a_monitor';
import { handleAdminRequest, resetAdminRateLimitForTests } from '../../apps/cloudflare/src/admin/api';

const PROTECTED_IDS = new Set(ALL_EXAM_PORTALS.map((p) => p.id));
const enc = new TextEncoder();
const pdfA = enc.encode('%PDF-1.7\n1 0 obj\n(notice version one)\n%%EOF');
const pdfB = enc.encode('%PDF-1.7\n1 0 obj\n(notice version two)\n%%EOF');
const htmlA = enc.encode('<html><body><h1>Notice A</h1></body></html>');
const htmlB = enc.encode('<html><body><h1>Notice B</h1></body></html>');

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

describe('Portal expansion registry (metadata only, all disabled)', () => {
  it('registers 33 sources: 25 candidate authorities + 8 supplementary endpoints, all disabled', () => {
    expect(EXPANSION_SOURCES).toHaveLength(33);
    expect(EXPANSION_REGISTRY_METADATA.source_count).toBe(33);
    expect(EXPANSION_REGISTRY_METADATA.candidate_authority_count).toBe(25);
    expect(EXPANSION_REGISTRY_METADATA.supplementary_endpoint_count).toBe(8);
    expect(EXPANSION_REGISTRY_METADATA.protected_runtime_portal_count).toBe(30);
    expect(EXPANSION_REGISTRY_METADATA.status).toBe('REGISTRY_ONLY_DISABLED_PENDING_AUTHORIZATION');
    expect('monitoring_policy' in EXPANSION_REGISTRY_METADATA).toBe(false);
    expect(EXPANSION_SOURCE_BY_ID.size).toBe(33);

    const ids = EXPANSION_SOURCES.map((s) => s.id);
    expect(new Set(ids).size).toBe(33);
    expect(EXPANSION_SOURCES.filter((s) => s.record_type === 'candidate_authority')).toHaveLength(25);
    const supplementary = EXPANSION_SOURCES.filter((s) => s.record_type === 'supplementary_endpoint');
    expect(supplementary).toHaveLength(8);
    const byId = new Map(EXPANSION_SOURCES.map((s) => [s.id, s]));

    for (const source of EXPANSION_SOURCES) {
      expect(source.operational_status).toBe('DISABLED');
      expect(source.collection_status).toBe('BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW');
      expect(source.rights_review_status).toBe('pending_independent_review');
      expect(source.adapter_status).toBe('not_registered_collection_blocked');
      expect(Object.keys(source.endpoints)).toHaveLength(9);
      expect(Object.keys(source)).not.toContain('collection_enabled');
      expect(Object.keys(source)).not.toContain('crawlAllowed');
      for (const endpoint of Object.values(source.endpoints)) {
        if (endpoint.url === null) {
          expect(endpoint.status).toBe('UNVERIFIED');
          expect(typeof endpoint.reason).toBe('string');
          expect((endpoint.reason ?? '').length).toBeGreaterThan(0);
        } else {
          expect(endpoint.url.startsWith('https://')).toBe(true);
          expect(endpoint.status).not.toBe('UNVERIFIED');
          if (endpoint.status === 'VERIFIED') expect(endpoint.reason).toBeNull();
        }
      }
      if (source.verification_status === 'BLOCKED') {
        expect(source.homepage_url).toBeNull();
      } else {
        expect(typeof source.homepage_url).toBe('string');
      }
    }
    expect(supplementary.every((s) => s.parent_authority_id !== null)).toBe(true);
    expect(byId.get('upsc_online')?.parent_authority_id).toBe('upsc');
    expect(byId.get('rrb_unified')?.parent_authority_id).toBe('rrb');
    expect(byId.get('rrb_apply')?.parent_authority_id).toBe('rrb');
    expect(byId.get('nta_home')?.parent_authority_id).toBe('nta');
    expect(byId.get('nta_exams')?.parent_authority_id).toBe('nta');
    expect(byId.get('ctet_home')?.parent_authority_id).toBe('ctet');
    expect(byId.get('ctet_latest_news')?.parent_authority_id).toBe('ctet');
    expect(byId.get('ibps_reg')?.parent_authority_id).toBe('ibps');

    const counts = { VERIFIED: 0, PARTIALLY_VERIFIED: 0, BLOCKED: 0, UNVERIFIED: 0 };
    for (const s of EXPANSION_SOURCES) counts[s.verification_status] += 1;
    expect(counts).toEqual({ VERIFIED: 22, PARTIALLY_VERIFIED: 7, BLOCKED: 4, UNVERIFIED: 0 });
    expect(EXPANSION_SOURCES.filter((s) => s.tier === 1)).toHaveLength(14);
    expect(EXPANSION_SOURCES.filter((s) => s.tier === 2)).toHaveLength(16);
    expect(EXPANSION_SOURCES.filter((s) => s.tier === 3)).toHaveLength(3);

    // Disabled DB seeds exist only for records with a verified homepage, never enabled.
    expect(EXPANSION_LIVE_PORTALS).toHaveLength(29);
    expect(EXPANSION_LIVE_PORTALS.every((p) => p.enabled === false)).toBe(true);
    const seedIds = new Set(EXPANSION_LIVE_PORTALS.map((p) => p.id));
    for (const blocked of ['bpssc', 'jssc', 'opsc', 'sbi_careers']) {
      expect(seedIds.has(blocked)).toBe(false);
      expect(byId.get(blocked)?.verification_status).toBe('BLOCKED');
    }
    for (const id of seedIds) expect(ids).toContain(id);

    expect(EXPANSION_EVENT_MAPPING.ADMIT_CARD).toBe('admit_card');
    expect(EXPANSION_EVENT_MAPPING.RESULT).toBe('result');
    expect(EXPANSION_EVENT_MAPPING.EXAM_CITY_SLIP).toBe('exam_city_slip');
    expect(EXPANSION_EVENT_MAPPING.ANSWER_KEY).toBe('answer_key');
    expect(EXPANSION_EVENT_MAPPING.CORRIGENDUM).toBe('corrigendum');
    expect(EXPANSION_EVENT_MAPPING.EXAM_CALENDAR).toBe('exam_schedule');
    expect(EXPANSION_LIFECYCLE_STATES).toEqual([
      'DISCOVERED', 'FETCHED', 'PARSED', 'CONTENT_EXTRACTION_PENDING', 'DRAFT_READY',
      'NEEDS_VERIFICATION', 'READY_FOR_ADMIN_REVIEW', 'APPROVED', 'REJECTED',
      'SCHEDULED', 'PUBLISHED', 'DELIVERY_FAILED', 'ARCHIVED',
    ]);
    expect(EXPANSION_ACTIVATION_PRECONDITIONS.length).toBeGreaterThanOrEqual(5);
    expect(EXPANSION_ACTIVATION_PRECONDITIONS.join(' ')).toContain('Independent rights review');
  });

  it('keeps the 30 protected runtime portals disjoint and untouched', () => {
    expect(ALL_EXAM_PORTALS).toHaveLength(30);
    expect(PROTECTED_IDS.size).toBe(30);
    for (const id of EXPANSION_SOURCE_BY_ID.keys()) expect(PROTECTED_IDS.has(id)).toBe(false);
    expect(ALL_EXAM_PORTALS.find((p) => p.id === 'upsc')?.url).toBe('https://www.upsc.gov.in/whats-new');
    expect(ALL_EXAM_PORTALS.find((p) => p.id === 'up_essc')?.url).toBe('https://apply.upessc.org/');
    expect(ALL_EXAM_PORTALS.find((p) => p.id === 'hr_sssc')?.url).toBe('https://hssc.gov.in/');
    expect(ALL_EXAM_PORTALS.some((p) => p.id === 'sbi' || p.id === 'rbi' || p.id === 'india_post')).toBe(false);
  });
});

describe('Expansion monitoring policy foundations', () => {
  it('uses conservative tier cadence, IST sleep window, bounded retries and cache headers', () => {
    expect(expansionTierIntervalMinutes(1)).toBe(60);
    expect(expansionTierIntervalMinutes(2)).toBe(180);
    expect(expansionTierIntervalMinutes(3)).toBe(360);
    expect(EXPANSION_MONITORING_POLICY.min_interval_minutes).toBeGreaterThanOrEqual(30);
    expect(EXPANSION_MONITORING_POLICY.max_concurrent_portals).toBeLessThanOrEqual(2);
    expect(EXPANSION_MONITORING_POLICY.max_requests_per_portal_per_minute).toBeLessThanOrEqual(1);
    expect(EXPANSION_MONITORING_POLICY.max_requests_per_portal_per_hour).toBeLessThanOrEqual(4);

    expect(isExpansionSleepWindow(new Date('2026-12-21T18:00:00Z'))).toBe(true); // 23:30 IST
    expect(isExpansionSleepWindow(new Date('2026-12-21T21:30:00Z'))).toBe(true); // 03:00 IST
    expect(isExpansionSleepWindow(new Date('2026-12-21T23:30:00Z'))).toBe(false); // 05:00 IST
    expect(isExpansionSleepWindow(new Date('2026-12-21T06:00:00Z'))).toBe(false); // 11:30 IST

    const dueBase = new Date('2026-12-21T02:00:00Z');
    expect(isExpansionSourceDue(null, 1, dueBase)).toBe(true);
    expect(isExpansionSourceDue('not-a-date', 1, dueBase)).toBe(true);
    expect(isExpansionSourceDue('2026-12-21T01:30:00Z', 1, dueBase)).toBe(false);
    expect(isExpansionSourceDue('2026-12-21T01:00:00Z', 1, dueBase)).toBe(true);
    expect(isExpansionSourceDue('2026-12-21T00:00:00Z', 2, dueBase)).toBe(false);
    expect(isExpansionSourceDue('2026-12-20T23:00:00Z', 2, dueBase)).toBe(true);
    expect(isExpansionSourceDue('2026-12-21T02:05:00Z', 1, dueBase)).toBe(false); // future timestamp not fresh

    expect(computeRetryDelaySeconds(1)).toBe(300);
    expect(computeRetryDelaySeconds(2)).toBe(600);
    expect(computeRetryDelaySeconds(3)).toBe(1200);
    expect(computeRetryDelaySeconds(10)).toBe(3600);
    expect(computeRetryDelaySeconds(1, 1000)).toBe(1000);
    expect(computeRetryDelaySeconds(1, 100000)).toBe(86400);
    expect(() => computeRetryDelaySeconds(0)).toThrow(RangeError);
    expect(() => computeRetryDelaySeconds(1, -1)).toThrow(RangeError);
    expect(canRetryExpansionRequest(0)).toBe(true);
    expect(canRetryExpansionRequest(2)).toBe(true);
    expect(canRetryExpansionRequest(3)).toBe(false);
    expect(canRetryExpansionRequest(-1)).toBe(false);

    expect(parseExpansionCacheMaxAgeSeconds('no-store')).toBe(0);
    expect(parseExpansionCacheMaxAgeSeconds('no-cache, max-age=600')).toBe(0);
    expect(parseExpansionCacheMaxAgeSeconds('max-age=7200')).toBe(7200);
    expect(parseExpansionCacheMaxAgeSeconds('s-maxage=600')).toBe(600);
    expect(parseExpansionCacheMaxAgeSeconds('max-age=999999')).toBe(86400);
    expect(parseExpansionCacheMaxAgeSeconds(null)).toBe(300);

    const fetched = '2026-12-21T00:00:00Z';
    expect(isExpansionCacheFresh(fetched, 'max-age=600', new Date('2026-12-21T00:09:00Z'))).toBe(true);
    expect(isExpansionCacheFresh(fetched, 'max-age=600', new Date('2026-12-21T00:11:00Z'))).toBe(false);
    expect(isExpansionCacheFresh(fetched, 'no-store', new Date('2026-12-21T00:01:00Z'))).toBe(false);
    expect(isExpansionCacheFresh(null, 'max-age=600', new Date('2026-12-21T00:01:00Z'))).toBe(false);

    expect(buildConditionalRequestHeaders({ etag: '"abc"', lastModified: 'Mon, 21 Dec 2026 00:00:00 GMT' })).toEqual({
      'If-None-Match': '"abc"',
      'If-Modified-Since': 'Mon, 21 Dec 2026 00:00:00 GMT',
    });
    expect(buildConditionalRequestHeaders({ etag: '"only"' })).toEqual({ 'If-None-Match': '"only"' });
    expect(buildConditionalRequestHeaders(null)).toEqual({});
  });

  it('detects same-URL content and PDF changes, document URL replacement and baselines', async () => {
    const baseObs = {
      documentUrl: 'https://bssc.bihar.gov.in/notice.pdf',
      contentType: 'application/pdf',
      etag: '"v1"',
      lastModified: 'Mon, 21 Dec 2026 00:00:00 GMT',
      contentLength: pdfA.byteLength,
    };
    const fpA = await computeExpansionDocumentFingerprint({ ...baseObs, bytes: pdfA });
    const fpB = await computeExpansionDocumentFingerprint({ ...baseObs, bytes: pdfB });
    const fpA2 = await computeExpansionDocumentFingerprint({ ...baseObs, bytes: pdfA });
    const html1 = await computeExpansionDocumentFingerprint({
      ...baseObs, documentUrl: 'https://bssc.bihar.gov.in/notices.htm', contentType: 'text/html', bytes: htmlA,
    });
    const html2 = await computeExpansionDocumentFingerprint({
      ...baseObs, documentUrl: 'https://bssc.bihar.gov.in/notices.htm', contentType: 'text/html', bytes: htmlB,
    });
    const moved = await computeExpansionDocumentFingerprint({
      ...baseObs, documentUrl: 'https://bssc.bihar.gov.in/notice-2027.pdf', bytes: pdfA,
    });

    expect(fpA.algorithm).toBe('sha256');
    expect(fpA.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(fpA.isPdf).toBe(true);
    expect(html1.isPdf).toBe(false);
    expect(fpA.contentHash).toBe(fpA2.contentHash);
    expect(fpA.contentHash).not.toBe(fpB.contentHash);

    expect(detectExpansionDocumentChange(null, fpA)).toEqual({ kind: 'baseline', changed: true, pdfChangedAtSameUrl: false });
    expect(detectExpansionDocumentChange(fpA, fpA2)).toEqual({ kind: 'unchanged', changed: false, pdfChangedAtSameUrl: false });
    expect(detectExpansionDocumentChange(fpA, fpB)).toEqual({
      kind: 'same_url_content_changed', changed: true, pdfChangedAtSameUrl: true,
    });
    expect(detectExpansionDocumentChange(html1, html2)).toEqual({
      kind: 'same_url_content_changed', changed: true, pdfChangedAtSameUrl: false,
    });
    expect(detectExpansionDocumentChange(fpA, moved)).toEqual({
      kind: 'document_url_replaced', changed: true, pdfChangedAtSameUrl: false,
    });
  });

  it('tracks last success, failure health and raises internal-only high-priority alerts', () => {
    const success = evaluateExpansionHealth(null, {
      portalId: 'bssc', tier: 1, ok: true, checkedAt: '2026-12-21T00:00:00Z',
    });
    expect(success.alert).toBeNull();
    const healthyState: ExpansionHealthState = success.state;
    expect(healthyState).toMatchObject({
      status: 'HEALTHY', healthy: true, consecutiveFailures: 0, lastOkAt: '2026-12-21T00:00:00Z', lastError: null,
    });

    const fail1 = evaluateExpansionHealth(healthyState, {
      portalId: 'bssc', tier: 1, ok: false, checkedAt: '2026-12-21T01:00:00Z', error: 'HTTP_503',
    });
    expect(fail1.state).toMatchObject({
      status: 'UNHEALTHY', healthy: false, consecutiveFailures: 1, lastOkAt: '2026-12-21T00:00:00Z',
      lastError: 'HTTP_503', lastCheckedAt: '2026-12-21T01:00:00Z',
    });
    expect(fail1.alert).toBeNull(); // tier 1 threshold is 2 failures

    const fail2 = evaluateExpansionHealth(fail1.state, {
      portalId: 'bssc', tier: 1, ok: false, checkedAt: '2026-12-21T02:00:00Z', error: 'x'.repeat(300),
    });
    expect(fail2.state.consecutiveFailures).toBe(2);
    expect(fail2.state.lastError).toHaveLength(120);
    expect(fail2.alert).toEqual({
      portalId: 'bssc', tier: 1, reason: 'HIGH_PRIORITY_FAILURE_THRESHOLD', consecutiveFailures: 2,
      alertChannel: 'internal_audit_admin_only', publicMessage: false,
    });

    // Tier 2/3 standard threshold is 3 failures; tier 1 is more sensitive.
    const t2fail1 = evaluateExpansionHealth(null, { portalId: 'mpesb', tier: 2, ok: false, checkedAt: '2026-12-21T00:00:00Z' });
    const t2fail2 = evaluateExpansionHealth(t2fail1.state, { portalId: 'mpesb', tier: 2, ok: false, checkedAt: '2026-12-21T01:00:00Z' });
    const t2fail3 = evaluateExpansionHealth(t2fail2.state, { portalId: 'mpesb', tier: 2, ok: false, checkedAt: '2026-12-21T02:00:00Z' });
    expect(t2fail1.alert).toBeNull();
    expect(t2fail2.alert).toBeNull();
    expect(t2fail3.alert).toMatchObject({
      reason: 'FAILURE_THRESHOLD', consecutiveFailures: 3, alertChannel: 'internal_audit_admin_only', publicMessage: false,
    });

    const recovered = evaluateExpansionHealth(fail2.state, {
      portalId: 'bssc', tier: 1, ok: true, checkedAt: '2026-12-21T03:00:00Z',
    });
    expect(recovered.alert).toBeNull();
    expect(recovered.state).toMatchObject({
      status: 'HEALTHY', healthy: true, consecutiveFailures: 0, lastError: null, lastOkAt: '2026-12-21T03:00:00Z',
    });
  });

  it('revalidates redirects per hop, allows verified hosts only and disables on domain change', () => {
    const bssc = EXPANSION_SOURCE_BY_ID.get('bssc')!;
    const csbc = EXPANSION_SOURCE_BY_ID.get('csbc')!;
    const aai = EXPANSION_SOURCE_BY_ID.get('aai')!;
    const from = 'https://bssc.bihar.gov.in/NoticeBoard.htm';

    expect(evaluateExpansionRedirect(bssc, from, 302, 'https://bssc.bihar.gov.in/notices', 1)).toEqual({
      allowed: true, action: 'follow', targetUrl: 'https://bssc.bihar.gov.in/notices', targetHost: 'bssc.bihar.gov.in', reason: null,
    });
    expect(evaluateExpansionRedirect(bssc, from, 301, '/notice-board', 1)).toMatchObject({
      allowed: true, action: 'follow', targetUrl: 'https://bssc.bihar.gov.in/notice-board',
    });
    expect(evaluateExpansionRedirect(bssc, from, 302, 'https://redirect.example.org/', 1)).toMatchObject({
      allowed: false, action: 'disable_and_alert', targetHost: 'redirect.example.org', reason: 'DOMAIN_CHANGE_PENDING_REVIEW',
    });
    // Observed aai.aero -> aai.aero.in domain change is never silently followed.
    expect(evaluateExpansionRedirect(aai, 'https://www.aai.aero/', 302, 'https://aai.aero.in/', 1)).toMatchObject({
      allowed: false, action: 'disable_and_alert', reason: 'DOMAIN_CHANGE_PENDING_REVIEW',
    });
    // Explicit verified subdomain (csbc-bih.bihar.gov.in) is in csbc's allowed list only.
    expect(evaluateExpansionRedirect(csbc, 'https://csbc.bihar.gov.in/', 302, 'https://csbc-bih.bihar.gov.in/notices', 1)).toMatchObject({
      allowed: true, action: 'follow', targetHost: 'csbc-bih.bihar.gov.in',
    });
    expect(evaluateExpansionRedirect(bssc, from, 302, 'https://csbc-bih.bihar.gov.in/notices', 1)).toMatchObject({
      allowed: false, action: 'disable_and_alert',
    });
    expect(evaluateExpansionRedirect(bssc, from, 302, 'http://bssc.bihar.gov.in/notices', 1)).toMatchObject({
      allowed: false, action: 'deny', reason: 'HTTPS_REQUIRED',
    });
    expect(evaluateExpansionRedirect(bssc, from, 302, 'https://user:pass@bssc.bihar.gov.in/notices', 1)).toMatchObject({
      allowed: false, action: 'deny', reason: 'CREDENTIALS_FORBIDDEN',
    });
    expect(evaluateExpansionRedirect(bssc, from, 302, '/x', 0)).toMatchObject({ allowed: false, reason: 'TOO_MANY_REDIRECTS' });
    expect(evaluateExpansionRedirect(bssc, from, 302, '/x', 4)).toMatchObject({ allowed: false, reason: 'TOO_MANY_REDIRECTS' });
    expect(evaluateExpansionRedirect(bssc, from, 302, null, 1)).toMatchObject({ allowed: false, reason: 'REDIRECT_LOCATION_MISSING' });
    expect(evaluateExpansionRedirect(bssc, from, 200, '/x', 1)).toMatchObject({ allowed: false, reason: 'NOT_REDIRECT_STATUS' });
    expect(getExpansionEgressGuardPolicy()).toMatchObject({
      public_unicast_only: true, dns_rebinding_protection: true, allowlist_required: true,
      authorization_required: true, independent_review_required: true,
    });
  });

  it('registry presence never enables collection and disabled health is never healthy/live', () => {
    expect(isExpansionCollectionEnabled()).toBe(false);
    expect(isExpansionSourceBlocked('bssc')).toBe(true);
    expect(isExpansionSourceBlocked('upsc_online')).toBe(true);
    expect(isExpansionSourceBlocked('ssc')).toBe(false);
    expect(isExpansionSourceBlocked('not_a_source')).toBe(false);
    const view = disabledExpansionHealthView('bssc');
    expect(view).toMatchObject({
      portalId: 'bssc', tier: 1, status: 'DISABLED_NOT_POLLED', healthy: false,
      lastOkAt: null, lastCheckedAt: null, lastError: null, consecutiveFailures: 0,
    });
    expect(disabledExpansionHealthView('upsc_online').status).toBe('DISABLED_NOT_POLLED');
  });
});

describe('Admin/dashboard source inventory overlay', () => {
  it('labels expansion rows disabled/collection-blocked and never HEALTHY or LIVE', () => {
    const bssc = decorateSourceInventoryRow({
      id: 'bssc', organization: 'Bihar Staff Selection Commission', jurisdiction: 'bihar',
      official_domain: 'bssc.bihar.gov.in', verification_status: 'PARTIAL', degraded_reason: null,
      last_verified_at: '2026-12-21T00:00:00Z', enabled: 0,
      health_last_checked_at: '2026-12-21T00:00:00Z', health_links_found: 0,
      health_consecutive_failures: 0, health_last_ok_at: null, live_portal_enabled: 0, live_portal_tier: 1,
    });
    expect(bssc).toMatchObject({
      is_expansion: true,
      source_class: 'expansion_disabled',
      origin: 'existing',
      duplicate_reconciliation_action: 'reused_existing_id',
      verification_status: 'VERIFIED',
      canonical_verification_status: 'VERIFIED',
      db_verification_status: 'PARTIAL',
      operational_status: 'DISABLED',
      collection_status: 'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW',
      collection_blocked: true,
      rights_approval_status: 'not_approved',
      rights_review_status: 'pending_independent_review',
      db_enabled: 0,
      enabled_for_polling: false,
      health_status: 'DISABLED_NOT_POLLED',
      is_healthy: false,
      display_status: 'DISABLED_COLLECTION_BLOCKED',
      dashboard_label: 'DISABLED / COLLECTION-BLOCKED (NOT LIVE)',
      tier: 1,
    });
    expect(bssc.endpoint_summary).toEqual({ verified: 1, partially_verified: 0, unverified: 8 });
    expect(String(bssc.dashboard_label)).not.toMatch(/\bLIVE\b(?!\))/);

    const mpesb = decorateSourceInventoryRow({ id: 'mpesb', verification_status: 'PARTIAL', enabled: 0 });
    expect(mpesb).toMatchObject({ is_expansion: true, origin: 'new', verification_status: 'VERIFIED' });
    const bpssc = decorateSourceInventoryRow({ id: 'bpssc', verification_status: 'PENDING_ACCESS', enabled: 0 });
    expect(bpssc).toMatchObject({ verification_status: 'BLOCKED', db_verification_status: 'PENDING_ACCESS' });
    expect(bpssc.is_healthy).toBe(false);
    expect(bpssc.health_status).toBe('DISABLED_NOT_POLLED');
    const upscOnline = decorateSourceInventoryRow({ id: 'upsc_online', verification_status: 'PARTIAL', enabled: 0 });
    expect(upscOnline).toMatchObject({
      record_type: 'supplementary_endpoint', parent_authority_id: 'upsc', origin: 'new',
      verification_status: 'PARTIALLY_VERIFIED', health_status: 'DISABLED_NOT_POLLED', is_healthy: false,
    });
  });

  it('keeps protected/existing rows truthful and never reports enabled-unverified as healthy', () => {
    const healthyTelemetry = decorateSourceInventoryRow({
      id: 'ssc', organization: 'SSC', jurisdiction: 'central', official_domain: 'ssc.gov.in',
      verification_status: 'VERIFIED', degraded_reason: null, last_verified_at: '2026-12-21T00:00:00Z', enabled: 1,
      health_last_checked_at: '2026-12-21T00:00:00Z', health_links_found: 3, health_consecutive_failures: 0,
      health_last_ok_at: '2026-12-21T00:00:00Z',
    });
    expect(healthyTelemetry).toMatchObject({
      is_expansion: false, source_class: 'protected_or_existing', enabled_for_polling: false,
      collection_blocked: true, rights_approval_status: 'not_approved',
      health_status: 'HEALTHY_TELEMETRY', is_healthy: true, display_status: 'ENABLED_HEALTHY_TELEMETRY',
    });
    expect(healthyTelemetry.dashboard_label).toBe('ENABLED / HEALTHY TELEMETRY (COLLECTION GATES STILL APPLY)');

    const disabled = decorateSourceInventoryRow({
      id: 'rrb', organization: 'RRB', jurisdiction: 'central', official_domain: 'rrbcdg.gov.in',
      verification_status: 'VERIFIED', enabled: 0, health_last_checked_at: '2026-12-21T00:00:00Z',
      health_links_found: 0, health_consecutive_failures: 4,
    });
    expect(disabled).toMatchObject({
      display_status: 'DISABLED', health_status: 'DISABLED_NOT_POLLED', is_healthy: false,
      operational_status: 'DISABLED', enabled_for_polling: false,
    });

    const enabledUnverified = decorateSourceInventoryRow({
      id: 'fixture', organization: 'Fixture', jurisdiction: 'central', official_domain: 'fixture.gov.in',
      verification_status: 'UNVERIFIED', enabled: 1, health_last_checked_at: '2026-12-21T00:00:00Z',
      health_links_found: 0, health_consecutive_failures: 0,
    });
    expect(enabledUnverified).toMatchObject({
      display_status: 'ENABLED_UNVERIFIED', health_status: 'NOT_VERIFIED', is_healthy: false,
    });
    expect(enabledUnverified.dashboard_label).toContain('NOT VERIFIED');

    const enabledUnhealthy = decorateSourceInventoryRow({
      id: 'asrb', organization: 'ASRB', jurisdiction: 'central', official_domain: 'asrb.org.in',
      verification_status: 'VERIFIED', enabled: 1, health_last_checked_at: '2026-12-21T00:00:00Z',
      health_links_found: 0, health_consecutive_failures: 2,
    });
    expect(enabledUnhealthy).toMatchObject({
      display_status: 'ENABLED_UNHEALTHY_TELEMETRY', health_status: 'UNHEALTHY_TELEMETRY', is_healthy: false,
    });

    const awaiting = decorateSourceInventoryRow({
      id: 'epfo', organization: 'EPFO', jurisdiction: 'central', official_domain: 'epfindia.gov.in',
      verification_status: 'VERIFIED', enabled: 1,
    });
    expect(awaiting).toMatchObject({
      display_status: 'ENABLED_AWAITING_TELEMETRY', health_status: 'NO_HEALTH_TELEMETRY', is_healthy: false,
    });
    expect(awaiting.dashboard_label).toBe('ENABLED / AWAITING HEALTH TELEMETRY');
  });
});

describe('Expansion DB migration + runtime/admin wiring (local D1)', () => {
  let mf: Miniflare | undefined;
  let db: AtomicDatabase;

  beforeEach(async () => {
    resetAdminRateLimitForTests();
    mf = new Miniflare(convertV4MiniflareOptions({
      modules: true,
      script: 'export default { fetch(){ return new Response("local") } }',
      d1Databases: ['DB'],
    }));
    db = await mf.getD1Database('DB') as unknown as AtomicDatabase;
    const dir = 'apps/cloudflare/migrations';
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql') && f <= '0031_national_portal_expansion.sql').sort();
    for (const file of files) {
      for (const statement of statements(readFileSync(`${dir}/${file}`, 'utf8'))) {
        await db.prepare(statement).run();
      }
    }
  }, 45000);

  afterEach(async () => {
    if (mf) await mf.dispose();
    mf = undefined;
  });

  async function count(sql: string): Promise<number> {
    const row = await db.prepare(sql).first<{ n: number }>();
    return Number(row?.n ?? 0);
  }

  it('seeds 33 disabled expansion profiles/29 disabled portals on fresh migration and preserves partial 0028/0030 seed', async () => {
    expect(await count('SELECT COUNT(*) AS n FROM source_profiles')).toBe(33);
    expect(await count('SELECT COUNT(*) AS n FROM live_portals')).toBe(31);
    expect(await count('SELECT COUNT(*) AS n FROM live_portals WHERE enabled = 1')).toBe(2);
    const partialSeed = await db.prepare("SELECT id, enabled FROM live_portals WHERE enabled = 1 ORDER BY id").all<{ id: string; enabled: number }>();
    expect(partialSeed.results).toEqual([
      { id: 'hr_sssc', enabled: 1 },
      { id: 'up_essc', enabled: 1 },
    ]);
    expect(await count(`SELECT COUNT(*) AS n FROM source_profiles WHERE enabled = 1`)).toBe(0);
    expect(await count(`SELECT COUNT(*) AS n FROM source_profiles WHERE verification_status IN ('VERIFIED','PARTIAL')`)).toBe(29);
    expect(await count(`SELECT COUNT(*) AS n FROM source_profiles WHERE verification_status = 'PENDING_ACCESS'`)).toBe(4);
    expect(await count(`SELECT COUNT(*) AS n FROM source_profiles WHERE verification_status = 'VERIFIED'`)).toBe(0);
    expect(await count(`SELECT COUNT(*) AS n FROM live_portals WHERE enabled = 1 AND id IN (${EXPANSION_SOURCES.map((s) => `'${s.id}'`).join(',')})`)).toBe(0);
  });

  it('loadDynamicPortals backfills all 30 protected portals and keeps expansion rows disabled and out of polling', async () => {
    const portals = await loadDynamicPortals(db as unknown as Parameters<typeof loadDynamicPortals>[0]);
    expect(portals).toHaveLength(30);
    expect(new Set(portals.map((p) => p.id))).toEqual(PROTECTED_IDS);
    expect(portals.some((p) => EXPANSION_SOURCE_BY_ID.has(p.id))).toBe(false);
    expect(await count('SELECT COUNT(*) AS n FROM live_portals')).toBe(59);
    expect(await count('SELECT COUNT(*) AS n FROM live_portals WHERE enabled = 1')).toBe(30);
    expect(await count('SELECT COUNT(*) AS n FROM live_portals WHERE enabled = 0')).toBe(29);
    expect(await count(`SELECT COUNT(*) AS n FROM live_portals WHERE enabled = 1 AND id IN (${EXPANSION_SOURCES.map((s) => `'${s.id}'`).join(',')})`)).toBe(0);
    expect(await count(`SELECT COUNT(*) AS n FROM live_portals WHERE enabled = 0 AND id IN (${EXPANSION_SOURCES.map((s) => `'${s.id}'`).join(',')})`)).toBe(29);
    expect(await count(`SELECT COUNT(*) AS n FROM source_profiles WHERE enabled = 1`)).toBe(0);
    // Scheduler candidates exclude all expansion sources (enabled=0, DB verification not VERIFIED).
    expect(await count(`SELECT COUNT(*) AS n FROM source_profiles WHERE enabled = 1 AND verification_status = 'VERIFIED'`)).toBe(0);
    // Rerunning is idempotent.
    await seedDisabledExpansionPortals(db as unknown as Parameters<typeof seedDisabledExpansionPortals>[0]);
    const again = await loadDynamicPortals(db as unknown as Parameters<typeof loadDynamicPortals>[0]);
    expect(again).toHaveLength(30);
    expect(await count('SELECT COUNT(*) AS n FROM live_portals')).toBe(59);
  });

  it('seeds disabled expansion rows from the empty-table branch without enabling any of them', async () => {
    await db.prepare('DELETE FROM live_portals').run();
    const portals = await loadDynamicPortals(db as unknown as Parameters<typeof loadDynamicPortals>[0]);
    expect(portals).toHaveLength(30);
    expect(new Set(portals.map((p) => p.id))).toEqual(PROTECTED_IDS);
    expect(await count('SELECT COUNT(*) AS n FROM live_portals')).toBe(59);
    expect(await count('SELECT COUNT(*) AS n FROM live_portals WHERE enabled = 1')).toBe(30);
    expect(await count('SELECT COUNT(*) AS n FROM live_portals WHERE enabled = 0')).toBe(29);
  });

  it('live status excludes expansion health telemetry and reports expansion as disabled/not polled', async () => {
    await loadDynamicPortals(db as unknown as Parameters<typeof loadDynamicPortals>[0]);
    await db.prepare(
      `INSERT INTO live_portal_health (portal_id, org, url, last_status, links_found, last_error, consecutive_failures, last_checked_at, last_ok_at)
       VALUES ('ssc', 'SSC', 'https://ssc.gov.in/home/notice-board', 200, 4, '', 0, '2026-12-21T00:00:00Z', '2026-12-21T00:00:00Z')`,
    ).run();
    await db.prepare(
      `INSERT INTO live_portal_health (portal_id, org, url, last_status, links_found, last_error, consecutive_failures, last_checked_at, last_ok_at)
       VALUES ('bssc', 'BSSC', 'https://bssc.bihar.gov.in/', 200, 99, '', 0, '2026-12-21T00:00:00Z', '2026-12-21T00:00:00Z')`,
    ).run();
    const res = await getLiveMonitorStatus({
      DB: db,
      TELEGRAM_EXAM_CHAT_ID: '@examupdatehub1',
    } as unknown as Parameters<typeof getLiveMonitorStatus>[0]);
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, any>;
    expect(body.ok).toBe(true);
    expect(body.total_portals_configured).toBe(30);
    expect(body.portals.map((p: { portal_id: string }) => p.portal_id)).toEqual(['ssc']);
    expect(body.portals_checked_so_far).toBe(1);
    expect(body.portals_healthy_with_links).toBe(1);
    expect(body.expansion).toMatchObject({
      registry_id: 'national_portal_expansion_2026_12',
      status: 'REGISTRY_ONLY_DISABLED_PENDING_AUTHORIZATION',
      source_count: 33,
      candidate_authority_count: 25,
      supplementary_endpoint_count: 8,
      operational_status: 'DISABLED',
      collection_status: 'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW',
      display_status: 'DISABLED_NOT_POLLED',
      enabled_for_polling: 0,
      healthy: 0,
      policy: EXPANSION_MONITORING_POLICY,
    });
  });

  it('GET /api/admin/sources returns disabled expansion inventory plus truthful protected rows', async () => {
    const token = 'expansion-admin-fixture-token';
    const get = () => handleAdminRequest(
      new Request('https://staging.test/api/admin/sources', { headers: { Authorization: `Bearer ${token}` } }),
      { DB: db, ADMIN_API_TOKEN: token },
      new Date('2026-12-21T00:00:00Z'),
    );
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json() as { sources: Record<string, any>[]; source_inventory: Record<string, any> };
    expect(body.sources).toHaveLength(33);
    expect(body.source_inventory.mode).toBe('expanded');
    expect(body.source_inventory.total_returned).toBe(33);
    expect(body.source_inventory.expansion_registry).toMatchObject({
      registry_source_count: 33,
      returned_in_db_inventory: 33,
      operational_status: 'DISABLED',
      collection_status: 'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW',
      display_status: 'DISABLED_NOT_POLLED',
      enabled_for_polling: 0,
      healthy: 0,
      approved: 0,
      verified_canonical_not_approved_for_collection: 22,
    });
    expect(body.sources.every((s) => s.is_expansion === true)).toBe(true);
    expect(body.sources.every((s) => s.is_healthy === false && s.health_status === 'DISABLED_NOT_POLLED')).toBe(true);
    expect(body.sources.every((s) => s.enabled_for_polling === false && s.collection_blocked === true)).toBe(true);
    expect(body.sources.every((s) => s.rights_approval_status === 'not_approved')).toBe(true);
    const byId = new Map(body.sources.map((s) => [s.id, s]));
    expect(byId.get('bssc')).toMatchObject({
      origin: 'existing', verification_status: 'VERIFIED', db_verification_status: 'PARTIAL',
      parent_authority_id: null, group: 'hindi_belt', tier: 1, display_status: 'DISABLED_COLLECTION_BLOCKED',
    });
    expect(byId.get('mpesb')).toMatchObject({ origin: 'new', group: 'hindi_belt', verification_status: 'VERIFIED' });
    expect(byId.get('bpssc')).toMatchObject({ verification_status: 'BLOCKED', db_verification_status: 'PENDING_ACCESS' });
    expect(byId.get('upsc_online')).toMatchObject({
      origin: 'new', record_type: 'supplementary_endpoint', parent_authority_id: 'upsc', group: 'supplementary',
    });
    expect(byId.get('sbi_careers')).toMatchObject({
      origin: 'existing', verification_status: 'BLOCKED', db_verification_status: 'PENDING_ACCESS',
    });

    // Add an enabled protected source with health telemetry: overlay stays truthful.
    await db.prepare(
      `INSERT INTO source_profiles (id, organization, jurisdiction, official_domain, verification_status, enabled, sections_json, created_at, updated_at)
       VALUES ('ssc', 'Staff Selection Commission', 'central', 'ssc.gov.in', 'VERIFIED', 1, '{}', '2026-12-21T00:00:00Z', '2026-12-21T00:00:00Z')`,
    ).run();
    await db.prepare(
      `INSERT INTO live_portals (id, org, url, tier, enabled) VALUES ('ssc', 'SSC', 'https://ssc.gov.in/home/notice-board', 1, 1)`,
    ).run();
    await db.prepare(
      `INSERT INTO live_portal_health (portal_id, org, url, last_status, links_found, last_error, consecutive_failures, last_checked_at, last_ok_at)
       VALUES ('ssc', 'SSC', 'https://ssc.gov.in/home/notice-board', 200, 3, '', 0, '2026-12-21T00:00:00Z', '2026-12-21T00:00:00Z')`,
    ).run();
    const res2 = await get();
    expect(res2.status).toBe(200);
    const body2 = await res2.json() as { sources: Record<string, any>[]; source_inventory: Record<string, any> };
    expect(body2.sources).toHaveLength(34);
    expect(body2.source_inventory.expansion_registry.returned_in_db_inventory).toBe(33);
    const ssc = body2.sources.find((s) => s.id === 'ssc')!;
    expect(ssc).toMatchObject({
      is_expansion: false,
      source_class: 'protected_or_existing',
      enabled_for_polling: false,
      collection_blocked: true,
      health_status: 'HEALTHY_TELEMETRY',
      is_healthy: true,
      display_status: 'ENABLED_HEALTHY_TELEMETRY',
    });
    expect(body2.sources.find((s) => s.id === 'bssc')?.health_status).toBe('DISABLED_NOT_POLLED');
  }, 45000);
});
