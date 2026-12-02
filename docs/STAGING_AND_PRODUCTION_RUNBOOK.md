# Staging & Production Readiness Runbook

## Environment Separation & Variable Registry

- **GitHub Actions (`github_actions`):** `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `SENTRY_AUTH_TOKEN`, plus optional CI config `TELEGRAM_EXAM_ALERT_BOT_TOKEN` / `TELEGRAM_EXAM_CHAT_ID`. Never assumed to exist inside Workers.
- **Cloudflare Worker Runtime (`cloudflare_runtime`):** `EXAM_HUB_ENV`, `DB`, `JOBS_QUEUE`, `ADMIN_API_TOKEN`, `TELEGRAM_EXAM_ALERT_BOT_TOKEN`, `TELEGRAM_EXAM_CHAT_ID`, `TELEGRAM_MONITOR_CHAT_ID`, plus optional `GEMINI_API_KEY`, `GROQ_API_KEY`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_DRIVE_FOLDER_ID`.
- **Owner-Pending Credential Rotations:** Revoke `GH_PERSONAL_ACCESS_TOKEN` in GitHub Settings; remove `CLOUDFLARE_GLOBAL_API_KEY` from Cloudflare & GitHub Secrets; independently verify scoped `CLOUDFLARE_API_TOKEN`.
- **Step-by-step staging setup wizard:** See [`docs/OWNER_SETUP_WIZARD.md`](OWNER_SETUP_WIZARD.md).

## Database Backup & D1 Migration Procedure (0001–0007)

1. **Pre-migration backup:**
   ```bash
   npx wrangler d1 export <db-name> --remote --output backup-pre-migration.sql
   ```
2. **Apply additive migrations in order (local verification first):**
   ```bash
   npx wrangler d1 migrations apply phase2a-local-only --local --config tests/fixtures/wrangler.phase2a.local.jsonc
   # Staging (when owner-authorized):
   # npx wrangler d1 migrations apply exam-update-hub-staging-db --env staging --remote --config apps/cloudflare/wrangler.jsonc
   ```
3. Never edit historical migrations `0001`–`0007`; fix schema issues only via new forward migrations.

## Deployment, Scheduler Monitoring & Rollback

- **Deployment (owner-authorized only):** Configure staging `wrangler.jsonc` bindings (`DB`, `JOBS_QUEUE`), set runtime secrets via `wrangler secret put`, run `npm run check`, then deploy with `npx wrangler deploy --env staging`.
- **Scheduler monitoring:** Query `GET /api/admin/jobs` and `scheduler_runs` for `failed`/`dead_letter` jobs or `reconciliation` alerts (`STUCK_PROCESSING`, `EXHAUSTED_OUTBOX`, `DISPATCHED_PENDING_JOB`); pause degraded sources via `/api/admin/sources/:id/pause`.
- **Rollback:** Revert Worker code via `npx wrangler rollback --env staging` and revert PR on GitHub (never force-push `main`). Restore D1 from `backup-pre-migration.sql` if data restoration is needed.

## Incident Response

1. Pause affected sources or Workers immediately via Admin API / Cloudflare dashboard.
2. Revoke compromised credentials at issuing provider (`BotFather`, GitHub, Cloudflare) immediately.
3. Inspect sanitized `audit_logs` and `deliveries` without logging raw secrets; rotate and re-verify independently.
