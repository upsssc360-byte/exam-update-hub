/**
 * Source Intelligence Registry schema, domain validation, and degradation policy.
 * Prevents fabricated URLs/selectors and enforces re-verification on structure drift.
 */

import type { AdapterKind } from './contracts';

export type SourceJurisdiction = 'central' | 'uttar_pradesh' | 'bihar' | 'other_state';

export type SourceSectionKey =
  | 'recruitment'
  | 'latest_notices'
  | 'admit_card'
  | 'exam_city'
  | 'exam_calendar'
  | 'answer_key'
  | 'result'
  | 'merit_list'
  | 'document_verification'
  | 'corrigendum';

export type SectionVerificationState = 'VERIFIED' | 'UNVERIFIED' | 'UNKNOWN' | 'DEGRADED';

export type SourceVerificationState = 'VERIFIED' | 'PARTIAL' | 'UNVERIFIED' | 'DEGRADED' | 'PENDING_ACCESS';

export type ExtractionMethod = AdapterKind | 'unselected';

export type FailurePolicy = 'disable_and_reverify' | 'degrade_and_alert';

export interface SectionMapping {
  readonly section: SourceSectionKey;
  readonly url: string | null;
  readonly status: SectionVerificationState;
  readonly extractionMethod: ExtractionMethod;
  readonly selectorOrPattern: string | null;
  readonly pageTitle: string | null;
  readonly evidence: string | null;
}

export interface NavigationCardMapping {
  readonly label: string;
  readonly targetUrl: string;
  readonly section: SourceSectionKey;
  readonly kind: 'nav_menu' | 'card' | 'tab' | 'notice_board' | 'pdf_link';
}

export interface SourceProfile {
  readonly id: string;
  readonly organization: string;
  readonly category: string;
  readonly jurisdiction: SourceJurisdiction;
  readonly officialDomain: string | null;
  readonly allowedSubdomains: readonly string[];
  readonly officialHomepage: string | null;
  readonly pageRenderMode: 'static_html' | 'dynamic_server' | 'js_spa' | 'pdf_driven' | 'unknown';
  readonly sections: Readonly<Record<SourceSectionKey, SectionMapping>>;
  readonly pdfLocations: readonly string[];
  readonly navigationMappings: readonly NavigationCardMapping[];
  readonly extractionMethod: ExtractionMethod;
  readonly updateFrequencyMinutes: number | null;
  readonly lastVerifiedAt: string | null;
  readonly lastSuccessfulVerificationAt: string | null;
  readonly verificationStatus: SourceVerificationState;
  readonly knownRestrictions: readonly string[];
  readonly failurePolicy: FailurePolicy;
  readonly degradedReason: string | null;
  readonly testCaseIds: readonly string[];
  readonly enabled: boolean;
}

export const ALL_SOURCE_SECTIONS: readonly SourceSectionKey[] = [
  'recruitment',
  'latest_notices',
  'admit_card',
  'exam_city',
  'exam_calendar',
  'answer_key',
  'result',
  'merit_list',
  'document_verification',
  'corrigendum',
];

const PLACEHOLDER_HOST_RE = /(example\.(com|org|net|invalid)|localhost|127\.0\.0\.1|0\.0\.0\.0|::1)/i;

export class SourceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SourceValidationError';
  }
}

export function normalizeDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
}

export function isOfficialDomainUrl(
  rawUrl: string,
  officialDomain: string,
  allowedSubdomains: readonly string[] = []
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (!host || host.includes(':') || PLACEHOLDER_HOST_RE.test(host) || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return false;
  }
  const base = normalizeDomain(officialDomain);
  if (!base || base.includes(':') || PLACEHOLDER_HOST_RE.test(base) || /^\d{1,3}(\.\d{1,3}){3}$/.test(base)) {
    return false;
  }
  if (host === base || host === `www.${base}` || host.endsWith(`.${base}`)) {
    return true;
  }
  return allowedSubdomains.some(sub => {
    const clean = normalizeDomain(sub);
    return host === clean || host === `www.${clean}` || host.endsWith(`.${clean}`);
  });
}

