# Deployment runbook

**Implemented:** local health Worker and offline validation; the owner subsequently deployed the health-only Worker manually in production. **Configured but not deployed:** example development/staging Wrangler sections, no bindings. **Planned:** owner-reviewed staging release and eventual production release. **Owner action:** security, billing and isolation approval before provisioning or deployment.

## Owner-deployed health Worker — verified 2026-12-01

The owner manually deployed `long-mouse-7d10exam-update-hub-prod-worker` through the Cloudflare dashboard. Its public `/health` endpoint returned HTTP 200 with the foundation JSON; POST `/health` returned 405 and an unknown path 404. Dashboard screenshots show zero bindings and Worker Logs enabled. This does not verify billing, access isolation, alerting, external integrations or GitHub deployment. This is not the student-facing application. The public endpoint can receive traffic; monitor account usage under the ₹0 policy.

## Local only

From the repository root after installing Node 22.12+, npm and dependencies:

```bash
npm ci
python scripts/validate_environments.py
npx wrangler dev --local --config apps/cloudflare/wrangler.example.jsonc --env development
```

Call `/health` locally. This does not deploy. Do not deploy the top-level example configuration. No production section exists. No secret is needed for health.

## Future staging procedure — NOT authorized or executed here

1. Owner verifies PAT revocation, intended Cloudflare account/role, free-tier eligibility, costs, alert/stop mechanisms and test-only data/identities.
2. Review configuration and validate distinct non-inheritable environment bindings; provision resources only after separate approval. Store each secret interactively in its provider secret manager, never in command arguments or chat.
3. Obtain approved immutable commit, green CI and restricted GitHub staging environment. Verify preview and health in staging.
4. The future deployment command shape is `npx wrangler deploy --config <approved-private-config-path> --env staging`; it is documentation only and will fail without a real approved configuration. Never run the example against a real account. Explicitly select environment; do not use an unqualified root deploy.
5. Inspect redacted logs and usage, verify exact version, and document result. No deployment job exists today.

## Production and rollback

Production automation and integrations remain disabled in the repository and require a separate reviewed design, tested guard, independently configured identity/storage, owner approval, protected GitHub environment and cost decision. These constraints are not currently provider-enforced. Never use a direct CLI to bypass them. After future deployment, rollback by selecting a verified previous Worker version through approved Cloudflare version/rollback procedure, checking compatibility with separate database/storage migrations and re-verifying health. Revert code through PR rather than force-push. A rollback cannot automatically reverse data migrations or leaked data; restore from a tested backup if necessary. Record actor, version and outcome without secrets.

Reference: [Wrangler environments](https://developers.cloudflare.com/workers/wrangler/environments/), checked 2026-12-01.
