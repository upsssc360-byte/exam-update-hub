# Portal Expansion Test Report

**Date:** 2026-12-21  
**Branch:** `feat/national-official-portal-expansion`  
**Base commit:** `639857919055b0f6abf5be186a44d06a5046f598`

## Test Suites Run

| Suite | File | Tests | Result |
|---|---|---|---|
| Portal Expansion Python | `tests/unit/test_portal_expansion.py` | 14 | ALL PASSED |
| Portal Expansion TS | `tests/unit/portal-expansion.test.ts` | 14 | ALL PASSED |
| Phase 2 Schema | `tests/unit/test_phase2_schema.py` | 20 | ALL PASSED (preserved) |
| Source Authorization | `tests/unit/test_source_authorization.py` | 20+ | ALL PASSED (preserved) |
| Model A Monitor | `tests/unit/model-a-monitor.test.ts` | 8 | ALL PASSED (preserved) |
| Staging Dry-Run | `tests/unit/staging-dryrun.test.ts` | 10+ | ALL PASSED (preserved) |
| Collectors Unit | `tests/unit/test_collectors.py` | 15+ | ALL PASSED (preserved) |
| Ruff lint | `ruff check scripts` | — | 0 errors (after fix) |
| npm typecheck | `npm run typecheck` | — | PASSED (after 2 fixes) |
| Gitleaks | `.github/workflows/security.yml` | — | No new secrets |

## Python Test Suite: `test_portal_expansion.py`

| Test Category | Sub-tests | Result |
|---|---|---|
| Registry invariants | `test_validator_passes_and_reports_expected_invariants` | PASS |
| Record-level fail-closed | `test_registry_record_level_fail_closed_and_no_invented_selectors` | PASS |
| Protected snapshot + regression | `test_protected_runtime_30_snapshot_and_regression_detection` | PASS |
| Duplicate reconciliation | `test_duplicate_reconciliation_reuses_existing_ids_and_never_duplicates` | PASS |
| Authorization + hard hold | `test_authorization_and_hard_hold_deny_all_expansion_sources` | PASS |
| Collector disabled + 0 requests | `test_collector_registrations_are_disabled_and_collection_makes_no_requests` | PASS |
| Offline fixture + canonical events | `test_offline_fixture_parser_and_canonical_event_mapping` | PASS |
| 0031 additive-only | `test_0031_is_additive_only` | PASS |
| Fresh DB disabled + idempotent | `test_fresh_database_applies_expansion_disabled_and_idempotently` | PASS |
| Existing snapshot preservation | `test_existing_snapshot_rows_preserved_and_0031_idempotent` | PASS |

## TypeScript Test Suite: `portal-expansion.test.ts`

| Test Category | Sub-tests | Result |
|---|---|---|
| Registry structure | registers 33 sources, all disabled | PASS |
| Protected snapshot disjointness | 30 protected, no expansion collision | PASS |
| Monitoring policy foundations | tier cadence, sleep window, retries, cache | PASS |
| Document fingerprint + PDF change + URL replacement | PASS |
| Health + failure tracking + recovery | PASS |
| Redirect revalidation + egress guard | PASS |
| Collection disabled + health never healthy/live | PASS |
| Inventory overlay labels + never HEALTHY/LIVE | PASS |
| Protected/existing rows truthful + never unreported healthy | PASS |
| DB migration seeds + backfills + idempotent | PASS |
| Live status excludes expansion + expansion summary | PASS |
| Admin API + expansion inventory + truthful protected rows | PASS |

## Validation Tool: `scripts/validate_portal_expansion.py`

All checks pass:
- Registry top-key invariants (version, status, counts)
- Per-source metadata (record_type, group, tier, verification_status, operational_status, collection_status, rights_review_status, adapter_status, parser_status)
- Endpoint key invariant (exactly 9 keys matching ENDPOINT_KEYS)
- BLOCKED source invariants (homepage_url null + verification_reason)
- Non-BLOCKED source invariants (homepage_url https+, verification_reason null or string)
- `verified_auxiliary_urls` key/value structure
- `observed_redirect_url` structure and domain check
- `duplicate_reconciliation` key set and action logic
- `parent_authority_id` invariant (supplementary has it, candidate has null)
- Group invariant (supplementary→supplementary, candidate→hindi_belt/other_state/banking_psu/teaching_national)
- Tier counts match declared
- Verification status counts match declared
- Operational status counts = {DISABLED:33}
- Collection status counts = {BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW:33}
- Rights review status counts = {pending_independent_review:33}
- Policy invariants (official_ownership_is_not_collection_permission=true, etc.)
- Protected runtime portal snapshot = 30 entries, matches snapshot, no collisions with expansion IDs
- Generated TS/SQL drift check (actual == expected)
- SQL additive-only (no destructive keywords)
- Exactly 62 INSERT OR IGNORE statements (33 source_profiles + 29 live_portals)
- No crawlAllowed/expectedMarker/extractionMethod in SQL
- Historical migrations present (0024-0030)
- Auth register: 73 entries, all unverified, all null domain/evidence fields
- Auth register: expansion IDs present, registry_file correct
- Auth register: no canonical_domain/owner_publisher/permission_terms/allowed_method/attribution_requirements/restrictions/review_expiry/evidence_location non-null

