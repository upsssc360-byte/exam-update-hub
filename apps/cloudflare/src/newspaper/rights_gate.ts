/**
 * Newspaper Intelligence Rights-Aware Foundation & Hard Publication Gate.
 * Metadata precheck only: mode A remains blocked until rights and cumulative quotas are enforced.
 * Mode B eligibility cannot prove originality, relevance, permission, or human approval.
 */

export type NewspaperId = 'the_hindu' | 'dainik_jagran' | 'hindustan';

export type DistributionMode = 'mode_a_licensed_pages' | 'mode_b_original_digest';

export interface NewspaperDailyQuota {
  readonly newspaperId: NewspaperId;
  readonly displayName: string;
  readonly maxSelectedPages: number;
}

export const NEWSPAPER_DAILY_TARGETS: Readonly<Record<NewspaperId, NewspaperDailyQuota>> = {
  the_hindu: { newspaperId: 'the_hindu', displayName: 'The Hindu', maxSelectedPages: 3 },
  dainik_jagran: { newspaperId: 'dainik_jagran', displayName: 'Dainik Jagran', maxSelectedPages: 4 },
  hindustan: { newspaperId: 'hindustan', displayName: 'Hindustan', maxSelectedPages: 1 },
};

export const DAILY_PAGE_TARGET_TOTAL = 8;
export const DIGEST_HEADLINE_MIN = 5;
export const DIGEST_HEADLINE_MAX = 6;

export interface WrittenRightsEvidence {
  readonly id: string;
  readonly newspaperId: NewspaperId;
  readonly publisherEntity: string;
  readonly territory: string;
  readonly intendedAudience: string;
  readonly allowedPages: readonly number[];
  readonly explicitRedistributionGranted: boolean;
  readonly personalSubscriptionOnly: boolean;
  readonly evidenceDocumentRef: string;
  readonly verifiedBy: string;
  readonly verifiedAt: string;
  readonly expiresAt: string;
}

export interface DigestHeadline {
  readonly headline: string;
  readonly originalSummary: string;
  readonly sourceName: string;
  readonly sourceUrl: string;
  readonly relevanceTopic: string;
}

export interface NewspaperPublicationRequest {
  readonly mode: DistributionMode;
  readonly newspaperId: NewspaperId;
  readonly editionDate: string; // YYYY-MM-DD
  readonly selectedPages: readonly number[];
  readonly digestHeadlines: readonly DigestHeadline[];
  readonly includesFullArticleText: boolean;
  readonly includesPageImages: boolean;
  readonly evaluatedAt: string; // UTC ISO
}

export interface PublicationGateResult {
  readonly allowed: boolean;
  readonly mode: DistributionMode;
  readonly reason: string;
}

export function evaluateNewspaperPublicationGate(
  request: NewspaperPublicationRequest,
  rightsRegistry: readonly WrittenRightsEvidence[]
): PublicationGateResult {
  if (request.mode !== 'mode_a_licensed_pages' && request.mode !== 'mode_b_original_digest') {
    return { allowed: false, mode: request.mode, reason: 'INVALID_MODE' };
  }
  const date = request.editionDate;
  const parsedDate = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00.000Z`) : new Date(NaN);
  if (!Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0,10) !== date) {
    return { allowed: false, mode: request.mode, reason: 'INVALID_EDITION_DATE' };
  }
  if (typeof request.evaluatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(request.evaluatedAt) || !Number.isFinite(Date.parse(request.evaluatedAt))) {
    return { allowed: false, mode: request.mode, reason: 'INVALID_EVALUATION_TIME' };
  }
  if (!Object.hasOwn(NEWSPAPER_DAILY_TARGETS, request.newspaperId) || !Array.isArray(request.selectedPages) || !Array.isArray(request.digestHeadlines) ||
      typeof request.includesPageImages !== 'boolean' || typeof request.includesFullArticleText !== 'boolean' || !Array.isArray(rightsRegistry)) {
    return { allowed: false, mode: request.mode, reason: 'INVALID_REQUEST' };
  }
  const quota = NEWSPAPER_DAILY_TARGETS[request.newspaperId];
  if (request.selectedPages.some(p => !Number.isSafeInteger(p) || p < 1) || new Set(request.selectedPages).size !== request.selectedPages.length) {
    return { allowed: false, mode: request.mode, reason: 'INVALID_PAGE_SELECTION' };
  }
  if (request.selectedPages.length > quota.maxSelectedPages) {
    return { allowed: false, mode: request.mode, reason: 'EXCEEDS_PER_NEWSPAPER_PAGE_LIMIT' };
  }
  if (request.mode === 'mode_a_licensed_pages') {
    // Caller-supplied evidence is not verified rights, and a per-request count is
    // not a cumulative daily quota. No image publisher is allowed yet.
    return { allowed: false, mode: request.mode, reason: 'LICENSE_AND_DAILY_QUOTA_ENFORCEMENT_NOT_IMPLEMENTED' };
  }
  if (request.selectedPages.length !== 0) {
    return { allowed: false, mode: request.mode, reason: 'MODE_B_PROHIBITS_PAGE_SELECTION' };
  }

  // Mode B — Original News Digest
  if (request.includesPageImages || request.includesFullArticleText) {
    return { allowed: false, mode: request.mode, reason: 'MODE_B_PROHIBITS_PAGE_IMAGES_OR_FULL_ARTICLES' };
  }
  if (request.digestHeadlines.length < DIGEST_HEADLINE_MIN || request.digestHeadlines.length > DIGEST_HEADLINE_MAX) {
    return { allowed: false, mode: request.mode, reason: 'DIGEST_HEADLINE_COUNT_OUT_OF_RANGE' };
  }
  for (const item of request.digestHeadlines) {
    if (!item || typeof item.headline !== 'string' || typeof item.originalSummary !== 'string' || typeof item.sourceName !== 'string' ||
        typeof item.relevanceTopic !== 'string' || !item.headline.trim() || !item.originalSummary.trim() || !item.sourceName.trim() || !item.relevanceTopic.trim()) {
      return { allowed: false, mode: request.mode, reason: 'INCOMPLETE_DIGEST_ATTRIBUTION' };
    }
    try {
      const parsed = new URL(item.sourceUrl);
      if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
        return { allowed: false, mode: request.mode, reason: 'INVALID_SOURCE_URL' };
      }
    } catch {
      return { allowed: false, mode: request.mode, reason: 'INVALID_SOURCE_URL' };
    }
    if (item.originalSummary.length > 400) {
      return { allowed: false, mode: request.mode, reason: 'SUMMARY_TOO_LONG_RISK_OF_REPRODUCTION' };
    }
  }
  return { allowed: true, mode: request.mode, reason: 'DIGEST_METADATA_ONLY_REQUIRES_HUMAN_REVIEW' };
}
