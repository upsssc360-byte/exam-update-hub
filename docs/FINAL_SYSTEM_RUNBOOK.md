# FINAL SYSTEM RUNBOOK — Exam Update Hub

**Branch:** `feat/final-system-integration` · **Tip:** Phase 10 commit (see `git log`) · **Production: DISABLED.**
Supersedes/consolidates `DEPLOYMENT_AND_RECOVERY_RUNBOOK.md` (Phase 9) for day-to-day operation.

## A. Start the local stack (dashboard + Worker + D1)

```bash
# 0) toolchain (once per sandbox): Node >= 22.12 on PATH
export PATH=/home/user/phase8-tools/node_modules/node-linux-x64/bin:$PATH   # node v22.24.0
cd <repo> && npm ci                                                        # once

# 1) database (once, or after deleting the d1/ dir): migrations 0001..0019
<repo>/node_modules/.bin/wrangler d1 migrations apply DB --local \
  --config /home/user/phase9-runtime/wrangler.local.json \
  --persist-to /home/user/phase9-runtime/d1
# demo fixtures (clearly SYNTHETIC, .example domains) — empty DB only:
python3 /home/user/phase9-runtime/phase9_seed.py \
  /home/user/phase9-runtime/d1/v3/d1/miniflare-D1DatabaseObject/6f73f31f1429354474ebd4d49b5fdfd08df099f7bf6307422855c7709ba8d0ae.sqlite

# 2) secrets file (gitignored): /home/user/phase9-runtime/.dev.vars
#    ADMIN_API_TOKEN=<random> ; REVIEW_APPROVAL_ENABLED=true
#    (+ TELEGRAM_* only when a verified private staging bot/chat exists — see PHASE10_TELEGRAM_STAGING_REPORT.md)

# 3) Worker  (port 8787)
cd /home/user/phase9-runtime && <repo>/node_modules/.bin/wrangler dev \
  --config wrangler.local.json --persist-to /home/user/phase9-runtime/d1 --port 8787

# 4) Dashboard (port 5173) — prints the URL
cd <repo>/apps/dashboard && <repo>/node_modules/.bin/vite --host 0.0.0.0 --port 5173
# → "Local: http://localhost:5173/"  (Arena preview panel: "Dashboard (Vite dev)")
# Open /admin, paste the Admin Bearer token, Connect → expect "Live Authenticated Backend"
```

## B. Verify (healthy expectations)

| Probe | Expected |
|---|---|
| `GET :5173/health` | `{"project":"EXAM UPDATE HUB","version":"0.1.0","phase":"foundation"}` |
| `GET :5173/api/admin/system-status` (Bearer) | migration `0019…`, journal `PROTECTED 9/9`, readiness `BLOCKED`, collection `BLOCKED`, gates table |
| no token | `401` |
| `POST …/scheduler/tick` | `503 SOURCE_POLL_SAFETY_HOLD`, `executed:false` |
| `POST …/publications/<id>/send` | `503 PUBLICATION_SENDER_NOT_ENABLED` |
| approval with Origin | `401 REVIEW_IDENTITY_REQUIRED` |
| Playwright walkthrough | screenshots in `/home/user/phase9-runtime/shots/`, zero page errors |
| Suites | `npm run check` → 249/249 + tsc + build; `python -m unittest discover -s tests/unit -p 'test_*.py'` → 94/94; `ruff check scripts`; `scripts/validate*.py` |

**Session limitation:** the Worker/Vite processes live only as long as the sandbox session; if they stop, re-run steps 3–4 (state persists in `phase9-runtime/d1` and `.dev.vars`).

## C. Safe local failure drills (all fail closed; no live messages)

Invalid auth → 401 · origin mismatch → 403 · oversize/body attacks → 400 · ingest from disabled source → ignored · duplicate ingest → `deduplicatedCount+1` · `autoApprove` → 400 · scheduler tick → 503 hold · sender → 503 · approval → 401 identity · forged journal INSERT → DB abort (0019) · attempt/delivery UPDATE → DB abort (0018) · journal states `unknown/rejected` visible with health flags. Evidence: `/home/user/phase10-evidence/`.

## D. GitHub delivery (once owner authenticates — no force-push, no merge)

```bash
gh auth login --hostname github.com --git-protocol https --web     # or GH_TOKEN as a secret
cd <repo> && npm run check
git push -u origin feat/final-system-integration
git ls-remote origin refs/heads/feat/final-system-integration      # must equal local rev-parse
gh pr create --base main --head feat/final-system-integration --title "…" --body "…test evidence + release blockers…"
gh run watch   # fix only CI failures caused by this branch
```
Details/handoff: `PHASE10_GITHUB_DELIVERY_REPORT.md`. **Merge to `main` prohibited while independent review gate is BLOCKED.**

## E. Independent review intake

Deliver `PHASE10_INDEPENDENT_REVIEW_PACKAGE.md` (+ repo/bundles) to a reviewer who did not implement Phase 6/8/integration. Record the dated verdict in a NEW document; never edit prior reports; never accept self-approval. Gate flips only with a real, attributable approval.

## F. Telegram staging (only when owner supplies verified private credentials)

Follow `PHASE10_TELEGRAM_STAGING_REPORT.md`: verify `getMe` + private `getChat` (never a public channel), send one labelled `STAGING PREVIEW — NOT OFFICIAL` message via the durable-journal path, record message id/timestamp/link (no token exposure), exercise duplicate + ambiguity checks, keep `PUBLICATION_SENDER_ENABLED` unset. Until a real test succeeds: status `NOT_CONFIGURED`.

## G. Activation ladder (each step requires explicit owner approval + evidence)

1. Independent review APPROVED → merge PR → green CI on `main`.
2. Hosted staging: D1 migrations 0001→0019 + ledger verify; backup/restore rehearsal documented; dead-man alert configured and acknowledged end-to-end.
3. Controlled egress: network-level destination enforcement + connected-peer validation independently verified (app URL checks insufficient) → enable source collection in staging.
4. Source rights: authentic per-source evidence verified → lift rights hold.
5. Telegram private E2E verified → (owner decision) limited public publishing with journal+monitoring armed.
6. Production: only after every row in `FINAL_SECURITY_RELEASE_GATE.md` is PASS with evidence.

**Hard stops (never without owner + gates):** enable collection early, enable public sending early, run production migrations, deploy to production, merge unreviewed, bypass reviewer identity, weaken triggers/fences, force-push, delete evidence.
