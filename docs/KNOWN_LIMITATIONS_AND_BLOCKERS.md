# KNOWN LIMITATIONS AND BLOCKERS — Exam Update Hub (Phase 9 close-out)

**Date:** 2026-12-16 · **Branch:** `feat/final-system-integration` @ `d96b133dcb0c3f4c09b4ff4ad50def0bd467f1cb`
**Final decision:** `SYSTEM PARTIALLY COMPLETE — SPECIFIC BLOCKERS REMAIN`

## A. Blockers preventing GitHub PR readiness (external)

1. **No GitHub credentials in this environment** (no `GH_TOKEN`/`GITHUB_TOKEN`, no `~/.netrc`, no git credential store, no GitHub connector).
2. **Device-flow authentication failed in all 3 permitted attempts:**
   - Attempt 1 — code `3CF7-3253`, `https://github.com/login/device`: expired before completion (login process did not survive).
   - Attempt 2 — code `7D79-644B`, approved by the owner, but the sandbox request to `https://github.com/login/oauth/access_token` failed: `read tcp …: connection reset by peer`.
   - Attempt 3 — code `801F-2242`: GitHub returned `This 'device_code' has expired. (expired_token)`.
   - `gh auth status` → "You are not logged into any GitHub hosts."
3. **Consequences:** no push of `feat/final-system-integration`, no remote-branch verification, no pull request, no GitHub Actions CI run. Everything push-side is prepared and locally verified (§B).

## B. What is READY the moment credentials exist

- Branch `feat/final-system-integration` at `d96b133dcb0c3f4c09b4ff4ad50def0bd467f1cb` (parent = Phase 8 `c2e00c7a…`, `origin/main` is an ancestor — fast-forward push, no force needed).
- Pre-push evidence: `npm run check` exit 0 (**249/249** Node tests + typecheck + build), Python **94/94**, `ruff check scripts` PASS, `validate.py`/`validate_environments.py`/`validate_source_registry.py` PASS, `gitleaks dir` + `gitleaks git` (79 commits) **no leaks**, `git fsck` clean.
- PR body content drafted in `FINAL_SYSTEM_COMPLETION_REPORT.md` (test evidence + release blockers).

## C. Release-gate blockers (mandatory — see FINAL_SECURITY_RELEASE_GATE.md)

| Blocker | State |
|---|---|
| Independent security review (reviewer ≠ implementer of Phase 6/8/integration) | BLOCKED — no reviewer; gate fixed in code, not configurable |
| Controlled egress (DNS-pinned, IP-bound, no redirects, fail closed) | BLOCKED — hard hold in code; live `503 SOURCE_POLL_SAFETY_HOLD` |
| Source rights authenticity | BLOCKED — collection disabled |
| Hosted Cloudflare D1 verification | NOT TESTED (local D1 only) |
| Backup/recovery rehearsal | NOT TESTED (procedure prepared) |
| Telegram private staging E2E | BLOCKED — no verified staging bot/chat configured (report: `TELEGRAM_STAGING_PREVIEW_REPORT.md`) |
| Ambiguous-delivery (Phase 5 H-2) | BLOCKED — open finding |
| Monitoring / dead-man | BLOCKED — webhook not configured |
| Cloudflare/Drive isolation | BLOCKED — not configured |
| F-3 … F-6 + Phase 7 F-1 + Phase 8 independent verification | OPEN (displayed on dashboard) |

## D. Functional limitations (by design / honest state)

- **Human approval** requires an individual Cloudflare Access identity (`cf-access-jwt-assertion` + issuer/audience/subject policy). The shared admin bearer token cannot approve: live `401 REVIEW_IDENTITY_REQUIRED`. This is intentional (no self-approval).
- **Public Telegram publishing** is default-off (`503 PUBLICATION_SENDER_NOT_ENABLED`); the dashboard landing page's `@examupdatehub1` link is display-only.
- **Scheduler tick** is safety-held (503) until egress verification; YAML cron presence ≠ operational (verified live).
- **Synthetic orchestrator cycle** reports `DEGRADED` with skipped agents when subsystems are unconfigured — blocked components are never shown as healthy.
- **Agent health** shows `UNKNOWN` for never-executed agents (0/14 healthy) — truthful, not green.
- **Local demo data** is synthetic (`.example` domains, labelled "SYNTHETIC FIXTURE"); no real institution rights are claimed; live collection stays disabled.
- **Repo-wide `ruff check .`** reports 2 pre-existing style findings in Phase 8's tracked evidence script `docs/phase8-evidence/reproduce_f2.py` — evidence files are not rewritten; CI's scope (`ruff check scripts`) passes.
- **Local `ADMIN_API_TOKEN`** lives only in gitignored `.dev.vars`; it is a local development credential, not a production secret, and appears in no commit (gitleaks clean).

## E. Environment / tooling limitations

- **Sandbox snapshot instability:** `.git`, `apps/`, `node_modules`, `.cache` were dropped between messages twice this phase. Recovery procedure (re-clone from verified Phase 8 bundle → re-apply changes → full re-verification) is documented in `DEPLOYMENT_AND_RECOVERY_RUNBOOK.md` §D; all evidence was regenerated after recovery.
- **No clipboard** in sandbox (gh device code must be typed manually).
- Playwright/Chromium installed under the workspace for UI inspection; reinstalled after snapshot loss.

## F. Production activation

**Not activated.** No production migration, no deployment, no collection enablement, no public sends, no provisioning, no purchases, no force-push, no branch deletion, no merging of unreviewed code. Activation only after every mandatory gate is PASS with evidence and the owner explicitly approves the activation plan in `FINAL_SECURITY_RELEASE_GATE.md`.
