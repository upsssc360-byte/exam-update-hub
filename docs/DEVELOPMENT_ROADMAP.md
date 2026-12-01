# Development roadmap

This is a planning sequence, not a completion claim. Some phases can overlap after dependencies and owner approval.

## PHASE 0 — Repository and Foundation

- **Objectives:** Create documented public project, static page and health-only Worker.
- **Dependencies:** Owner access; safe public content.
- **Deliverables:** Repository structure, architecture, examples, CI, tests.
- **Acceptance criteria:** Checks pass; no credentials or live integrations; owner can inspect commit.

## PHASE 1 — Infrastructure and Environment Setup

- **Objectives:** Design isolated environments and a secrets process without provisioning.
- **Dependencies:** Phase 0; owner accounts and budget approval for later activation.
- **Deliverables:** Offline examples and validation, cloud resource inventory, security policies and runbooks.
- **Acceptance criteria:** Planning/tests complete and PR submitted; actual least-privilege isolation remains unverified until later owner-approved provisioning. The owner subsequently approved and manually deployed the health-only Worker; broader production automation remains unapproved.

## PHASE 2 — Central Database and Orchestrator

- **Objectives:** Design versioned event models and scheduling contracts.
- **Dependencies:** Phase 1 resources and schema review.
- **Deliverables:** Migrations, job state, source and audit schemas.
- **Acceptance criteria:** Migration/rollback and idempotency tests pass; schedule state recoverable.

## PHASE 3 — Government Website Monitoring MVP

- **Objectives:** Monitor a small approved set of official sources.
- **Dependencies:** Registry verification, permissions and Phase 2.
- **Deliverables:** Source-specific adapters, baseline and change detection.
- **Acceptance criteria:** Fixtures and staging tests pass; failures alert; no unsolicited bulk posting.

## PHASE 4 — PDF Intelligence and Notification Verification

- **Objectives:** Extract and verify evidence from permitted notices.
- **Dependencies:** Phase 3 and compute/security review.
- **Deliverables:** Bounded PDF processing, provenance and review flow.
- **Acceptance criteria:** Unknown critical fields never invented; scanned/failed PDFs route to review.

## PHASE 5 — Telegram Bot Ecosystem

- **Objectives:** Publish approved information and handle administrative actions.
- **Dependencies:** Phase 4, authorized bot and review rules.
- **Deliverables:** Publisher, queue, admin permissions and delivery records.
- **Acceptance criteria:** Staging delivery, rate limiting, ambiguous outcomes and corrections tested.

## PHASE 6 — Newspaper Intelligence System

- **Objectives:** Prepare source-attributed exam-oriented briefings.
- **Dependencies:** Phase 1–5 where applicable; rights and editorial approval.
- **Deliverables:** Authorized source intake and review workflow.
- **Acceptance criteria:** No copyrighted page reuse without permission; citations and accuracy reviewed.

## PHASE 7 — Google Drive Storage Integration

- **Objectives:** Integrate project resources with least privilege and retention.
- **Dependencies:** Account choice, permissions proof and policy.
- **Deliverables:** Scoped adapter, temporary storage and safe cleanup.
- **Acceptance criteria:** Access isolation and dry-run deletion tested; link and retention behavior documented.

## PHASE 8 — Multi-Agent Automation

- **Objectives:** Implement bounded agent roles with explicit controls.
- **Dependencies:** Validated workflows and evidence model.
- **Deliverables:** Agent interfaces, approvals and audit trail.
- **Acceptance criteria:** No unsupported claims; unsafe inputs and approval bypasses tested.

## PHASE 9 — Watchdog and Reliability

- **Objectives:** Add observability, alerts and recovery procedures.
- **Dependencies:** Operational services and owner alert channel.
- **Deliverables:** Health checks, retries, monitoring and runbooks.
- **Acceptance criteria:** Fault injection verifies alerts and recovery; service targets measured rather than promised.

## PHASE 10 — Production Testing and Launch

- **Objectives:** Validate security and readiness before a controlled launch.
- **Dependencies:** Phases 1–9 and explicit owner authorization.
- **Deliverables:** Release checklist, staging results, incident plan and limited rollout.
- **Acceptance criteria:** Owner signs off; backups, rollback, risk and cost limits verified.

## PHASE 11 — Current Affairs and Student Resources

- **Objectives:** Expand educational content with source and rights controls.
- **Dependencies:** Production operations and editorial capacity.
- **Deliverables:** Approved briefs, resources and review process.
- **Acceptance criteria:** Fact checking, source rights and scheduled delivery tested.

## PHASE 12 — Paid Education Platform

- **Objectives:** Evaluate and build a responsible paid-learning offering.
- **Dependencies:** Student demand, business, legal and payment review.
- **Deliverables:** Course, payment and student-access design.
- **Acceptance criteria:** Explicit approval; payment, refunds, privacy and support independently validated.
