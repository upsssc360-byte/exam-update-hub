# Staging Preflight & Source Enablement Proposal

## 1. Isolated Staging Dry-Run Design

- **Database:** Isolated staging D1 (`exam-update-hub-staging-db`) with migrations `0001`–`0006`.
- **Queue:** Isolated staging Queue (`exam-update-hub-staging-jobs`).
- **Worker & Auth:** Separate `staging` Wrangler environment with staging-only `ADMIN_API_TOKEN` (`EXAM_HUB_ENV=staging`).
- **Telegram Safety:** `dryRun: true` persists `DRY_RUN_ONLY` in `deliveries` and `dry_run = 1, status = 'dry_run_ok'` in `telegram_delivery_attempts` without calling `sendMessage`, verified in [`tests/unit/staging-dryrun.test.ts`](../tests/unit/staging-dryrun.test.ts).

## 2. Source Enablement Proposal (Future Owner-Authorized Rollout)

All 24 priority profiles in [`config/source_intelligence/`](../config/source_intelligence/central.yaml) and 14 state PSCs in [`other_states.yaml`](../config/source_intelligence/other_states.yaml) remain disabled by default. Before any individual source is enabled:

| Group | Candidate IDs | Current State | Evidence & Pre-Enablement Requirement |
|---|---|---|---|
| **Wave 1 (Static/Server HTML)** | `upsc`, `upsssc`, `uppsc`, `upprpb`, `bpsc`, `bpssc`, `csbc`, `bssc`, `btsc`, `nta`, `ibps`, `epfo`, `esic`, `icar`, `iari`, `asrb` | `PARTIAL`, disabled | Verify section CSS/marker selectors against 3 consecutive read-only HTML snapshots, add source-specific fixture tests, confirm robots/terms, and enable human-approval gate. |
| **Wave 2 (Subdomain/Hindi/Secondary)** | `rrb`, `nabard`, `fci`, `india_post`, `up_police` | `PARTIAL`, disabled | Map English/regional recruitment sub-portals (e.g., NABARD English careers, RRB regional boards, India Post GDS domain) with live HTTP 200 evidence. |
| **Wave 3 (JS-SPA / Blocked)** | `ssc`, `sbi_careers`, `employment_news` | `PARTIAL` (SPA) / `PENDING_ACCESS` | Perform bounded read-only API/browser inspection for `ssc` & `sbi_careers`; re-verify `employment_news` reachability; keep disabled until verified. |
| **Wave 4 (Other State PSCs)** | `mppsc` .. `tspsc` (14 entries) | `UNVERIFIED`, disabled | Full homepage & section-level live verification required; must remain disabled until audited. |

See [`SOURCE_VERIFICATION_REPORT.md`](SOURCE_VERIFICATION_REPORT.md) and [`STAGING_AND_PRODUCTION_RUNBOOK.md`](STAGING_AND_PRODUCTION_RUNBOOK.md) for deployment & rollback procedures.
