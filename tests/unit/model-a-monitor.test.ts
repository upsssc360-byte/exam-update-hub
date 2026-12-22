import { describe, expect, it } from 'vitest';
import {
  buildTelegramCaption,
  canonicalTopicKey,
  cleanRawTitle,
  isGenericAnchor,
  isSleepHoursIst,
  isStalePreTodayNotice,
  parseSummaryJson,
  selectPortalsForMinute,
} from '../../apps/cloudflare/src/live/model_a_monitor';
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
    // Delayed recruitments (2016/2020/2022/2024/2025) must NOT be rejected by bare advt year alone
    expect(isStalePreTodayNotice('BSSC Advt 2016 Final Selection List', 'https://bssc.bihar.gov.in/list.pdf', '', now)).toBe(false);
    // 2025 recruitment advt notices published in 2026 must pass to PDF/Vision date checks
    expect(isStalePreTodayNotice('Advt 02-Exam/2025 Lekhpal Joining Letter', 'https://upsssc.gov.in/notice.pdf', '', now)).toBe(false);
    expect(isStalePreTodayNotice('Notice', 'https://uppsc.up.nic.in/a.pdf', 'Dated: 04.12.2026', now)).toBe(true);
    expect(isStalePreTodayNotice('Result 18-12-2026', 'https://ssc.gov.in/18122026.pdf', '', now)).toBe(false);
    expect(isStalePreTodayNotice('Exam Schedule 25-12-2026', 'https://ssc.gov.in/exam.pdf', '', now)).toBe(false);
  });
});
