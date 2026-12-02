# Job lifecycle

**Phase 2A local foundation only:** no live job API, Queue consumer or scheduler is enabled. D1 is the source of truth and delivery is at least once, not exactly once. `createJobWithOutbox` accepts only the validated `foundation.noop` type and creates the job and event atomically. IDs are UUIDs and timestamps are UTC ISO 8601 with `Z`.

| Current | Allowed next states |
|---|---|
| pending | scheduled, processing, cancelled |
| scheduled | processing, cancelled |
| processing | completed, failed, dead_letter |
| failed | pending, cancelled, dead_letter |
| completed, cancelled, dead_letter | none |

Same-state updates are allowed; a trigger rejects other edges. The local no-op consumer atomically claims a processing lease, then increments attempts and transitions to processing. Completion is recorded before its caller may acknowledge. A retryable error transitions through failed to pending; permanent or exhausted errors reach dead-letter. Stuck processing is detected for manual review, not automatically reclaimed. Do not use a no-op test guarantee to infer exactly-once side effects for future handlers. See [outbox](TRANSACTIONAL_OUTBOX.md) and [queue reliability](QUEUE_RELIABILITY.md).
