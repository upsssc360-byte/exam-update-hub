# Environment Configuration — Phase 2B Central Registry

## Overview

Phase 2B introduces a typed, centralized environment registry in [`apps/cloudflare/src/config/environment.ts`](../apps/cloudflare/src/config/environment.ts) alongside placeholder definitions in [`.env.example`](../.env.example).

All future runtime modules must resolve environment variables and bindings through `CENTRAL_ENV_SPECS` and `assessCentralEnvironment` rather than scattering raw `process.env` or ad-hoc binding lookups across files.

## Explicit Separation: GitHub Actions vs Cloudflare Worker Runtime

GitHub Actions Secrets and Variables **do not automatically become Cloudflare Worker runtime secrets**:

1. **`github_actions` scope**: CI deployment and release secrets/variables (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `SENTRY_AUTH_TOKEN`). These belong solely to GitHub Actions workflow steps and must never be bundled into Worker runtime bindings.
2. **`cloudflare_runtime` scope**: Worker runtime bindings (`DB`, `JOBS_QUEUE`), runtime selector (`EXAM_HUB_ENV`), internal admin authentication (`ADMIN_API_TOKEN`), and provider credentials when explicitly enabled.

No automatic secret transfer from GitHub Actions to Cloudflare Workers is performed in Phase 2B.

## Status Classification & Fail-Safe Behavior

Every credential/binding entry resolves to one of five states:

- `not_configured`: Missing or blank/placeholder value.
- `configured_unverified`: Present and passes local syntactic format validation, but not live-verified in the target runtime.
- `verified`: Explicitly marked verified after controlled checks.
- `invalid`: Present, but fails structural format checks (e.g., malformed JSON, non-HTTPS `SENTRY_DSN`, invalid Telegram token shape).
- `blocked`: Mandatory enabled dependency is missing/invalid, or credential is blocked by policy (e.g., newspaper e-paper credentials without documented redistribution rights).

Missing optional integrations (e.g., X API, OpenAI, OpenRouter, Sentry, Turnstile) leave only that subsystem inactive (`not_configured`) without crashing or blocking `core_runtime`.

## Secret Redaction

`redactSensitiveText` strips known secret values and common token formats (`ghp_*`, `github_pat_*`, `gsk_*`, `hf_*`, `nvapi-*`, `AQ.*`, `sk-*`, Telegram bot tokens, PEM private keys) before audit logging or diagnostic reporting.
