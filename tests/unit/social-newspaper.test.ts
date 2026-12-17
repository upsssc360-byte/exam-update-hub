import { describe, expect, it } from 'vitest';
import {
  assessSocialPostForAlert,
  classifySocialPostText,
  evaluateXIntegrationStatus,
  type VerifiedOfficialXAccount,
} from '../../apps/cloudflare/src/social/x_intelligence';
import {
  DAILY_PAGE_TARGET_TOTAL,
  evaluateNewspaperPublicationGate,
  NEWSPAPER_DAILY_TARGETS,
  type DigestHeadline,
  type WrittenRightsEvidence,
} from '../../apps/cloudflare/src/newspaper/rights_gate';

describe('Phase 2B X social intelligence & newspaper rights gate', () => {
  it('marks X integration NOT_CONFIGURED or BLOCKED_BY_BUDGET rather than scraping', () => {
    expect(evaluateXIntegrationStatus({ bearerTokenPresent: false, paidAccessApproved: false }).state).toBe('NOT_CONFIGURED');
    expect(evaluateXIntegrationStatus({ bearerTokenPresent: true, paidAccessApproved: false }).state).toBe('BLOCKED_BY_BUDGET');
    expect(evaluateXIntegrationStatus({ bearerTokenPresent: true, paidAccessApproved: true }).state).toBe('READY');
  });

  it('classifies official posts and enforces account verification, site confirmation & human approval', () => {
    expect(classifySocialPostText('SSC CGL 2026 Admit Card released')).toBe('admit_card');
    expect(classifySocialPostText('Exam postponed due to administrative reasons')).toBe('exam_postponement');
    expect(classifySocialPostText('Warm greetings on Independence Day!')).toBe('routine_or_irrelevant');

    const verifiedAccounts: VerifiedOfficialXAccount[] = [
      { handle: 'ssc_official', sourceId: 'ssc', organization: 'SSC', verifiedEvidence: 'Linked from ssc.gov.in' },
    ];
    const allowlist = { ssc: 'ssc.gov.in' };

    const withoutSiteLink = assessSocialPostForAlert(
      { postId: 'p1', authorHandle: '@ssc_official', text: 'SSC CHSL Answer Key out', postedAt: '2026-12-02T05:00:00.000Z', linkedUrls: [] },
      verifiedAccounts, allowlist, new Set(), true
    );
    expect(withoutSiteLink.actionable).toBe(true);
    expect(withoutSiteLink.officialSiteConfirmed).toBe(false);
    expect(withoutSiteLink.publishAllowed).toBe(false);

    const confirmedAndApproved = assessSocialPostForAlert(
      {
        postId: 'p2',
        authorHandle: '@ssc_official',
        text: 'SSC CHSL Answer Key out',
        postedAt: '2026-12-02T05:05:00.000Z',
        linkedUrls: ['https://ssc.gov.in/notices/chsl-key.pdf'],
      },
      verifiedAccounts, allowlist, new Set(['p1']), true
    );
    expect(confirmedAndApproved.officialSiteConfirmed).toBe(true);
    expect(confirmedAndApproved.publishAllowed).toBe(true);

    const unverifiedAccount = assessSocialPostForAlert(
      { postId: 'p3', authorHandle: 'random_coaching', text: 'SSC Result out!', postedAt: '2026-12-02T05:10:00.000Z', linkedUrls: [] },
      verifiedAccounts, allowlist, new Set(), true
    );
    expect(unverifiedAccount.accountVerified).toBe(false);
    expect(unverifiedAccount.publishAllowed).toBe(false);
  });

  it('enforces newspaper Mode A hard rights gate and Mode B original digest limits', () => {
    expect(
      NEWSPAPER_DAILY_TARGETS.the_hindu.maxSelectedPages +
      NEWSPAPER_DAILY_TARGETS.dainik_jagran.maxSelectedPages +
      NEWSPAPER_DAILY_TARGETS.hindustan.maxSelectedPages
    ).toBe(DAILY_PAGE_TARGET_TOTAL);

    const personalSubOnly: WrittenRightsEvidence = {
      id: 'ev-1',
      newspaperId: 'the_hindu',
      publisherEntity: 'THG Publishing',
      territory: 'IN',
      intendedAudience: 'Telegram channel',
      allowedPages: [1, 2, 3],
      explicitRedistributionGranted: true,
      personalSubscriptionOnly: true,
      evidenceDocumentRef: 'personal-receipt',
      verifiedBy: 'owner',
      verifiedAt: '2026-12-01T00:00:00.000Z',
      expiresAt: '2027-01-01T00:00:00.000Z',
    };

    const modeARequest = {
      mode: 'mode_a_licensed_pages' as const,
      newspaperId: 'the_hindu' as const,
      editionDate: '2026-12-02',
      selectedPages: [1, 2],
      digestHeadlines: [],
      includesFullArticleText: false,
      includesPageImages: true,
      evaluatedAt: '2026-12-02T05:00:00.000Z',
    };

    expect(evaluateNewspaperPublicationGate(modeARequest, []).allowed).toBe(false);
    expect(evaluateNewspaperPublicationGate(modeARequest, [personalSubOnly]).allowed).toBe(false);

    const licensedEvidence: WrittenRightsEvidence = { ...personalSubOnly, personalSubscriptionOnly: false, evidenceDocumentRef: 'license-agreement-2026.pdf' };
    expect(evaluateNewspaperPublicationGate(modeARequest, [licensedEvidence])).toMatchObject({ allowed: false, reason: 'LICENSE_AND_DAILY_QUOTA_ENFORCEMENT_NOT_IMPLEMENTED' });

    const headlines: DigestHeadline[] = Array.from({ length: 5 }, (_, i) => ({
      headline: `Policy Briefing ${i + 1}`,
      originalSummary: 'Short original exam-relevant summary written independently.',
      sourceName: 'The Hindu',
      sourceUrl: `https://www.thehindu.com/news/item-${i + 1}`,
      relevanceTopic: 'economy',
    }));

    expect(evaluateNewspaperPublicationGate({
      mode: 'mode_b_original_digest',
      newspaperId: 'the_hindu',
      editionDate: '2026-12-02',
      selectedPages: [],
      digestHeadlines: headlines,
      includesFullArticleText: false,
      includesPageImages: false,
      evaluatedAt: '2026-12-02T05:00:00.000Z',
    }, []).allowed).toBe(true);

    const digestRequest = {
      mode: 'mode_b_original_digest' as const, newspaperId: 'the_hindu' as const, editionDate: '2026-12-02',
      selectedPages: [], digestHeadlines: headlines, includesFullArticleText: false, includesPageImages: false,
      evaluatedAt: '2026-12-02T05:00:00.000Z',
    };
    expect(evaluateNewspaperPublicationGate({...digestRequest, editionDate:'2026-02-30'}, []).allowed).toBe(false);
    expect(evaluateNewspaperPublicationGate({...digestRequest, evaluatedAt:'not-a-date'}, []).allowed).toBe(false);
    expect(evaluateNewspaperPublicationGate({...digestRequest, selectedPages:[1]}, []).allowed).toBe(false);
    expect(evaluateNewspaperPublicationGate({...digestRequest, mode:'invalid' as 'mode_b_original_digest'}, []).allowed).toBe(false);
    expect(evaluateNewspaperPublicationGate({...digestRequest, newspaperId:'unknown' as 'the_hindu'}, []).allowed).toBe(false);
    expect(evaluateNewspaperPublicationGate({...digestRequest, digestHeadlines:headlines.map(x=>({...x,sourceUrl:'http://example.invalid'}))}, []).allowed).toBe(false);
    expect(evaluateNewspaperPublicationGate({...digestRequest, digestHeadlines:headlines.map(x=>({...x,relevanceTopic:''}))}, []).allowed).toBe(false);
    expect(evaluateNewspaperPublicationGate({...modeARequest,selectedPages:[1,1]}, [licensedEvidence]).allowed).toBe(false);
    expect(evaluateNewspaperPublicationGate(digestRequest, []).reason).toBe('DIGEST_METADATA_ONLY_REQUIRES_HUMAN_REVIEW');

    expect(evaluateNewspaperPublicationGate({
      mode: 'mode_b_original_digest',
      newspaperId: 'the_hindu',
      editionDate: '2026-12-02',
      selectedPages: [],
      digestHeadlines: headlines,
      includesFullArticleText: true,
      includesPageImages: false,
      evaluatedAt: '2026-12-02T05:00:00.000Z',
    }, []).allowed).toBe(false);
  });
});
