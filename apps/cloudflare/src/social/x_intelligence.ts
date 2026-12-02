/**
 * Official Social Media (X) Intelligence Foundation.
 * Strictly API-only when configured and budget-approved; never scrapes restricted content.
 */

export type XIntegrationState = 'READY' | 'NOT_CONFIGURED' | 'BLOCKED_BY_BUDGET';

export type SocialPostCategory =
  | 'new_recruitment'
  | 'application_deadline'
  | 'admit_card'
  | 'exam_date'
  | 'exam_postponement'
  | 'exam_city'
  | 'answer_key'
  | 'result'
  | 'corrigendum'
  | 'important_clarification'
  | 'routine_or_irrelevant';

export interface VerifiedOfficialXAccount {
  readonly handle: string; // lowercase without @
  readonly sourceId: string;
  readonly organization: string;
  readonly verifiedEvidence: string;
}

export interface RawSocialPost {
  readonly postId: string;
  readonly authorHandle: string;
  readonly text: string;
  readonly postedAt: string;
  readonly linkedUrls: readonly string[];
}

export interface ClassifiedSocialAlert {
  readonly postId: string;
  readonly sourceId: string | null;
  readonly accountVerified: boolean;
  readonly category: SocialPostCategory;
  readonly actionable: boolean;
  readonly officialSiteConfirmed: boolean;
  readonly confirmedUrl: string | null;
  readonly publishAllowed: boolean;
  readonly requiresManualApproval: boolean;
  readonly reason: string;
}

export function evaluateXIntegrationStatus(params: {
  bearerTokenPresent: boolean;
  paidAccessApproved: boolean;
}): { state: XIntegrationState; reason: string } {
  if (!params.bearerTokenPresent) {
    return { state: 'NOT_CONFIGURED', reason: 'X_API_BEARER_TOKEN_MISSING' };
  }
  if (!params.paidAccessApproved) {
    return { state: 'BLOCKED_BY_BUDGET', reason: 'X_PAID_TIER_APPROVAL_REQUIRED' };
  }
  return { state: 'READY', reason: 'AUTHORIZED_API_CONFIGURED' };
}

export function classifySocialPostText(text: string): SocialPostCategory {
  const t = text.toLowerCase();
  if (/greetings|happy\s+(diwali|holi|republic|independence)|congratulat|webinar|workshop|awareness\s+campaign|tribute|rememb/.test(t)) {
    return 'routine_or_irrelevant';
  }
  if (/corrigend|addendum|amendment|modified\s+notice/.test(t)) return 'corrigendum';
  if (/postpone|reschedul|deferred/.test(t)) return 'exam_postponement';
  if (/exam\s*city|city\s*intimation/.test(t)) return 'exam_city';
  if (/admit\s*card|hall\s*ticket|e-?admit/.test(t)) return 'admit_card';
  if (/answer\s*key|tentative\s*key|final\s*key/.test(t)) return 'answer_key';
  if (/\bresult\b|shortlisted|marks\s*uploaded|score\s*card/.test(t)) return 'result';
  if (/last\s*date|deadline|closing\s*date|extended\s*till/.test(t)) return 'application_deadline';
  if (/exam\s*date|examination\s*schedule|tier-?[i12]+\s*schedule|calendar/.test(t)) return 'exam_date';
  if (/recruit|advertisement|advt\.?\s*no|vacanc|inviting\s+online\s+applications/.test(t)) return 'new_recruitment';
  if (/clarification|important\s+notice|fake\s+notice|caution|advisory/.test(t)) return 'important_clarification';
  return 'routine_or_irrelevant';
}

export function assessSocialPostForAlert(
  post: RawSocialPost,
  verifiedAccounts: readonly VerifiedOfficialXAccount[],
  officialDomainAllowlist: Readonly<Record<string, string>>,
  seenPostIds: ReadonlySet<string>,
  humanApproved = false
): ClassifiedSocialAlert {
  const handle = post.authorHandle.replace(/^@/, '').trim().toLowerCase();
  const account = verifiedAccounts.find(a => a.handle.toLowerCase() === handle);
  const category = classifySocialPostText(post.text);

  if (!account) {
    return {
      postId: post.postId,
      sourceId: null,
      accountVerified: false,
      category,
      actionable: false,
      officialSiteConfirmed: false,
      confirmedUrl: null,
      publishAllowed: false,
      requiresManualApproval: true,
      reason: 'UNVERIFIED_X_ACCOUNT',
    };
  }

  if (seenPostIds.has(post.postId)) {
    return {
      postId: post.postId,
      sourceId: account.sourceId,
      accountVerified: true,
      category,
      actionable: false,
      officialSiteConfirmed: false,
      confirmedUrl: null,
      publishAllowed: false,
      requiresManualApproval: false,
      reason: 'DUPLICATE_POST',
    };
  }

  if (category === 'routine_or_irrelevant') {
    return {
      postId: post.postId,
      sourceId: account.sourceId,
      accountVerified: true,
      category,
      actionable: false,
      officialSiteConfirmed: false,
      confirmedUrl: null,
      publishAllowed: false,
      requiresManualApproval: false,
      reason: 'ROUTINE_OR_IRRELEVANT_FILTERED',
    };
  }

  const officialDomain = officialDomainAllowlist[account.sourceId]?.toLowerCase();
  const confirmedUrl = officialDomain
    ? post.linkedUrls.find(u => {
        try {
          const host = new URL(u).hostname.toLowerCase();
          return host === officialDomain || host.endsWith(`.${officialDomain}`);
        } catch {
          return false;
        }
      }) ?? null
    : null;

  const officialSiteConfirmed = confirmedUrl !== null;
  const publishAllowed = officialSiteConfirmed && humanApproved;

  return {
    postId: post.postId,
    sourceId: account.sourceId,
    accountVerified: true,
    category,
    actionable: true,
    officialSiteConfirmed,
    confirmedUrl,
    publishAllowed,
    requiresManualApproval: true,
    reason: officialSiteConfirmed
      ? (humanApproved ? 'CONFIRMED_AND_APPROVED' : 'AWAITING_HUMAN_APPROVAL')
      : 'AWAITING_OFFICIAL_WEBSITE_CONFIRMATION',
  };
}
