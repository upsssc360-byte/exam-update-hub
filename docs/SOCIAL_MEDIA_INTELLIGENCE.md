# Social Media (X) Intelligence — Phase 2B

Implemented in [`apps/cloudflare/src/social/x_intelligence.ts`](../apps/cloudflare/src/social/x_intelligence.ts).

## Authorization & Cost Gate

`evaluateXIntegrationStatus` enforces authorized X API usage only:
- Returns `NOT_CONFIGURED` if `X_API_BEARER_TOKEN` is absent.
- Returns `BLOCKED_BY_BUDGET` if paid X API tier approval has not been granted.
- Never substitutes unauthorized scraping of protected or public X pages.

## Classification & Verification Policy

`classifySocialPostText` classifies posts into 10 actionable categories (`new_recruitment`, `application_deadline`, `admit_card`, `exam_date`, `exam_postponement`, `exam_city`, `answer_key`, `result`, `corrigendum`, `important_clarification`) and filters out `routine_or_irrelevant` posts (greetings, workshops, tributes).

Before `assessSocialPostForAlert` marks `publishAllowed: true`:
1. The author handle must match a verified `VerifiedOfficialXAccount`.
2. The post ID must not be a duplicate.
3. Routine/irrelevant posts are discarded.
4. An official website/PDF link on the organization's verified domain should confirm the notice (`officialSiteConfirmed`).
5. Explicit human approval (`humanApproved: true`) is required.
