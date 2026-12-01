# Environment strategy

**Implemented:** offline schema and negative tests for three explicitly named examples. **Configured but not deployed:** names in YAML, example Wrangler environments for development/staging. **Planned:** separate cloud and GitHub controls. **Owner action:** approve and verify actual accounts, IAM and production protection.

| Environment | Current | Future boundary | Data / permissions |
|---|---|---|---|
| development | Local synthetic fixtures and Worker only | Separate local credentials or isolated development principal | No real student data or production secrets |
| staging | Example names, no cloud resources | Separate Cloudflare account/project or enforceable scoped identity; separate GitHub environment | Test Telegram destination, Drive root, databases and queues only after approval |
| production | Owner-deployed health-only Worker; disabled example, no Wrangler production section or deployment workflow | Prefer separate account and dedicated restricted identity, resources and approved GitHub environment | Explicit owner review; independent secrets, metadata, backups and destinations |

Exact names: `development`, `staging`, `production`. No automatic default; reject missing, invalid or mismatched environment. Examples contain only planned names and booleans; they do not authorize deployment. Future naming convention `exam-update-hub-{dev|staging|prod}-{worker|db|objects|jobs}`, separately scoped resources; naming is not an authorization boundary. IDs must be obtained only at provisioning and kept outside public examples where sensitive.

## Validation and limits

`python scripts/validate_environments.py` validates disabled examples, strict fields and fixed future secret-name allowlist; it requires no secret values. `validate_runtime` is an offline helper with explicit env, required-name checks and no fallback, and it unconditionally rejects production. It is not wired to the Worker or a deployment pipeline. Future code must integrate and test an equivalent guard before any side effect; provider IAM, GitHub branch/environment controls and owner approval remain independent requirements. The helper cannot prove two opaque values are different or that an identity is scoped: verify that separately without disclosing secrets.

The Worker only serves `/health` and does not read `EXAM_HUB_ENV`. Config changes alone do not disable a direct Wrangler invocation. There is no production configuration in the example. The owner manually deployed the health-only Worker outside the repository pipeline; further production configuration and automation need separate review and approval. See [variable reference](ENVIRONMENT_VARIABLES.md) and [runbook](DEPLOYMENT_RUNBOOK.md).
