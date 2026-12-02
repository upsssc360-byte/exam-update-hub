# Staging & Production Readiness Runbook

## Environment Separation

- **Development / Local:** Miniflare D1 emulator + `.dev.vars.development` (gitignored).
- **Staging:** Dedicated Cloudflare D1/Queue/Worker bindings (`exam-update-hub-staging-*`), separate test Telegram destination, separate `ADMIN_API_TOKEN`.
- **Production:** Explicitly disabled until owner approval, credential rotations, and live Telegram permission verification pass.

## D1 Database Migration Procedure (0001–0006)

Verify locally first, then apply forward migrations in order without modifying historical migration files:

```bash
npx wrangler d1 migrations apply phase2a-local-only --local --config tests/fixtures/wrangler.phase2a.local.jsonc
# Staging (only when owner-authorized):
# npx wrangler d1 migrations apply exam-update-hub-staging-db --env staging
```

## Backup, Recovery & Rollback

1. **Before schema or Worker release:** Export a D1 backup snapshot via Cloudflare Dashboard or `wrangler d1 export`.
2. **Code rollback:** Roll back to the previous Worker version via Cloudflare Workers Versions (`wrangler rollback`) or revert the PR on GitHub (never force-push `main`).
3. **Queue / Outbox recovery:** `recoverOneExpired` reclaims expired dispatcher leases; `inspectReconciliation` surfaces `STUCK_PROCESSING`, `MISSING_OUTBOX`, or `EXHAUSTED_OUTBOX` issues for safe `/api/admin/jobs/:id/replay`.

## Free-Tier Guardrails

- Keep bounded scheduler (`maxJobsPerTick <= 25`, hourly idempotency buckets).
- Enforce daily Telegram `publication_caps` (`daily_limit` default `20`).
- Keep AI providers optional with deterministic fallback; do not enable paid X API tiers or paid crawler infrastructure without explicit owner budget sign-off.