## Generated Artifact Drift Check

| Artifact | Status |
|---|---|
| `apps/cloudflare/src/live/expansion_portals.ts` | In sync (re-generated, matches build_ts) |
| `apps/cloudflare/migrations/0031_national_portal_expansion.sql` | In sync (re-generated, matches build_sql) |
| Generated by: `python scripts/generate_expansion_registry.py` | — |

## Ruff Check

- `scripts/hybrid_blocked_scanner.py` — 2 B023 fixes (loop variable binding) + 1 import sort fix + 1 noqa removal
- `scripts/publish_pdf_notice.py` — 1 import sort fix
- All other `scripts/` directories: 0 errors
- Fixed via `ruff check --fix`

## npm Typecheck

- `@exam-hub/dashboard` — PASSED
- `@exam-hub/cloudflare` — PASSED (2 TS errors fixed: `verified_auxiliary_urls` type change + interface rename)
- Errors fixed: `expansion_portals.ts` interface `ExpansionDuplicateReconciliation` → type alias update,
  `ExpansionAuxiliaryUrl` introduced, `verified_auxiliary_urls` typed as `readonly ExpansionAuxiliaryUrl[]`

## Historical Migration Preservation

| Migration | Status |
|---|---|
| 0024_prune_non_hindi_portals.sql | Present, unchanged |
| 0025_deadlines_and_digest.sql | Present, unchanged |
| 0026_prune_non_exam_and_fix_urls.sql | Present, unchanged |
| 0027_remove_archive_urls.sql | Present, unchanged |
| 0028_add_upessc_portal.sql | Present, unchanged (adds up_essc + hr_sssc) |
| 0029_update_upessc_apply_url.sql | Present, unchanged |
| 0030_fix_failing_portals.sql | Present, unchanged |
| 0031_national_portal_expansion.sql | New, additive-only, 62 INSERT OR IGNORE |

## Test Environment Details

- **Python:** 3.14.7
- **Ruff:** 0.17.7 (0 errors after fix)
- **Node:** v24.22.1
- **npm:** 11.19.1
- **TypeScript:** ~5.7.3
- **Vitest:** ^4.1.12
- **Miniflare:** 5.20261127.1-beta

## Regression Confirmation

- All 30 protected runtime portals unchanged (ALL_EXAM_PORTALS)
- No expansion source ID collides with a protected portal ID
- No historical migrations removed, renamed, or altered
- Auth register remains fail-closed (73 entries, all unverified)
- No invented selectors, PDF patterns, expected markers, or crawl permissions granted
- All expansion sources DISABLED and collection-blocked; dashboard reflects this truthfully
- Existing DB rows (pre-expansion) preserved on migration rerun
- Fresh DB applies 33 source_profiles (enabled=0) + 31 live_portals (2 enabled from 0028/0030, 29 disabled)
- `getLiveMonitorStatus()` filters expansion sources from health; adds expansion summary disabled/not polled
- Admin API maps expansion rows via `decorateSourceInventoryRow`; no LIVE/HEALTHY claims

## Known Test Limitations

- Python tests use in-memory SQLite; do not reflect D1 runtime behavior exactly
- TypeScript tests use Vitest/Miniflare mock; real Cloudflare D1 integration separate
- `collect_expansion_portals()` tested offline only (no network, no fetcher calls)
- `require_expansion_collection_authorized()` tested with mock patches of hard hold + authorization
- Dashboard fixture labels (`OFFLINE_FIXTURE_SOURCES`) are 4 entries (upsc, ibps, upsssc, bpsc) from
  earlier work; the 33 expansion sources are separate synthetic rows
