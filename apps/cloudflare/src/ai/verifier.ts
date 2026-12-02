/**
 * Agent 5 — AI Verification & Fact-Checking Service.
 * Uses at most one primary provider and one optional fallback.
 * Never treats AI output as proof; cross-checks dates, numbers, and URLs against source text.
 */

import type { ExamUpdateRecord } from '../models/exam_update';
import { isOfficialDomainUrl } from '../sources/registry';

export interface AiCompletionRequest {
  readonly prompt: string;
  readonly maxTokens: number;
}

export interface AiCompletionResponse {
  readonly provider: 'gemini' | 'groq';
  readonly text: string;
}

export interface AiCompletionTransport {
  complete(provider: 'gemini' | 'groq', req: AiCompletionRequest): Promise<AiCompletionResponse>;
}

export interface AiVerificationResult {
  readonly providerUsed: 'gemini' | 'groq' | 'deterministic_fallback';
  readonly hindiSummary: string;
  readonly englishSummary: string;
  readonly extractedDates: readonly string[];
  readonly contradictions: readonly string[];
  readonly missingFields: readonly string[];
  readonly confidenceScore: number;
  readonly requiresManualReview: boolean;
}

interface ParsedAiJson {
  hindiSummary?: unknown;
  englishSummary?: unknown;
  extractedDates?: unknown;
  contradictions?: unknown;
  missingFields?: unknown;
  referencedUrls?: unknown;
  claimedVacancies?: unknown;
}

function buildDeterministicSummary(record: ExamUpdateRecord, sourceText: string): AiVerificationResult {
  const missingFields: string[] = [];
  if (!record.officialPublishedAt) missingFields.push('officialPublishedAt');
  if (!record.applicationDeadline && /recruit|advertisement|application/i.test(record.category)) {
    missingFields.push('applicationDeadline');
  }
  const dates = Array.from(sourceText.matchAll(/\b(?:\d{4}-\d{2}-\d{2}|\d{2}[./-]\d{2}[./-]\d{4})\b/g))
    .map(m => m[0])
    .slice(0, 8);

  const hindiSummary = `${record.organization} ने "${record.title}" (${record.examName}) से संबंधित आधिकारिक सूचना जारी की है। कृपया विस्तृत जानकारी के लिए आधिकारिक लिंक देखें।`;
  const englishSummary = `${record.organization} published an official update: ${record.title}. Verify exact dates on the official link.`;

  return {
    providerUsed: 'deterministic_fallback',
    hindiSummary,
    englishSummary,
    extractedDates: dates,
    contradictions: [],
    missingFields,
    confidenceScore: missingFields.length === 0 ? 0.78 : 0.62,
    requiresManualReview: true,
  };
}

export function crossCheckAiOutput(
  parsed: ParsedAiJson,
  record: ExamUpdateRecord,
  officialDomain: string,
  sourceText: string,
  providerUsed: 'gemini' | 'groq'
): AiVerificationResult {
  const contradictions: string[] = [];
  const missingFields: string[] = Array.isArray(parsed.missingFields)
    ? parsed.missingFields.filter((x): x is string => typeof x === 'string') : [];
  const extractedDates = Array.isArray(parsed.extractedDates)
    ? parsed.extractedDates.filter((x): x is string => typeof x === 'string') : [];

  // Fact-check 1: Any date claimed by AI must appear in source text or verified record dates
  for (const d of extractedDates) {
    const inSource = sourceText.includes(d) ||
      (record.officialPublishedAt?.startsWith(d) ?? false) ||
      (record.applicationDeadline?.startsWith(d) ?? false);
    if (!inSource) {
      contradictions.push(`UNVERIFIED_AI_DATE:${d}`);
    }
  }

  // Fact-check 2: Any URL returned by AI must match officialDomain
  if (Array.isArray(parsed.referencedUrls)) {
    for (const u of parsed.referencedUrls) {
      if (typeof u === 'string' && !isOfficialDomainUrl(u, officialDomain)) {
        contradictions.push(`UNVERIFIED_AI_URL:${u.slice(0, 80)}`);
      }
    }
  }

  // Fact-check 3: Any vacancy count claimed by AI must appear verbatim in sourceText
  if (typeof parsed.claimedVacancies === 'number' && Number.isFinite(parsed.claimedVacancies)) {
    if (!sourceText.includes(String(parsed.claimedVacancies))) {
      contradictions.push(`UNVERIFIED_VACANCY_COUNT:${parsed.claimedVacancies}`);
    }
  }

  if (Array.isArray(parsed.contradictions)) {
    for (const c of parsed.contradictions) {
      if (typeof c === 'string' && c.trim()) contradictions.push(c.trim());
    }
  }

  const hindiSummary = typeof parsed.hindiSummary === 'string' && parsed.hindiSummary.trim()
    ? parsed.hindiSummary.trim().slice(0, 1800)
    : `${record.organization}: ${record.title}`;
  const englishSummary = typeof parsed.englishSummary === 'string' && parsed.englishSummary.trim()
    ? parsed.englishSummary.trim().slice(0, 1800)
    : `${record.organization}: ${record.title}`;

  const hasIssues = contradictions.length > 0 || missingFields.length > 0;
  const confidenceScore = contradictions.length > 0 ? 0.35 : (missingFields.length > 0 ? 0.65 : 0.88);

  return {
    providerUsed,
    hindiSummary,
    englishSummary,
    extractedDates,
    contradictions,
    missingFields,
    confidenceScore,
    requiresManualReview: hasIssues || confidenceScore < 0.85,
  };
}

export async function verifyNoticeWithOptionalAi(params: {
  record: ExamUpdateRecord;
  officialDomain: string;
  sourceText: string;
  geminiConfigured: boolean;
  groqConfigured: boolean;
  transport?: AiCompletionTransport;
}): Promise<AiVerificationResult> {
  const { record, officialDomain, sourceText, geminiConfigured, groqConfigured, transport } = params;

  if (!transport || (!geminiConfigured && !groqConfigured)) {
    return buildDeterministicSummary(record, sourceText);
  }

  const providers: Array<'gemini' | 'groq'> = [];
  if (geminiConfigured) providers.push('gemini');
  if (groqConfigured) providers.push('groq');

  const prompt = JSON.stringify({
    task: 'Summarize verified Indian government exam notice in simple Hindi and concise English without inventing facts.',
    organization: record.organization,
    title: record.title,
    officialSourceUrl: record.officialSourceUrl,
    sourceText: sourceText.slice(0, 4000),
  });

  for (const provider of providers) {
    try {
      const resp = await transport.complete(provider, { prompt, maxTokens: 600 });
      const parsed = JSON.parse(resp.text) as ParsedAiJson;
      return crossCheckAiOutput(parsed, record, officialDomain, sourceText, provider);
    } catch {
      // Fall back to optional secondary provider or deterministic verifier
    }
  }

  return buildDeterministicSummary(record, sourceText);
}

export function compareCorrigendumWithPrior(
  priorText: string,
  corrigendumText: string
): { changedDatesDetected: boolean; priorDates: string[]; corrigendumDates: string[] } {
  const dateRe = /\b(?:\d{4}-\d{2}-\d{2}|\d{2}[./-]\d{2}[./-]\d{4})\b/g;
  const priorDates = Array.from(new Set(priorText.match(dateRe) ?? []));
  const corrigendumDates = Array.from(new Set(corrigendumText.match(dateRe) ?? []));
  const changedDatesDetected = corrigendumDates.some(d => !priorDates.includes(d));
  return { changedDatesDetected, priorDates, corrigendumDates };
}
