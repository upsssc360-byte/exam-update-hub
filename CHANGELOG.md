# Changelog

All notable changes to this project will be recorded here.

## Unreleased — production safety branch (not deployed)

- Contain legacy public delivery; add default-off reviewed source polling, signed reviewer approval, durable publication intent, conservative reconciliation and a local-only scoped monitoring probe. Real external integrations remain unverified.
- Restrict the legacy Actions collector to manual credential-free dry runs; add literal-IP source rejection, a conservative approval-age hold and cancellation of stalled Telegram response reads. Raise Pillow to 13 and add dependency audit gates. Existing deployed workflows are unchanged until reviewed and merged.
- Add a safety operations runbook, explicit release gates and staging evidence template. No public messages, migrations or production deployment were performed by these changes.

## Unreleased — Phase 1 infrastructure planning

- Add disabled environment examples, strict offline validation and synthetic tests.
- Document resource, cost, deployment, credentials and recovery plans; no services deployed.
- Pin CI actions to resolved commit SHAs and add Dependabot configuration.

## Phase 0 foundation

- Add project governance, architecture, roadmap and example configuration.
- Add a responsive, static React landing page and minimal Worker health endpoint.
- Add automated validation, tests and CI workflows.
- No live monitoring, publishing, credentials or deployments.
