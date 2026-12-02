# Master Orchestration Architecture & Agent Task Register

## End-to-End Pipeline Architecture

```mermaid
flowchart LR
  S[Official Government Sources] --> CR[Worker scheduled Cron]
  CR --> SC[Bounded Scheduler with Overlap Lock]
  SC --> OB[Phase 2A Jobs + Outbox + Queue]
  OB --> AD[HTML / PDF / RSS / API Adapters]
  AD --> EX[Worker-Safe PDF Extractor 5 MiB Cap]
  EX --> DD[Deduplication & Corrigendum Engine]
  DD --> AI[Gemini / Groq HTTP or Deterministic Fallback]
  AI --> AP[Approval Gate & Admin API]
  AP --> TG[Telegram Publisher @examupdatehub1]
  TG --> DA[Delivery Audit / Unknown Reconciliation]
  DA --> RC[Reconciliation & Console UI]
```

## Runtime Guarantees & Boundaries

1. **Scheduler (`index.ts` -> `handleScheduledTick`):** Checks `scheduler_runs` for active runs inside a 5-minute window to prevent overlap, enqueues hourly idempotent `source.poll` jobs for enabled non-degraded sources only, recovers expired leases, and dispatches up to 5 outbox events per tick.
2. **Delivery Semantics:** Internal D1 job + outbox creation is atomic via `db.batch()`. External Telegram HTTP delivery is **at-least-once with deduplication and reconciliation**: network timeouts record `delivery_status = 'unknown'` and `ambiguous_unknown` so operators inspect before replaying.
3. **PDF Runtime Boundary:** `extractPdfContent` operates strictly within Cloudflare Worker Web APIs (`5 MiB` limit); `/FlateDecode` compressed streams are explicitly flagged via `compressedStreamDetected`.

## Agent Task Register (Agents 1–14)

| Agent | Role | Delivered Modules / Artifacts | Status |
|---|---|---|---|
| Agent 1 | Project Architect & Lead Orchestrator | [`MASTER_ORCHESTRATION_ARCHITECTURE.md`](MASTER_ORCHESTRATION_ARCHITECTURE.md), [`PRODUCTION_READINESS_REPORT.md`](PRODUCTION_READINESS_REPORT.md) | Complete |
| Agent 2 | Government Source Intelligence | [`config/source_intelligence/`](../config/source_intelligence/central.yaml), [`SOURCE_VERIFICATION_REPORT.md`](SOURCE_VERIFICATION_REPORT.md) | Partial (23/24 Priority live-inspected; `employment_news` & 14 other-state PSCs pending) |
| Agent 3 | Website & Document Extraction | [`adapters.ts`](../apps/cloudflare/src/sources/adapters.ts), [`pdf_extractor.ts`](../apps/cloudflare/src/extraction/pdf_extractor.ts) | Complete (5 MiB cap; FlateDecode flagged) |
| Agent 4 | Exam Update Classification | [`exam_update.ts`](../apps/cloudflare/src/models/exam_update.ts), [`engine.ts`](../apps/cloudflare/src/verification/engine.ts) | Complete |
| Agent 5 | AI Verification & Fact-Checking | [`verifier.ts`](../apps/cloudflare/src/ai/verifier.ts) | Complete (HTTP transport + deterministic fallback) |
| Agent 6 | Social Media Intelligence | [`x_intelligence.ts`](../apps/cloudflare/src/social/x_intelligence.ts) | Complete (`NOT_CONFIGURED` / `BLOCKED_BY_BUDGET`) |
| Agent 7 | Telegram Publishing Engineer | [`publisher.ts`](../apps/cloudflare/src/telegram/publisher.ts), [`TELEGRAM_SETUP_AND_RUNBOOK.md`](TELEGRAM_SETUP_AND_RUNBOOK.md) | Code complete; live token blocked on owner |
| Agent 8 | Telegram Content Designer | [`templates.ts`](../apps/cloudflare/src/telegram/templates.ts) | Complete (6 Hindi templates, 4096-char safe) |
| Agent 9 | Approval & Admin Control | [`admin/api.ts`](../apps/cloudflare/src/admin/api.ts), [`index.ts`](../apps/cloudflare/src/index.ts) | Complete (auth, CSRF, rate limit, `/scheduler/tick`) |
| Agent 10 | Scheduler & Orchestration | [`orchestrator.ts`](../apps/cloudflare/src/scheduler/orchestrator.ts), [`0006_orchestration_and_telegram.sql`](../apps/cloudflare/migrations/0006_orchestration_and_telegram.sql) | Complete (`scheduled()` wired + overlap lock) |
| Agent 11 | Dashboard & Frontend Engineer | [`Console.tsx`](../apps/dashboard/src/Console.tsx), [`main.tsx`](../apps/dashboard/src/main.tsx) | Complete (12 views; unauthenticated default) |
| Agent 12 | Security & Compliance | [`environment.ts`](../apps/cloudflare/src/config/environment.ts), [`rights_gate.ts`](../apps/cloudflare/src/newspaper/rights_gate.ts) | Complete; Gitleaks clean; 2 owner rotations pending |
| Agent 13 | Testing & Reliability | [`tests/unit/`](../tests/unit/e2e-pipeline.test.ts), [`vitest.config.ts`](../vitest.config.ts) | Complete (`fileParallelism: false` stabilized) |
| Agent 14 | DevOps & Release Engineer | [`STAGING_AND_PRODUCTION_RUNBOOK.md`](STAGING_AND_PRODUCTION_RUNBOOK.md) | Complete (no live deploy executed) |
