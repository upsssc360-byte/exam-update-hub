# Cloudflare Worker foundation

The only implemented route is `GET /health`; it returns project identity and version. Other routes return 404, and non-GET requests to `/health` return 405. It does not access real services.

Install at repository root with `npm ci`. For local development, copy `wrangler.example.jsonc` to `wrangler.jsonc` and run `npx wrangler dev --config apps/cloudflare/wrangler.jsonc`. Review generated config and keep account identifiers and secrets out of Git. The owner subsequently deployed the health-only Worker manually; no repository deployment workflow is configured. Cloudflare Workers are event-driven serverless functions, not a VPS.

Phase 1 adds illustrative development/staging Wrangler sections but no production section; the owner separately deployed the health-only Worker manually. The Worker does not read the example environment variables; offline validation does not enforce cloud deployment policy. See [runbook](../../docs/DEPLOYMENT_RUNBOOK.md).
