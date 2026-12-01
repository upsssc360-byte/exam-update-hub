# Infrastructure plan

**Status — Implemented:** Phase 0 local information page and health-only Worker; Phase 1 offline configuration validator. The owner subsequently deployed the health-only Worker manually in production; this is not an automated deployment. **Configured but not deployed:** illustrative environment YAML and Wrangler example. **Planned:** every cloud integration and runtime control below. **Requires owner action:** account choices, isolation proof, security settings and explicit approvals.

## Decision and sequence

ADR-0001 remains the controlling hybrid design; Phase 1 refines its environment and budget controls without replacing it. Use a local-first development environment, then a separate staging identity and resources only after a reviewed need. Production requires a separate identity, storage and approval. Do not assume names or account IDs create isolation. Workers are event-driven serverless, not a VPS. Python document/OCR/browser workloads may run in a separate ephemeral, compatible compute service only after measured need, security review and pricing approval. No always-on Python service is planned by default.

```text
Development (local, synthetic)     Staging (future, separate identity)
 example config + health             staging Worker / resources
            |                         no production data/credentials
            +------ independent -----+-----------+
                                             Production (health-only manual deploy)
                                          separate identity / data / approval
```

## Execution boundary

- The three YAML examples are documentation and offline tests; they do not provision resources, grant permissions, stop a direct deploy, enforce budgets, or configure GitHub environments.
- The Worker does not load these examples or the Python guard. Any future operational integration must call an equivalent validated startup guard before side effects and establish provider-side restrictions.
- This branch has no Terraform, deployment workflow, production Wrangler configuration or storage bindings. The owner manually deployed a health-only production Worker outside the branch; Worker Logs appeared enabled in the dashboard. Other cloud resources, integrations, controls and credential isolation are not verified.
- First gated milestone: owner verifies compromised PAT revoked, chooses isolated account strategy, reviews free plan and terms, establishes security controls and grants separate staging approval. See [environment strategy](ENVIRONMENT_STRATEGY.md), [resource plan](CLOUDFLARE_RESOURCE_PLAN.md), [cost policy](COST_CONTROL_POLICY.md) and [deployment runbook](DEPLOYMENT_RUNBOOK.md).
