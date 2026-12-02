import { describe, expect, it } from 'vitest';
import { compareCorrigendumWithPrior, createHttpAiTransport, verifyNoticeWithOptionalAi, type AiCompletionTransport } from '../../apps/cloudflare/src/ai/verifier';
import { extractPdfContent, isApplicationWindowExpired, MAX_PDF_BYTES } from '../../apps/cloudflare/src/extraction/pdf_extractor';
import type { ExamUpdateRecord } from '../../apps/cloudflare/src/models/exam_update';
import { ALL_SOURCE_SECTIONS, type SectionMapping, type SourceProfile, type SourceSectionKey } from '../../apps/cloudflare/src/sources/registry';

function makeProfile(): SourceProfile {
  const sections = {} as Record<SourceSectionKey, SectionMapping>;
  for (const key of ALL_SOURCE_SECTIONS) {
    sections[key] = { section: key, url: null, status: 'UNKNOWN', extractionMethod: 'unselected', selectorOrPattern: null, pageTitle: null, evidence: null };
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
    pdfLocations: [],
    navigationMappings: [],
    extractionMethod: 'pdf',
    updateFrequencyMinutes: 60,
    lastVerifiedAt: '2026-12-02T05:00:00.000Z',
    lastSuccessfulVerificationAt: '2026-12-02T05:00:00.000Z',
    verificationStatus: 'PARTIAL',
    knownRestrictions: [],
    failurePolicy: 'disable_and_reverify',
    degradedReason: null,
    testCaseIds: [],
    enabled: false,
  };
}

const sampleRecord: ExamUpdateRecord = {
  id: 'upd-test-1',
  sourceId: 'upsssc',
  organization: 'UPSSSC',
  examName: 'Lekhpal',
  category: 'new_recruitment',
  title: 'Advt No. 01/2026 Lekhpal Recruitment',
  officialSourceUrl: 'https://upsssc.gov.in/',
  officialPublishedAt: '2026-12-01T00:00:00.000Z',
  firstDetectedAt: '2026-12-02T05:00:00.000Z',
  lastCheckedAt: '2026-12-02T05:00:00.000Z',
  lastModifiedAt: null,
  applicationDeadline: '2026-12-25T00:00:00.000Z',
  documentUrl: 'https://upsssc.gov.in/advt01.pdf',
  verificationStatus: 'VERIFICATION_PENDING',
  confidence: { score: 0.9, basis: 'official_pdf', evidenceNotes: 'Fixture' },
  contentHash: 'a'.repeat(64),
  deduplicationKey: 'upsssc:new_recruitment:2026-12-01:advt01',
  sourceAdapterId: 'upsssc-pdf',
  auditMetadata: { createdBy: 'test', approvedBy: null, approvedAt: null, conflictFlags: [], version: 1, supersedesId: null, supersededById: null },
};

