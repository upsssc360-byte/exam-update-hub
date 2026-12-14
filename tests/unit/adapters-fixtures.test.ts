import { describe, expect, it } from 'vitest';
import {
  inspectPdfFixture,
  isAllowedBrowserTarget,
  parseAuthorizedApiFixture,
  parseHtmlSectionFixture,
  parseRssFixture,
} from '../../apps/cloudflare/src/sources/adapters';
import { ALL_SOURCE_SECTIONS, type SectionMapping, type SourceProfile, type SourceSectionKey } from '../../apps/cloudflare/src/sources/registry';

function makeFixtureProfile(extractionMethod: SourceProfile['extractionMethod'] = 'html'): SourceProfile {
  const sections = {} as Record<SourceSectionKey, SectionMapping>;
  for (const key of ALL_SOURCE_SECTIONS) {
    sections[key] = {
      section: key,
      url: key === 'latest_notices' ? 'https://upsc.gov.in/whats-new' : null,
      status: key === 'latest_notices' ? 'VERIFIED' : 'UNKNOWN',
      extractionMethod: key === 'latest_notices' ? extractionMethod : 'unselected',
      selectorOrPattern: null,
      pageTitle: null,
      evidence: key === 'latest_notices' ? 'Fixture verified' : null,
    };
  }
  return {
    id: 'upsc',
    organization: 'Union Public Service Commission',
    category: 'central_commission',
    jurisdiction: 'central',
    officialDomain: 'upsc.gov.in',
    allowedSubdomains: ['upsconline.nic.in'],
    officialHomepage: 'https://upsc.gov.in/',
    pageRenderMode: 'dynamic_server',
    sections,
    pdfLocations: [],
    navigationMappings: [],
    extractionMethod,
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

describe('Phase 2B HTML, PDF, RSS, API, and bounded browser adapters (fixtures only)', () => {
  const now = '2026-12-02T06:00:00.000Z';

  it('parses official HTML notice fixture and ignores off-domain links', async () => {
    const profile = makeFixtureProfile('html');
    const html = `
      <div class="whats-new-list">
        <a href="/sites/default/files/Advt-01-2026.pdf">Recruitment Notification Advt 01/2026 dated 2026-12-01</a>
        <a href="https://thirdparty.example.com/spam.pdf">Fake Mirror Link</a>
      </div>
    `;
    const result = await parseHtmlSectionFixture(profile, 'latest_notices', html, {
      expectedMarker: 'class="whats-new-list"',
      defaultCategory: 'recruitment_announcement',
    }, now);

    expect(result.status).toBe('ok');
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].documentUrl).toBe('https://upsc.gov.in/sites/default/files/Advt-01-2026.pdf');
    expect(result.candidates[0].officialPublishedAt).toBe('2026-12-01T00:00:00.000Z');
    expect(result.candidates[0].category).toBe('recruitment_announcement');
  });

  it('marks HTML adapter degraded when expected page marker disappears', async () => {
    const profile = makeFixtureProfile('html');
    const result = await parseHtmlSectionFixture(profile, 'latest_notices', '<html><body>Changed layout</body></html>', {
      expectedMarker: 'class="whats-new-list"',
      defaultCategory: 'recruitment_announcement',
    }, now);

    expect(result.status).toBe('degraded');
    expect(result.degradedReason).toContain('MISSING_EXPECTED_MARKER');
    expect(result.candidates).toHaveLength(0);
  });

  it('extracts PDF metadata from fixture bytes and rejects off-domain PDF URLs', async () => {
    const profile = makeFixtureProfile('pdf');
    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<< /Title (CSE 2026 Admit Card Notice) /CreationDate (D:20261201103000) >>\nendobj\n%%EOF');
    const meta = await inspectPdfFixture(profile, 'https://upsc.gov.in/sites/default/files/admit.pdf', pdfBytes);

    expect(meta.validPdf).toBe(true);
    expect(meta.title).toBe('CSE 2026 Admit Card Notice');
    expect(meta.officialPublishedAt).toBe('2026-12-01T00:00:00.000Z');
    expect(meta.sha256).toHaveLength(64);

    const badBytes = new TextEncoder().encode('<html>Not a PDF</html>');
    const invalidMeta = await inspectPdfFixture(profile, 'https://upsc.gov.in/sites/default/files/broken.pdf', badBytes);
    expect(invalidMeta.validPdf).toBe(false);
    expect(invalidMeta.reason).toBe('INVALID_PDF_HEADER');

    await expect(inspectPdfFixture(profile, 'https://untrusted.example.com/a.pdf', pdfBytes)).rejects.toThrow();
  });

  it('parses RSS and authorized API fixtures safely within official domain', async () => {
    const profile = makeFixtureProfile('rss');
    const xml = `<?xml version="1.0"?><rss version="2.0"><channel>
      <item><title>Final Result 2026</title><link>https://upsc.gov.in/result-2026</link><pubDate>Tue, 01 Dec 2026 00:00:00 GMT</pubDate></item>
      <item><title>External Ad</title><link>https://ads.example.com/click</link></item>
    </channel></rss>`;
    const rssRes = await parseRssFixture(profile, 'https://upsc.gov.in/rss.xml', xml, now);
    expect(rssRes.status).toBe('ok');
    expect(rssRes.candidates).toHaveLength(1);
    expect(rssRes.candidates[0].category).toBe('final_selection');

    const apiRes = await parseAuthorizedApiFixture(profile, 'https://upsc.gov.in/api/notices', {
      items: [{ title: 'Corrigendum Notice', url: 'https://upsc.gov.in/corrigendum.pdf', publishedAt: '2026-12-01T09:00:00.000Z' }],
    }, now);
    expect(apiRes.status).toBe('ok');
    expect(apiRes.candidates[0].category).toBe('corrigendum');
  });

  it('bounds browser adapter to verified paths only and blocks arbitrary crawling', () => {
    const browserProfile = makeFixtureProfile('browser');
    expect(isAllowedBrowserTarget(browserProfile, 'https://upsc.gov.in/whats-new')).toBe(true);
    expect(isAllowedBrowserTarget(browserProfile, 'https://upsc.gov.in/arbitrary-unverified-path')).toBe(false);
    expect(isAllowedBrowserTarget(browserProfile, 'https://other-site.gov.in/')).toBe(false);
  });
});
