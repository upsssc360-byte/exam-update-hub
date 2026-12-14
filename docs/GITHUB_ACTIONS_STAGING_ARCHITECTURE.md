# Phase 6 — GitHub Actions Staging Deployment Architecture

> **Preparation Phase Only:** This document specifies the manual GitHub Actions staging architecture implemented in [`deploy-staging.yml`](../.github/workflows/deploy-staging.yml). Do **not** trigger this workflow or create remote resources until all required owner actions below are complete.

---

## 1. Architecture Overview

The repository separates **continuous quality verification** (`push` / `pull_request` workflows) from **manual, environment-gated staging deployment**:

- **Continuous Integration (existing, automatic, secretless):**
  - [`ci.yml`](../.github/workflows/ci.yml) — Typecheck, Vitest (`101` tests), Vite build, and D1 migrations `0001`–`0007` against local emulator (`phase2a-local-only`).
  - [`docs-check.yml`](../.github/workflows/docs-check.yml) — Ruff, link/credential validator, environment/source validators, Python unit tests.
  - [`security.yml`](../.github/workflows/security.yml) — Gitleaks full-history secret scan (`${{ secrets.GITHUB_TOKEN }}`).
- **Controlled Staging Provisioning & Deployment (new, manual-only):**
  - [`deploy-staging.yml`](../.github/workflows/deploy-staging.yml) — Uses `workflow_dispatch` **only** + `environment: staging` protection + concurrency lock (`deploy-staging`) + `permissions: contents: read`.
  - Runs `npm ci && npm run check` first, verifies secrets/variables without printing values, checks Wrangler authentication (`CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`), optionally provisions staging D1 (`exam-update-hub-staging-db`) and entitlement-gated Queue (`exam-update-hub-staging-jobs`), generates ephemeral gitignored `apps/cloudflare/wrangler.jsonc` (`env.staging` only), applies remote D1 migrations `0001`–`0007`, uploads Worker runtime secrets via stdin (`wrangler secret bulk`), deploys `--env staging`, and performs read-only `/health`, `/api/admin/agents`, and Telegram `getMe`/`getChat`/`getChatMember` verification.

---

## 2. Required GitHub `staging` Environment Configuration

Currently `GET /repos/upsssc360-byte/exam-update-hub/environments` returns **`0` environments**. Because this phase must not modify repository settings automatically, configure the **`staging`** environment manually in GitHub before running [`deploy-staging.yml`](../.github/workflows/deploy-staging.yml):

1. Open **GitHub Repository -> Settings -> Environments -> New environment**.
2. Name the environment **`staging`**.
3. Enable **Deployment protection rules**:
   - Check **Required reviewers** and add the repository owner account (ensures every manual `workflow_dispatch` pauses for explicit human approval before accessing staging secrets or Cloudflare).
   - Enable **Prevent self-review** only if multiple maintainers exist; otherwise single-owner required approval provides a mandatory interactive confirmation step.
4. Set **Deployment branches and tags** to **Selected branches and tags** and allow only `main` and `feat/phase-2-central-backend` (prevents arbitrary feature branches or forks from targeting staging).
5. Move or create staging-scoped secrets and variables inside the **`staging`** environment (or keep shared CI auth at repo level and staging runtime credentials inside `staging`):
   - **Required Secrets in `staging`:** `ADMIN_API_TOKEN`, `TELEGRAM_EXAM_ALERT_BOT_TOKEN`
   - **Required Variables in `staging`:** `TELEGRAM_EXAM_CHAT_ID` (`@examupdatehub1`), `TELEGRAM_MONITOR_CHAT_ID` (private negative group ID)
   - **Optional Variable once D1 exists:** `STAGING_D1_DATABASE_ID` (UUID of `exam-update-hub-staging-db`)
   - **Optional Variable if custom domain/route used:** `STAGING_WORKER_URL`
6. Delete exposed/deprecated repository secrets **`GH_PERSONAL_ACCESS_TOKEN`** and **`CLOUDFLARE_GLOBAL_API_KEY`** from **Settings -> Secrets and variables -> Actions**, and revoke `GH_PERSONAL_ACCESS_TOKEN` in **Developer settings -> Personal access tokens**.

---

## 3. Secret & Variable Mapping (Present vs. Missing)

