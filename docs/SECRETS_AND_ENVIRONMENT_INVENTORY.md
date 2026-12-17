# PHASE 1 — COMPLETE GITHUB SECRETS & VARIABLES INVENTORY

**Date:** 2026-12-17  
**Repository:** `https://github.com/upsssc360-byte/exam-update-hub`  
**Branch audited:** `feat/final-system-integration` (HEAD `970090dfba8d8b2724963d0af3850c4f709122bb`)  
**Mode:** Strictly READ-ONLY (zero secrets, variables, environments, or settings were created, modified, rotated, or deleted; zero Telegram messages sent; zero secret values retrieved or printed).

---

## 1. GitHub Environments, Protection Rules & Branch Restrictions

| Environment | Exists? | Secrets Count | Variables Count | Protection Rules | Required Reviewers | Deployment Branch Policy |
|---|---|---:|---:|---|---|---|
| `staging` | **Yes** | **0** | **0** | `branch_policy` (ID `76528634`) | **None** | `custom_branch_policies: true` — allows **only** `main` and `feat/phase-2-central-backend` |
| `production` | **No** (`HTTP 404`) | N/A | N/A | None | None | N/A |

### Critical Environment Finding
- **`feat/final-system-integration` is NOT allowed to deploy to `staging`:** The `staging` environment enforces a custom deployment branch policy permitting only `main` and `feat/phase-2-central-backend`. Running `.github/workflows/deploy-staging.yml` from `feat/final-system-integration` will be blocked by GitHub Environments until `feat/final-system-integration` is added to the `staging` branch policy (or PR #26 is merged to `main`).
- **`production` environment does not exist:** No isolated `production` GitHub Environment, required-reviewer gate, or production-scoped secrets exist yet.

---

## 2. Complete Inventory of Discovered Secrets & Variables (Names Only)

### 2A. Core & Requested Credentials Matrix

| Secret / Variable | Type | Scope Configured | Exists? | Required By | Status |
|---|---|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Secret | Repository | **Yes** (`2026-12-01`) | `deploy-staging.yml`, Wrangler CLI, `scripts/` | **Available** (repo-level; inherited by `staging` job) |
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Repository | **Yes** (`2026-12-01`) | `deploy-staging.yml`, Wrangler CLI, `scripts/` | **Available** (repo-level; inherited by `staging` job) |
| `ADMIN_API_TOKEN` | Secret | Repository | **Yes** (`2026-12-02`) | `deploy-staging.yml` (reference comparison only), Worker runtime | **Available** (production/reference token; **cannot** be reused as `STAGING_ADMIN_API_TOKEN`) |
| `TELEGRAM_EXAM_ALERT_BOT_TOKEN` | Secret | Repository | **Yes** (`2026-12-02`) | `deploy-staging.yml` (read-only metadata & distinctness check), Worker runtime | **Available** (production/reference bot; **cannot** be reused for staging sends) |
| `TELEGRAM_EXAM_CHAT_ID` | Variable | Repository | **Yes** (`2026-12-02`) | `deploy-staging.yml` (must equal `@examupdatehub1`), Worker runtime | **Available** |
| `TELEGRAM_MONITOR_CHAT_ID` | Variable | Repository | **Yes** (`2026-12-02`) | `deploy-staging.yml` (must be negative numeric group ID), Worker runtime | **Available** |
| `STAGING_ADMIN_API_TOKEN` | Secret | Neither (`staging` = 0, repo = absent) | **No** | `deploy-staging.yml` (`sync_worker_secrets`, `deploy_worker`, Admin API probe) | **MISSING — blocks staging deploy** (must be distinct from `ADMIN_API_TOKEN`) |
| `STAGING_TELEGRAM_BOT_TOKEN` | Secret | Neither (`staging` = 0, repo = absent) | **No** | `deploy-staging.yml` (`sync_worker_secrets`, `verify_private_staging_send`), `telegram_private_probe.mjs` | **MISSING — blocks staging deploy & probe** (must be distinct from `TELEGRAM_EXAM_ALERT_BOT_TOKEN`) |
| `STAGING_TELEGRAM_PRIVATE_CHAT_ID` | Variable | Neither (`staging` = 0, repo = absent) | **No** | `deploy-staging.yml` (`verify_private_staging_send`), `telegram_private_probe.mjs` | **MISSING — blocks private Telegram staging probe** |
| `STAGING_D1_DATABASE_ID` | Variable | Neither (`staging` = 0, repo = absent) | **No** | `deploy-staging.yml`, `scripts/staging/resolve_d1.mjs` (optional UUID cross-check) | **Missing (optional cross-check)** — workflow can still resolve by DB name `exam-update-hub-staging-db` |
| `STAGING_WORKER_URL` | Variable | Repository | **Yes** (`2026-12-14`) | `deploy-staging.yml` (post-deploy exact URL verification), `scripts/` | **Available** |
| `SAFETY_ALERT_WEBHOOK_URL` | Secret | Neither (not in GitHub; Cloudflare Worker secret **NOT VERIFIED**) | **No** | `apps/cloudflare/src/monitoring/alert_adapter.ts`, Gate O-6 dead-man alerting | **MISSING** (configure as Cloudflare Worker secret + `SAFETY_ALERTS_ENABLED=true`, `SAFETY_ALERTS_DEPLOYMENT_VERIFIED=true`) |
| `GEMINI_API_KEY` | Secret | Repository | **Yes** (`2026-12-02`) | `WorkerRuntimeEnv` (optional AI extraction), `.env.example` | **Available** (not currently synced by `deploy-staging.yml`) |
| `GH_TOKEN` | Secret / Env | Not stored as `GH_TOKEN` in GitHub (repo has `GH_PERSONAL_ACCESS_TOKEN` instead) | **Name mismatch** | Local operator CLI / owner push scripts (`security.yml` uses built-in `secrets.GITHUB_TOKEN`) | **Naming mismatch** (see Section 4) |

### 2B. All Additional Repository-Level Secrets Discovered (19 Total in GitHub)

| Secret Name | Scope | Updated At (UTC) | Referenced In Code / Workflows? | Status |
|---|---|---|---|---|
| `ADMIN_API_TOKEN` | Repository | `2026-12-02T10:50:07Z` | `deploy-staging.yml`, Worker, Python scripts | Active / Reference |
| `AI_API_KEY` | Repository | `2026-12-02T04:34:15Z` | `.env.example` only | Unused by current workflows |
| `CLOUDFLARE_API_TOKEN` | Repository | `2026-12-01T11:15:50Z` | `deploy-staging.yml`, Wrangler | Active |
| `CLOUDFLARE_GLOBAL_API_KEY` | Repository | `2026-12-01T11:21:24Z` | **Not referenced anywhere** | **Excess privilege / unused** — prefer scoped `CLOUDFLARE_API_TOKEN`; consider removing |
| `COHERE_API_KEY` | Repository | `2026-12-02T04:34:24Z` | `.env.example` only | Unused by current workflows |
| `GEMINI_API_KEY` | Repository | `2026-12-02T04:34:16Z` | `WorkerRuntimeEnv`, `.env.example` | Optional / not synced to Worker |
| `GEMINI_API_KEY_1` | Repository | `2026-12-02T04:34:17Z` | Not referenced in workflows or Worker | Duplicate / legacy key |
| `GEMINI_API_KEY_2` | Repository | `2026-12-02T04:34:18Z` | Not referenced in workflows or Worker | Duplicate / legacy key |
| `GH_PERSONAL_ACCESS_TOKEN` | Repository | `2026-12-01T11:21:23Z` | Not referenced by any workflow | Unused / name differs from `GH_TOKEN` |
| `GNEWS_API_KEY` | Repository | `2026-12-02T04:34:32Z` | `scripts/collectors/court_and_news.py`, `.env.example` | Optional (collector currently safety-held) |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Repository | `2026-12-02T04:34:33Z` | `scripts/collectors/pdf_renderer.py`, `.env.example` | Optional (Drive e-paper disabled pending ACL gate) |
| `GROQ_API_KEY` | Repository | `2026-12-02T04:34:20Z` | `WorkerRuntimeEnv`, `.env.example` | Optional / not synced to Worker |
| `GROQ_API_KEY_2` | Repository | `2026-12-02T04:34:21Z` | Not referenced in workflows or Worker | Duplicate / legacy key |
| `HF_TOKEN` | Repository | `2026-12-02T04:34:25Z` | `.env.example` only | Duplicate with `HUGGINGFACE_API_KEY` |
| `HUGGINGFACE_API_KEY` | Repository | `2026-12-02T04:34:27Z` | Not referenced in code | Duplicate with `HF_TOKEN` |
| `NEWS_API_KEY` | Repository | `2026-12-02T04:34:30Z` | `.env.example` only | Unused by current workflows |
| `NVIDIA_API_KEY` | Repository | `2026-12-02T04:34:22Z` | `.env.example` only | Unused by current workflows |
| `SERPER_API_KEY` | Repository | `2026-12-02T04:34:29Z` | `scripts/collectors/court_and_news.py`, `.env.example` | Optional (disabled pending budget controls) |
| `TELEGRAM_EXAM_ALERT_BOT_TOKEN` | Repository | `2026-12-02T09:32:38Z` | `deploy-staging.yml`, Worker, Python scripts | Active / Reference |

### 2C. All Repository-Level Variables Discovered (7 Total in GitHub)

| Variable Name | Scope | Updated At (UTC) | Referenced In Code / Workflows? | Status |
|---|---|---|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Repository | `2026-12-01T10:47:35Z` | `deploy-staging.yml`, Python scripts | Active |
| `ENABLE_AUTOMATED_COLLECTION` | Repository | `2026-12-14T13:29:46Z` | Legacy flag (not read by `deploy-staging.yml` or Worker) | Legacy / unused |
| `PUBLISH_PUBLIC_CHANNEL` | Repository | `2026-12-14T13:29:46Z` | Legacy flag (not read by `deploy-staging.yml` or Worker) | Legacy / unused |
| `STAGING_WORKER_URL` | Repository | `2026-12-14T11:47:59Z` | `deploy-staging.yml`, Python scripts | Active |
| `TELEGRAM_ADMIN_CHAT_ID` | Repository | `2026-12-02T09:32:39Z` | Python scripts, `.env.example` | Available (not used by `deploy-staging.yml`) |
| `TELEGRAM_EXAM_CHAT_ID` | Repository | `2026-12-02T09:52:16Z` | `deploy-staging.yml`, Worker, Python scripts | Active |
| `TELEGRAM_MONITOR_CHAT_ID` | Repository | `2026-12-02T10:38:20Z` | `deploy-staging.yml`, Worker, Python scripts | Active |

### 2D. Additional Code/Runtime Environment Variables Not Configured in GitHub

- **Cloudflare Worker feature/safety gates (`apps/cloudflare/src/admin/api.ts`):** `EXAM_HUB_ENV`, `ALLOWED_ADMIN_ORIGIN`, `SOURCE_RIGHTS_EXPIRY_RECONCILIATION_ENABLED`, `SOURCE_POLL_CONSUMER_ENABLED`, `SOURCE_POLL_LEASE_RECOVERY_ENABLED`, `SOURCE_POLL_SCHEDULER_ENABLED`, `SOURCE_POLL_DEPLOYMENT_VERIFIED`, `PUBLICATION_SENDER_ENABLED`, `PUBLICATION_SENDER_DEPLOYMENT_VERIFIED`, `PUBLICATION_RECONCILIATION_ENABLED`, `PUBLICATION_RECONCILIATION_DEPLOYMENT_VERIFIED`, `REVIEW_APPROVAL_ENABLED`, `REVIEW_ACCESS_ISSUER`, `REVIEW_ACCESS_AUDIENCE`, `REVIEW_ACCESS_SUBJECTS`, `SAFETY_ALERTS_ENABLED`, `SAFETY_ALERTS_DEPLOYMENT_VERIFIED`, `SAFETY_ALERT_WEBHOOK_URL`, `SAFETY_PROBE_ENABLED`, `SAFETY_PROBE_PERIMETER_VERIFIED`, `SAFETY_PROBE_TOKEN`.
- **Cloudflare Worker bindings (`apps/cloudflare/src/admin/api.ts`):** `DB` (D1), `JOBS_QUEUE`, `JOBS_DLQ`, `SOURCE_EGRESS` (service binding).
- **Egress gateway / collector runtime (`scripts/`):** `EGRESS_GATEWAY_TOKEN`, `GOOGLE_DRIVE_FOLDER_ID`.
- **Optional `.env.example` placeholders (not required for core MVP):** `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `NEWS_DATA_API_KEY`, `SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `TURNSTILE_SECRET_KEY`, `X_API_KEY`, `X_API_SECRET`, `X_API_BEARER_TOKEN`, `X_ACCESS_TOKEN`, `TELEGRAM_ADMIN_BOT_TOKEN`, `TELEGRAM_NEWSPAPER_BOT_TOKEN`, `TELEGRAM_NEWSPAPER_CHAT_ID`, `TELEGRAM_STUDY_BOT_TOKEN`, `TELEGRAM_STUDY_CHAT_ID`, `HINDUSTAN_EPAPER_CREDENTIAL`, `JAGRAN_EPAPER_CREDENTIAL`, `THE_HINDU_EPAPER_CREDENTIAL`.

---

## 3. Scope Mismatches, Duplicates & Naming Conflicts

1. **Staging isolation gap (CRITICAL):** `deploy-staging.yml` runs in `environment: staging` and explicitly enforces that `STAGING_ADMIN_API_TOKEN != ADMIN_API_TOKEN` and `STAGING_TELEGRAM_BOT_TOKEN != TELEGRAM_EXAM_ALERT_BOT_TOKEN`. Because both staging secrets are absent from the `staging` environment (and repo), `sync_worker_secrets=true` and `deploy_worker=true` will fail closed.
2. **Missing private staging chat variable:** `STAGING_TELEGRAM_PRIVATE_CHAT_ID` is required by `deploy-staging.yml` (`verify_private_staging_send=true`) and `scripts/staging/telegram_private_probe.mjs`, and is currently absent at both scopes.
3. **Branch policy blocks `feat/final-system-integration`:** The `staging` environment only allows `main` and `feat/phase-2-central-backend`.
4. **No `production` environment:** Production secrets (`ADMIN_API_TOKEN`, `TELEGRAM_EXAM_ALERT_BOT_TOKEN`, `CLOUDFLARE_API_TOKEN`) currently sit at **repository** scope rather than a protected `production` environment with required reviewers.
5. **Duplicate / unused secrets:**
   - `HF_TOKEN` vs `HUGGINGFACE_API_KEY` (duplicate naming; neither used by workflows).
   - `GEMINI_API_KEY`, `GEMINI_API_KEY_1`, `GEMINI_API_KEY_2` and `GROQ_API_KEY`, `GROQ_API_KEY_2` (numbered duplicates not referenced in code).
   - `GH_PERSONAL_ACCESS_TOKEN` vs `GH_TOKEN` (naming difference; no workflow references `GH_PERSONAL_ACCESS_TOKEN`).
   - `CLOUDFLARE_GLOBAL_API_KEY` (high-privilege legacy key unused by any script or workflow).

---

## 4. Workflow Dependencies Summary

| Workflow | Environment | Secrets Referenced | Variables Referenced |
|---|---|---|---|
| `ci.yml` | None | None | None |
| `docs-check.yml` | None | None | None |
| `security.yml` | None | `GITHUB_TOKEN` (built-in) | None |
| `collect-and-publish.yml` | None | None (safety-held dry-run only) | None |
| `deploy-staging.yml` | `staging` | `CLOUDFLARE_API_TOKEN`, `ADMIN_API_TOKEN`, `TELEGRAM_EXAM_ALERT_BOT_TOKEN`, `STAGING_ADMIN_API_TOKEN`, `STAGING_TELEGRAM_BOT_TOKEN` | `CLOUDFLARE_ACCOUNT_ID`, `TELEGRAM_EXAM_CHAT_ID`, `TELEGRAM_MONITOR_CHAT_ID`, `STAGING_D1_DATABASE_ID`, `STAGING_WORKER_URL`, `STAGING_TELEGRAM_PRIVATE_CHAT_ID` |

---

## 5. Cloudflare Configuration Verification

**Live Cloudflare API / Wrangler Status:** **NOT VERIFIED** — no `CLOUDFLARE_API_TOKEN` or active Wrangler session exists in this audit sandbox.

**Declared repository configuration (read-only code inspection):**
- **`apps/cloudflare/wrangler.example.jsonc`:** Illustrative local/template config (`name: exam-update-hub-health`, `main: src/index.ts`, `compatibility_date: 2025-04-01`, hourly cron `0 * * * *`, `env.development` and `env.staging` with `workers_dev: false`; **no production section**).
- **`deploy-staging.yml` ephemeral staging config:** Generates `apps/cloudflare/wrangler.jsonc` during run for `exam-update-hub-staging-worker` (`workers_dev: true`), static Dashboard assets (`../dashboard/dist`, `run_worker_first: ["/health", "/api/*"]`), D1 binding `DB` → `exam-update-hub-staging-db`, optional Queue producer `JOBS_QUEUE` → `exam-update-hub-staging-jobs` (gated by `enable_queue=true` and `cloudflare_queue_entitled=true`), and syncs **only** `ADMIN_API_TOKEN` and `TELEGRAM_EXAM_ALERT_BOT_TOKEN` via `wrangler secret bulk`.
- **Pages project / Production Worker / Production Cron / Live Worker secret names:** **NOT VERIFIED** (requires authenticated Cloudflare check).

---

## 6. Telegram Configuration Verification

**Live Telegram API Status:** **NOT VERIFIED** (read-only audit; zero Telegram API calls or messages sent; production bot never used for staging).

| Telegram Component | Configured in GitHub? | Notes |
|---|---|---|
| Production bot token (`TELEGRAM_EXAM_ALERT_BOT_TOKEN`) | **Yes** (Repository secret) | Present; must **never** be used for staging sends |
| Production public channel (`TELEGRAM_EXAM_CHAT_ID`) | **Yes** (Repository variable) | Enforced by `deploy-staging.yml` to equal `@examupdatehub1` |
| Monitoring group (`TELEGRAM_MONITOR_CHAT_ID`) | **Yes** (Repository variable) | Enforced to be a private negative numeric group ID |
| Admin chat (`TELEGRAM_ADMIN_CHAT_ID`) | **Yes** (Repository variable) | Referenced by Python scripts only |
| Private staging bot (`STAGING_TELEGRAM_BOT_TOKEN`) | **No (MISSING)** | Required in `staging` environment; must be a separate bot |
| Private staging chat (`STAGING_TELEGRAM_PRIVATE_CHAT_ID`) | **No (MISSING)** | Required in `staging` environment for `telegram_private_probe.mjs` |

---

## 7. Exact Owner Actions Required Before Next Phase

1. **Rotate the GitHub PAT** pasted in chat (create a new least-privilege token and store it only via secure environment input).
2. **Allow `feat/final-system-integration` on GitHub `staging` environment:** Settings → Environments → `staging` → Deployment branches → add `feat/final-system-integration`.
3. **Add 2 missing secrets + 1 missing variable to GitHub `staging` environment:**
   - Secret: `STAGING_ADMIN_API_TOKEN` (fresh random bearer token, distinct from `ADMIN_API_TOKEN`).
   - Secret: `STAGING_TELEGRAM_BOT_TOKEN` (separate private staging bot from `@BotFather`, distinct from `TELEGRAM_EXAM_ALERT_BOT_TOKEN`).
   - Variable: `STAGING_TELEGRAM_PRIVATE_CHAT_ID` (private test group/chat numeric ID where the staging bot is a member; never `@examupdatehub1`).
   - Optional Variable: `STAGING_D1_DATABASE_ID` (after staging D1 provisioning, for UUID cross-check).
4. **Configure Dead-Man Alerting on staging Worker (Gate O-6):** Add `SAFETY_ALERT_WEBHOOK_URL` as a Cloudflare Worker secret plus `SAFETY_ALERTS_ENABLED=true` and `SAFETY_ALERTS_DEPLOYMENT_VERIFIED=true`.
5. **Create `production` GitHub Environment (before Phase K):** Add required reviewers, restrict deployment branch to `main`, and scope production-only secrets there.
6. **Optional hygiene cleanup:** Remove unused high-privilege `CLOUDFLARE_GLOBAL_API_KEY` and duplicate unused keys (`HUGGINGFACE_API_KEY`, `GEMINI_API_KEY_1/2`, `GROQ_API_KEY_2`) once confirmed unneeded.
