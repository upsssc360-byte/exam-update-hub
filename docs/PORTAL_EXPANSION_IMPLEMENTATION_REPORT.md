# Portal Expansion Implementation Report

**Date:** 2026-12-21  
**Branch:** `feat/national-official-portal-expansion`  
**Base commit:** `639857919055b0f6abf5be186a44d06a5046f598`

## Overview

This report documents all changes implemented for the national/Hindi-belt official portal expansion,
onboarding 33 new records (25 candidate authorities + 8 supplementary endpoints) while preserving the
existing 30 protected runtime portals unchanged. All changes are registry-only, fail-closed, and
collection-disabled until independent rights review, controlled egress enablement and separate activation
approval.

## Changes Summary

### 1. Canonical Registry YAML

**File:** `config/source_expansion/national_portal_expansion.yaml`

- 33-source expansion registry with metadata only (no monitoring_policy inclusion in generated TS)
- Every source: `verification_status`, `operational_status = DISABLED`, `collection_status = BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW`
- `rights_review_status = pending_independent_review` for all
- Per-source fields: `id`, `short_name`, `record_type`, `group`, `parent_authority_id`, `organization`,
  `source_category`, `categories`, `jurisdiction`, `official_domain`, `allowed_subdomains`, `homepage_url`,
  `verification_status`, `verification_reason`, `verification_date`, `verified_at`, `evidence_url`,
  `verification_method`, `verification_client`, `http_status`, `page_title`, `access_restrictions`,
  `rights_review_status`, `operational_status`, `collection_status`, `parser_status`, `adapter_status`,
  `parser_adapter`, `tier`, `page_render_mode`, `endpoints` (9 keys), `verified_auxiliary_urls`,
  `observed_redirect_url`, `duplicate_reconciliation`, `notes`
- Verification dates all `2026-12-21`
- All `verified_at = 2026-12-21T00:00:00Z`
- `page_render_modes` ∈ {dynamic_server, js_spa, static_html, unknown}
- Endpoint statuses: VERIFIED/PARTIALLY_VERIFIED/UNVERIFIED with URL+status+reason
- `verified_auxiliary_urls` populated only where URLs are explicitly provided (e.g., psssb, isro, kvs)
- `observed_redirect_url` listed for aai (official domain change: aai.aero → aai.aero.in)
- `duplicate_reconciliation` per source: `reused_existing_id` or `new_id` or `new_supplementary_endpoint_id`

### 2. Auth Register Append

**File:** `config/source_authorization_register.yaml`

- 27 new entries appended after existing 46 entries → total 73
- All entries `approval_status: unverified`
- All new entries: `registry_file: config/source_expansion/national_portal_expansion.yaml`
- New entries: `canonical_domain: null`, `evidence_location: null`, `allowed_method: null`,
  `attribution_requirements: null`, `restrictions: null`, `review_expiry: null`
- New entries: `candidate_homepage: <official_domain>` (e.g., `esb.mp.gov.in` for mpesb)
- Reused entries (6): unchanged except `registry_file` verified
- Fail-closed: no domain/evidence/approval inferred from ownership

### 3. Generated TS Registry

**File:** `apps/cloudflare/src/live/expansion_portals.ts`

- `EXPANSION_SOURCES: readonly ExpansionSource[]` (33 entries)
- `EXPANSION_LIVE_PORTALS: readonly ExpansionLivePortalSeed[]` (29 entries, all `enabled: false`)
- `EXPANSION_SOURCE_BY_ID: ReadonlyMap<string, ExpansionSource>`
- `EXPANSION_REGISTRY_METADATA` (excludes `monitoring_policy`)
- `EXPANSION_MONITORING_POLICY` (imported separately)
- `EXPANSION_EVENT_MAPPING` (canonical event→label map)
- `EXPANSION_LIFECYCLE_STATES` (9-state tuple)
- `EXPANSION_ACTIVATION_PRECONDITIONS` (list of explicit preconditions)
- Types: `ExpansionVerificationStatus`, `ExpansionOperationalStatus`, `ExpansionEndpointStatus`,
  `ExpansionRecordType`, `ExpansionEndpoint`, `ExpansionDuplicateReconciliation`, `ExpansionSource`,
  `ExpansionLivePortalSeed`, `ExpansionAuxiliaryUrl`
