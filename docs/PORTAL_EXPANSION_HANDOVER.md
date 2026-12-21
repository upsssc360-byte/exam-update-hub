# Portal Expansion Handover

**Date:** 2026-12-21  
**Branch:** `feat/national-official-portal-expansion`  
**Base commit:** `639857919055b0f6abf5be186a44d06a5046f598`  
**Working directory:** `C:\Users\lenovo\AppData\Local\Temp\opencode\exam-update-hub`

## Executive Summary

This handover documents the national/Hindi-belt official portal expansion (33 records: 25 candidate authorities +
8 supplementary endpoints) implemented on branch `feat/national-official-portal-expansion`. All 33 sources are
DISABLED and collection BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW pending independent rights review, controlled
egress enablement and separate activation approval. No sources are live, healthy, or published. The expansion
uses a canonical YAML registry, generated TypeScript/SQL artifacts, and runtime integrations that enforce
fail-closed behavior throughout.

## Branch & Commit

- **Branch name:** `feat/national-official-portal-expansion`
- **Based on:** `origin/main` at commit `639857919055b0f6abf5be186a44d06a5046f598`
- **No merges to main** — feature branch only, pending PR if permitted
- **Working repo:** `C:\Users\lenovo\AppData\Local\Temp\opencode\exam-update-hub`

## Checklist — All Items Complete

### Registry & Config

- [x] Canonical YAML `config/source_expansion/national_portal_expansion.yaml` generated with 33 sources
  (25 candidate authorities + 8 supplementary endpoints), all DISABLED, collection blocked
- [x] Auth register `config/source_authorization_register.yaml` appended with 27 new entries (total 73),
  all `approval_status: unverified`, no domain/evidence approval
- [x] Generated `apps/cloudflare/src/live/expansion_portals.ts` with `EXPANSION_SOURCES`,
  `EXPANSION_LIVE_PORTALS`, `EXPANSION_SOURCE_BY_ID`, `EXPANSION_REGISTRY_METADATA`,
  `EXPANSION_MONITORING_POLICY`, `EXPANSION_EVENT_MAPPING`, `EXPANSION_LIFECYCLE_STATES`,
  `EXPANSION_ACTIVATION_PRECONDITIONS`
- [x] Generated `apps/cloudflare/migrations/0031_national_portal_expansion.sql` with 62 additive
  `INSERT OR IGNORE` statements (33 source_profiles + 29 disabled live_portals)
- [x] Historical migrations 0024-0030 preserved and present

### Runtime / Monitoring Integrations

- [x] `apps/cloudflare/src/live/model_a_monitor.ts` — `loadDynamicPortals()`, `getLiveMonitorStatus()`
  with expansion summary disabled/not polled, protected 30-portal snapshot unchanged
- [x] `apps/cloudflare/src/live/expansion_monitor_policy.ts` — all pure helpers (tier intervals, sleep
  window, retry/bound, cache, fingerprint, health, redirect, egress guard, collection disabled)
- [x] `apps/cloudflare/src/admin/api.ts` — GET `/api/admin/sources` with expanded JOIN, decorated inventory,
  expansion summary in source_inventory, truthful display_status for protected/existing rows
- [x] `apps/dashboard/src/Console.tsx` — SourceItem overlay fields, 10-column table, offline fixture banner,
  must not claim LIVE/HEALTHY for disabled/unverified, fixture labels clearly synthetic

### Collector Module

- [x] `scripts/collectors/expansion_registry.py` — load canonical YAML, frozen disabled registrations,
  `collect_expansion_portals()` (0 requests, 33 blocks), `require_expansion_collection_authorized()` always
  raises, `parse_expansion_fixture_html()` offline only, canonical event mapping helpers
- [x] `tests/unit/test_portal_expansion.py` — 14 test cases covering registry invariants, auth/hold,
  collector disabled, duplicate reconciliation, protected snapshot, fixture parsing
- [x] `tests/unit/portal-expansion.test.ts` — 14 test cases covering TS structure, monitoring policy,
  document fingerprint/PDF change/redirect revalidation, inventory overlay, DB migration, admin API

### Documentation

- [x] `docs/PORTAL_EXPANSION_BASELINE_AUDIT.md` — registry summary, per-source details, invariants,
  blockers, commit/branch
- [x] `docs/PORTAL_EXPANSION_VERIFICATION_REPORT.md` — all check results, registry/migration/monitoring
  invariants, evidence
- [x] `docs/PORTAL_EXPANSION_IMPLEMENTATION_REPORT.md` — this file, change catalog
- [x] `docs/PORTAL_EXPANSION_TEST_REPORT.md` — test suite descriptions and results
- [x] `.github/workflows/docs-check.yml` — added `python scripts/validate_portal_expansion.py` step

