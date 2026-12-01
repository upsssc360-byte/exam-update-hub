# Secrets setup — future manual steps, no credentials provisioned here

This document is a setup plan. No provider secrets were read or written during this policy milestone. `blocked` and `not_configured` behavior is currently tested only in a pure local helper; there is no runtime wiring or warning sink. Never put values in Git, PRs, logs, chat, screenshots, audit metadata or command-line arguments. GitHub Actions secrets are not automatically available inside Workers.

## Environment and Cloudflare bindings

Use separate development, staging and production identities and resources. The owner must separately approve and verify D1 and Queue setup; use a synthetic local emulator during development. Add `DB`/`JOBS_QUEUE` as provider-managed bindings in each environment's reviewed Cloudflare configuration. Bindings are non-inheritable; an example name does not create the resource. Do not activate production in this milestone. [Cloudflare environments](https://developers.cloudflare.com/workers/wrangler/environments/), checked 2026-12-01.

## GitHub Actions deployment

For a future reviewed deployment workflow, create restricted GitHub environments and use a scoped, environment-specific deployment identity. Add `CLOUDFLARE_API_TOKEN` as an environment secret and `CLOUDFLARE_ACCOUNT_ID` as a variable where permitted; names in an individual repository may differ and must be explicitly mapped. Verify permission and workflow access without printing values. Current repository settings and available values have **not been checked in this milestone**. Do not put global account keys or broad personal access tokens into application runtime bindings. [Cloudflare GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/), checked 2026-12-01.

## Telegram

When Phase 5 is authorized, create separate scoped bot identities and destinations for staging and production; set `TELEGRAM_BOT_TOKEN` in the correct runtime secret store and the destination identifier in restricted configuration. Verify bot permissions and a test-only destination first. No live send is implemented here.

## Google Drive

Use a dedicated project storage principal with access limited to the approved project area, not the owner's entire personal Drive. Select a supported Shared Drive service-account setup or dedicated-user OAuth after an ACL proof of concept. For the documented user-OAuth option, configure the client ID and encrypted client/refresh secrets separately per environment and set the intended folder ID privately. `drive.file` is app/file scoped, not a guarantee of one-folder isolation; verify denial of access to unrelated files and deletion behavior. A service account cannot own personal Drive files or use its own storage quota. Do not connect Drive during this milestone. See [Drive strategy](GOOGLE_DRIVE_STRATEGY.md) and [Google OAuth scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), checked 2026-12-01.

## Application and optional providers

Before enabling an admin API, obtain a reviewed authentication and authorization design and store `ADMIN_API_TOKEN` as an environment-specific runtime secret. `X_API_BEARER_TOKEN`, `AI_API_KEY` and `NEWS_API_KEY` are optional and must be disabled without approved access, terms and budget. Use the provider's secure interface; do not send the secret value to chat. Missing optional configuration should affect only that component; missing mandatory configuration should block its dependent component, without exposing values. This behavior is a **policy and local helper**, not currently enforced in deployed runtime. X uses pay-per-usage pricing for its current offering; confirm terms and obtain approval before use. [X pricing](https://docs.x.com/x-api/getting-started/pricing), checked 2026-12-01.
