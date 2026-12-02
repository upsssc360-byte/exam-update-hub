# Phase 5 Owner Setup Wizard & Controlled Staging Activation

> **Safety Gate:** Remote Cloudflare resource creation, D1 remote migrations (`0001`–`0007`), and Worker staging deployment **must remain paused until the Owner completes Sections 1–5 below and explicitly authorizes staging activation.** Public posts to `@examupdatehub1` and live official-source polling remain **disabled**.

---

## Current Baseline Snapshot (`feat/phase-2-central-backend`)

- **Repository state:** Verified locally on `feat/phase-2-central-backend` (`86c5d72eb1d2c0c1e4ac72436823caa810eb4abc`) with migrations `0001`–`0007` and all 14 specialized agents wired into the Master Orchestrator (`apps/cloudflare/src/agents/`).
- **Local runtime files missing (expected):** `apps/cloudflare/wrangler.jsonc` and `apps/cloudflare/.dev.vars.staging` do not exist yet (both are gitignored).
- **Wrangler CLI auth:** `npx wrangler whoami` currently reports `You are not authenticated. Please run wrangler login.`
- **GitHub CLI (`gh`):** Not installed in this Windows workspace; configure GitHub Secrets/Variables via the GitHub Web UI or install `gh` locally.
- **Channel safety guarantee:** `dispatchMonitoringNotification` in [`apps/cloudflare/src/telegram/monitoring.ts`](../apps/cloudflare/src/telegram/monitoring.ts) rejects any monitoring message whose target equals `@examupdatehub1` (`public_channel_blocked`). Private monitoring alerts can only be sent to `TELEGRAM_MONITOR_CHAT_ID`.

---

## Cloudflare Account Entitlement & Free-Tier Check

Before creating remote staging resources, review [`docs/CLOUDFLARE_RESOURCE_PLAN.md`](CLOUDFLARE_RESOURCE_PLAN.md) against your actual Cloudflare dashboard billing/plan page:

| Resource | Planned Staging Name | Free-Tier Reference Limits (checked 2026-12-01) | Pre-Creation Owner Check |
|---|---|---|---|
| **Workers** | `exam-update-hub-staging-worker` | `100,000` req/day; `10 ms` CPU/invocation; `50` external subrequests/invocation; `128 MB` memory | Free tier allows staging testing without a paid Workers plan (`$5/month` paid minimum only if enabled) |
| **Cron Triggers** | `["0 * * * *"]` | `5` Cron triggers/account on Free; `15 min` max wall time | Verify account currently uses fewer than `5` Cron triggers |
| **D1 Database** | `exam-update-hub-staging-db` | `5M` rows read/day; `100k` rows written/day; `5 GB` total; `500 MB`/db; `10` dbs on Free | Confirm D1 database count on account is `< 10` |
| **Queues** | `exam-update-hub-staging-jobs` | `10,000` ops/day; `24h` retention; `$0.40/million` overage ops | **IMPORTANT:** Verify in Cloudflare Dashboard -> **Workers & Pages -> Queues** whether your account plan permits Queue creation without a Paid Workers upgrade (`$5/month`). If Queues requires Workers Paid and you want `$0` spend, stop before `wrangler queues create` and report back |

---

## Step 1 — Telegram Replacement Bot Token & Security Hygiene

> **Never** paste any Telegram bot token, PAT, API key, or bearer secret in chat, prompts, shell history logs, or tracked files.

1. Open Telegram and message **`@BotFather`**.
2. Revoke any previously exposed bot token (`/revoke` -> select your bot) OR create a fresh staging/hub bot (`/newbot`).
3. Keep the new token only in your local terminal session or secret prompt (never save it in tracked files).
4. **GitHub credential cleanup (still pending from prior audit):**
   - Go to **GitHub -> Settings -> Developer settings -> Personal access tokens** and revoke the exposed `GH_PERSONAL_ACCESS_TOKEN`.
   - Go to **Repo Settings -> Secrets and variables -> Actions** and **delete** `GH_PERSONAL_ACCESS_TOKEN` and `CLOUDFLARE_GLOBAL_API_KEY`.
   - Confirm scoped `CLOUDFLARE_API_TOKEN` has Workers Scripts, D1, and Queues permissions for Staging only.

---

## Step 2 — Private Telegram Monitoring Group (`TELEGRAM_MONITOR_CHAT_ID`)

1. In Telegram, create a **new private group** (for example: `Exam Update Hub - Staging Monitor`).
2. Keep the group **Private** (do **not** assign a public `@username`).
3. Add your replacement bot to this private group (and promote to Admin if you restrict member posting).
4. Send one plain message inside the private group (e.g. `ping staging monitor`) so Telegram creates a recent update event.
5. Run the PowerShell snippet below locally to read your private group's negative numeric ID (`-100...` or `-...`) **without printing or saving your bot token**:

