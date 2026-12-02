# Environment variables and bindings — registry

**Current status:** the health-only Worker needs no variables. The Phase 2A outbox and local configuration-assessment helper are not connected to runtime services. Every provider entry below is **future / not verified**, not a claim that a secret or connection exists. Development, staging and production use independently provisioned identities and stores; a name does not provide isolation. `.env.example` contains empty names only. `assessComponent` is a pure local helper and does not itself block a Worker, log a warning, check provider permissions, enforce quotas, or prove connectivity.

**Names and scope:** the table uses proposed runtime binding names. Existing Phase 1 YAML examples use names prefixed `EXAM_HUB_DEV_`, `EXAM_HUB_STAGING_` and `EXAM_HUB_PROD_`; their offline helper has a fixed allowlist and does not load this table. Before implementation, explicitly map each environment's secret-store entry to its own Worker runtime binding and update/test the guard. Never fall back to another environment's value. GitHub Actions secrets are available only to authorized workflow steps; they do **not** automatically become Worker secrets. Deployment credentials must not be handed to application runtime code.

`D/S/P` below means development, staging and production **only when the named future capability is explicitly enabled**, with separate resources. None is required for current `/health`.

| Name | Classification / purpose | Phase; environments; requirement | Setup | Free alternative / cost |
|---|---|---|---|---|
| `EXAM_HUB_ENV` | Non-secret explicit environment selector | Future runtime; D/S/P; required when enabled | [Environment](SECRETS_SETUP.md#environment-and-cloudflare-bindings) | No provider cost; example only |
| `DB` | Provider-managed D1 binding, not password | Future central backend; D/S/P; required for jobs | [Cloudflare bindings](SECRETS_SETUP.md#environment-and-cloudflare-bindings) | Local SQLite/D1 emulator; free tier limited, overage risk |
| `JOBS_QUEUE` | Provider-managed Queue binding, not secret | Future queue deployment; D/S/P; required for async dispatch | [Cloudflare bindings](SECRETS_SETUP.md#environment-and-cloudflare-bindings) | Local test double; free operations limited |
| `CLOUDFLARE_ACCOUNT_ID` | Non-secret account identifier, operationally sensitive | Future CI deploy; D/S/P; conditional | [GitHub Actions](SECRETS_SETUP.md#github-actions-deployment) | No direct charge; identifies account |
| `CLOUDFLARE_API_TOKEN` | Secret; CI deployment identity, **not Worker runtime** | Future CI deploy; D/S/P; conditional | [GitHub Actions](SECRETS_SETUP.md#github-actions-deployment) | No token fee; deployment/resources may cost money |
| `ADMIN_API_TOKEN` | Secret; proposed internal admin authentication | Future protected API; D/S/P; mandatory when enabled | [Application secrets](SECRETS_SETUP.md#application-and-optional-providers) | Local synthetic value only; Worker usage may cost |
| `TELEGRAM_BOT_TOKEN` | Secret; bot identity | Future Phase 5; D/S/P; mandatory if Telegram enabled | [Telegram](SECRETS_SETUP.md#telegram) | Bot API generally available without bot subscription; other usage costs possible |
| `TELEGRAM_CHANNEL_ID` | Sensitive operational identifier, not an authentication secret | Future Phase 5; D/S/P; mandatory if publishing enabled | [Telegram](SECRETS_SETUP.md#telegram) | No direct charge; keep destinations private |
| `GOOGLE_OAUTH_CLIENT_ID` | Non-secret OAuth client identifier | Future Phase 7 user-OAuth option; D/S/P; conditional | [Drive](SECRETS_SETUP.md#google-drive) | Dedicated project and manual storage are alternatives; quota/plan review needed |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Secret; OAuth client authentication if applicable | Future Phase 7 user-OAuth option; D/S/P; conditional | [Drive](SECRETS_SETUP.md#google-drive) | Manual storage alternative; no price guarantee |
| `GOOGLE_OAUTH_REFRESH_TOKEN` | Secret; user-OAuth refresh credential if applicable | Future Phase 7 user-OAuth option; D/S/P; conditional | [Drive](SECRETS_SETUP.md#google-drive) | Manual storage alternative; no price guarantee |
| `GOOGLE_DRIVE_FOLDER_ID` | Sensitive operational identifier, not an access boundary | Future Phase 7; D/S/P; mandatory when folder integration enabled | [Drive](SECRETS_SETUP.md#google-drive) | Manual folder workflow; storage quota applies |
| `X_API_BEARER_TOKEN` | Secret; authorized X API access | Future X monitoring; D/S/P; optional, required only if enabled | [Optional providers](SECRETS_SETUP.md#application-and-optional-providers) | Official websites/manual review are alternatives; X API may be paid |
| `AI_API_KEY` | Secret; optional AI provider | Future AI phase; D/S/P; optional, required only if enabled | [Optional providers](SECRETS_SETUP.md#application-and-optional-providers) | Human-authored content; provider cost varies |
| `NEWS_API_KEY` | Secret; optional authorized news provider | Future newspaper phase; D/S/P; optional, required only if enabled | [Optional providers](SECRETS_SETUP.md#application-and-optional-providers) | Original summaries/official links subject to rights; provider cost varies |

## Existing Phase 1 example names

The existing offline environment examples retain their exact names and fixed allowlist: `EXAM_HUB_<ENV>_TELEGRAM_BOT_TOKEN`, `EXAM_HUB_<ENV>_TELEGRAM_CHANNEL_ID`, `EXAM_HUB_<ENV>_GOOGLE_OAUTH_CLIENT_SECRET`, `EXAM_HUB_<ENV>_GOOGLE_DRIVE_FOLDER_ID`, `EXAM_HUB_<ENV>_CLOUDFLARE_API_TOKEN`, and `EXAM_HUB_<ENV>_AI_API_KEY`, with `<ENV>` equal to `DEV`, `STAGING`, or `PROD`. `EXAM_HUB_ENV` is present only in illustrative Wrangler environment sections and ignored by the current Worker. An eventual runtime must require an explicit canonical environment and must not default to development or silently fall back to a generic secret. These identifiers and config paths are not authorization boundaries.

Provider limits, available grants and prices change. No paid activation or subscription is authorized by this table. Production integration remains disabled. Names are proposals, not evidence of configuration or provider authentication.
