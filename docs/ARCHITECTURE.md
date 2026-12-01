# Architecture

## Scope and boundaries

Phase 0 implements only a static project page, an isolated health endpoint and validation. Phase 1 adds offline environment examples, validation and plans. The owner subsequently deployed a health-only production Worker manually; no other integrations are verified. All integrations below are proposed. See [infrastructure plan](INFRASTRUCTURE_PLAN.md).

## Proposed hybrid

- **TypeScript Workers:** lightweight HTTP handlers, schedules, source orchestration and delivery where supported and within limits.
- **Cron:** periodic dispatch in UTC; persist schedule state and reconcile missed runs rather than assume no triggers are missed.
- **Queues / Workflows:** durable asynchronous jobs, bounded retries and multi-step workflows after plan and quota validation.
- **D1:** source registry, observed versions, normalized events, review state, delivery receipts and audit metadata.
- **R2:** optionally stage temporary objects with explicit retention and access policy; not a substitute for permanent backups.
- **Python on separate compatible compute:** CPU-heavy OCR, document libraries or browser-dependent tasks if Workers are unsuitable. There is no deployed Python service in Phase 0. Python is an option, not a requirement for each task.
- **Drive:** optional human-accessible resources, subject to the scoped strategy.
- **Telegram:** publisher with rate limit handling; no learner credentials.

Workers are event-driven serverless and are not a conventional always-running VPS. Select free tiers first, measure usage, set budget alerts, and reassess official quotas and current pricing before deployment.

## Reliability model

At-least-once queues require idempotent processing; store source identifiers, versions, hashes and publication states. Telegram delivery timeouts can be ambiguous: do not promise exactly-once delivery; reconcile and use a manual review path. Record last-successful checks separately from empty results. Maintain dead-letter/retry visibility, backups, rollback, source health and external heartbeat alarms. Set realistic service objectives only after measurement; 100% uptime and universal exam coverage are not promised.

## Boundaries and trust

Only allowlisted official URLs and authorized sources enter collection. Treat PDFs, HTML and AI output as untrusted; bound sizes and runtime; isolate heavy processing; validate redirects and prevent SSRF. Store source evidence with facts and require review for uncertain critical fields. See [ADR](DECISIONS/ADR-0001-initial-architecture.md), [data flow](DATA_FLOW.md) and [security](SECURITY_POLICY.md).
