# Job lifecycle

**Phase 2 design in progress; not activated or deployed.** D1 is the source of truth; queue delivery is at least once, not exactly once. Jobs have UUID IDs and a unique, caller-supplied idempotency key. Timestamps use UTC ISO 8601 with `Z`.

| Current | Allowed next states |
|---|---|
| pending | scheduled, processing, cancelled |
| scheduled | processing, cancelled |
| processing | completed, failed, dead_letter |
| failed | pending, cancelled, dead_letter |
| completed, cancelled, dead_letter | none |

Same-state updates are allowed. A trigger rejects other transitions. Retry is bounded by `max_attempts`; a processing attempt is recorded atomically before execution. A failed-to-pending retry must not silently reset attempts. Recovery of stuck processing requires a reviewed lease/reconciliation mechanism; no external side effect is safe to claim as exactly-once merely because the job row is unique. Provider DLQ retention, message retry and business dead-letter state are separate concepts. No real source polling or external delivery is authorized.