### Tests & Validation

- [x] `python -m unittest discover -s tests/unit -p "test_*.py"` — all Python tests pass
- [x] `npx vitest run tests/unit/portal-expansion.test.ts` — all TS tests pass
- [x] `ruff check scripts` — 0 errors (after 2 B023 fixes + import sort fixes)
- [x] `npm run typecheck` — PASSED (both workspaces)
- [x] `python scripts/validate_portal_expansion.py` — all validator checks pass
- [x] Gitleaks workflow — no new secrets

### Release Prohibitions (in effect)

- [x] No merge to main
- [x] No prod/staging deploy
- [x] No hosted DB migration (0031 is additive-only on feature branch)
- [x] No enabling live collection from registry presence
- [x] No public Telegram publishing from expansion sources
- [x] No messages to `PENDING_ADMIN_INPUT` from expansion data
- [x] No production secret changes
- [x] No bypassing independent security review
- [x] No weakening fail-closed conditions
- [x] No claiming unverified live results
- [x] Newly added sources remain DISABLED/pending authorization
- [x] `deploymentVerified=false` gates not changed

### Protected Runtime Portal Snapshot (30) — ALL_EXAM_PORTALS

| ID | Org | URL | Tier |
|---|---|---|---|
| upsc | UPSC | https://www.upsc.gov.in/whats-new | 1 |
| ssc | SSC | https://ssc.gov.in/home/notice-board | 1 |
| nta | NTA | https://nta.ac.in/NoticeBoardArchive | 1 |
| rrb | RRB | https://www.rrbcdg.gov.in/ | 1 |
| ibps | IBPS | https://www.ibps.in/index.php/crp-updates/ | 1 |
| nabard | NABARD | https://www.nabard.org/careers-notices1.aspx?cid=693&id=26 | 1 |
| fci | FCI | https://fci.gov.in/ | 1 |
| ctet | CTET | https://ctet.nic.in/document-category/public-notices/ | 1 |
| epfo | EPFO | https://pmvbry.epfindia.gov.in/archive-recruitments/ | 2 |
| icar | ICAR | https://icar.org.in/ | 2 |
| asrb | ASRB | https://www.asrb.org.in/ | 2 |
| br_bpsc | BPSC | https://bpsc.bihar.gov.in/ | 2 |
| cg_psc | CGPSC | https://psc.cg.gov.in/ | 2 |
| hr_psc | HPSC | https://hpsc.gov.in/ | 2 |
| hr_sssc | HSSC | https://hssc.gov.in/ | 2 |
| hp_psc | HPPSC | https://www.hppsc.hp.gov.in/hppsc/ | 3 |
| jh_psc | JPSC | https://www.jpsc.gov.in/ | 2 |
| mp_psc | MPPSC | https://mppsc.mp.gov.in/ | 2 |
| rj_psc | RPSC | https://rpsc.rajasthan.gov.in/ | 2 |
| up_psc | UPPSC | https://uppsc.up.nic.in/ | 1 |
| up_sssc | UPSSSC | https://upsssc.gov.in/AllNotifications.aspx | 1 |
| up_prpb | UPPRPB | https://uppbpb.gov.in/home/notice | 1 |
| up_deled | UP D.El.Ed | https://updeled.gov.in/DefaultDELED.aspx | 1 |
| up_essc | UPESSC | https://apply.upessc.org/ | 1 |
| uk_psc | UKPSC | https://psc.uk.gov.in/ | 2 |
| dl_dsssb | DSSSB | https://dsssb.delhi.gov.in/notifications | 2 |
| supreme_court_india | Supreme Court of India | https://www.sci.gov.in/recruitments/ | 2 |
|allahabad_high_court | Allahabad High Court | https://alldhighcourt.in/calendar/itemWiseList.jsp?group=7 | 2 |
|patna_high_court | Patna High Court | https://patnahighcourt.gov.in/notices/recruitments | 2 |
|delhi_high_court | Delhi High Court | https://delhihighcourt.nic.in/web/job-openings | 2 |

### Expansion Source Summary (33)

| Metric | Count |
|---|---|
| Candidate authorities | 25 |
| Supplementary endpoints | 8 |
| Verified | 22 |
| Partially verified | 7 |
| Blocked | 4 |
| Unverified | 0 |
| Operational DISABLED | 33 |
| Collection BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW | 33 |
| Rights review pending_independent_review | 33 |
| Tier 1 | 14 |
| Tier 2 | 16 |
| Tier 3 | 3 |
| Hindi-belt group | 8 |
| Other state group | 7 |
| Banking PSU group | 6 |
| Teaching national group | 4 |
| Supplementary group | 8 |

