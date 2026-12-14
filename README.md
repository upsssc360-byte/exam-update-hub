# EXAM UPDATE HUB

> **Safety hold:** unattended public publishing is not production-ready. See [production safety hold](docs/PRODUCTION_SAFETY_HOLD.md) for blocked paths and reactivation requirements. Merging this branch alone does not deploy the Worker.

### Automated All-India Government Exam Intelligence, D1 Outbox & Telegram Platform

**Right Information. Right Time. Every Student.**
**Powered by Agri Learning Point · Target Channel:** [@examupdatehub1](https://t.me/examupdatehub1)

![Stage](https://img.shields.io/badge/stage-staging%20ready-1c563d) ![Tests](https://img.shields.io/badge/tests-vitest%20%2B%20unittest-2563eb) ![License](https://img.shields.io/badge/license-all%20rights%20reserved-lightgrey)

---

## Platform Overview

Exam Update Hub unifies All-India government recruitment monitoring, AI/deterministic verification, transactional outbox reliability, Mode B student current-affairs digests, and authenticated operations management into one repository:

- **Cloudflare Worker Central Backend (`apps/cloudflare/`):** Transactional D1 outbox (`0001`–`0007` migrations), 14-agent dependency-aware Master Orchestrator, bounded cron `scheduled()` handler, Worker-compatible PDF extractor, Gemini/Groq/deterministic verifier, Admin API (`/api/admin/*`), and `@examupdatehub1` Telegram Bot API publisher (`sendMessage`, `sendPhoto`, `sendMediaGroup`).
- **All-India Official Watchers & Visual Cards (`scripts/collectors/`):** Automated collectors across **18+ official portals** (UPSC, IBPS, RRB, NTA, EPFO, ESIC, India Post, FCI, ASRB, UPPSC, UPSSSC, UPPRPB, BPSC, BPSSC, CSBC, BSSC, BTSC + SSC/SBI index & High Court/Supreme Court exam updates), direct `.gov.in` `.pdf` relays (`sendDocument`), Mode B **10-Card Morning Student News Digest (`6 Hindi + 4 English` PNG cards)**, and D1 ingestion sync via `POST /api/admin/ingest`.
- **Operations Console & Frontend (`apps/dashboard/`):** React + TypeScript + Vite portal featuring both the public overview and the authenticated 13-tab **Operations Console** (14 agents, source health, discovered/pending/published updates, live Telegram publish trigger, deliveries, jobs, scheduler, integrations, and audit logs).
- **CI/CD & Security (`github/workflows/`):** Build/Test CI, Doc/Schema/Registry validation, Gitleaks secret scanning, manual environment-gated staging deployment ([`deploy-staging.yml`](.github/workflows/deploy-staging.yml)), and scheduled collection ([`collect-and-publish.yml`](.github/workflows/collect-and-publish.yml)).

---

## Connected End-to-End Architecture

```mermaid
flowchart LR
  A[18+ Official Exam Portals & PIB/GNews/Serper] --> B[Collectors + Visual PNG Card Pack]
  B -->|POST /api/admin/ingest| C[(Cloudflare Worker + D1 0001-0007)]
  C --> D[14-Agent Orchestrator & Outbox]
  D --> E[Operations Console / Admin Approval]
  D -->|Status & Errors| F[Private Monitoring Group]
  E -->|POST /api/admin/updates/:id/publish| G[Telegram Channel @examupdatehub1]
```

---

## Repository Structure

```text
apps/cloudflare/          Worker API, D1 migrations (0001-0007), 14-agent orchestrator, Telegram & AI modules
apps/dashboard/           React + Vite landing page and authenticated 13-tab Operations Console
scripts/collectors/       Live portal watchers, court tracker, Mode B 10-card PNG generator & Telegram dispatcher
scripts/                  Config, schema, Markdown link & source-intelligence validators
config/                   Central environment examples & 38+ Source Intelligence YAML profiles
docs/                     Architecture specs, setup wizard, Telegram runbook & audit reports
tests/unit/               100+ TypeScript/Miniflare D1 tests & 37+ Python unit tests
.github/workflows/        CI, docs-check, Gitleaks, manual staging deploy & scheduled collection
```

---

## Key Capabilities & Policies

- **All-India Exam Coverage:** Central commissions/banking/railways (`UPSC`, `SSC`, `IBPS`, `RRB`, `NTA`, `EPFO`, `ESIC`, `India Post`, `FCI`, `ASRB`), Uttar Pradesh (`UPPSC`, `UPSSSC`, `UPPRPB`), Bihar (`BPSC`, `BPSSC`, `CSBC`, `BSSC`, `BTSC`), and state PSC registry profiles (`config/source_intelligence/`).
- **Channel Growth Formatting:** Concise Hindi-first notices (`🌀 ... ✔️` + verified official URL / PDF attachment) and morning viral 1-card-per-topic bursts (`🔰 ... ✔️`) carrying `https://t.me/examupdatehub1` footers.
- **Rights-Aware Newspaper Policy:** Commercial/copyrighted newspaper e-paper scraping (`Mode A`) remains hard-blocked by [`rights_gate.ts`](apps/cloudflare/src/newspaper/rights_gate.ts) without written publisher redistribution evidence; the automated morning pack uses **Mode B** authorized summaries & original cards from PIB, GNews, and Serper.
- **Strict Scope & Secret Separation:** GitHub Actions Secrets and Cloudflare Worker runtime bindings are managed separately and validated through [`environment.ts`](apps/cloudflare/src/config/environment.ts). Zero secrets are committed or printed in logs.

---

## Local Setup & Verification

Prerequisites: Node.js `>=22.12`, Python `>=3.10` (`Pillow`, `PyYAML`, `ruff`), and Git.

```bash
npm ci
python -m pip install -r requirements-dev.txt

# Apply D1 migrations 0001-0007 locally
npx wrangler d1 migrations apply phase2a-local-only --local --config tests/fixtures/wrangler.phase2a.local.jsonc

# Run full TypeScript typecheck, Vitest (Miniflare D1), and Vite production build
npm run check

# Run static validators, Ruff, and Python unit tests
python scripts/validate.py
python scripts/validate_environments.py
python scripts/validate_source_registry.py
ruff check scripts
python -m unittest discover -s tests/unit -p "test_*.py"
```

For staging provisioning, Worker secrets, and GitHub Actions deployment, follow [`docs/OWNER_SETUP_WIZARD.md`](docs/OWNER_SETUP_WIZARD.md) and [`docs/GITHUB_ACTIONS_STAGING_ARCHITECTURE.md`](docs/GITHUB_ACTIONS_STAGING_ARCHITECTURE.md).

---

## Disclaimer & License

[All rights reserved](LICENSE). Summaries and alerts do not replace official commission notices; candidates must verify dates, eligibility, and links on the respective official government portals before applying.
