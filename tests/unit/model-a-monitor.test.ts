import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildTelegramCaption,
  canonicalTopicKey,
  cleanRawTitle,
  fetchExtraApiLinks,
  handleHybridSyncRequest,
  handleOfficialFetchRequest,
  isGenericAnchor,
  isOfficialUrl,
  isSleepHoursIst,
  isStalePreTodayNotice,
  parseSummaryJson,
  publishCooldownThresholdMs,
  selectPortalsForMinute,
  sscApiAttachmentUrl,
} from '../../apps/cloudflare/src/live/model_a_monitor';
import {
  PACING_CONFIG,
  canonicalizeNoticeUrl,
  classifyStudentNotice,
  evaluateNoticeDeduplication,
  evaluatePortalAuthorization,
  extractNextPageUrls,
  normalizeDevanagariDigits,
  parseFlexibleNoticeDate,
} from '../../apps/cloudflare/src/live/durable_queue';
import { ALL_EXAM_PORTALS } from '../../apps/cloudflare/src/live/portals';

describe('Model A Cloudflare Real-Time Monitor', () => {
  it('loads all 30 focused competitive exam portals and rotates Tier 1 every 2 minutes', () => {
    expect(ALL_EXAM_PORTALS.length).toBe(30);
    expect(ALL_EXAM_PORTALS.some((p) => p.id === 'sbi' || p.id === 'rbi' || p.id === 'india_post')).toBe(false);
    expect(ALL_EXAM_PORTALS.find((p) => p.id === 'ssc')?.sections?.length).toBeGreaterThanOrEqual(2);
    const evenBatch = selectPortalsForMinute(new Date('2026-12-18T05:30:00Z')); // 11:00 IST (even)
    const oddBatch = selectPortalsForMinute(new Date('2026-12-18T05:31:00Z')); // 11:01 IST (odd)
    expect(evenBatch.length).toBeLessThanOrEqual(10);
    expect(oddBatch.length).toBeLessThanOrEqual(10);
    const coveredTier1 = new Set([
      ...evenBatch.filter((p) => p.tier === 1).map((p) => p.id),
      ...oddBatch.filter((p) => p.tier === 1).map((p) => p.id),
    ]);
    expect(coveredTier1.size).toBe(ALL_EXAM_PORTALS.filter((p) => p.tier === 1).length);
  });

  it('respects 23:00-05:00 IST sleep window', () => {
    expect(isSleepHoursIst(new Date('2026-12-18T18:00:00Z'))).toBe(true); // 23:30 IST
    expect(isSleepHoursIst(new Date('2026-12-18T22:00:00Z'))).toBe(true); // 03:30 IST
    expect(isSleepHoursIst(new Date('2026-12-18T00:00:00Z'))).toBe(false); // 05:30 IST
  });

  it('deduplicates mirror links like (link1) and (link2) and filters generic anchors', () => {
    expect(canonicalTopicKey('CTET', 'Admit Card: CTET Dec-2026 (link1)')).toBe(
      canonicalTopicKey('CTET', 'Admit Card: CTET Dec-2026 (link2)'),
    );
    expect(cleanRawTitle('Admit Card: CTET Dec-2026 (link2)')).toBe('Admit Card: CTET Dec-2026');
    expect(isGenericAnchor('Click Here')).toBe(true);
    expect(isGenericAnchor('Link 2')).toBe(true);
    expect(isGenericAnchor('Admit Card: CTET Dec-2026 (link2)')).toBe(false);
  });

  it('parses AI JSON summary and formats clean Hindi caption without warnings', () => {
    const summary = parseSummaryJson(
      '```json\n{"headline":"UPSSSC मुख्य परीक्षा 2026: एडमिट कार्ड जारी!","bullets":["■ परीक्षा 22 दिसंबर 2026 को होगी।","अभ्यर्थी upsssc.gov.in से प्रवेश पत्र डाउनलोड करें।"],"skip":false}\n```',
    );
    expect(summary).not.toBeNull();
    expect(summary!.bullets).toEqual([
      'परीक्षा 22 दिसंबर 2026 को होगी।',
      'अभ्यर्थी upsssc.gov.in से प्रवेश पत्र डाउनलोड करें।',
    ]);
    const caption = buildTelegramCaption(
      'UPSSSC',
      'Admit Card 2026',
      'https://upsssc.gov.in/notice.pdf',
      true,
      summary!,
    );
    expect(caption).toContain('<b>UPSSSC मुख्य परीक्षा 2026: एडमिट कार्ड जारी!</b>');
    expect(caption).toContain('परीक्षा 22 दिसंबर 2026 को होगी।');
    expect(caption).toContain('https://t.me/examindiano1');
    expect(caption).not.toContain('⚠️');
    expect(caption.length).toBeLessThanOrEqual(1024);
  });

  it('blocks pre-today historical notices while allowing today IST notices', () => {
    const now = new Date('2026-12-18T15:00:00Z'); // 20:30 IST on 2026-12-18
    expect(isStalePreTodayNotice('Result dated 16-12-2026', 'https://ssc.gov.in/a.pdf', '', now)).toBe(true);
    expect(isStalePreTodayNotice('Result dated 17-12-2026', 'https://ssc.gov.in/a.pdf', '', now)).toBe(false);
    expect(isStalePreTodayNotice('BSSC Advt 2016 Final Selection List', 'https://bssc.bihar.gov.in/list.pdf', '', now)).toBe(false);
    expect(isStalePreTodayNotice('Advt 02-Exam/2025 Lekhpal Joining Letter', 'https://upsssc.gov.in/notice.pdf', '', now)).toBe(false);
    expect(isStalePreTodayNotice('Notice', 'https://uppsc.up.nic.in/a.pdf', 'Dated: 04.12.2026', now)).toBe(true);
    expect(isStalePreTodayNotice('Result 18-12-2026', 'https://ssc.gov.in/18122026.pdf', '', now)).toBe(false);
    expect(isStalePreTodayNotice('Exam Schedule 25-12-2026', 'https://ssc.gov.in/exam.pdf', '', now)).toBe(false);
  });

  it('F-02 & F-07: classifies inflected student exam terms and rejects non-student noise', () => {
    const positives = [
      'UPSSSC Lekhpal Recruitment 2026 Notification',
      'BPSC 70th Vacancies Increased Corrigendum',
      'SSC CGL Tier-1 Shortlisted Candidates List',
      'UPPSC RO/ARO Exam Postponed Notice',
      'RRB NTPC Rescheduled Exam Date 2026',
      'Lekhpal Appointment Letter & Posting Order Distribution',
      'Answer Key for SSC CGL Tier-1 Examination 2026',
      'UPSSSC लेखपाल नियुक्ति पत्र वितरण सूचना',
      'बिहार कर्मचारी चयन आयोग प्रवेश पत्र जारी',
    ];
    for (const title of positives) {
      const res = classifyStudentNotice(title, 'https://upsssc.gov.in/notice.pdf');
      expect(res.relevant, `expected relevant: ${title}`).toBe(true);
      expect(res.noiseRejected, `expected not noise: ${title}`).toBe(false);
    }

    const negatives = [
      'Notice Inviting E-Tender for Office Furniture',
      'Annual Transfer Order of Section Officers',
      'Quotation for Photocopier Maintenance',
      'Pension Order Revision for Retired Staff',
      'Empanelled Hospitals',
      'Tenders Notices',
      'Tenders / Notices',
      'Vacancy Position',
      'TRIBUNAL VACANCY',
      'Welcome to the New Website...',
      'One Time Registration (OTR)',
    ];
    for (const title of negatives) {
      const res = classifyStudentNotice(title, 'https://upsssc.gov.in/admin.pdf');
      expect(res.relevant, `expected rejected: ${title}`).toBe(false);
      expect(res.noiseRejected, `expected noiseRejected: ${title}`).toBe(true);
    }
  });

  it('F-09: parses English, Hindi month names, Devanagari digits, and rejects impossible dates', () => {
    expect(normalizeDevanagariDigits('२२ दिसंबर २०२६')).toBe('22 दिसंबर 2026');
    expect(parseFlexibleNoticeDate('दिनांक: २२ दिसंबर २०२६')).toBe('2026-12-22');
    expect(parseFlexibleNoticeDate('18 दिसम्बर 2026')).toBe('2026-12-18');
    expect(parseFlexibleNoticeDate('Dated: 05/03/2026')).toBe('2026-03-05');
    expect(parseFlexibleNoticeDate('2026-12-22')).toBe('2026-12-22');
    expect(parseFlexibleNoticeDate('31-02-2026')).toBeNull();
    expect(parseFlexibleNoticeDate('99-99-2026')).toBeNull();
  });

  it('F-08: avoids false duplicate suppression for generic titles and revised/corrigendum notices', () => {
    expect(
      evaluateNoticeDeduplication({
        title: 'UPSSSC Result 2026',
        urlSeen: true,
        topicSeen: false,
      }).isDuplicate,
    ).toBe(true);

    expect(
      evaluateNoticeDeduplication({
        title: 'Notice',
        urlSeen: false,
        topicSeen: true,
      }).isDuplicate,
    ).toBe(false);

    expect(
      evaluateNoticeDeduplication({
        title: 'Corrigendum to UPSSSC Lekhpal Result 2026 (Revised)',
        urlSeen: false,
        topicSeen: true,
      }).isDuplicate,
    ).toBe(false);

    expect(canonicalizeNoticeUrl('https://ssc.gov.in/notice.pdf?utm_source=x&id=42#top')).toBe(
      'https://ssc.gov.in/notice.pdf?id=42',
    );
    // Opaque/signed query tokens must stay byte-for-byte intact (UPSSSC ViewPdf API links).
    expect(
      canonicalizeNoticeUrl(
        'https://upsssc.gov.in/ViewPdf.aspx?/3sHgvd3RA8299SeuofZvErTlP9KtbMWmIq/GIcsoOo=#frag',
      ),
    ).toBe('https://upsssc.gov.in/ViewPdf.aspx?/3sHgvd3RA8299SeuofZvErTlP9KtbMWmIq/GIcsoOo=');
    expect(
      canonicalizeNoticeUrl(
        'https://upsssc.gov.in/ViewPdf.aspx?MDU0wk1bqaoX7q9X1ptAlugR++SBudayAMDf5Wu66NY=',
      ),
    ).toBe('https://upsssc.gov.in/ViewPdf.aspx?MDU0wk1bqaoX7q9X1ptAlugR++SBudayAMDf5Wu66NY=');
  });

  it('accepts AAI official SPA host and normalizes SSC API attachment paths', () => {
    expect(isOfficialUrl('https://aai.aero.in/en/careers/recruitment')).toBe(true);
    expect(isOfficialUrl('https://www.aai.aero/en/careers/recruitment')).toBe(true);
    expect(isOfficialUrl('https://evil.example/aai.aero.in')).toBe(false);

    expect(sscApiAttachmentUrl('uploads\\masterData\\NoticeBoards\\result_writeup_18122026.pdf')).toBe(
      'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/result_writeup_18122026.pdf',
    );
    expect(sscApiAttachmentUrl('uploads\\masterData\\NoticeBoards\\SSA DoPT LDCE 2025 CBE Writeup.pdf')).toBe(
      'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/SSA%20DoPT%20LDCE%202025%20CBE%20Writeup.pdf',
    );
    expect(sscApiAttachmentUrl('https://evil.example/x.pdf')).toBeNull();
    expect(sscApiAttachmentUrl('uploads/../../x.pdf')).toBeNull();
  });

  it('fetches SSC notice-board JSON API and maps attachments to official PDF URLs', async () => {
    const requested: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url.includes('/portal/notice-boards')) {
        return new Response(
          JSON.stringify({
            statusCode: '200',
            data: [
              {
                headline: 'Combined Graduate Level Examination 2026 Result',
                createdAt: '2026-12-22T09:00:00.000Z',
                attachments: [{ path: 'uploads\\masterData\\NoticeBoards\\result_writeup_18122026.pdf' }],
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ statusCode: '200', data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const out = await fetchExtraApiLinks({ id: 'ssc', org: 'SSC', url: 'https://ssc.gov.in/home/notice-board', tier: 1 });
      expect(out).toEqual([
        {
          title: 'Combined Graduate Level Examination 2026 Result',
          absUrl: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/result_writeup_18122026.pdf',
        },
      ]);
      expect(requested.some((u) => u.includes('/portal/notice-boards?') && !u.includes('contentType='))).toBe(true);
      expect(requested.some((u) => u.includes('contentType=results'))).toBe(true);
      expect(requested.some((u) => u.includes('/api/general-website/notice-board?'))).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('fetches UPSSSC PageMethods JSON notices via POST and preserves listing dates', async () => {
    const calls: Array<{
      url: string;
      method: string;
      body: string;
      contentType: string;
      xrw: string;
    }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method: String(init?.method ?? 'GET'),
        body: String(init?.body ?? ''),
        contentType: headers.get('content-type') ?? '',
        xrw: headers.get('x-requested-with') ?? '',
      });
      let data: unknown[] = [];
      if (url.endsWith('/GetNotice')) {
        data = [
          {
            notice_Caption:
              'विज्ञापन संख्या-02-परीक्षा/2025, लेखपाल मुख्य परीक्षा (प्रा०अ०प०-2025)/01 का अंतिम चयन परिणाम ।',
            entry_Date: '20261222',
            href_URL: 'ViewPdf.aspx?/3sHgvd3RA8299SeuofZvErTlP9KtbMWmIq/GIcsoOo=',
          },
          {
            notice_Caption: 'Old notice with invalid date',
            entry_Date: '20261399',
            href_URL: 'https://upsssc.gov.in/ViewPdf.aspx?old=1',
          },
          {
            notice_Caption: 'Offsite notice should be rejected',
            entry_Date: '20261222',
            href_URL: 'https://evil.example/notice.pdf',
          },
        ];
      } else if (url.endsWith('/GetAnnouncement')) {
        data = [
          {
            notice_Caption: 'विज्ञापन संख्या-01-परीक्षा/2026 परीक्षा परिणाम देखने हेतु यहां क्लिक करें',
            entry_Date: '20261222',
            href_URL: 'https://upsssc.gov.in/ResultsDire.aspx',
          },
        ];
      } else if (url.endsWith('/GetImportantResultDeclaration')) {
        data = [
          {
            notice_Caption: 'वन टाइम रजिस्ट्रेशन (O.T.R.) हेतु आवेदन के लिए यहां क्लिक करें ।',
            entry_Date: '20260714',
            href_URL: 'https://upsssc.gov.in/otr/',
          },
        ];
      } else if (url.endsWith('/GetLiveAdvertisements')) {
        data = [
          {
            exam_Name_Other: 'UPSSSC Junior Assistant Recruitment',
            advertisement_number: '01/2026',
            advertisement_Date: '20261222',
            pathurl: 'https://upsssc.gov.in/AllNotifications.aspx',
          },
        ];
      }
      return new Response(JSON.stringify({ d: { status: true, data } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const out = await fetchExtraApiLinks({
        id: 'up_sssc',
        org: 'UPSSSC',
        url: 'https://upsssc.gov.in/Default.aspx',
        tier: 1,
      });
      expect(out).toEqual([
        {
          title:
            'विज्ञापन संख्या-02-परीक्षा/2025, लेखपाल मुख्य परीक्षा (प्रा०अ०प०-2025)/01 का अंतिम चयन परिणाम ।',
          absUrl:
            'https://upsssc.gov.in/ViewPdf.aspx?/3sHgvd3RA8299SeuofZvErTlP9KtbMWmIq/GIcsoOo=',
          listedDate: '2026-12-22',
        },
        {
          title: 'Old notice with invalid date',
          absUrl: 'https://upsssc.gov.in/ViewPdf.aspx?old=1',
        },
        {
          title: 'विज्ञापन संख्या-01-परीक्षा/2026 परीक्षा परिणाम देखने हेतु यहां क्लिक करें',
          absUrl: 'https://upsssc.gov.in/ResultsDire.aspx',
          listedDate: '2026-12-22',
        },
        {
          title: 'वन टाइम रजिस्ट्रेशन (O.T.R.) हेतु आवेदन के लिए यहां क्लिक करें ।',
          absUrl: 'https://upsssc.gov.in/otr/',
          listedDate: '2026-07-14',
        },
        {
          title: 'UPSSSC Junior Assistant Recruitment Advt No 01/2026 (20261222)',
          absUrl: 'https://upsssc.gov.in/AllNotifications.aspx',
          listedDate: '2026-12-22',
        },
      ]);
      expect(calls.map((c) => c.url)).toEqual([
        'https://upsssc.gov.in/Default.aspx/GetNotice',
        'https://upsssc.gov.in/Default.aspx/GetAnnouncement',
        'https://upsssc.gov.in/Default.aspx/GetImportantResultDeclaration',
        'https://upsssc.gov.in/Default.aspx/GetLiveAdvertisements',
      ]);
      for (const call of calls) {
        expect(call.method).toBe('POST');
        expect(call.body).toBe('{}');
        expect(call.contentType).toContain('application/json');
        expect(call.xrw).toBe('XMLHttpRequest');
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('F-12: discovers bounded same-domain pagination links up to maxPages', () => {
    const html = `
      <a href="/notices?page=2">2</a>
      <a href="/notices?page=3">Next</a>
      <a href="/notices?page=4">4</a>
      <a href="https://evil.example.com/notices?page=2">Offsite</a>
      <a href="/notices/file.pdf">PDF</a>
    `;
    const pages = extractNextPageUrls('https://upsssc.gov.in/notices', html, new Set(['https://upsssc.gov.in/notices']), 3);
    expect(pages).toEqual([
      'https://upsssc.gov.in/notices?page=2',
      'https://upsssc.gov.in/notices?page=3',
    ]);
  });

  it('F-05 & F-20: enforces 3-5 minute pacing bounds, 8-min workflow lease, and fail-closed portal governance', async () => {
    expect(PACING_CONFIG.DEFAULT_BASE_GAP_MS).toBeGreaterThanOrEqual(180_000);
    expect(PACING_CONFIG.DEFAULT_JITTER_MAX_MS).toBeLessThanOrEqual(60_000);
    // 1-minute cron ticks quantize dispatch; keep threshold <=240s so the
    // worst-case actual gap (threshold + <60s tick wait) stays under 5 minutes.
    expect((PACING_CONFIG.DEFAULT_BASE_GAP_MS + PACING_CONFIG.DEFAULT_JITTER_MAX_MS)).toBeLessThanOrEqual(240_000);
    expect((PACING_CONFIG.DEFAULT_BASE_GAP_MS + PACING_CONFIG.DEFAULT_JITTER_MAX_MS + 60_000)).toBeLessThanOrEqual(300_000);
    expect(PACING_CONFIG.DISPATCH_LEASE_TTL_MS).toBeGreaterThanOrEqual(60_000);
    expect(PACING_CONFIG.GITHUB_WORKFLOW_LEASE_TTL_MS).toBeGreaterThanOrEqual(480_000);
    // Both direct and workflow dispatches respect the full minimum interval.
    const base = PACING_CONFIG.DEFAULT_BASE_GAP_MS;
    for (let sec = 0; sec <= 240; sec += 1) {
      const regular = publishCooldownThresholdMs(sec * 1000, base, false);
      const workflow = publishCooldownThresholdMs(sec * 1000, base, true);
      expect(workflow).toBe(regular);
      expect(regular).toBeGreaterThanOrEqual(180_000);
      expect(regular).toBeLessThanOrEqual(230_000);
      expect(publishCooldownThresholdMs(sec * 1000, 1, true)).toBeGreaterThanOrEqual(180_000);
    }

    const unverified = await evaluatePortalAuthorization(undefined, 'unverified_expansion_portal');
    expect(unverified.authorized).toBe(false);
    expect(unverified.authorizationStatus).toBe('unverified');

    const protectedPortal = await evaluatePortalAuthorization(undefined, 'ssc');
    expect(protectedPortal.authorized).toBe(true);
    expect(protectedPortal.authorizationStatus).toBe('protected_approved');
  });
});

describe('Hybrid sync fail-closed enqueue validation', () => {
  const endpoint = 'https://exam-update-hub-prod-worker.ahs864260.workers.dev/api/internal/hybrid-sync';

  it('rejects external URLs and generic advertisement headings without queue writes', async () => {
    const statements: string[] = [];
    const fakeDb = {
      prepare: (sql: string) => {
        statements.push(sql);
        const stmt = {
          bind: (..._args: unknown[]) => stmt,
          run: async () => ({ meta: { changes: 0 } }),
          first: async () => null,
          all: async () => ({ results: [] }),
        };
        return stmt;
      },
    };
    const req = new Request(endpoint, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'enqueue_candidates',
        portal_id: 'mp_psc',
        org: 'MPPSC',
        items: [
          { title: 'e-Certificate - State Eligibility Test 2025', url: 'https://mppsc2026.com' },
          { title: 'Advertisements', url: 'https://mppsc.mp.gov.in/Advertisement' },
        ],
      }),
    });
    const resp = await handleHybridSyncRequest(req, {
      ADMIN_API_TOKEN: 'test-admin-token',
      DB: fakeDb as never,
    });
    expect(resp.status).toBe(200);
    const body = await resp.json();
    expect(body.ok).toBe(true);
    expect(body.enqueued).toBe(0);
    expect(body.unofficial).toBe(1);
    expect(body.noise).toBe(1);
    expect(isOfficialUrl('https://mppsc2026.com')).toBe(false);
    expect(statements.some((sql) => /INSERT\s+INTO\s+live_pending_notices/i.test(sql))).toBe(false);
  });
});

describe('Worker official-fetch internal endpoint', () => {
  const endpoint = 'https://exam-update-hub-prod-worker.ahs864260.workers.dev/api/internal/official-fetch';
  const env = { ADMIN_API_TOKEN: 'test-admin-token' };
  const auth = { Authorization: 'Bearer test-admin-token' };
  const officialPdf = 'https://upsssc.gov.in/ViewPdf.aspx?/abc==';
  const makeReq = (target: string, init: RequestInit = {}) =>
    new Request(`${endpoint}?url=${encodeURIComponent(target)}`, {
      ...init,
      headers: { ...auth, ...((init.headers as Record<string, string> | undefined) ?? {}) },
    });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('enforces GET-only and Bearer ADMIN_API_TOKEN auth', async () => {
    const post = await handleOfficialFetchRequest(
      new Request(endpoint, { method: 'POST', headers: auth }),
      env,
    );
    expect(post.status).toBe(405);

    const missing = await handleOfficialFetchRequest(
      new Request(`${endpoint}?url=${encodeURIComponent(officialPdf)}`),
      env,
    );
    expect(missing.status).toBe(401);

    const wrong = await handleOfficialFetchRequest(
      new Request(`${endpoint}?url=${encodeURIComponent(officialPdf)}`, {
        headers: { Authorization: 'Bearer wrong-token' },
      }),
      env,
    );
    expect(wrong.status).toBe(401);

    const noSecret = await handleOfficialFetchRequest(makeReq(officialPdf), {});
    expect(noSecret.status).toBe(401);
  });

  it('rejects non-official URLs, credentials, and custom ports without calling fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    for (const bad of [
      'https://evil.example/notice.pdf',
      'https://user:pass@upsssc.gov.in/a.pdf',
      'https://upsssc.gov.in:8443/a.pdf',
      'ftp://upsssc.gov.in/a.pdf',
      '',
    ]) {
      const resp = await handleOfficialFetchRequest(makeReq(bad), env);
      expect(resp.status).toBe(400);
      expect((await resp.json()).error).toBe('URL_NOT_ALLOWED');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns official PDF bytes with final URL and no-store headers', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.4\n%fake official pdf\n');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Last-Modified': 'Wed, 23 Dec 2026 08:00:00 GMT',
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const resp = await handleOfficialFetchRequest(makeReq(officialPdf), env);
    expect(resp.status).toBe(200);
    expect(resp.headers.get('X-Final-URL')).toBe(officialPdf);
    expect(resp.headers.get('Content-Type')).toBe('application/pdf');
    expect(resp.headers.get('Last-Modified')).toBe('Wed, 23 Dec 2026 08:00:00 GMT');
    expect(resp.headers.get('Cache-Control')).toBe('no-store');
    expect(resp.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await resp.arrayBuffer())).toEqual(bytes);

    const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe(officialPdf);
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('follow');
  });

  it('fails closed on offsite redirects, oversized responses, and upstream failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        url: 'https://evil.example/redirected.pdf',
        headers: new Headers({ 'Content-Type': 'application/pdf' }),
        arrayBuffer: async () => new TextEncoder().encode('%PDF-1.4').buffer,
      }),
    );
    const offsite = await handleOfficialFetchRequest(makeReq(officialPdf), env);
    expect(offsite.status).toBe(502);
    expect((await offsite.json()).error).toBe('UPSTREAM_REJECTED');

    const arrayBufferSpy = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        url: officialPdf,
        headers: new Headers({ 'Content-Length': String(15 * 1024 * 1024 + 1) }),
        arrayBuffer: arrayBufferSpy,
      }),
    );
    const tooLarge = await handleOfficialFetchRequest(makeReq(officialPdf), env);
    expect(tooLarge.status).toBe(413);
    expect((await tooLarge.json()).error).toBe('TOO_LARGE');
    expect(arrayBufferSpy).not.toHaveBeenCalled();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        url: officialPdf,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
      }),
    );
    const notFound = await handleOfficialFetchRequest(makeReq(officialPdf), env);
    expect(notFound.status).toBe(502);
    expect((await notFound.json()).error).toBe('UPSTREAM_REJECTED');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    const failed = await handleOfficialFetchRequest(makeReq(officialPdf), env);
    expect(failed.status).toBe(502);
    expect((await failed.json()).error).toBe('UPSTREAM_FETCH_FAILED');
  });
});