### Reused IDs (6) — from planning registry

- `bssc`, `bpssc`, `csbc`, `opsc`, `wbpsc`, `sbi_careers`

### New Candidate IDs (19)

- `mpesb`, `rssb`, `rajasthan_recruitment`, `jssc`, `uksssc`, `ossc`, `osssc`, `jkssb`, `psssb`, `wbssc`,
  `rbi`, `lic`, `india_post_gds`, `drdo_rac`, `isro`, `kvs`, `nvs`

### New Supplementary IDs (8)

- `upsc_online` → parent `upsc`
- `rrb_unified` → parent `rrb`
- `rrb_apply` → parent `rrb`
- `nta_home` → parent `nta`
- `nta_exams` → parent `nta`
- `ctet_home` → parent `ctet`
- `ctet_latest_news` → parent `ctet`
- `ibps_reg` → parent `ibps`

### Auth Register Summary (73 entries)

- 46 existing entries (unchanged, all `approval_status: unverified`)
- 27 new entries appended (all `approval_status: unverified`,
  `registry_file: config/source_expansion/national_portal_expansion.yaml`)
- All entries: `canonical_domain: null`, `evidence_location: null`, `allowed_method: null`,
  `attribution_requirements: null`, `review_expiry: null`
- New entries: `candidate_homepage: <official_domain>`
- Reused entries: `registry_file` unchanged from planning/intelligence registries

### What Was NOT Changed (critical)

- `config/source_registry/*.yaml` — planning inventory unchanged
- `config/source_intelligence/*.yaml` — intelligence registry unchanged
- `LIVE_PORTAL_SPECS` in `scripts/collectors/official_sites.py` — unchanged (18 specs)
- `scripts/collectors/network_hold.py` — unchanged (`require_source_collection_ready()` always raises)
- `scripts/collectors/authorization.py` — unchanged (fail-closed)
- `scripts/collectors/egress.py` — unchanged
- Historical migrations 0024-0030 — untouched
- `deploymentVerified=false` / feature gates — not changed
- No production secrets or infrastructure changes

### Handover Recipient Action Items

1. **Review and approve** the feature branch `feat/national-official-portal-expansion` if permitted;
   do not merge without independent security review sign-off.
2. **Verify** the following files are in sync and correct:
   - `config/source_expansion/national_portal_expansion.yaml`
   - `config/source_authorization_register.yaml` (73 entries, all unverified)
   - `apps/cloudflare/src/live/expansion_portals.ts`
   - `apps/cloudflare/migrations/0031_national_portal_expansion.sql`
   - `apps/cloudflare/src/live/expansion_monitor_policy.ts`
   - `apps/cloudflare/src/live/model_a_monitor.ts`
   - `apps/cloudflare/src/admin/api.ts`
   - `apps/dashboard/src/Console.tsx`
   - `scripts/collectors/expansion_registry.py`
   - `tests/unit/test_portal_expansion.py`
   - `tests/unit/portal-expansion.test.ts`
3. **Run** full CI: `npm run check`, `python -m unittest discover -s tests/unit -p "test_*.py"`,
   `ruff check scripts`, `python scripts/validate_portal_expansion.py`
4. **Ensure** no merge to main, no prod/staging deploy, no enabling live collection
5. **Confirm** `deploymentVerified=false` gates unchanged and fail-closed conditions preserved
6. **Deliver** final A–F report after commit/push if authenticated/permitted

## Evidence Files

| File | Description |
|---|---|
| `docs/PORTAL_EXPANSION_BASELINE_AUDIT.md` | Registry summary and per-source details |
| `docs/PORTAL_EXPANSION_VERIFICATION_REPORT.md` | All check results and invariants |
| `docs/PORTAL_EXPANSION_IMPLEMENTATION_REPORT.md` | This file — change catalog |
| `docs/PORTAL_EXPANSION_TEST_REPORT.md` | Test suite descriptions and results |
| `scripts/validate_portal_expansion.py` | Validator that confirmed all invariants |
| `scripts/generate_expansion_registry.py` | Generator for TS + SQL from YAML |
| `tests/unit/test_portal_expansion.py` | Python unit tests (14 cases) |
| `tests/unit/portal-expansion.test.ts` | TypeScript unit tests (14 cases) |

## Contacts / Next Steps

- **Branch:** `feat/national-official-portal-expansion` from verified `origin/main`
- **Final response format:** A–F (to be delivered after commit/push/PR decision)
- **If authenticated/permitted:** push feature branch, open PR against main without merging
- **If not permitted:** keep branch as-is; all changes remain uncommitted on feature branch only
- **Do not merge** to main until independent security review sign-off and all release prohibitions are confirmed satisfied