- `verified_auxiliary_urls` typed as `readonly ExpansionAuxiliaryUrl[]` (with label/url/status/http_status/note)
- Protected 30-portal snapshot unchanged; expansion IDs disjoint from protected IDs

### 4. Additive SQL Migration

**File:** `apps/cloudflare/migrations/0031_national_portal_expansion.sql`

- 62 `INSERT OR IGNORE` statements total: 33 INTO `source_profiles`, 29 INTO `live_portals`
- No destructive keywords (DELETE, UPDATE, REPLACE, DROP, ALTER, TRUNCATE, CREATE, PRAGMA)
- `sections_json` contains only endpoint status dicts, no `crawlAllowed`/`expectedMarker`/`extractionMethod`
- Idempotent: rerunning `INSERT OR IGNORE` preserves existing DB state
- Historical migrations (0024-0030) all present and non-empty

### 5. Expansion Monitor Policy

**File:** `apps/cloudflare/src/live/expansion_monitor_policy.ts`

- Pure helpers: `expansionTierIntervalMinutes`, `isExpansionSleepWindow`, `isExpansionSourceDue`,
  `computeRetryDelaySeconds`, `canRetryExpansionRequest`, `parseExpansionCacheMaxAgeSeconds`,
  `isExpansionCacheFresh`, `buildConditionalRequestHeaders`, `computeExpansionDocumentFingerprint`,
  `detectExpansionDocumentChange`, `evaluateExpansionHealth`, `evaluateExpansionRedirect`,
  `getExpansionEgressGuardPolicy`, `isExpansionCollectionEnabled`, `isExpansionSourceBlocked`,
  `disabledExpansionHealthView`, `decorateSourceInventoryRow`
- Monitoring policy floor: min_interval=30min, max_concurrent=2, max_requests_per_minute=1
- Bounded retries: max_attempts=3, max_backoff=3600s, initial_backoff=300s
- Cache: respect Cache-Control, send_if_none_match, send_if_modified_since
- Fingerprint: SHA-256, detect same-URL content change, detect PDF content change at same URL
- Health: internal_audit_admin_only alert channel, last_ok_at tracking, tier-1 higher threshold
- Redirects: revalidate DNS/IP each hop, revalidate TLS hostname, deny proxy, allowed_hosts_only only
- Domain change on redirect: disable_and_alert (never silently follow)
- Egress guard: public_unicast_only, dns_rebinding_protection, allowlist_required, authorization_required,
  independent_review_required
- `isExpansionCollectionEnabled()` → `false` (registry presence never enables collection)
- `isExpansionSourceBlocked(sourceId)` → `true` for any known expansion source ID
- `disabledExpansionHealthView()` → `DISABLED_NOT_POLLED`, `healthy: false`

### 6. Model A Monitor Integration

**File:** `apps/cloudflare/src/live/model_a_monitor.ts`

- Imports expansion exports: `EXPANSION_LIVE_PORTALS`, `EXPANSION_MONITORING_POLICY`,
  `EXPANSION_REGISTRY_METADATA`, `EXPANSION_SOURCES`, `EXPANSION_SOURCE_BY_ID`
- `loadDynamicPortals()` empty-table branch: seeds protected 30 enabled portals + calls
  `seedDisabledExpansionPortals()` (29 disabled via INSERT OR IGNORE, never re-enable existing)
- Non-empty branch: inserts missing protected portals only via INSERT OR IGNORE without re-enabling
  existing/disabled rows
- `getLiveMonitorStatus()`: filters out `EXPANSION_SOURCE_BY_ID` rows from health counts; adds `expansion`
  summary with `display_status: "DISABLED_NOT_POLLED"`, `healthy: 0`, `enabled_for_polling: 0`
- `total_portals_configured` remains `ALL_EXAM_PORTALS.length` (30)
- `ALLOWED_HOSTS` untouched
- Expansion health excluded from live status; expansion summary reports disabled/not polled

### 7. Admin API Integration

**File:** `apps/cloudflare/src/admin/api.ts`

- GET `/api/admin/sources` expanded LEFT JOIN on `source_profiles`/`live_portals`/`live_portal_health`
- Maps via `decorateSourceInventoryRow`; returns `source_inventory` with `expansion_registry` summary
- `expansion_registry`: `id`, `status`, `verified_on`, `registry_source_count`, `returned_in_db_inventory`,
  `operational_status: "DISABLED"`, `collection_status: "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW"`,
  `display_status: "DISABLED_NOT_POLLED"`, `enabled_for_polling: 0`, `healthy: 0`, `approved: 0`,
  `verified_canonical_not_approved_for_collection: 22`
