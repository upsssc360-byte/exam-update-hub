import { describe, expect, it } from 'vitest';
import {
  createHttpAiTransport,
  DEFAULT_GEMINI_FREE_MODELS,
  DEFAULT_GROQ_FREE_MODELS,
  selectFreeGeminiModelsFromCatalog,
  selectFreeGroqModelsFromCatalog,
  verifyNoticeWithOptionalAi,
} from '../../apps/cloudflare/src/ai/verifier';
import type { ExamUpdateRecord } from '../../apps/cloudflare/src/models/exam_update';
import {
  evaluateSourcePollDue,
  isExamRelevantNotice,
  isMorningWakeUpSweepIst,
  isWithinQuietHoursIst,
  resolveSourcePollingTier,
} from '../../apps/cloudflare/src/scheduler/tiered_schedule';
import {
  CHANNEL_JOIN_FOOTER_HTML,
  renderConciseChannelNoticeHtml,
  renderTelegramPostHtml,
} from '../../apps/cloudflare/src/telegram/templates';

const sampleRecord: ExamUpdateRecord = {
  id: 'upd-tier-1',
  sourceId: 'upsssc',
  organization: 'UPSSSC',
  examName: 'AGTA 2026',
  category: 'admit_card',
  title: 'UPSSSC AGTA Admit Card Released',
  officialSourceUrl: 'https://upsssc.gov.in/',
  officialPublishedAt: '2026-12-17T06:00:00.000Z',
  firstDetectedAt: '2026-12-17T06:05:00.000Z',
  lastCheckedAt: '2026-12-17T06:05:00.000Z',
  lastModifiedAt: null,
  applicationDeadline: null,
  documentUrl: 'https://upsssc.gov.in/agta-admit-card.pdf',
  verificationStatus: 'VERIFIED',
  confidence: { score: 0.95, basis: 'official_pdf', evidenceNotes: 'Fixture' },
  contentHash: 'b'.repeat(64),
  deduplicationKey: 'upsssc:admit_card:2026-12-17:agta',
  sourceAdapterId: 'upsssc-pdf',
  auditMetadata: { createdBy: 'test', approvedBy: 'owner', approvedAt: '2026-12-17T06:06:00.000Z', conflictFlags: [], version: 1, supersedesId: null, supersededById: null },
};

describe('Tiered polling schedule, IST quiet hours, and non-exam filter', () => {
  it('assigns Tier 1 (10m), Tier 2 (40m), and Tier 3 (80m) accurately', () => {
    expect(resolveSourcePollingTier('upsssc')).toBe('tier1_fast_10m');
    expect(resolveSourcePollingTier('ssc')).toBe('tier1_fast_10m');
    expect(resolveSourcePollingTier('bpsc')).toBe('tier2_medium_40m');
    expect(resolveSourcePollingTier('allahabad_hc')).toBe('tier2_medium_40m');
    expect(resolveSourcePollingTier('sikkim_psc')).toBe('tier3_slow_80m');
  });

  it('sleeps during 23:00–05:00 IST and runs wake-up sweep at 05:00 IST', () => {
    // 23:30 IST = 18:00 UTC
    const nightIst = new Date('2026-12-17T18:00:00.000Z');
    expect(isWithinQuietHoursIst(nightIst)).toBe(true);
    expect(evaluateSourcePollDue({ sourceId: 'upsssc', nowUtc: nightIst }).shouldPoll).toBe(false);
    expect(evaluateSourcePollDue({ sourceId: 'upsssc', nowUtc: nightIst }).reason).toBe('quiet_hours_sleep');

    // 04:30 IST = 23:00 UTC (previous day)
    const earlyMorningIst = new Date('2026-12-16T23:00:00.000Z');
    expect(isWithinQuietHoursIst(earlyMorningIst)).toBe(true);

    // 05:05 IST = 23:35 UTC (previous day) -> wake-up sweep!
    const wakeUpIst = new Date('2026-12-16T23:35:00.000Z');
    expect(isWithinQuietHoursIst(wakeUpIst)).toBe(false);
    expect(isMorningWakeUpSweepIst(wakeUpIst)).toBe(true);
    const sweep = evaluateSourcePollDue({
      sourceId: 'sikkim_psc',
      nowUtc: wakeUpIst,
      lastCheckedAtUtc: new Date('2026-12-16T23:25:00.000Z'),
    });
    expect(sweep.shouldPoll).toBe(true);
    expect(sweep.reason).toBe('morning_wakeup_sweep');

    // 11:00 IST = 05:30 UTC -> standard tier interval
    const dayIst = new Date('2026-12-17T05:30:00.000Z');
    const due10m = evaluateSourcePollDue({
      sourceId: 'upsssc',
      nowUtc: dayIst,
      lastCheckedAtUtc: new Date('2026-12-17T05:19:00.000Z'),
    });
    expect(due10m.shouldPoll).toBe(true);
    expect(due10m.intervalMinutes).toBe(10);

    const notDue40m = evaluateSourcePollDue({
      sourceId: 'bpsc',
      nowUtc: dayIst,
      lastCheckedAtUtc: new Date('2026-12-17T05:10:00.000Z'),
    });
    expect(notDue40m.shouldPoll).toBe(false);
    expect(notDue40m.intervalMinutes).toBe(40);
  });

  it('filters out tenders and officer transfers while keeping exam notices', () => {
    expect(isExamRelevantNotice('E-Tender Notice for Office Stationery Supply')).toBe(false);
    expect(isExamRelevantNotice('Transfer Order of Deputy Directors 2026')).toBe(false);
    expect(isExamRelevantNotice('निविदा सूचना: वाहन किराये हेतु')).toBe(false);
    expect(isExamRelevantNotice('UPSSSC Lekhpal Mains Admit Card 2026')).toBe(true);
    expect(isExamRelevantNotice('SSC CGL 2026 Final Result and Cut-off Marks')).toBe(true);
    expect(isExamRelevantNotice('Allahabad High Court Order on 69000 Teacher Recruitment')).toBe(true);
  });
});

