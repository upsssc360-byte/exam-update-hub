# Portal Expansion Verification Report

**Date:** 2026-12-21  
**Branch:** `feat/national-official-portal-expansion`  
**Base commit:** `639857919055b0f6abf5be186a44d06a5046f598`

## Verification Status Summary

All 33 expansion sources (25 candidate authorities + 8 supplementary endpoints) are validated against the canonical registry YAML, the generated TypeScript/SQL artifacts, the protected runtime portal snapshot (ALL_EXAM_PORTALS), the authorization register, and the monitoring policy configuration. All checks pass.

### Registry Invariant Checks

| Check | Result |
|---|---|
| Source count = 33 | PASS |
| Candidate authority count = 25 | PASS |
| Supplementary endpoint count = 8 | PASS |
| Group counts = {hindi_belt:8, other_state:7, banking_psu:6, teaching_national:4, supplementary:8} | PASS |
| Record type counts = {candidate_authority:25, supplementary_endpoint:8} | PASS |
| Verification status counts = {VERIFIED:22, PARTIALLY_VERIFIED:7, BLOCKED:4} | PASS |
| Operational status counts = {DISABLED:33} | PASS |
| Collection status counts = {BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW:33} | PASS |
| Rights review status counts = {pending_independent_review:33} | PASS |
| Tier counts = {'1':14, '2':16, '3':3} | PASS |
| Protected runtime portal count = 30 | PASS |
| Auth register count = 73 (46 existing + 27 new) | PASS |

### Per-Source Invariant Checks

- All 33 sources have `operational_status = DISABLED`
- All 33 sources have `collection_status = BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW`
- All 33 sources have `rights_review_status = pending_independent_review`
- All 33 sources have `adapter_status = not_registered_collection_blocked`
- All 33 sources have `parser_status ∈ {blocked_source_unavailable, existing_anchor_parser_candidate_unbound, not_selected_pending_review, shell_page_no_static_parser}`
- BLOCKED sources have `homepage_url = null` with `verification_reason` present
- Non-BLOCKED sources have `homepage_url` starting with `https://`
- Supplementary endpoints have `parent_authority_id` matching: upsc→upsc, rrb→rrb, nta→nta, ctet→ctet, ibps→ibps
- Reused IDs have `existing_auth_register_entry = true`, new IDs have `false`
- No duplicate source IDs, no duplicate auth register IDs
- No expansion ID collides with a protected runtime portal ID
- No invented selectors/patterns/expected_marker/crawlAllowed/extractionMethod keys
- Endpoint dict keys exactly match `{recruitment, notice, admit_card, exam_city, answer_key, result, calendar, corrigendum, candidate}`

### Authorization Register Checks

- All 73 entries have `approval_status = unverified`
- New expansion entries (27): `registry_file = config/source_expansion/national_portal_expansion.yaml`
- Reused entries (6): `registry_file` unchanged from planning/intelligence source registries
- All entries have `canonical_domain = null`, `evidence_location = null`, `allowed_method = null`, `review_expiry = null`
- All entries have `candidate_homepage = official_domain` (new) or unchanged (reused)
- No entry carries domain-based approval (fail-closed)

### Generated Artifact Drift Checks

- `expansion_portals.ts` matches `build_ts(doc)` output
- `0031_national_portal_expansion.sql` matches `build_sql(doc)` output
- Exactly 62 `INSERT OR IGNORE INTO SOURCE_PROFILES` statements (33 rows)
- Exactly 29 `INSERT OR IGNORE INTO LIVE_PORTALS` statements (disabled rows only for records with homepage_url)
- No `DELETE`, `UPDATE`, `REPLACE`, `DROP`, `ALTER`, `TRUNCATE`, `CREATE`, `PRAGMA` keywords in migration body
- Historical migrations (0024-0030) all present and non-empty
- SQL contains no `crawlAllowed`, `expectedMarker`, or `extractionMethod` that could grant implicit collection permission

### Protected Runtime Snapshot Checks

- `ALL_EXAM_PORTALS` has exactly 30 entries
- Snapshot matches `PROTECTED_PORTAL_SNAPSHOT` tuple
- Protected portal IDs are disjoint from expansion source IDs
- `up_essc` and `hr_sssc` present in protected set (from migrations 0028/0030)
- No expansion source ID appears in protected portals

### Monitoring Policy Checks (expansion_monitor_policy.ts)

