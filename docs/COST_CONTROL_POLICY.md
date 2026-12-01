# Cost control policy — ₹0 target

**Implemented:** disabled example values and offline schema checks. **Configured but not deployed:** warning/pause thresholds in example files. **Planned:** actual metering, alerts and job throttling. **Owner action:** monitor provider usage and explicitly approve any paid action.

## Budget and hard stop

Monthly target is **₹0**. No subscription, paid plan, card-requiring activation, billable resource, automatic upgrade or chargeable external service may be enabled without prior written owner approval describing the product, region, currency/taxes, spend cap and accountable owner. A usage-based service is NOT safe merely because it has a free allowance. R2 requires a subscription checkout and can charge above its free tier; it is blocked until separate approval. [R2 setup](https://developers.cloudflare.com/r2/get-started/), checked 2026-12-01.

The hard stop is an **approval gate before any paid service activation**, not a guaranteed provider-enforced ₹0 invoice cap. An owner-approved health-only Worker was subsequently deployed manually; no cost monitoring or automatic pause is implemented. Alerting and budgets may lag, and provider spending limits do not guarantee an invoice ceiling. [Cloudflare billing](https://developers.cloudflare.com/billing/understand/usage-based-billing/), checked 2026-12-01. If a provider has no enforceable no-charge boundary, do not activate it under the ₹0 policy. Monitor the complete account, including other projects; manual review is required.

## Proposed thresholds and actions

- **70% of any applicable free quota:** warn the administrator and log a redacted cost/usage record.
- **85%:** pause non-critical collectors, OCR, digests and retries; preserve safety alerts when feasible. Deny new usage if limits cannot be measured or verified. Quota windows differ: daily UTC and monthly, account-wide and per-resource; calculate each independently.
- **At provider limit or uncertain billing state:** fail closed, stop work that could incur cost and notify an owner through an independently available channel. Some limits cause failures; others can charge, so do not assume automatic shutdown.
- Reconcile before a new window; owner explicitly approves any resumption if safety or billing state is unclear. The thresholds, telemetry and pause logic are not yet implemented or tested against a provider.

## Resource-by-resource tracking register

Before enablement maintain owner, environment, product, rate/period/source/date, quotas, daily and monthly actual/forecast, alerts, stop mechanism, approved INR limit and outstanding costs for Workers/Cron, Queues, Workflows, D1, R2, observability, optional Python compute, Google Drive/API, Telegram, GitHub Actions and AI. Track requests, CPU, queue operations/retries, DB rows/storage, R2 GB-month and operations, logs/trace ingestion and third-party service charges separately. No actual usage figures are claimed. Recheck prices at least before each enablement and whenever billing terms change.