```powershell
$secure = Read-Host "Paste replacement TELEGRAM_EXAM_ALERT_BOT_TOKEN (input hidden)" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $tok = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
  $res = Invoke-RestMethod -Uri "https://api.telegram.org/bot$tok/getUpdates"
  $res.result | ForEach-Object { $_.message.chat, $_.my_chat_member.chat } | Where-Object { $_ } | Select-Object id, title, type -Unique
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  Remove-Variable tok -ErrorAction SilentlyContinue
}
```

6. Record the numeric `id` (for example `-1001234567890`) as your `TELEGRAM_MONITOR_CHAT_ID`. Confirm `type` is `group` or `supergroup` and **not** `@examupdatehub1`.

---

## Step 3 — Public Channel Permission Check (`@examupdatehub1`)

1. Open `@examupdatehub1` -> **Channel Info -> Administrators -> Add Administrator**.
2. Add your replacement bot as Administrator with **only** **`Post Messages`** enabled (no need to post anything right now).
3. `TELEGRAM_EXAM_CHAT_ID` remains `@examupdatehub1`, and **no public post will be triggered** during Phase 5 staging activation because all sources remain `enabled: false` and `publicChannelSent` stays `false`.

---

## Step 4 — Generate `ADMIN_API_TOKEN` Locally

Generate a fresh 256-bit (64-hex-char) internal admin bearer token locally (store it in your password manager for Dashboard Admin Console login and `wrangler secret put`):

```powershell
# PowerShell (Windows): copies a fresh random 64-char hex token to clipboard or hold in memory without writing to git
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$adminToken = -join ($bytes | ForEach-Object { $_.ToString('x2') })
# Copy directly to clipboard without printing to terminal history:
Set-Clipboard -Value $adminToken
Remove-Variable adminToken
Write-Host "ADMIN_API_TOKEN copied to clipboard (not printed)."
```

---

## Step 5 — GitHub Actions Secrets & Variables Setup

Configure in **GitHub Repository -> Settings -> Secrets and variables -> Actions** (or via `gh` CLI if you install GitHub CLI):

- **Repository Secrets (`Secrets` tab):**
  - `CLOUDFLARE_ACCOUNT_ID` (already set — keep verified)
  - `CLOUDFLARE_API_TOKEN` (already set — verify scoped permissions)
  - `TELEGRAM_EXAM_ALERT_BOT_TOKEN` (new replacement bot token from `@BotFather`)
  - `ADMIN_API_TOKEN` (generated in Step 4)
  - Optional AI secrets (only if enabling AI verification): `GEMINI_API_KEY`, `GROQ_API_KEY`
  - **Delete:** `GH_PERSONAL_ACCESS_TOKEN`, `CLOUDFLARE_GLOBAL_API_KEY`
- **Repository Variables (`Variables` tab):**
  - `TELEGRAM_EXAM_CHAT_ID` = `@examupdatehub1`
  - `TELEGRAM_MONITOR_CHAT_ID` = `<YOUR_PRIVATE_GROUP_NUMERIC_ID>`

Equivalent `gh` CLI commands (if `gh` is installed later):

```bash
gh auth status
gh secret set TELEGRAM_EXAM_ALERT_BOT_TOKEN --repo upsssc360-byte/exam-update-hub
gh secret set ADMIN_API_TOKEN --repo upsssc360-byte/exam-update-hub
gh variable set TELEGRAM_EXAM_CHAT_ID --body "@examupdatehub1" --repo upsssc360-byte/exam-update-hub
gh variable set TELEGRAM_MONITOR_CHAT_ID --body "<YOUR_PRIVATE_GROUP_NUMERIC_ID>" --repo upsssc360-byte/exam-update-hub
gh secret delete GH_PERSONAL_ACCESS_TOKEN --repo upsssc360-byte/exam-update-hub
gh secret delete CLOUDFLARE_GLOBAL_API_KEY --repo upsssc360-byte/exam-update-hub
```

---

## Step 6 — Controlled Cloudflare Staging Provisioning (Await Owner Authorization)

> **STOP GATE:** Run these commands **only after** confirming Step 1–5 prerequisites and Cloudflare Queues plan entitlement. Never run them against production.

### 6.1 Authenticate Wrangler & Inspect Entitlement

```bash
npx wrangler login
npx wrangler whoami
```

### 6.2 Create Staging D1 Database & Queue

```bash
npx wrangler d1 create exam-update-hub-staging-db
# Note the returned database_id UUID.

# Verify Queues entitlement on your Cloudflare plan before running:
npx wrangler queues create exam-update-hub-staging-jobs
```

### 6.3 Create Gitignored Local `apps/cloudflare/wrangler.jsonc`