export function assertOfficialUrl(
  rawUrl: string,
  officialDomain: string,
  allowedSubdomains: readonly string[] = []
): string {
  if (!isOfficialDomainUrl(rawUrl, officialDomain, allowedSubdomains)) {
    throw new SourceValidationError(`URL rejected: outside verified official domain (${officialDomain})`);
  }
  return new URL(rawUrl).toString();
}

export function validateSourceProfile(profile: SourceProfile): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(profile.id)) {
    errors.push(`Invalid source id: ${profile.id}`);
  }
  if (!profile.organization.trim()) {
    errors.push('Organization name is required');
  }

  if (profile.verificationStatus === 'VERIFIED' || profile.verificationStatus === 'PARTIAL') {
    if (!profile.officialDomain || !profile.officialHomepage || !profile.lastVerifiedAt) {
      errors.push('Verified or partial source must record officialDomain, officialHomepage, and lastVerifiedAt');
    } else if (!isOfficialDomainUrl(profile.officialHomepage, profile.officialDomain, profile.allowedSubdomains)) {
      errors.push('officialHomepage must belong to officialDomain');
    }
  }

  for (const key of ALL_SOURCE_SECTIONS) {
    const sec = profile.sections[key];
    if (!sec) {
      errors.push(`Missing section entry: ${key}`);
      continue;
    }
    if (sec.status === 'VERIFIED') {
      if (!sec.url || !sec.evidence) {
        errors.push(`Verified section ${key} must include url and evidence`);
      } else if (profile.officialDomain && !isOfficialDomainUrl(sec.url, profile.officialDomain, profile.allowedSubdomains)) {
        errors.push(`Verified section ${key} URL is outside official domain`);
      }
    } else if (sec.status === 'UNKNOWN' || sec.status === 'UNVERIFIED') {
      if (sec.url !== null) {
        errors.push(`Section ${key} marked ${sec.status} must not carry a fabricated URL`);
      }
    }
  }

  for (const nav of profile.navigationMappings) {
    if (!profile.officialDomain || !isOfficialDomainUrl(nav.targetUrl, profile.officialDomain, profile.allowedSubdomains)) {
      errors.push(`Navigation mapping "${nav.label}" points outside official domain`);
    }
  }

  for (const pdfUrl of profile.pdfLocations) {
    if (!profile.officialDomain || !isOfficialDomainUrl(pdfUrl, profile.officialDomain, profile.allowedSubdomains)) {
      errors.push('PDF location points outside official domain');
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Structure-drift degradation: marks affected section/adapter DEGRADED,
 * preserves lastSuccessfulVerificationAt, disables unsafe extraction, and
 * requires explicit re-verification before restoring.
 */
export function degradeSourceProfile(
  profile: SourceProfile,
  affectedSection: SourceSectionKey | null,
  reason: string
): SourceProfile {
  const updatedSections = { ...profile.sections };
  if (affectedSection && updatedSections[affectedSection]) {
    updatedSections[affectedSection] = {
      ...updatedSections[affectedSection],
      status: 'DEGRADED',
    };
  }
  return {
    ...profile,
    sections: updatedSections,
    verificationStatus: 'DEGRADED',
    enabled: false,
    degradedReason: reason.trim() || 'STRUCTURE_DRIFT_DETECTED',
    lastSuccessfulVerificationAt: profile.lastSuccessfulVerificationAt ?? profile.lastVerifiedAt,
  };
}

export function reverifySourceProfile(
  profile: SourceProfile,
  verifiedAt: string,
  evidenceSummary: string
): SourceProfile {
  if (!profile.officialDomain || !profile.officialHomepage) {
    throw new SourceValidationError('Cannot reverify profile without officialDomain and officialHomepage');
  }
  if (!evidenceSummary.trim()) {
    throw new SourceValidationError('Reverification requires non-empty evidence');
  }
  return {
    ...profile,
    verificationStatus: 'VERIFIED',
    lastVerifiedAt: verifiedAt,
    lastSuccessfulVerificationAt: verifiedAt,
    degradedReason: null,
  };
}
