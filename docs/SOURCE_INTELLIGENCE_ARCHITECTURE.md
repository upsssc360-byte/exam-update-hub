# Source Intelligence Architecture — Phase 2B

## Design Goals

The Source Intelligence subsystem replaces naive homepage scraping with structured, domain-verified portal mapping implemented in:

- [`apps/cloudflare/src/sources/registry.ts`](../apps/cloudflare/src/sources/registry.ts)
- [`apps/cloudflare/src/sources/adapters.ts`](../apps/cloudflare/src/sources/adapters.ts)
- [`apps/cloudflare/src/sources/contracts.ts`](../apps/cloudflare/src/sources/contracts.ts)

## Navigation & Adapter Architecture

Each official portal profile records:
- Canonical `officialDomain` and explicit `allowedSubdomains`
- Page rendering model (`static_html`, `dynamic_server`, `js_spa`, `pdf_driven`, `unknown`)
- Per-section mapping across 10 standardized sections (`recruitment`, `latest_notices`, `admit_card`, `exam_city`, `exam_calendar`, `answer_key`, `result`, `merit_list`, `document_verification`, `corrigendum`)
- Explicit `UNKNOWN` or `UNVERIFIED` markers wherever a section has not been verified from live page HTML
- Navigation card/tab mappings and verified PDF URL prefixes

### Supported Adapter Contracts
1. **HTML Adapter (`parseHtmlSectionFixture`)**: Validates expected DOM markers and resolves only links within `officialDomain` / `allowedSubdomains`.
2. **PDF Adapter (`inspectPdfFixture`)**: Verifies `%PDF-` magic header, SHA-256 content hash, document title, and creation date on official domains.
3. **RSS Adapter (`parseRssFixture`)**: Parses RSS/Atom feeds restricted to official domain items.
4. **Authorized API Adapter (`parseAuthorizedApiFixture`)**: Validates JSON payloads from approved endpoints.
5. **Bounded Browser Adapter (`isAllowedBrowserTarget`)**: Strictly restricted to verified URLs on profiles explicitly configured with `extractionMethod: 'browser'` (no arbitrary crawling).

## Structure-Drift & Degradation Policy

When expected DOM markers disappear or parsing fails structural checks:
- `degradeSourceProfile` marks the affected section and profile `DEGRADED`
- `enabled` is forced to `false` (unsafe extraction halts immediately)
- `lastSuccessfulVerificationAt` is preserved for auditability
- `reverifySourceProfile` requires a new timestamp and non-empty verification evidence before restoration
