/**
 * Agent 3 — PDF Text & Structured Fact Extraction (Cloudflare Workers compatible).
 * Uses pure Web APIs (TextDecoder, crypto.subtle). Enforces 5 MiB memory/CPU bound.
 * Extracts uncompressed literal text operators (Tj/TJ) and PDF metadata; flags
 * compressed/scanned FlateDecode streams honestly for manual or external-worker review.
 */

import type { SourceProfile } from '../sources/registry';
import { isOfficialDomainUrl } from '../sources/registry';

export const MAX_PDF_BYTES = 5 * 1024 * 1024; // 5 MiB Worker memory guard

export interface PdfExtractionResult {
  readonly validPdf: boolean;
  readonly sourceId: string;
  readonly documentUrl: string;
  readonly sha256: string;
  readonly title: string | null;
  readonly referenceNumber: string | null;
  readonly officialPublishedAt: string | null;
  readonly applicationStartDate: string | null;
  readonly applicationDeadline: string | null;
  readonly examDate: string | null;
  readonly totalVacancies: number | null;
  readonly eligibilitySummary: string | null;
  readonly extractedText: string;
  readonly hasExtractableText: boolean;
  readonly compressedStreamDetected: boolean;
  readonly isExpired: boolean;
  readonly failureReason: string | null;
}

function toIsoDate(raw: string): string | null {
  const iso = raw.match(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}T00:00:00.000Z`;
  const dmy = raw.match(/\b(0[1-9]|[12]\d|3[01])[./-](0[1-9]|1[0-2])[./-](20\d{2})\b/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}T00:00:00.000Z`;
  return null;
}

function extractTextOperators(latin1: string): string {
  const chunks: string[] = [];
  const tjMatches = latin1.matchAll(/\(([^()\\]{2,300})\)\s*Tj/g);
  for (const m of tjMatches) chunks.push(m[1]);
  const tjArrayMatches = latin1.matchAll(/\[([\s\S]{2,500}?)\]\s*TJ/g);
  for (const arr of tjArrayMatches) {
    for (const inner of arr[1].matchAll(/\(([^()\\]{1,200})\)/g)) {
      chunks.push(inner[1]);
    }
  }
  return chunks.join(' ').replace(/\s+/g, ' ').trim();
}

export function isApplicationWindowExpired(deadlineIso: string | null, nowIso: string): boolean {
  if (!deadlineIso) return false;
  const deadlineMs = Date.parse(deadlineIso);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(deadlineMs) || Number.isNaN(nowMs)) return false;
  return nowMs > deadlineMs;
}

export async function extractPdfContent(
  profile: SourceProfile,
  documentUrl: string,
  bytes: Uint8Array,
  nowIso: string
): Promise<PdfExtractionResult> {
  const emptyFail = (sha256: string, failureReason: string): PdfExtractionResult => ({
    validPdf: false,
    sourceId: profile.id,
    documentUrl,
    sha256,
    title: null,
    referenceNumber: null,
    officialPublishedAt: null,
    applicationStartDate: null,
    applicationDeadline: null,
    examDate: null,
    totalVacancies: null,
    eligibilitySummary: null,
    extractedText: '',
    hasExtractableText: false,
    compressedStreamDetected: false,
    isExpired: false,
    failureReason,
  });

  if (!profile.officialDomain || !isOfficialDomainUrl(documentUrl, profile.officialDomain, profile.allowedSubdomains)) {
    return emptyFail('', 'OFF_DOMAIN_PDF_URL');
  }

  if (bytes.byteLength > MAX_PDF_BYTES) {
    return emptyFail('', 'PDF_TOO_LARGE');
  }

  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  const sha256 = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  const raw = new TextDecoder('latin1').decode(bytes);

  if (!raw.startsWith('%PDF-1.') && !raw.startsWith('%PDF-2.')) {
    return emptyFail(sha256, 'INVALID_PDF_HEADER');
  }

  const title = raw.match(/\/Title\s*\(([^)]{1,200})\)/)?.[1]?.trim() ?? null;
  const creationMatch = raw.match(/\/CreationDate\s*\(D:(\d{4})(\d{2})(\d{2})/);
  const metadataDate = creationMatch ? `${creationMatch[1]}-${creationMatch[2]}-${creationMatch[3]}T00:00:00.000Z` : null;

  const compressedStreamDetected = /\/FlateDecode\b/.test(raw);
  const extractedText = extractTextOperators(raw);
  const hasExtractableText = extractedText.length > 0;
  const combined = `${title ?? ''} ${extractedText}`.trim();

  const refMatch = combined.match(/\b(?:Advt\.?\s*No\.?|Advertisement\s*No\.?|Notification\s*No\.?|F\.?\s*No\.?)\s*[:.-]?\s*([A-Za-z0-9/_-]{3,40})/i);
  const pubMatch = combined.match(/(?:Date\s*of\s*Publication|Published\s*On|Dated)\s*[:.-]?\s*(\d{2,4}[./-]\d{2}[./-]\d{2,4})/i);
  const startMatch = combined.match(/(?:Start\s*Date|Opening\s*Date|Commencement\s*of\s*Online\s*Application)\s*[:.-]?\s*(\d{2,4}[./-]\d{2}[./-]\d{2,4})/i);
  const deadlineMatch = combined.match(/(?:Last\s*Date|Closing\s*Date|Application\s*Deadline)\s*[:.-]?\s*(\d{2,4}[./-]\d{2}[./-]\d{2,4})/i);
  const examMatch = combined.match(/(?:Date\s*of\s*Exam(?:ination)?|Exam\s*Date)\s*[:.-]?\s*(\d{2,4}[./-]\d{2}[./-]\d{2,4})/i);
  const vacancyMatch = combined.match(/(?:Total\s*Vacancies|No\.?\s*of\s*Posts|Vacancies)\s*[:.-]?\s*(\d{1,6})\b/i);
  const eligibilityMatch = combined.match(/(?:Essential\s*Qualification|Eligibility)\s*[:.-]?\s*([^.;\n]{5,140})/i);

  const officialPublishedAt = (pubMatch ? toIsoDate(pubMatch[1]) : null) ?? metadataDate;
  const applicationDeadline = deadlineMatch ? toIsoDate(deadlineMatch[1]) : null;

  return {
    validPdf: true,
    sourceId: profile.id,
    documentUrl,
    sha256,
    title,
    referenceNumber: refMatch ? refMatch[1] : null,
    officialPublishedAt,
    applicationStartDate: startMatch ? toIsoDate(startMatch[1]) : null,
    applicationDeadline,
    examDate: examMatch ? toIsoDate(examMatch[1]) : null,
    totalVacancies: vacancyMatch ? Number(vacancyMatch[1]) : null,
    eligibilitySummary: eligibilityMatch ? eligibilityMatch[1].trim() : null,
    extractedText,
    hasExtractableText,
    compressedStreamDetected,
    isExpired: isApplicationWindowExpired(applicationDeadline, nowIso),
    failureReason: null,
  };
}
