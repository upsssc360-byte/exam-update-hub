# Phase 2 architecture — incomplete, local-only

The owner-deployed production Worker remains health-only; this branch does not deploy or activate services. Phase 2A adds a local job/outbox creation transaction, conditional leased dispatcher, strict Queue message validation, idempotent no-op consumer, sanitized audit triggers and bounded reconciliation. These are not connected to the Worker, an actual D1 binding, a Queue or a Cron trigger. The central protected API, admin controls and scheduler are still absent. Phase 2 remains incomplete and not production-ready.

Intended future flow: internal authenticated API → validated orchestrator → D1 atomic job/outbox + audit → dispatcher → Queue → idempotent processor → audited state. A Queue send and D1 commit are not atomic; duplicate delivery is expected. A stuck processing lease and possible Queue expiry require manual intervention. External side effects can remain ambiguous, requiring provider idempotency or manual reconciliation. See [outbox](TRANSACTIONAL_OUTBOX.md) and [queue reliability](QUEUE_RELIABILITY.md). No real scraping, Telegram or Drive integration is included.

Phase 1 environment, approvals and ₹0 cost controls remain applicable. Checked-in examples cannot enforce isolation or block direct deploys. No production integration or resource provisioning is authorized.