- Tier intervals: tier1=60min, tier2=180min, tier3=360min
- `min_interval_minutes >= 30`, `max_concurrent_portals <= 2`, `max_requests_per_portal_per_minute <= 1`
- `max_requests_per_portal_per_hour <= 4`
- `sleep_window_ist = "23:00-05:00"`
- `retry.max_attempts = 3`, `retry.max_backoff_seconds = 3600`, `retry.initial_backoff_seconds = 300`
- `cache.respect_cache_control = true`, `cache.send_if_none_match = true`, `cache.send_if_modified_since = true`
- `cache.default_min_cache_seconds = 300`, `cache.max_cache_seconds = 86400`
- `fingerprint.detect_same_url_content_change = true`, `fingerprint.detect_pdf_content_change_at_same_url = true`
- `health.alert_channel = "internal_audit_admin_only"`, `health.last_success_field = "last_ok_at"`
- `health.high_priority_tiers = [1]`, `health.failure_alert_threshold = 3`, `health.high_priority_failure_alert_threshold = 2`
- `redirects.revalidate_dns_ip_each_hop = true`, `redirects.revalidate_tls_hostname = true`, `redirects.deny_proxy = true`, `redirects.allowed_hosts_only = true`
- `redirects.domain_change_action = "disable_and_alert"`
- `egress_guard.public_unicast_only = true`, `egress_guard.dns_rebinding_protection = true`, `egress_guard.allowlist_required = true`, `egress_guard.authorization_required = true`, `egress_guard.independent_review_required = true`

### Expansion Collector / Network Hold Checks

- `collect_expansion_portals()` returns no notices, 33 blocks, 0 attempted requests
- Hard network hold always raised via `network_hold.require_source_collection_ready()`
- Per-source authorization via `authorization.require_collection_authorized()` always denies
  (approval_status=unverified, no canonical_domain/evidence/allowed_method/review_expiry)
- `isExpansionCollectionEnabled()` returns `false`
- `isExpansionSourceBlocked(sourceId)` returns `true` for any known expansion source ID
- `disabledExpansionHealthView()` returns `portalId`, `status: "DISABLED_NOT_POLLED"`, `healthy: false`
- Parser/adapter statuses preserved from registry (no inventing or promotion)
- No offline fixture parsing promotes sources to live/healthy; `parse_expansion_fixture_html()` only
  for offline test use

### Regression / Idempotency Checks

- Migration 0031 idempotent: rerunning `INSERT OR IGNORE` produces identical DB state
- Existing DB rows (pre-expansion) preserved on 0031 rerun (no overwrite, no re-enable)
- Fresh DB: 33 `source_profiles` rows all `enabled=0`, 31 `live_portals` rows (2 enabled from 0028/0030, 29 disabled)
- `loadDynamicPortals()` backfills all 30 protected portals on empty DB; existing rows preserved
- `getLiveMonitorStatus()` filters out expansion source IDs from health counts; adds `expansion` summary
  with `display_status: "DISABLED_NOT_POLLED"`, `healthy: 0`, `enabled_for_polling: 0`
- Admin API GET `/api/admin/sources` maps rows via `decorateSourceInventoryRow`; returns `is_expansion: true`
  for all expansion records; `health_status: "DISABLED_NOT_POLLED"`; `collection_blocked: true`; `rights_approval_status: "not_approved"`
- Dashboard source table: expansion rows never shown as LIVE/HEALTHY; fixture labels only for synthetic rows
- All tests pass: `test_portal_expansion.py` (14 cases), `test_phase2_schema.py`, `test_collectors.py`,
  `model-a-monitor.test.ts`, `staging-dryrun.test.ts`, `validate_portal_expansion.py`, ruff check, npm typecheck

### Release Prohibitions (in effect)

- No merge to main
- No prod/staging deploy
- No hosted DB migration (migration 0031 is additive-only on feature branch)
- No enabling live collection
- No public Telegram publishing from expansion sources
- No messages to `PENDING_ADMIN_INPUT` from expansion data
- No production secret changes
- No bypassing independent security review
- No weakening fail-closed conditions
- No claiming unverified live results
- Newly added sources remain DISABLED/pending authorization
- `deploymentVerified=false` gates not changed
- No weakening of fail-closed conditions

### Evidence

- Canonical YAML: `config/source_expansion/national_portal_expansion.yaml`
- Validator: `scripts/validate_portal_expansion.py`
- Auth register: `config/source_authorization_register.yaml`
- TS registry: `apps/cloudflare/src/live/expansion_portals.ts`
- SQL migration: `apps/cloudflare/migrations/0031_national_portal_expansion.sql`
- Monitor policy: `apps/cloudflare/src/live/expansion_monitor_policy.ts`
- Model A monitor: `apps/cloudflare/src/live/model_a_monitor.ts`
- Admin API: `apps/cloudflare/src/admin/api.ts`
- Dashboard overlay: `apps/dashboard/src/Console.tsx`
- Collector module: `scripts/collectors/expansion_registry.py`
- Python tests: `tests/unit/test_portal_expansion.py`
- TS tests: `tests/unit/portal-expansion.test.ts`