Create `apps/cloudflare/wrangler.jsonc` locally (gitignored by `.gitignore`; **never commit live IDs**) modeled on [`apps/cloudflare/wrangler.example.jsonc`](../apps/cloudflare/wrangler.example.jsonc):

```jsonc
{
  "name": "exam-update-hub-health",
  "main": "src/index.ts",
  "compatibility_date": "2025-04-01",
  "env": {
    "staging": {
      "name": "exam-update-hub-staging-worker",
      "workers_dev": true,
      "triggers": {
        "crons": ["0 * * * *"]
      },
      "vars": {
        "EXAM_HUB_ENV": "staging",
        "TELEGRAM_EXAM_CHAT_ID": "@examupdatehub1",
        "TELEGRAM_MONITOR_CHAT_ID": "<YOUR_PRIVATE_GROUP_NUMERIC_ID>"
      },
      "d1_databases": [
        {
          "binding": "DB",
          "database_name": "exam-update-hub-staging-db",
          "database_id": "<STAGING_D1_DATABASE_ID>",
          "migrations_dir": "migrations"
        }
      ],
      "queues": {
        "producers": [
          {
            "binding": "JOBS_QUEUE",
            "queue": "exam-update-hub-staging-jobs"
          }
        ]
      }
    }
  }
}
```

> **Note:** Setting `workers_dev: true` only inside `env.staging` provides a staging `*.workers.dev` URL for health/admin checks while keeping CORS restricted via `ALLOWED_ADMIN_ORIGIN` if set. Keep `sources` (`enabled: false`) disabled unless explicitly enabling a curated batch later.

### 6.4 Apply Remote D1 Migrations (`0001`–`0007`) & Set Worker Runtime Secrets

```bash
# Always backup remote D1 if pre-existing data exists:
npx wrangler d1 export exam-update-hub-staging-db --remote --output backup-staging-pre-migration.sql --config apps/cloudflare/wrangler.jsonc

# Apply additive schema migrations 0001-0007:
npx wrangler d1 migrations apply exam-update-hub-staging-db --env staging --remote --config apps/cloudflare/wrangler.jsonc

# Set runtime secrets interactively (values never appear in git or terminal history):
npx wrangler secret put TELEGRAM_EXAM_ALERT_BOT_TOKEN --env staging --config apps/cloudflare/wrangler.jsonc
npx wrangler secret put ADMIN_API_TOKEN --env staging --config apps/cloudflare/wrangler.jsonc

# Optional AI verification keys (only if enabling AI verification):
# npx wrangler secret put GEMINI_API_KEY --env staging --config apps/cloudflare/wrangler.jsonc
# npx wrangler secret put GROQ_API_KEY --env staging --config apps/cloudflare/wrangler.jsonc
```

### 6.5 Deploy Staging Worker & Activate Private-Group Monitoring

```bash
# 1. Verify full local test & security suite first:
npm run check

# 2. Deploy ONLY to staging:
npx wrangler deploy --env staging --config apps/cloudflare/wrangler.jsonc
```

### 6.6 Post-Deploy Staging Smoke & Monitoring Verification

Replace `<STAGING_WORKER_URL>` with the deployed staging Worker URL and enter `$adminToken` securely at the prompt:

```powershell
$secAdmin = Read-Host "ADMIN_API_TOKEN (hidden)" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secAdmin)
try {
  $hdr = @{ Authorization = "Bearer $([Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr))" }
  $base = "<STAGING_WORKER_URL>"

  # 1. Public health check
  Invoke-RestMethod "$base/health"

  # 2. Integration readiness (names & status only, zero secrets returned)
  Invoke-RestMethod "$base/api/admin/integrations" -Headers $hdr

  # 3. Verify all 14 agents are registered (agent_06_social_media stays DISABLED)
  Invoke-RestMethod "$base/api/admin/agents" -Headers $hdr

  # 4. Activate Master Orchestrator (records SYSTEM_STARTED for TELEGRAM_MONITOR_CHAT_ID)
  # Note: Currently dryRun=true in admin/api.ts; once owner authorizes live monitoring after deploy,
  # live HTTP transport to TELEGRAM_MONITOR_CHAT_ID (never @examupdatehub1) is enabled.
  Invoke-RestMethod -Method Post "$base/api/admin/orchestrator/start" -Headers $hdr

  # 5. Run one synthetic cycle (publicChannelSent must remain false)
  Invoke-RestMethod -Method Post "$base/api/admin/orchestrator/synthetic-cycle" -Headers $hdr
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  Remove-Variable hdr -ErrorAction SilentlyContinue
}
```

Verify in staging `GET /api/admin/agents` (`monitoringNotifications`) — and, once live private-group transport is authorized and enabled, confirm in your **private monitoring Telegram group** (`TELEGRAM_MONITOR_CHAT_ID`) that the alert arrived while **`@examupdatehub1` received zero messages**.
