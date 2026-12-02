import { describe, expect, it } from 'vitest';
import {
  ALL_SOURCE_SECTIONS,
  assertOfficialUrl,
  degradeSourceProfile,
  isOfficialDomainUrl,
  reverifySourceProfile,
  validateSourceProfile,
  type SectionMapping,
  type SourceProfile,
  type SourceSectionKey,
} from '../../apps/cloudflare/src/sources/registry';

function buildEmptySections(): Record<SourceSectionKey, SectionMapping> {
  const sections = {} as Record<SourceSectionKey, SectionMapping>;
  for (const key of ALL_SOURCE_SECTIONS) {
    sections[key] = {
      section: key,
      url: null,
      status: 'UNKNOWN',
      extractionMethod: 'unselected',
      selectorOrPattern: null,
      pageTitle: null,
      evidence: null,
    };
  }
  return sections;
}

function makeVerifiedSampleProfile(): SourceProfile {
  const sections = buildEmptySections();
  sections.recruitment = {
    section: 'recruitment',
    url: 'https://ssc.gov.in/for-candidates/tentative-vacancy',
    status: 'VERIFIED',
    extractionMethod: 'html',
    selectorOrPattern: 'a[href*=".pdf"]',
    pageTitle: 'SSC Tentative Vacancy',
    evidence: 'Verified via fixture snapshot',
  };
  return {
    id: 'ssc',
    organization: 'Staff Selection Commission',
    category: 'central_commission',
    jurisdiction: 'central',
    officialDomain: 'ssc.gov.in',
    allowedSubdomains: ['ssc.nic.in'],
    officialHomepage: 'https://ssc.gov.in/',
    pageRenderMode: 'js_spa',
    sections,
    pdfLocations: ['https://ssc.gov.in/api/attachment/uploads/notice.pdf'],
    navigationMappings: [
      {
        label: 'For Candidates -> Tentative Vacancy',
        targetUrl: 'https://ssc.gov.in/for-candidates/tentative-vacancy',
        section: 'recruitment',
        kind: 'nav_menu',
      },
    ],
    extractionMethod: 'html',
    updateFrequencyMinutes: 60,
    lastVerifiedAt: '2026-12-02T05:00:00.000Z',
    lastSuccessfulVerificationAt: '2026-12-02T05:00:00.000Z',
    verificationStatus: 'PARTIAL',
    knownRestrictions: ['SPA rendering for dynamic notice tables'],
    failurePolicy: 'disable_and_reverify',
    degradedReason: null,
    testCaseIds: ['ssc-html-01'],
    enabled: false,
  };
}

describe('Phase 2B Source Registry schema, domain & degradation validation', () => {
  it('validates a well-formed profile with verified and UNKNOWN sections', () => {
    const profile = makeVerifiedSampleProfile();
    expect(validateSourceProfile(profile)).toEqual({ valid: true, errors: [] });
  });

  it('validates official domain URLs and rejects invalid or off-domain URLs', () => {
    expect(isOfficialDomainUrl('https://ssc.gov.in/notices', 'ssc.gov.in')).toBe(true);
    expect(isOfficialDomainUrl('https://portal.ssc.gov.in/file.pdf', 'ssc.gov.in')).toBe(true);
    expect(isOfficialDomainUrl('https://ssc-fake-jobs.com/notice', 'ssc.gov.in')).toBe(false);
    expect(isOfficialDomainUrl('https://example.invalid/test', 'ssc.gov.in')).toBe(false);
    expect(isOfficialDomainUrl('javascript:alert(1)', 'ssc.gov.in')).toBe(false);
    expect(isOfficialDomainUrl('http://127.0.0.1/admin', 'ssc.gov.in')).toBe(false);
    expect(isOfficialDomainUrl('http://[::1]/admin', 'ssc.gov.in')).toBe(false);
    expect(isOfficialDomainUrl('https://ssc.gov.in@evil.test/notice', 'ssc.gov.in')).toBe(false);
    expect(() => assertOfficialUrl('https://evil.test/ssc.pdf', 'ssc.gov.in')).toThrow();
  });

  it('rejects fabricated URLs placed inside UNKNOWN or UNVERIFIED sections', () => {
    const profile = makeVerifiedSampleProfile();
    profile.sections.admit_card = {
      ...profile.sections.admit_card,
      status: 'UNKNOWN',
      url: 'https://ssc.gov.in/fabricated-admit-card',
    };
    const res = validateSourceProfile(profile);
    expect(res.valid).toBe(false);
    expect(res.errors.some(e => e.includes('must not carry a fabricated URL'))).toBe(true);
  });

  it('rejects navigation mappings pointing outside the official domain', () => {
    const profile: SourceProfile = {
      ...makeVerifiedSampleProfile(),
      navigationMappings: [
        {
          label: 'Third-party aggregator',
          targetUrl: 'https://aggregator.example.com/ssc',
          section: 'recruitment',
          kind: 'card',
        },
      ],
    };
    const res = validateSourceProfile(profile);
    expect(res.valid).toBe(false);
    expect(res.errors.some(e => e.includes('outside official domain'))).toBe(true);
  });

  it('degrades adapter on structure drift, preserves lastSuccessfulVerificationAt, and requires reverification', () => {
    const profile = makeVerifiedSampleProfile();
    const degraded = degradeSourceProfile(profile, 'recruitment', 'DOM_SELECTOR_CHANGED');
    expect(degraded.verificationStatus).toBe('DEGRADED');
    expect(degraded.enabled).toBe(false);
    expect(degraded.sections.recruitment.status).toBe('DEGRADED');
    expect(degraded.lastSuccessfulVerificationAt).toBe('2026-12-02T05:00:00.000Z');
    expect(degraded.degradedReason).toBe('DOM_SELECTOR_CHANGED');

    expect(() => reverifySourceProfile(degraded, '2026-12-02T06:00:00.000Z', '   ')).toThrow();
    const restored = reverifySourceProfile(degraded, '2026-12-02T06:00:00.000Z', 'Selector updated & tested');
    expect(restored.verificationStatus).toBe('VERIFIED');
    expect(restored.degradedReason).toBeNull();
  });
});
