# Newspaper Rights Policy & Gate — Phase 2B

Implemented in [`apps/cloudflare/src/newspaper/rights_gate.ts`](../apps/cloudflare/src/newspaper/rights_gate.ts) with schema backing in [`apps/cloudflare/migrations/0005_source_intelligence.sql`](../apps/cloudflare/migrations/0005_source_intelligence.sql).

## Editorial Targets

- **The Hindu:** up to 3 selected pages
- **Dainik Jagran:** up to 4 selected pages
- **Hindustan:** up to 1 selected page
- **Daily page target:** approximately 8 pages total
- **Digest target:** date + 5–6 original, exam-relevant headlines/summaries

## Two-Mode Enforcement (`evaluateNewspaperPublicationGate`)

1. **Mode A — Licensed Page Distribution (`mode_a_licensed_pages`):**
   - **Hard-blocked by default.**
   - Enabled only when `WrittenRightsEvidence` documents the exact newspaper, territory, audience, allowed page numbers, non-expired `expiresAt`, `explicitRedistributionGranted === true`, and `personalSubscriptionOnly === false`.
   - Personal e-paper subscriptions never grant redistribution rights.

2. **Mode B — Original News Digest (`mode_b_original_digest`):**
   - Requires 5–6 independently written short summaries (max 400 chars each), source name attribution, and valid HTTP/HTTPS source URLs.
   - Explicitly blocks `includesPageImages` or `includesFullArticleText`.
   - Never bypasses paywalls, DRM, or access restrictions.
