/**
 * Newspaper Intelligence Rights-Aware Foundation & Hard Publication Gate.
 * Mode A (Licensed Page Distribution) is hard-blocked without explicit written rights evidence.
 * Mode B (Original News Digest) permits only short original summaries + permissible links.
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(request.editionDate)) {
    return { allowed: false, mode: request.mode, reason: 'INVALID_EDITION_DATE' };
  }

  const quota = NEWSPAPER_DAILY_TARGETS[request.newspaperId];
  if (request.selectedPages.length > quota.maxSelectedPages) {
    return { allowed: false, mode: request.mode, reason: 'EXCEEDS_PER_NEWSPAPER_PAGE_LIMIT' };
  }

  if (request.mode === 'mode_a_licensed_pages') {
    const match = rightsRegistry.find(r =>
      r.newspaperId === request.newspaperId &&
      r.explicitRedistributionGranted === true &&
      r.personalSubscriptionOnly === false &&
      Boolean(r.evidenceDocumentRef.trim()) &&
      Date.parse(r.expiresAt) > Date.parse(request.evaluatedAt) &&
      request.selectedPages.length > 0 &&
      request.selectedPages.every(p => r.allowedPages.includes(p))
    );
    if (!match) {
      return { allowed: false, mode: request.mode, reason: 'MISSING_OR_EXPIRED_REDISTRIBUTION_RIGHTS' };
    }
    return { allowed: true, mode: request.mode, reason: 'LICENSED_REDISTRIBUTION_VERIFIED' };
  }

  // Mode B — Original News Digest
  if (request.includesPageImages || request.includesFullArticleText) {
    return { allowed: false, mode: request.mode, reason: 'MODE_B_PROHIBITS_PAGE_IMAGES_OR_FULL_ARTICLES' };
  }
  if (request.digestHeadlines.length < DIGEST_HEADLINE_MIN || request.digestHeadlines.length > DIGEST_HEADLINE_MAX) {
    return { allowed: false, mode: request.mode, reason: 'DIGEST_HEADLINE_COUNT_OUT_OF_RANGE' };
  }
  for (const item of request.digestHeadlines) {
    if (!item.headline.trim() || !item.originalSummary.trim() || !item.sourceName.trim()) {
      return { allowed: false, mode: request.mode, reason: 'INCOMPLETE_DIGEST_ATTRIBUTION' };
    }
    try {
      const parsed = new URL(item.sourceUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { allowed: false, mode: request.mode, reason: 'INVALID_SOURCE_URL' };
      }
    } catch {
      return { allowed: false, mode: request.mode, reason: 'INVALID_SOURCE_URL' };
    }
    if (item.originalSummary.length > 400) {
      return { allowed: false, mode: request.mode, reason: 'SUMMARY_TOO_LONG_RISK_OF_REPRODUCTION' };
    }
  }
  return { allowed: true, mode: request.mode, reason: 'MODE_B_ORIGINAL_DIGEST_APPROVED' };
}