describe('Agent 3 & 5: PDF extraction & AI fact-checking', () => {
  it('extracts reference number, dates, explicit vacancies, and detects expired windows', async () => {
    const pdfContent = [
      '%PDF-1.7',
      '1 0 obj << /Title (UPSSSC Lekhpal Recruitment 2026) /CreationDate (D:20261201090000) >> endobj',
      'BT (Advt. No.: 01/2026 Start Date: 2026-12-02 Last Date: 2026-12-25 Exam Date: 2027-02-14 Total Vacancies: 4500 Essential Qualification: 12th Pass with PET) Tj ET',
      '%%EOF',
    ].join('\n');
    const res = await extractPdfContent(makeProfile(), 'https://upsssc.gov.in/advt01.pdf', new TextEncoder().encode(pdfContent), '2026-12-10T00:00:00.000Z');
    expect(res.validPdf).toBe(true);
    expect(res.referenceNumber).toBe('01/2026');
    expect(res.applicationStartDate).toBe('2026-12-02T00:00:00.000Z');
    expect(res.applicationDeadline).toBe('2026-12-25T00:00:00.000Z');
    expect(res.examDate).toBe('2027-02-14T00:00:00.000Z');
    expect(res.totalVacancies).toBe(4500);
    expect(res.eligibilitySummary).toContain('12th Pass');
    expect(res.isExpired).toBe(false);
    expect(isApplicationWindowExpired(res.applicationDeadline, '2026-12-28T00:00:00.000Z')).toBe(true);
  });

  it('falls back to deterministic verification when AI keys are missing', async () => {
    const res = await verifyNoticeWithOptionalAi({
      record: sampleRecord,
      officialDomain: 'upsssc.gov.in',
      sourceText: 'Advt 01/2026 Last Date: 2026-12-25',
      geminiConfigured: false,
      groqConfigured: false,
    });
    expect(res.providerUsed).toBe('deterministic_fallback');
    expect(res.hindiSummary).toContain('UPSSSC');
    expect(res.requiresManualReview).toBe(true);
  });

  it('flags fabricated dates, off-domain URLs, and unverified vacancies emitted by AI', async () => {
    const transport: AiCompletionTransport = {
      async complete() {
        return {
          provider: 'gemini',
          text: JSON.stringify({
            hindiSummary: 'UPSSSC ने भर्ती निकाली है।',
            englishSummary: 'UPSSSC recruitment',
            extractedDates: ['2026-12-31'], // not in source!
            referencedUrls: ['https://fake-portal.example.com/apply'],
            claimedVacancies: 9999, // not in source!
            missingFields: [],
          }),
        };
      },
    };
    const res = await verifyNoticeWithOptionalAi({
      record: sampleRecord,
      officialDomain: 'upsssc.gov.in',
      sourceText: 'Advt 01/2026 Total Vacancies: 4500 Last Date: 2026-12-25',
      geminiConfigured: true,
      groqConfigured: false,
      transport,
    });
    expect(res.providerUsed).toBe('gemini');
    expect(res.requiresManualReview).toBe(true);
    expect(res.contradictions.some(c => c.startsWith('UNVERIFIED_AI_DATE'))).toBe(true);
    expect(res.contradictions.some(c => c.startsWith('UNVERIFIED_AI_URL'))).toBe(true);
    expect(res.contradictions.some(c => c.startsWith('UNVERIFIED_VACANCY_COUNT'))).toBe(true);
  });

  it('detects date changes between original notice and corrigendum', () => {
    const diff = compareCorrigendumWithPrior('Last Date: 2026-12-25', 'Corrigendum: Last Date extended to 2027-01-05');
    expect(diff.changedDatesDetected).toBe(true);
    expect(diff.corrigendumDates).toContain('2027-01-05');
  });

  it('rejects oversized PDFs and flags FlateDecode compressed streams honestly', async () => {
    const tooBig = new Uint8Array(MAX_PDF_BYTES + 10);
    const bigRes = await extractPdfContent(makeProfile(), 'https://upsssc.gov.in/huge.pdf', tooBig, '2026-12-02T05:00:00.000Z');
    expect(bigRes.validPdf).toBe(false);
    expect(bigRes.failureReason).toBe('PDF_TOO_LARGE');

    const flatePdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj << /Filter /FlateDecode /Length 12 >> stream\nbinary\nendstream\n%%EOF');
    const flateRes = await extractPdfContent(makeProfile(), 'https://upsssc.gov.in/compressed.pdf', flatePdf, '2026-12-02T05:00:00.000Z');
    expect(flateRes.validPdf).toBe(true);
    expect(flateRes.compressedStreamDetected).toBe(true);
    expect(flateRes.hasExtractableText).toBe(false);
  });

  it('uses Gemini HTTP transport header auth, falls back to Groq on outage, and handles malformed JSON', async () => {
    let calls = 0;
    const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls++;
      const u = String(url);
      if (u.includes('generativelanguage.googleapis.com')) {
        expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('gem-test');
        expect(u).not.toContain('gem-test');
        return new Response('upstream error', { status: 500 });
      }
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ hindiSummary: 'UPSSSC सूचना', englishSummary: 'Notice', extractedDates: ['2026-12-25'], missingFields: [] }) } }],
      }), { status: 200 });
    }) as typeof fetch;

    const transport = createHttpAiTransport({ geminiApiKey: 'gem-test', groqApiKey: 'groq-test', fetchImpl: mockFetch });
    const res = await verifyNoticeWithOptionalAi({
      record: sampleRecord,
      officialDomain: 'upsssc.gov.in',
      sourceText: 'Last Date: 2026-12-25',
      geminiConfigured: true,
      groqConfigured: true,
      transport,
    });
    expect(calls).toBe(2);
    expect(res.providerUsed).toBe('groq');
    expect(res.aiVerified).toBe(true);

    const badFetch = (async () => new Response('not-json', { status: 200 })) as typeof fetch;
    const brokenTransport = createHttpAiTransport({ geminiApiKey: 'gem-test', fetchImpl: badFetch });
    const fallback = await verifyNoticeWithOptionalAi({
      record: sampleRecord,
      officialDomain: 'upsssc.gov.in',
      sourceText: 'Last Date: 2026-12-25',
      geminiConfigured: true,
      groqConfigured: false,
      transport: brokenTransport,
    });
    expect(fallback.providerUsed).toBe('deterministic_fallback');
    expect(fallback.aiVerified).toBe(false);
  });
});
