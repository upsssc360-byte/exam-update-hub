# Phase 2 architecture — incomplete, local-only

The existing owner-deployed production Worker remains health-only; this branch does not deploy or activate services. The new migrations, jobs repository and strict no-op job request validator are local foundations only, with no D1 binding and no Worker wiring. There is no central API, orchestrator, Queue producer/consumer, scheduler, authentication, admin interface or structured Phase 2 observability yet. Do not treat the code as operational or production-ready.

Target flow is internal authenticated API → orchestrator → D1 (job and transactional outbox) → queue → idempotent processor → audited state. Cron should create deterministic jobs only. An outbox/reconciliation protocol is needed because D1 commits and Queue sends are not atomic. A processing lease with fencing and recovery must address concurrent and expired deliveries. External effects can still be ambiguous, requiring provider idempotency or manual reconciliation. DLQ routing and DB dead-letter state are separate. No real scraping, Telegram or Drive integration is planned in this branch.

Phase 1 environment, approvals and ₹0 cost controls remain applicable. The checked-in examples cannot enforce isolation or block direct deploys. No production integration or resource provisioning is authorized.
