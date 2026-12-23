import { describe, expect, it, vi } from 'vitest';
import {
  buildTelegramCaption,
  canonicalTopicKey,
  cleanRawTitle,
  fetchExtraApiLinks,
  isGenericAnchor,
  isOfficialUrl,
  isSleepHoursIst,
  isStalePreTodayNotice,
  parseSummaryJson,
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

  it('F-05 & F-20: enforces 2-4 minute pacing bounds, 8-min workflow lease, and fail-closed portal governance', async () => {
    expect(PACING_CONFIG.DEFAULT_BASE_GAP_MS).toBeGreaterThanOrEqual(120_000);
    expect((PACING_CONFIG.DEFAULT_BASE_GAP_MS + PACING_CONFIG.DEFAULT_JITTER_MAX_MS)).toBeLessThanOrEqual(240_000);
    expect(PACING_CONFIG.DISPATCH_LEASE_TTL_MS).toBeGreaterThanOrEqual(60_000);
    expect(PACING_CONFIG.GITHUB_WORKFLOW_LEASE_TTL_MS).toBeGreaterThanOrEqual(480_000);

    const unverified = await evaluatePortalAuthorization(undefined, 'unverified_expansion_portal');
    expect(unverified.authorized).toBe(false);
    expect(unverified.authorizationStatus).toBe('unverified');

    const protectedPortal = await evaluatePortalAuthorization(undefined, 'ssc');
    expect(protectedPortal.authorized).toBe(true);
    expect(protectedPortal.authorizationStatus).toBe('protected_approved');
  });
});
