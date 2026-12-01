# Deployment strategy

Phase 0 does not deploy. For later phases, create distinct dev/staging/production environments and identities; configure provider-managed secrets manually, avoid real credentials in repositories and PR logs. Use pull requests, CI, a restricted deployment workflow with approval, least-privilege tokens and documented rollback. CI here builds and tests only.

Use Workers for short event-driven jobs within current quotas; use queues/workflows and a separate compatible compute runtime for tasks that exceed limits. Define CPU, requests, storage, queue, Drive and Telegram budgets using actual workload and current pricing. Monitor externally for missed cron and provider outages. No 24/7 guarantee.