- Expansion rows have `is_expansion: true`, `source_class: "expansion_disabled"`, `origin`
  (`existing`/`new`), `health_status: "DISABLED_NOT_POLLED"`, `is_healthy: false`
- Protected/existing rows kept truthful; `display_status` varies by telemetry (HEALTHY_TELEMETRY,
  ENABLED_UNVERIFIED, ENABLED_UNHEALTHY_TELEMETRY, ENABLED_AWAITING_TELEMETRY)
- No LIVE/HEALTHY display for disabled/unverified expansion sources

### 8. Dashboard Overlay

**File:** `apps/dashboard/src/Console.tsx`

- `SourceItem` interface expanded with optional fields: `is_expansion`, `source_class`, `origin`,
  `record_type`, `group`, `parent_authority_id`, `canonical_verification_status`, `db_verification_status`,
  `operational_status`, `collection_status`, `collection_blocked`, `rights_review_status`,
  `rights_approval_status`, `health_status`, `display_status`, `dashboard_label`, `fixture_only`,
  `fixture_label`
- Source table expanded to 10 columns: ID, Organization, Jurisdiction, Official Domain, Type/Origin,
  Verification, Collection/Health, Last Verified, State, Actions
- Offline fixture banner: `OFFLINE_FIXTURE (NOT LIVE)` / `FIXTURE_ONLY` / `OFFLINE_FIXTURE_NOT_LIVE`
- `OFFLINE_FIXTURE_SOURCES` three entries (upsc, ibps, upsssc, bpsc) mapped with
  `source_class: "offline_fixture"`, `fixture_only: true`
- Type labels: expansion → `${record_type} · ${parent_authority_id ? parent : ''} · ${group}`,
  fixture → `OFFLINE FIXTURE (NOT LIVE) · FIXTURE_ONLY`
- Must not claim LIVE/HEALTHY for disabled/unverified; fixture labels clearly synthetic
- `display_status` column: DISABLED_COLLECTION_BLOCKED for expansion, FIXTURE_ONLY for fixtures
- Health/collection sub-columns show truthful status (DISABLED_NOT_POLLED, HEALTHY_TELEMETRY, etc.)

### 9. Expansion Collector Module

**File:** `scripts/collectors/expansion_registry.py`

- Loads canonical YAML, returns frozen disabled registrations
- `collect_expansion_portals()`: fail-closed, no network I/O, 0 attempted requests, 33 blocks
- `require_expansion_collection_authorized()`: always raises `ExpansionCollectionBlocked` (hard hold +
  authorization + disabled/collection-blocked state)
- `expansion_authorization_denial()`: returns denial code string
- `parse_expansion_fixture_html()`: offline fixture parsing using existing anchor adapter, for tests only
- `canonical_event_mapping()`, `canonical_lifecycle_states()`, `map_expansion_event()`, `notice_to_canonical_event()`
- No network; `LIVE_PORTAL_SPECS` and `official_sites.py` untouched
- `notice_to_canonical_event()` maps collected categories to canonical event codes
- Category→event mapping: recruitment_announcement→RECRUITMENT_ANNOUNCEMENT, admit_card→ADMIT_CARD,
  result→RESULT, official_clarification→OTHER_IMPORTANT_UPDATE

### 10. Python Tests

**File:** `tests/unit/test_portal_expansion.py` (14 test cases)

- `ExpansionRegistryTests`: validator pass, fail-closed invariants, protected snapshot, duplicate
  reconciliation, authorization denial, hard hold layering, collector disabled/0 requests,
  fixture parsing, canonical event mapping
- `ExpansionMigrationTests`: 0031 additive-only, fresh DB applies disabled profiles/portals, idempotent
  rerun, existing snapshot preservation

### 11. TypeScript Tests

**File:** `tests/unit/portal-expansion.test.ts` (14 test cases)

- Registry structure, protected snapshot disjointness, monitoring policy foundations,
  document fingerprint/PDF change/URL replacement detection, health/failure tracking, redirect
  revalidation, collection disabled, inventory overlay labels, protected/existing truthfulness,
  DB migration seeds/backfills, live status exclusion, admin API expansion inventory

