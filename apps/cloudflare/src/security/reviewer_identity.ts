/**
 * Cloudflare Access reviewer assertion validation for the default-off review endpoint.
 * Operators must configure an Access application and allowlist individual human subjects.
 */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export interface ReviewerAccessPolicy {
  /** E.g. https://team.cloudflareaccess.com (no path, trailing slash or port). */
  issuer: string;
  audience: string;
  /** Stable Access subjects individually reviewed and allowlisted by the owner. */
  humanSubjects: readonly string[];
}
export interface ReviewerIdentity { readonly actorId: string }
export type ReviewerVerifier = (assertion: string, now?: Date) => Promise<ReviewerIdentity | null>;

function policyValid(policy: ReviewerAccessPolicy): boolean {
  if (!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/.test(policy.issuer)) return false;
  if (!/^[a-z0-9]{32,128}$/.test(policy.audience)) return false;
  return policy.humanSubjects.length > 0 && policy.humanSubjects.length <= 100 &&
    policy.humanSubjects.every(s => /^[A-Za-z0-9:_-]{1,110}$/.test(s));
}

/** Dependency-injected key resolver is for isolated tests; it must never come from an HTTP request. */
export function makeReviewerVerifier(policy: ReviewerAccessPolicy, keys: JWTVerifyGetKey): ReviewerVerifier {
  if (!policyValid(policy)) throw new Error('INVALID_REVIEWER_ACCESS_POLICY');
  const allowed = new Set(policy.humanSubjects);
  return async (assertion, now = new Date()) => {
    if (typeof assertion !== 'string' || assertion.length < 1 || assertion.length > 8192) return null;
    try {
      const verified = await jwtVerify(assertion, keys, {
        algorithms: ['RS256'], issuer: policy.issuer, audience: policy.audience,
        requiredClaims: ['sub','iat','exp','nbf','type','email'], maxTokenAge: '1h', currentDate: now, clockTolerance: 0,
      });
      const subject = verified.payload.sub;
      if (verified.payload.type !== 'app' || typeof verified.payload.email !== 'string' ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(verified.payload.email) ||
          verified.payload.email.length > 254 || verified.payload.common_name !== undefined ||
          typeof subject !== 'string' || !allowed.has(subject)) return null;
      return {actorId: `cf-access:${subject}`};
    } catch { return null; } // Never persist assertions or provider error text.
  };
}

/** Only this factory constructs a real verifier; the issuer is operator configuration, not request input. */
export function createReviewerVerifier(policy: ReviewerAccessPolicy): ReviewerVerifier {
  if (!policyValid(policy)) throw new Error('INVALID_REVIEWER_ACCESS_POLICY');
  const keys = createRemoteJWKSet(new URL(`${policy.issuer}/cdn-cgi/access/certs`), {
    timeoutDuration: 5_000, cooldownDuration: 30_000, cacheMaxAge: 600_000,
  });
  return makeReviewerVerifier(policy, keys);
}
