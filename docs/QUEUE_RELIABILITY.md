# Queue reliability — local-only foundation

There is no deployed consumer or queue configuration in this milestone. `QueueProducer` and test handlers are injected local doubles; the only registered handler type is `foundation.noop`, with no external effects. No Telegram, Drive, scraping, AI or PDF handler exists.

## Message and validation

Only `{schemaVersion:1,eventId,eventType:'job.ready',jobId,createdAt,correlationId}` travels through the test producer. The consumer rejects unexpected keys, incorrect UUIDs, timestamp shape/calendar errors and unknown versions. It verifies the event/job/correlation tuple against D1. Malformed or unknown messages get a sanitized audit record, then an `ack` decision; if the audit write fails, the caller must not ack. Payloads and caught exception messages are not logged.

## Consumer and bounded retries

`consumeNoop` returns `ack` or `retry`; its caller must perform Queue ack/retry only after the function resolves, and must retry on an exception. D1 is the state source: completed, cancelled and dead-letter jobs are acknowledged without execution. A conditional transactional processing lease and status transition allow only one competing consumer to run a no-op handler. Success is durably recorded before acknowledgement. A transient handler error is recorded, transitions `processing → failed → pending`, and returns `retry`; business attempts are limited by each job's `max_attempts` (default 3). Permanent errors and exhausted attempts transition to `dead_letter` and return `ack`. The application does not independently schedule consumer retries: the eventual Queue integration must call `retry` with bounded delay and configure a real provider DLQ. Queue transport retry limits and application business attempts are separate; provider retries can exhaust before the business limit, especially during contention or D1 outage. No provider settings are currently active.

A crash with a job in `processing` leaves a durable lease and is **manual review**, not automatic replay. Neither a lease nor an idempotency key provides exactly-once external effects. A future non-noop handler needs an explicit fenced recovery strategy and provider-side idempotency or reconciliation before activation. If queue retention expires after an event is dispatched but before consumption, the inspector flags an old dispatched/pending job; recovery is manual. No claim is made that jobs cannot be lost without running and acting on reconciliation.

```mermaid
sequenceDiagram
  participant Q as Queue test double
  participant C as Consumer
  participant DB as D1 local emulator
  Q->>C: first delivery
  C->>DB: claim job with lease token
  C->>DB: persist completion and remove lease
  C-->>Q: ack decision
  Q->>C: duplicate delivery
  C->>DB: read completed state
  C-->>Q: ack without invoking handler
  Note over C,DB: A stuck processing lease is detected for manual review
```

## Crash windows

| Case | Behavior |
|---|---|
| Before claim | pending remains eligible. |
| Claimed, before send | 60s lease expires; explicit recovery makes pending or dead-letter. |
| Send fails | durable bounded retry or dead-letter; no raw exception. |
| Send succeeds before status update | after expiry it may send again; completed no-op duplicates are acknowledged without execution. |
| After dispatched update | normally not dispatched again. |
| Duplicate message | D1 state and conditional processing claim prevent concurrent or completed no-op execution. |
| Malformed message | sanitized audit then acknowledge; an audit failure must be retried. |
| Expired outbox lease | explicit bounded recovery, no second logical event. |

Cloudflare Queues provides at-least-once behavior; without a configured provider DLQ, messages can be discarded after retry exhaustion. Actual queue/DLQ provisioning, alerting, retry settings and production account costs require separate approval and integration testing. References: [Queues JavaScript APIs](https://developers.cloudflare.com/queues/configuration/javascript-apis/), [DLQ configuration](https://developers.cloudflare.com/queues/configuration/dead-letter-queues/) (checked 2026-12-01).