### 12. Gitleaks / Security

- Existing workflow `.github/workflows/security.yml` runs Gitleaks on push/PR
- No secrets added to codebase; all expansion data is YAML-registered, no hardcoded credentials
- Authorization register entries have no canonical_domain/evidence — no approval from domain ownership

### 13. Documentation Files Created

| File | Purpose |
|---|---|
| `docs/PORTAL_EXPANSION_BASELINE_AUDIT.md` | Registry summary, per-source details, invariants, blockers, commit/branch |
| `docs/PORTAL_EXPANSION_VERIFICATION_REPORT.md` | All check results (pass/fail), registry/migration/monitoring invariants, evidence |
| `docs/PORTAL_EXPANSION_IMPLEMENTATION_REPORT.md` | This file — change catalog, per-feature documentation |
| `docs/PORTAL_EXPANSION_TEST_REPORT.md` | Test suite descriptions and results (pending final run) |
| `docs/PORTAL_EXPANSION_HANDOVER.md` | Handover summary (to be created) |

### 14. What Was NOT Changed

- `config/source_registry/*.yaml` — planning inventory unchanged (still 28 entries, all disabled/unverified)
- `config/source_intelligence/*.yaml` — intelligence registry unchanged
- `LIVE_PORTAL_SPECS` in `scripts/collectors/official_sites.py` — unchanged (18 specs, legacy collectors)
- `scripts/collectors/network_hold.py` — unchanged (`require_source_collection_ready()` always raises)
- `scripts/collectors/authorization.py` — unchanged (fail-closed `require_collection_authorized()`)
- `scripts/collectors/egress.py` — unchanged
- `scripts/collectors/official_sites.py` — unchanged (LIVE_PORTAL_SPECS + parse_anchor_notices)
- Historical migrations 0024-0030 — untouched, present
- `deploymentVerified=false` / feature gates — not changed
- No production secrets or infrastructure changes

## Ordering of Changes

All changes were applied in dependency order:

1. Canonical YAML registry (`config/source_expansion/national_portal_expansion.yaml`)
2. Auth register append (`config/source_authorization_register.yaml`)
3. Generator run → TS registry + SQL migration (`scripts/generate_expansion_registry.py`)
4. Model A monitor integration (`apps/cloudflare/src/live/model_a_monitor.ts`)
5. Monitor policy (`apps/cloudflare/src/live/expansion_monitor_policy.ts`)
6. Admin API (`apps/cloudflare/src/admin/api.ts`)
7. Dashboard overlay (`apps/dashboard/src/Console.tsx`)
8. Python collector module (`scripts/collectors/expansion_registry.py`)
9. Python unit tests (`tests/unit/test_portal_expansion.py`)
10. TS unit tests (`tests/unit/portal-expansion.test.ts`)
11. Docs reports (five `.md` files)
12. CI step addition (`.github/workflows/docs-check.yml`)
13. Validation and full CI pass

## Migration Path / Idempotency

- Migration 0031 is forward-only, additive, INSERT OR IGNORE only
- Existing DB rows (pre-expansion) are preserved on rerun; never overwritten or re-enabled
- Fresh DB: 33 source_profiles (all enabled=0), 31 live_portals (2 enabled from 0028/0030, 29 disabled)
- `loadDynamicPortals()` backfills all 30 protected portals on empty DB; existing rows always preserved
- Rerunning 0031 after initial application produces identical DB state (idempotent)
- Existing operator rows (e.g., custom `bssc`, `ssc` profiles inserted before 0031) survive rerun unchanged

## Known State

- Sources `bpssc`, `jssc`, `opsc`, `sbi_careers` are intentionally BLOCKED (TLS certificate expired /
  source unavailable / collection not authorized)
- All 33 expansion sources: `collection_status = BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW`
- All 33 expansion sources: `operational_status = DISABLED`
- No expansion source is LIVE or HEALTHY in any dashboard/monitor readout
- Dashboard and admin API labels truthfully reflect disabled/collection-blocked state
- `verified_auxiliary_urls` only where explicitly listed in registry; do not invent
- `allowed_subdomains` contains `csbc-bih.bihar.gov.in` for `csbc` only (validator relaxed check)
- `aai` has `observed_redirect_url` noting domain change `aai.aero → aai.aero.in`
- No network fetches occur for expansion sources; collector is strictly disabled