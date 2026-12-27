# Production hardening review (main @ 13adae2)

**Status: NOT production-ready. Production activation remains BLOCKED** until the owner gates in
`docs/RELEASE_CHECKLIST.md` and `docs/FINAL_SECURITY_RELEASE_GATE.md` have dated evidence and an
independent review is recorded. This change does not deploy, migrate, enable collection, or publish.

## Corrections to earlier handover notes
- PR #26 was merged into `main` on 2026-12-17 (merge commit `6bf96bf`, message "Merge PR #26: Final System
  Integration & Production Activation"). Earlier notes describing it as OPEN and unmerged were stale.
- Many commits landed on `main` after that merge. Whether any production Worker, D1 migration, or public
  channel posting is live was **not verified** here; it requires the owner's Cloudflare and GitHub variable state.

## Defects fixed in this change
| # | Severity | Location | Defect | Fix |
|---|---|---|---|---|
| 1 | High | `live/admin_bot.ts` | Admin Telegram agent could post directly to the public channel (`publish_group_post_now`, batch, draft callback, uploads), bypassing reviewer approval and the publication journal, with a hardcoded public chat ID default. | Public send requires `PUBLISH_PUBLIC_CHANNEL=true` and an explicit `TELEGRAM_EXAM_CHAT_ID`; otherwise refused and nothing is sent. No hardcoded chat ID fallback. |
| 2 | High | `live/admin_bot.ts` `trigger_workflow` | Chat-triggered dispatch of `deploy-production.yml` (deploy_worker=true). | Removed from the allowlist. |
| 3 | High | `live/admin_bot.ts` `replyAdmin` | Ambiguous send (timeout/exception returns `null`) was followed by an immediate second `sendMessage`, risking duplicate messages. | Retry only on explicit Telegram HTTP 400 rejection (not delivered). Timeouts/429/5xx are never resent. |
| 4 | High | `.github/workflows/deploy-production.yml` | Mutating inputs (`apply_migrations`, `deploy_worker`, `sync_worker_secrets`, `verify_telegram`) defaulted to `true`. | All default `false`. |
| 5 | High | same | `INDIA_RELAY_URL` fell back to a hardcoded third-party host (`test-8182.onvoroa.com`) while `INDIA_RELAY_TOKEN` is synced as a secret. | Fallback removed (empty = no relay). |
| 6 | Medium | same | Hardcoded personal admin chat ID default. | Removed; must be set as a variable. |
| 7 | Medium | same | Pre-migration D1 backup used `|| true`; migration could run without a backup. | Backup must exist and be non-empty or the job stops. |
| 8 | Low (test defect) | `tests/unit/test_forensic_fixes.py` | Fixed `Last-Modified` fixture date became "stale" over time and masked the oversized-PDF check (test failed on `main`). | Fixture uses current date; assertion unchanged. |

## Tests added
- `tests/unit/admin-bot-publish-gate.test.ts` (8): gate off/on, no hardcoded channel, no fetch on refused publish, no workflow dispatch, deploy-production not dispatchable, no resend on timeout, retry only on 400, no retry on 429.
- `tests/unit/test_production_workflow_defaults.py` (3): mutating defaults false, no hardcoded relay/personal chat, backup failure blocks migration.

## Verification (local, sandbox)
- `npm run check` (typecheck + Vitest + build): **305/305** passed, build OK (Node 22.24.0).
- Python `unittest discover`: **229/229** OK (was failing 8 modules on missing `pymupdf`; installed from `requirements-dev.txt`).
- `scripts/validate.py`, `validate_environments.py`, `validate_source_registry.py`: PASS.
- Ruff `scripts/`: the only findings are `EXE001` shebang/executable-bit, caused by file-mode loss in this sandbox (git index is unchanged); no code findings.
- Not run: gitleaks (binary not installed in this sandbox), hosted Cloudflare, Telegram, GitHub Actions CI on this branch.

## Still open (owner / external gates; not closed by code)
- Independent security review: **PENDING**. No reviewer has been appointed or has signed off.
- Hosted Cloudflare D1 migrations, backup/restore, isolation: **NOT TESTED** in this review.
- Private Telegram staging: **NOT CONFIGURED**.
- Legacy workflows still on `main` with unsafe defaults or live cron paths (`hybrid-blocked-scanner`, `nightly-code-doctor`, `publish-pdf-notice`, `live-exam-monitor`): **not audited line by line**; `publish-pdf-notice` public path depends on `ENABLE_AUTOMATED_COLLECTION` and `PUBLISH_PUBLIC_CHANNEL` repository variables whose live values are unknown.
- Model A 1-minute cron in the Worker (`LIVE_MODEL_A_ENABLED=true` in the generated production config): behaviour depends on the three publish/collection flags; not verified live.
- Any other direct Telegram `fetch` sends (`model_a_monitor.ts`, `self_healing.ts`) bypass the durable journal and were **not changed** in this review.
- `DEFAULT` admin identity constant `AUTHORIZED_ADMIN_ID` remains in code (identity check, not a secret).
- Credentials exposed in chat during this session: rotate/revoke the GitHub PAT that was pasted.

## Pending: workflow changes not in this push
The GitHub token used for this push lacked the `workflow` scope, so the changes to
`.github/workflows/deploy-production.yml` (defaults false, no relay/personal-chat fallback,
backup must succeed), the test `tests/unit/test_production_workflow_defaults.py`, and the new
manual workflow `.github/workflows/source-link-check.yml` are kept in a separate patch
(`0001-Harden-public-publishing-production-workflow-default.patch` and
`0001-Add-source-inventory-status-only-link-check-and-sour.patch`) for the owner to apply with a
`workflow`-scoped credential. Until then the production deploy workflow on `main` still has the unsafe defaults.
