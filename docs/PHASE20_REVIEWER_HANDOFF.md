# PHASE 20 — INDEPENDENT REVIEWER HANDOFF

**For:** a reviewer who is independent of the implementing agent/session(s) and of the Phase 6/8/integration implementers.
**Verdict contract:** PASS / PASS WITH CONDITIONS / FAIL / INCOMPLETE → new dated document in `docs/`. **The implementing agent does not approve and has not.**
**Exact review SHA:** start from **PR #26 head** (authoritative — `gh pr view 26 --json headRefOid`). The Phase 20 code delivery is `c233e02bb17eb79e7bf2a2e86639db3a27ff6b91` (CI 6/6, run IDs below); the handoff docs commit follows it on the same branch.

## 1. Threat model (entry points)

- **Inbound:** public GitHub repo/PR (supply chain), dashboard admin API (bearer), review API (Origin + `cf-access-jwt-assertion` + per-individual subject), Worker `scheduled()` cron, queue consumer.
- **Outbound:** collector HTTP (13 call sites) → **egress gateway** (deny-all policy default) → transport rules; Telegram send path (capability-gated, default off); Slack alert webhook (default off); Cloudflare/Drive (unconfigured).
- **Adversaries considered:** forged journal writes (DB triggers 0008/0016–0019), DNS rebinding/TOCTOU (pin + `getpeername`), poisoned/mixed DNS, redirect-to-private, duplicate/ambiguous Telegram sends, shared-credential approval, source-rights forgery, secret leakage (gitleaks + validators + error-text tests).
- **Trust boundaries:** register (rights) → hold (non-configurable) → authorization (per-source) → gateway (destination policy) → transport (per-socket) → journal (append-only) → durable send (claim/settle).

## 2. Architecture & key source files

| Area | Files |
|---|---|
| Transport egress | `scripts/collectors/egress.py` (policy, pin, **peer binding**, redirects, deny-plain-http) |
| Gateway | `scripts/egress_gateway/gateway.py`, `config/egress_policy.yaml` (ships **deny-all**) |
| Host firewall | `deploy/nftables/egress-gateway.nft` + `deploy/nftables/README.md` (9-row live checklist — **not yet witnessed**) |
| Source authorization | `config/source_authorization_register.yaml` (46 entries, **all unverified**), `scripts/collectors/authorization.py`, wiring in `official_sites.py` / `court_and_news.py` / `pdf_renderer.py` / `run_pipeline.py` |
| Collection hold | `scripts/collectors/network_hold.py` (non-configurable) |
| Journal integrity | `apps/cloudflare/migrations/0016–0019` (+0008/0018), `durable_journal.ts`, `reviewer_approval.ts` |
| Review API / principal isolation | `apps/cloudflare/src/security/review_api.ts`, `reviewer_identity.ts` (F-3 → 409 mapping) |
| Durable Telegram send | `apps/cloudflare/src/telegram/*`, `outbox/*`, `apps/cloudflare/migrations/0018` attempt/delivery immutability |
| Monitoring | `apps/cloudflare/src/monitoring/alert_adapter.ts`, `index.ts scheduled()` fail-closed notify |
| Docs/gates | `docs/ARCHITECTURE.md`, `docs/CONTROLLED_EGRESS_HOLD.md`, `docs/FINAL_SECURITY_RELEASE_GATE.md`, `docs/PHASE19_BLOCKER_REGISTER.md` |

## 3. Migrations

`apps/cloudflare/migrations/0001…0019` (no down-migrations by design for 0019). Focus: **0016** (audit immutability), **0017** (rights fences), **0018** (conflict inserts + attempt/delivery immutability), **0019** (INSERT-time pending-only guard). Local evidence: fresh apply ledger=19, integrity ok, 114 triggers, forged insert/delete/transition REJECTED (CI re-applies every run).

## 4. Adversarial test results (all local unless noted)

| Suite | Count | Command |
|---|---|---|
| Egress transport (DNS matrix, mixed answers, pin, rebinding window, redirects, downgrade, proxy-env, secret-free errors, **peer mismatch/unverifiable/match**) | 19+peer | `python -m unittest tests.unit.test_egress_guard` |
| Egress gateway (policy load failures, deny-all default, sibling/lookalike hosts, upstream-status proxying, audit hygiene, bounds, gateway-down, HTTP 401/400/403/502, token) | 24 | `python -m unittest tests.unit.test_egress_gateway` |
| Source authorization (missing/malformed/version/policy, unregistered, unverified, revoked, expired, no evidence, domain/method, no-context, subdomain/sibling, hold-first layering, provider completeness) | 23 | `python -m unittest tests.unit.test_source_authorization` |
| Full Python | **160/160** | `python -m unittest discover -s tests/unit -p 'test_*.py'` |
| Full Node + tsc + build | **251/251** | `npm ci && npm run check` |
| Fresh D1 + tamper | PASS | wrangler apply + forged insert/raw delete/transition rejection |
| CI at `c233e02` | **6/6 success** | runs 49990774856/49990781472/49990775201/49990781460/49990774846/49990781626 |

## 5. Known limitations (do not rediscover — verify)

Network-level perimeter **not live-witnessed** (nftables/gateway authored only) · Workers have no per-destination egress primitive · rights authenticity **unverified** (register approves nothing) · hosted D1/backup/rollback **not tested** · Telegram staging **not configured**, zero sends · dead-man/alerts **not configured** hosted · Drive/Cloudflare isolation unconfigured · F-4/F-5 need hosted inventory · F-6 LOW open (concurrency window) · local tests ≠ live network security tests.

## 6. Open findings (register)

F-1 CRITICAL (process — this review closes it if PASS) · PHASE8-REVIEW HIGH + F-2 awaiting your independent 0019 verification · F-3 RESOLVED_LOCALLY (verify) · F-4 INFO · F-5 INFO · F-6 LOW · blocker register B-01…B-14 (`docs/PHASE19_BLOCKER_REGISTER.md`).

## 7. Reproduction commands

```bash
git clone https://github.com/upsssc360-byte/exam-update-hub.git && cd exam-update-hub
git fetch origin && git checkout <PR-26-head-from-`gh pr view 26`>
npm ci && npm run check                      # expect 251/251 + tsc + build
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m unittest discover -s tests/unit -p 'test_*.py'   # expect 160 OK
.venv/bin/ruff check scripts && .venv/bin/python scripts/validate.py
npx wrangler d1 migrations apply phase2a-local-only --local \
  --config tests/fixtures/wrangler.phase2a.local.jsonc --persist-to /tmp/review-d1
gitleaks dir --no-banner --redact .          # expect no leaks
# live egress checklist: deploy/nftables/README.md (needs a root Linux host)
```

## 7b. Delivery bundle (offline review)

`/home/user/exam-update-hub-phase19-delivery.bundle` · SHA-256 `5559d38a07eef873bd6401cd92fc124872d6ce5b5afbd4b5d6700df9b295461c` · `git bundle verify` → complete history · head `92a4f10` (Phase 19 final; Phase 20 fixes are the subsequent commits on the branch).

**Status labels for your verdict:** Python egress guard VERIFIED LOCALLY ONLY · network-level egress BLOCKED (unwitnessed) · rights authenticity BLOCKED · hosted D1/backup NOT TESTED · Telegram staging NOT CONFIGURED · independent review PENDING (you) · production BLOCKED.
