# Transactional outbox — local Phase 2A foundation

**Implemented and locally tested:** additive migration `0004_transactional_outbox.sql`, atomic job/outbox creation through D1 `batch()`, dispatcher claim/lease/retry, an injectable queue producer, a `foundation.noop` consumer and bounded reconciliation. **Not activated:** Worker routes, Queue bindings, scheduler, databases, deployment or external handlers. The existing production health-only Worker is untouched. Live Cloudflare D1 and Queues have not been tested. This design gives at-least-once delivery, not exactly-once delivery or exactly-once side effects.

## Why the outbox exists

A DB write and a network send cannot be one atomic transaction. An accepted job is created together with its event before any send; D1 `batch()` is the transaction boundary. Its prepared statements execute sequentially and a failure aborts/rolls back the entire batch ([D1 documentation](https://developers.cloudflare.com/d1/worker-api/d1-database/), checked 2026-12-01). Audit triggers run in that same transaction. The repository's `prepareCreate` is a low-level statement builder, NOT an acceptance API; never run it independently. Only `createJobWithOutbox` accepts validated jobs in this foundation. Same idempotency key and identical normalized request returns the existing job; mismatch is a conflict.

```mermaid
sequenceDiagram
  participant C as Local caller
  participant O as Outbox creation
  participant DB as D1 local emulator
  participant D as Dispatcher
  participant Q as Queue test double
  C->>O: validated foundation.noop
  O->>DB: batch(job + outbox + audit triggers)
  DB-->>O: commit or rollback all
  D->>DB: conditional lease claim
  D->>Q: send event ID and job ID
  Q-->>D: success or failure
  D->>DB: mark dispatched or bounded retry
```

## Schema and states

`outbox_events` references a job; unique `(job_id,event_type)` prevents a second logical `job.ready`. IDs and correlation ID are UUIDs generated during acceptance. Only `{}` is stored in event payload. An index supports due-event selection, another expired lease scans. `job_processing_leases` provides a unique per-job claim and owner token. Triggered audit records contain stable IDs and empty metadata, not payloads/errors.

- `pending → leased` is a conditional claim; increments attempts.
- `leased → dispatched` after send returns successfully and the same unexpired owner still holds the lease.
- `leased → pending` after a retryable send failure or expiry when attempts remain.
- `leased → dead_letter` on attempt exhaustion. `pending → dead_letter` is permitted for future reviewed repair; it is not automated.
- `dispatched` and `dead_letter` are terminal in this foundation. Manual redrive design and a real provider DLQ remain future work.

`dispatchOne` claims at most one event; callers must explicitly bound repeated invocations. Leases last 60 seconds. Network send happens outside a DB transaction. Send failure records a fixed safe code, not the exception. Backoff is `min(300000,15000 × 2^(attempt-1)) + deterministic 0–999ms jitter`; default max is three claims. On crash after successful send, the claim eventually expires and recovery can send the same logical event again. If final attempt expires, it is dead-lettered for manual action, even though the queue might already hold a copy.

## Reconciliation

`inspectReconciliation` is a manually invoked bounded inspection (up to 10 records per category): overdue pending events, expired outbox leases, jobs without events, missing job references, stuck processing, exhausted/dead-letter outbox events and old dispatched events whose jobs remain pending. Each finding writes a sanitized `reconciliation_detected` audit record. Repeated inspections generate repeated audit writes; no timer runs it. An expired **outbox** lease can be safely recovered by `recoverOneExpired`, with `outbox_event_recovered` and `reconciliation_repaired` audit triggers. Other findings require manual review. A stuck processing job is detected, not automatically reprocessed; operator recovery and safe fencing protocol are not implemented. Foreign keys normally prevent missing job references, but detection handles potential corruption.

No actual Queue delivery guarantees are claimed by the local Queue test doubles. Queue retention, provider DLQ and production account isolation must be verified independently before activation. [Queue documentation](QUEUE_RELIABILITY.md).
