# EXAM UPDATE HUB

### An Automated Student Intelligence & Government Exam Notification Platform

**Right Information. Right Time. Every Student.**

**Powered by Agri Learning Point**

![Phase](https://img.shields.io/badge/phase-1%20planning-1c563d) ![Status](https://img.shields.io/badge/status-in%20development-b89958) ![License](https://img.shields.io/badge/license-all%20rights%20reserved-lightgrey)

> **Phase 1 planning.** This repository contains a project information landing page, a health-only Worker, architecture and safe examples. Collection, verification, Telegram publishing, Drive integration and all other platform features are **planned**, not operational. No uptime is guaranteed.

## Project Introduction
A student-first engineering foundation for finding and presenting trustworthy examination updates and learning information. The initial website describes the vision; it is not a student portal.

## Vision and Mission
Make relevant, evidence-backed exam information easier to discover, understand and act on, while protecting students and respecting content rights.

## Why This Platform Exists
Recruitment notices are scattered across organizations and can change. Students need clear links, correction notices, relevant current affairs and a transparent distinction between verified facts and unknowns.

## Core Features
Planned: official-source monitoring, recruitment and result alerts, admit-card links, current affairs, document intelligence and learning resources. Phase 0 implements none of these services.

## Government Exam Monitoring
The proposed scope includes UPPSC, UPSSSC, SSC, IBPS, SBI Careers, ICAR, IARI, ASRB, IFFCO, NABARD, FCI, UPSC, NTA and RRBs. Each source requires separately verified URLs, access terms and a tested adapter before enablement. See [website monitoring](docs/WEBSITE_MONITORING.md).

## Newspaper Intelligence
Future briefings prioritize exam relevance, attribution and original summaries. Newspaper pages or cuttings require appropriate rights and publisher permission where applicable; attribution or educational intent alone is not a license. See [newspaper policy](docs/NEWSPAPER_INTELLIGENCE.md).

## Telegram Bot Ecosystem
Future bots may cover exam notices, newspapers, quizzes and administration. A single bot may serve several modules initially; no token, bot connection or publishing exists here. See [Telegram architecture](docs/TELEGRAM_ARCHITECTURE.md).

## AI Agent Architecture
Agent roles are logical boundaries, not a claim of autonomous operation. AI must not invent facts or approve itself. Source evidence, confidence thresholds and human review are planned. See [agent architecture](docs/AGENT_ARCHITECTURE.md).

## System Architecture Diagram

```mermaid
flowchart LR
  A[Verified official sources / authorized news] --> B[Scheduled collection - planned]
  B --> C[Normalize, deduplicate, classify - planned]
  C --> D[Evidence / verification + human review - planned]
  D --> E[Telegram delivery - planned]
  C --> F[(D1 metadata - planned)]
  D --> G[Temporary R2 / scoped Drive - planned]
  B --> H[Monitoring and alerting - planned]
  I[Phase 0 landing page] --- J[Project information only]
  K[Phase 0 Worker] --- L[GET /health only]
```

## Technology Stack
React, Vite and TypeScript for the static landing page; TypeScript and Wrangler for the Worker; Vitest for unit tests. Python, Pytest and Ruff are intended for appropriate future processing work, not active services. See [architecture](docs/ARCHITECTURE.md).

## Cloud Infrastructure
Cloudflare Workers, Cron, Queues, Workflows, D1 and R2 are proposed as needed. Workers are event-driven serverless, **not a VPS**; intensive document processing may need another compatible runtime. Plans and quotas must be checked before use. No production resources are provisioned or deployed in Phase 0.

## Google Drive Storage Strategy
A dedicated project location, least privilege, explicit retention and restricted credentials are proposed. `drive.file` is per app/file, not a guaranteed one-folder boundary. Service accounts cannot own files or use personal storage quotas; Workspace Shared Drives or carefully tested user OAuth may be required. Public links break when files are deleted. See [Drive strategy](docs/GOOGLE_DRIVE_STRATEGY.md).

## Security and Reliability
No credentials belong in this public repository. Separate staging and production, retries, deduplication, monitoring, manual review and recovery are planned, not guarantees. See [security policy](docs/SECURITY_POLICY.md) and [SECURITY.md](SECURITY.md).

## Development Roadmap
See the [complete 13-phase roadmap](docs/DEVELOPMENT_ROADMAP.md), from foundation through a potential education platform. Ordering is subject to feasibility and approval.

## Project Status
**Phase 1: infrastructure planning.** Phase 0 functionality is preserved; offline configuration validation and security plans are added. No infrastructure has been deployed by Phase 1. No live source monitoring, Telegram delivery, AI, Drive or deployment. Future features are explicitly marked planned.

## Repository Structure

```text
apps/dashboard/       React project information page
apps/cloudflare/      Health-only Worker placeholder
services/             Planned service boundaries
agents/               Planned logical agent roles
packages/shared/      Reserved shared contracts
config/               Non-sensitive example configuration
docs/                 Architecture, policies, roadmap and ADR
tests/                Unit tests and future test guidance
scripts/              Local validation
.github/              CI, security and issue/PR templates
```

## Installation and Development Setup
Prerequisites: Node.js 22.12 or later, npm, Python 3.10+ and Git. From the repository root:

```bash
npm ci
python -m pip install -r requirements-dev.txt
npm run dev --workspace @exam-hub/dashboard
```

Open the local Vite URL printed by the command. The page has no external runtime API or font dependency. Worker local development is documented in [apps/cloudflare](apps/cloudflare/README.md). The owner manually deployed the health-only Worker; no automated deployment is included. See [deployment runbook](docs/DEPLOYMENT_RUNBOOK.md).

## Environment Variables
No environment variables are required for the Phase 0 health Worker or Phase 1 offline tests. [.env.example](.env.example) lists **empty, future-only** names. Never commit populated environment files; use a secret manager and least-privilege credentials in future phases.

## Testing

```bash
npm run check
python scripts/validate.py
ruff check scripts
python scripts/validate_environments.py
python -m unittest discover -s tests/unit -p "test_*.py"
```

`npm run check` typechecks both apps, runs Vitest and builds the landing page. The Python validator checks examples, local Markdown file links and common credential patterns; it is not a comprehensive security audit. See [testing strategy](docs/TESTING_STRATEGY.md).

## Contribution Guidelines
Discuss substantial work first and follow [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Never submit credentials or personal data. See [SECURITY.md](SECURITY.md) for private reporting.

## License
[All rights reserved](LICENSE). The repository is public, but no open-source license has been selected by the owner.

## Disclaimer
This is an independent project and is not affiliated with any examination body, government agency, newspaper, Telegram, Google or Cloudflare. Future summaries do not replace official notices. Verify eligibility, deadlines, application links and exam details on the official source before acting. No exam coverage, timeliness or uninterrupted service is guaranteed.

Infrastructure planning, boundaries and limitations are documented in [infrastructure plan](docs/INFRASTRUCTURE_PLAN.md). The [global configuration and source-intelligence policy](docs/GLOBAL_PROJECT_CONFIGURATION_POLICY.md) and [disabled candidate source inventory](config/source_registry/README.md) apply to future work.
