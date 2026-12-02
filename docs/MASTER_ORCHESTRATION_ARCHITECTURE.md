# Master Orchestration Architecture & Agent Task Register

## End-to-End Pipeline Architecture

```mermaid
flowchart LR
  S[Official Government Sources] --> SC[Bounded Scheduler]
  SC --> OB[Phase 2A Jobs + Outbox + Queue]
  OB --> AD[HTML / PDF / RSS / API Adapters]
  AD --> EX[PDF Fact & Date Extractor]
  EX --> DD[Deduplication & Corrigendum Engine]
  DD --> AI[Optional AI Verifier + Fact-Checker]
  AI --> AP[Approval Gate & Admin API]
  AP --> TG[Telegram Publisher @examupdatehub1]
  TG --> DA[Delivery Audit & Publication Caps]
  DA --> RC[Reconciliation & Dashboard Console]
```

## Dependency Map

1. **Foundation (`config/environment.ts`, `migrations/0001`–`0006`)** -> required by all services.
2. **Source Registry & Adapters (`sources/registry.ts`, `sources/adapters.ts`, `config/source_intelligence/*.yaml`)** -> feeds **PDF Extraction (`extraction/pdf_extractor.ts`)**.
3. **Exam Update Model & Deduplication (`models/exam_update.ts`, `verification/engine.ts`)** -> feeds **AI Fact-Checking (`ai/verifier.ts`)**.
4. **Transactional Outbox & Scheduler (`outbox/source_jobs.ts`, `scheduler/orchestrator.ts`)** -> coordinates discovery, verification, approval, and delivery.
5. **Approval & Admin Control (`admin/api.ts`, `apps/dashboard/src/Console.tsx`)** -> gates **Telegram Publisher (`telegram/publisher.ts`, `telegram/templates.ts`)**.

## Agent Task Register (Agents 1–14)

| Agent | Role | Delivered Modules / Artifacts | Status |
|---|---|---|---|
| Agent 1 | Project Architect & Lead Orchestrator | [`MASTER_ORCHESTRATION_ARCHITECTURE.md`](MASTER_ORCHESTRATION_ARCHITECTURE.md), [`PRODUCTION_READINESS_REPORT.md`](PRODUCTION_READINESS_REPORT.md) | Complete |
| Agent 2 | Government Source Intelligence | [`config/source_intelligence/`](../config/source_intelligence/central.yaml), [`SOURCE_VERIFICATION_REPORT.md`](SOURCE_VERIFICATION_REPORT.md) | Partial (23/24 Priority live-inspected; `employment_news` & 14 other-state PSCs pending) |
| Agent 3 | Website & Document Extraction | [`adapters.ts`](../apps/cloudflare/src/sources/adapters.ts), [`pdf_extractor.ts`](../apps/cloudflare/src/extraction/pdf_extractor.ts) | Complete (fixture-tested) |
| Agent 4 | Exam Update Classification | [`exam_update.ts`](../apps/cloudflare/src/models/exam_update.ts), [`engine.ts`](../apps/cloudflare/src/verification/engine.ts) | Complete |
| Agent 5 | AI Verification & Fact-Checking | [`verifier.ts`](../apps/cloudflare/src/ai/verifier.ts) | Complete (mocked/deterministic tested) |
| Agent 6 | Social Media Intelligence | [`x_intelligence.ts`](../apps/cloudflare/src/social/x_intelligence.ts) | Complete (`NOT_CONFIGURED` / `BLOCKED_BY_BUDGET` safe gate) |
| Agent 7 | Telegram Publishing Engineer | [`publisher.ts`](../apps/cloudflare/src/telegram/publisher.ts), [`TELEGRAM_SETUP_AND_RUNBOOK.md`](TELEGRAM_SETUP_AND_RUNBOOK.md) | Code complete; live token blocked on owner secret setup |
| Agent 8 | Telegram Content Designer | [`templates.ts`](../apps/cloudflare/src/telegram/templates.ts) | Complete (6 Hindi-first templates) |
| Agent 9 | Approval & Admin Control | [`admin/api.ts`](../apps/cloudflare/src/admin/api.ts), [`index.ts`](../apps/cloudflare/src/index.ts) | Complete |
| Agent 10 | Scheduler & Orchestration | [`orchestrator.ts`](../apps/cloudflare/src/scheduler/orchestrator.ts), [`0006_orchestration_and_telegram.sql`](../apps/cloudflare/migrations/0006_orchestration_and_telegram.sql) | Complete |
| Agent 11 | Dashboard & Frontend Engineer | [`Console.tsx`](../apps/dashboard/src/Console.tsx), [`main.tsx`](../apps/dashboard/src/main.tsx) | Complete (12 responsive views) |
| Agent 12 | Security & Compliance | [`environment.ts`](../apps/cloudflare/src/config/environment.ts), [`rights_gate.ts`](../apps/cloudflare/src/newspaper/rights_gate.ts) | Complete; owner rotation pending for 2 broad secrets |
| Agent 13 | Testing & Reliability | [`tests/unit/`](../tests/unit/e2e-pipeline.test.ts) | Complete (E2E + unit suites) |
| Agent 14 | DevOps & Release Engineer | [`STAGING_AND_PRODUCTION_RUNBOOK.md`](STAGING_AND_PRODUCTION_RUNBOOK.md) | Complete (no live deploy executed) |
