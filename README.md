# Exam Update Hub

**Safety hold: not ready for unattended public publishing.** This repository includes locally tested foundations, not a verified production delivery service. Existing deployments are unchanged by local commits. See [production safety hold](docs/PRODUCTION_SAFETY_HOLD.md) and the [release checklist](docs/RELEASE_CHECKLIST.md).

## What exists

- A Cloudflare Worker, React dashboard, D1 migrations `0001`–`0014`, transactional source outbox, default-off reviewed-source scheduler/Queue consumer and lease-recovery foundation.
- An individually authenticated, default-off reviewer API that freezes reviewed text, plus an append-only text publication journal. Its Telegram adapter is connected to a **default-off manual public-send endpoint**, not cron or Queue; do not enable it before all release gates and separate production authorization. Ambiguous sends become `unknown`; they are not automatically retried.
- Source configuration examples for central, Uttar Pradesh, Bihar and other authorities. Registry entries are disabled examples, not proof of source ownership, crawl permission, coverage or accuracy. The static HTML polling implementation does not implement pagination.
- Newspaper rights and per-publisher quota foundations. A quota reservation is not a licence. Automated Drive e-paper extraction and live Python collector targets are held.
- A default-off read-only monitoring probe and incident guidance; no real alerting delivery or heartbeat has been verified. The legacy collector workflow in this branch is manual, credential-free, dry-run only. Even a manual dry run may contact external sites.

## Actual flow and boundaries

```mermaid
flowchart LR
  A[Owner-reviewed static source] --> B[Bounded source poll: default off]
  B --> C[(D1 pending item and approval)]
  C --> D[Signed individual reviewer: default off]
  D --> E[(Frozen text and publication journal)]
  E -.-> F[Mock-tested sender: not wired live]
  B --> G[(Source Queue and DLQ foundation)]
  E --> H[Optional read-only safety probe: default off]
```

Two-person unknown-delivery attestations, exact-text re-review of pending intents, and a default-off Slack scheduler alert adapter are local-tested foundations only. Attestations do not authorize retry; webhook acknowledgement is not proof a human received an alert.

This diagram describes branch code, not deployed infrastructure. Queue/DLQ, reviewer identity, source rights, monitoring, Telegram delivery and safe operator recovery require independent staging tests. The probe is not a heartbeat or end-to-end delivery check. Do not enable public publishing or apply migrations against production based on local test results.

## Local verification

Requires Node.js >=22.12, Python >=3.11 and Git. The migration command below uses **only** a local D1 emulator and fixture configuration; never use the fixture for deployment.

```bash
npm ci
python -m pip install -r requirements-dev.txt
python -m pip install pip-audit==2.10.1
python -m pip_audit -r requirements-dev.txt
npm run check
npm audit --audit-level=high
python -m unittest discover -s tests/unit -p 'test_*.py'
ruff check .
python scripts/validate.py
python scripts/validate_environments.py
python scripts/validate_source_registry.py
npx wrangler d1 migrations apply phase2a-local-only --local --config tests/fixtures/wrangler.phase2a.local.jsonc --persist-to .local-d1
```

Tests use fixtures, local Miniflare D1 and mocked providers. They do not prove external permissions or uptime. No examples or runtime configuration should contain real credentials.

## Operations and handover

- [Architecture and trust boundaries](docs/ARCHITECTURE.md)
- [Safety operations and incident response](docs/SAFETY_OPERATIONS_RUNBOOK.md)
- [Staging validation evidence template](docs/STAGING_VALIDATION.md)
- [Release checklist and remaining gates](docs/RELEASE_CHECKLIST.md)
- [Security policy](SECURITY.md) and [security findings](docs/SECURITY_FINDINGS.md)
- [Environment examples](config/environments/) and [deployment strategy](docs/DEPLOYMENT_STRATEGY.md); examples do not establish safe isolation.

Some historical phase documents describe earlier intentions or deployments; the safety hold and release checklist take precedence when descriptions conflict. External usage requires independent approval, budget and permissions checks. No production merge, deployment or public Telegram publication is authorized by this documentation.

## License

All rights reserved. See [LICENSE](LICENSE). Do not redistribute newspaper content without verified written permission.