describe('AI free-tier auto-model discovery and rotation', () => {
  it('rotates to live-discovered free Gemini model when hardcoded models return 404', async () => {
    const requestedUrls: string[] = [];
    const mockFetch = (async (url: string | URL | Request) => {
      const u = String(url);
      requestedUrls.push(u);
      if (u.endsWith('/v1beta/models')) {
        return new Response(JSON.stringify({
          models: [
            { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] },
            { name: 'models/gemini-4.2-flash', supportedGenerationMethods: ['generateContent'] },
          ],
        }), { status: 200 });
      }
      if (u.includes('gemini-4.2-flash:generateContent')) {
        return new Response(JSON.stringify({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  hindiSummary: 'UPSSSC AGTA प्रवेश पत्र जारी।',
                  englishSummary: 'UPSSSC AGTA Admit Card released.',
                  extractedDates: ['2026-12-17'],
                  missingFields: [],
                }),
              }],
            },
          }],
        }), { status: 200 });
      }
      return new Response('model retired', { status: 404 });
    }) as typeof fetch;

    expect(DEFAULT_GEMINI_FREE_MODELS.length).toBeGreaterThanOrEqual(2);
    expect(DEFAULT_GROQ_FREE_MODELS.length).toBeGreaterThanOrEqual(2);

    const transport = createHttpAiTransport({
      geminiApiKey: 'gem-key-1',
      geminiModels: ['gemini-old-retired'],
      fetchImpl: mockFetch,
    });
    const res = await verifyNoticeWithOptionalAi({
      record: sampleRecord,
      officialDomain: 'upsssc.gov.in',
      sourceText: 'UPSSSC AGTA Admit Card 2026-12-17',
      geminiConfigured: true,
      groqConfigured: false,
      transport,
    });
    expect(res.providerUsed).toBe('gemini');
    expect(res.modelUsed).toBe('gemini-4.2-flash');
    expect(res.aiVerified).toBe(true);
    expect(requestedUrls.some(u => u.endsWith('/v1beta/models'))).toBe(true);
  });

  it('rotates across backup API keys on HTTP 429 rate limit', async () => {
    const usedKeys: string[] = [];
    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const key = (init?.headers as Record<string, string>)['x-goog-api-key'];
      usedKeys.push(key);
      if (key === 'gem-primary') {
        return new Response('rate limit', { status: 429 });
      }
      return new Response(JSON.stringify({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                hindiSummary: 'एडमिट कार्ड जारी',
                englishSummary: 'Admit card out',
                extractedDates: ['2026-12-17'],
                missingFields: [],
              }),
            }],
          },
        }],
      }), { status: 200 });
    }) as typeof fetch;

    const transport = createHttpAiTransport({
      geminiApiKey: 'gem-primary',
      geminiApiKeys: ['gem-backup-1'],
      geminiModels: ['gemini-3.8-flash'],
      fetchImpl: mockFetch,
    });
    const res = await verifyNoticeWithOptionalAi({
      record: sampleRecord,
      officialDomain: 'upsssc.gov.in',
      sourceText: '2026-12-17',
      geminiConfigured: true,
      groqConfigured: false,
      transport,
    });
    expect(usedKeys).toEqual(['gem-primary', 'gem-backup-1']);
    expect(res.aiVerified).toBe(true);
  });

  it('selects only current Dec 2026 free-tier models from provider catalogs', () => {
    expect(DEFAULT_GEMINI_FREE_MODELS[0]).toBe('gemini-3.8-flash');
    expect(DEFAULT_GEMINI_FREE_MODELS).toContain('gemini-4-hydrogen');
    expect(DEFAULT_GEMINI_FREE_MODELS).toContain('gemma-4');
    expect(DEFAULT_GROQ_FREE_MODELS).toEqual([
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
      'qwen/qwen3.8-27b',
    ]);

    const gem = selectFreeGeminiModelsFromCatalog([
      { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-embedding-2', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemma-4', supportedGenerationMethods: ['generateContent'] },
    ]);
    expect(gem).toEqual(['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemma-4']);

    const groq = selectFreeGroqModelsFromCatalog([
      { id: 'whisper-large-v3-turbo', active: true },
      { id: 'openai/gpt-oss-safeguard-20b', active: true },
      { id: 'meta-llama/llama-prompt-guard-2-86m', active: true },
      { id: 'qwen/qwen3.8-27b', active: true },
      { id: 'openai/gpt-oss-20b', active: true },
      { id: 'openai/gpt-oss-120b', active: true },
      { id: 'llama-retired', active: false },
    ]);
    expect(groq).toEqual([
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
      'qwen/qwen3.8-27b',
    ]);
  });

  it('includes Join Now @examupdatehub1 footer and hashtags in Telegram messages', () => {
    const full = renderTelegramPostHtml({ record: sampleRecord });
    const concise = renderConciseChannelNoticeHtml({ record: sampleRecord });
    expect(full).toContain(CHANNEL_JOIN_FOOTER_HTML);
    expect(full).toContain('#UPSSSC');
    expect(concise).toContain('Join Now:');
    expect(concise).toContain('@examupdatehub1');
  });
});
