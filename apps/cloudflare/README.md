# Cloudflare Worker Central Backend

Cloudflare Worker (`apps/cloudflare/src/index.ts`) powering the Exam Update Hub backend:

- **Public Health Route:** `GET /health` returns `{ project: 'EXAM UPDATE HUB', version: '0.1.0', phase: 'foundation' }` (non-GET returns `405`).
- **Scheduled Entrypoint (`scheduled()`):** Runs bounded D1 source scheduling, expired-lease recovery, optional Queue outbox dispatch, and reconciliation (`src/scheduler/orchestrator.ts`). Works both with Cloudflare Queues and Queue-less Free-tier D1 deployments.
- **Authenticated Admin & Orchestrator API (`/api/admin/*`):**
  - `GET /api/admin/overview`, `/sources`, `/updates`, `/jobs`, `/deliveries`, `/audit`, `/integrations`, `/agents`
  - `POST /api/admin/ingest` — persists deduplicated collector notices & summaries into D1 (`exam_updates`, `approvals`, `audit_logs`)
  - `POST /api/admin/updates/:id/(approve|reject|edit-summary|publish)` — human review and dry-run/live Telegram dispatch to `@examupdatehub1` or monitoring groups
  - `POST /api/admin/orchestrator/(start|pause|resume|synthetic-cycle)` & `/agents/:id/retry` & `/scheduler/tick`
- **D1 Migrations (`migrations/`):** Additive schemas `0001` through `0007`.

Configure local bindings via `apps/cloudflare/wrangler.example.jsonc` (copy to gitignored `wrangler.jsonc`) or deploy cleanly through [`.github/workflows/deploy-staging.yml`](../../.github/workflows/deploy-staging.yml).
