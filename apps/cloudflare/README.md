# Cloudflare Worker foundation

The only implemented route is `GET /health`; it returns project identity and version. Other routes return 404, and non-GET requests to `/health` return 405. It does not access real services.

Install at repository root with `npm ci`. For local development, copy `wrangler.example.jsonc` to `wrangler.jsonc` and run `npx wrangler dev --config apps/cloudflare/wrangler.jsonc`. Review generated config and keep account identifiers and secrets out of Git. No deployment is authorized by this phase. Cloudflare Workers are event-driven serverless functions, not a VPS.