| GitHub Name | Scope & Type | Present in GitHub API Audit? | Target Consumption | Current Blocker / Status |
|---|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Repo Secret | **Present** (`2026-12-01T11:15:50Z`; value unverified) | Wrangler CLI env auth (`CLOUDFLARE_API_TOKEN`) | Validity & Workers/D1/Queues scopes unverified |
| `CLOUDFLARE_ACCOUNT_ID` | Repo Variable | **Present** (`2026-12-01T10:47:35Z`; value unverified) | Wrangler CLI env auth (`CLOUDFLARE_ACCOUNT_ID`) | Account ID correctness & Queues plan entitlement unverified |
| `ADMIN_API_TOKEN` | `staging` Secret | **Absent** | `wrangler secret bulk` -> Worker `ADMIN_API_TOKEN` & health check header | Owner must generate fresh 64-hex token and store in GitHub Secrets |
| `TELEGRAM_EXAM_ALERT_BOT_TOKEN` | `staging` Secret | **Absent** | `wrangler secret bulk` -> Worker `TELEGRAM_EXAM_ALERT_BOT_TOKEN` & read-only `getMe` | Owner must rotate compromised token in `@BotFather` and store new token |
| `TELEGRAM_EXAM_CHAT_ID` | `staging` Variable | **Absent** | Generated `wrangler.jsonc` (`vars.TELEGRAM_EXAM_CHAT_ID`) | Must equal `@examupdatehub1` |
| `TELEGRAM_MONITOR_CHAT_ID` | `staging` Variable | **Absent** | Generated `wrangler.jsonc` (`vars.TELEGRAM_MONITOR_CHAT_ID`) & `getChat` check | Owner must create private group, capture `-100...` numeric ID, and configure variable |
| `STAGING_D1_DATABASE_ID` | `staging` Variable | **Absent** | Generated `wrangler.jsonc` (`d1_databases[0].database_id`) | Populated automatically if `provision_d1=true`, or set manually once created |
| `STAGING_QUEUE_NAME` | Fixed Staging Name (`exam-update-hub-staging-jobs`) | **Not created** | Generated `wrangler.jsonc` (`queues.producers[0].queue`) | Bound **only** when both `enable_queue=true` and `cloudflare_queue_entitled=true` |
| `GEMINI_API_KEY`, `GROQ_API_KEY` | Repo/Staging Secrets *(optional)* | **Present** (`2026-12-02T04:34Z`; value unverified) | Synced via `wrangler secret bulk` only if non-empty | Optional; disabled by default until AI verification is used |

---

## 4. Cloudflare Resource Provisioning Plan (Staging Only)

Reference free-tier allowances from [`CLOUDFLARE_RESOURCE_PLAN.md`](CLOUDFLARE_RESOURCE_PLAN.md):

| Resource | Planned Staging Name | Free-Tier Reference Limits | Workflow Provisioning Behavior |
|---|---|---|---|
| **Worker** | `exam-update-hub-staging-worker` | `100,000` req/day; `10 ms` CPU; `50` external subrequests; `128 MB` RAM | Deployed **only** via `wrangler deploy --env staging`; no production config generated |
| **Cron Trigger** | `["0 * * * *"]` | `5` Cron triggers/account; `15 min` max wall time | Declared only inside `env.staging`; sources remain `enabled: false` (`0` polls executed) |
| **D1 Database** | `exam-update-hub-staging-db` | `5M` rows read/day; `100k` rows written/day; `500 MB`/db; `10` dbs | Created only when `provision_d1=true` and missing from `wrangler d1 list --json`; migrations `0001`–`0007` applied with `-y` |
| **Queue** | `exam-update-hub-staging-jobs` | `10,000` ops/day; `24h` retention (`86400s`); `$0.40/million` overage | **Dual-gated:** skipped unless **both** `enable_queue=true` and `cloudflare_queue_entitled=true` after owner checks Cloudflare billing plan |

---

## 5. Security Review of [`deploy-staging.yml`](../.github/workflows/deploy-staging.yml)

- **Trigger & Approval Isolation:** `workflow_dispatch` only (no `push`, `pull_request`, or `schedule`), single-flight `concurrency` group (`deploy-staging`), and `environment: staging` approval gate.
- **Supply-Chain Integrity:** Both official actions (`actions/checkout`, `actions/setup-node`) are pinned by full 40-character commit SHA. Wrangler runs directly from lockfile-pinned `npm ci` (`wrangler@4.169.1`) rather than unpinned third-party deploy wrappers.
- **Least Privilege:** `permissions: contents: read` — workflow cannot push commits, open PRs, or alter repository settings.
- **Zero Secret Leakage:**
  - Validation step checks truthiness and format in memory and prints only `PASS: <KEY> is present (value withheld)`.
  - Worker secrets upload via `npx wrangler secret bulk` over `stdin` (`spawnSync(..., { input })`) — never written to temporary secret files on disk and never passed in CLI argv.
  - Ephemeral `apps/cloudflare/wrangler.jsonc` contains no raw secrets and is deleted unconditionally (`if: always()`).
- **Deprecated Secrets Blocked:** `CLOUDFLARE_GLOBAL_API_KEY` and `GH_PERSONAL_ACCESS_TOKEN` are never mapped or referenced anywhere in the workflow.
- **Operational Safety Invariants:**
  - `TELEGRAM_EXAM_CHAT_ID` is verified to equal `@examupdatehub1`, while `TELEGRAM_MONITOR_CHAT_ID` is forced to match `/^-\d{5,20}$/` and rejected if equal to `@examupdatehub1`.
  - Telegram verification executes only `getMe`, `getChat`, and `getChatMember` — **zero `sendMessage` calls**.
  - Production deployment, recruitment sources (`enabled: false`), and `agent_06_social_media` (`enabled: false`) remain untouched and disabled.
