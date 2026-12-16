# DEPLOYMENT AND RECOVERY RUNBOOK — Exam Update Hub

**Status: PREPARED ONLY. No deployment, no remote migration, no provisioning was performed (all unauthorized/blocked).**
Branch: `feat/final-system-integration` @ `d96b133dcb0c3f4c09b4ff4ad50def0bd467f1cb` (parent `c2e00c7a…`).

## A. Local development stack (verified working this phase)

Prerequisites: Node ≥ 22.12 (repo `engines`), npm workspaces install once:
```bash
cd <repo> && npm ci
```

1. **Database (local D1):**
```bash
<repo>/node_modules/.bin/wrangler d1 migrations apply DB \
  --local --config /home/user/phase9-runtime/wrangler.local.json \
  --persist-to /home/user/phase9-runtime/d1
# applies 0001 → 0019 (19 migrations) into
# d1/v3/d1/miniflare-D1DatabaseObject/6f73f31f…sqlite (app DB; NOT metadata.sqlite)
```
2. **Admin token:** create/keep `/home/user/phase9-runtime/.dev.vars` (gitignored) with:
```
ADMIN_API_TOKEN=<random 32+ chars>
REVIEW_APPROVAL_ENABLED=true
```
3. **Worker:** `wrangler dev --config wrangler.local.json --persist-to …/d1 --port 8787` (cwd = `/home/user/phase9-runtime` so `.dev.vars` loads).
4. **Dashboard:** `cd <repo>/apps/dashboard && <repo>/node_modules/.bin/vite --host 0.0.0.0 --port 5173`
   — prints `Local: http://localhost:5173/`; Arena preview serves the same port. Vite proxies `/api` + `/health` to `127.0.0.1:8787`.
5. **Demo fixtures (clearly synthetic):** `python3 /home/user/phase9-runtime/phase9_seed.py <app-sqlite-path>` (idempotent only on an empty DB — reset by deleting the `d1/` dir and re-applying migrations).
6. **Verification:** open `/admin`, paste the Admin Bearer token, Connect — expect `Live Authenticated Backend`, Release Readiness BLOCKED, migration 0019, journal PROTECTED.

## B. GitHub integration (blocked — procedure ready)

```bash
gh auth login --hostname github.com --git-protocol https --web   # device flow
git push -u origin feat/final-system-integration                 # NEVER force-push
gh pr create --base main --head feat/final-system-integration \
  --title "Final system integration: live dashboard status + release gates" \
  --body "…test evidence + release blockers…"
```
Pre-push checklist (already satisfied locally): `npm run check` exit 0 (249/249), Python 94/94, `ruff check scripts` PASS, three validators PASS, `gitleaks dir` + `gitleaks git` clean, `git fsck` clean, commit `d96b133` parent `c2e00c7a`. Verify after push: `git ls-remote origin feat/final-system-integration` equals `d96b133…`. Then watch Actions (`ci.yml`: npm ci → audit → `npm run check` → local D1 apply) and fix only CI failures caused by this branch. **Merge to main is prohibited while gate 14 (independent review) is BLOCKED.**

## C. Hosted deployment (NOT PERFORMED — requires authorization)

Order once every release gate passes with evidence and the owner approves in writing:
1. Create/verify isolated Cloudflare account resources (no shared credentials); D1 database; queue; secrets via `wrangler secret put` (ADMIN_API_TOKEN, Telegram staging bot token, review-access policy values).
2. `wrangler d1 migrations apply <DB> --remote` (0001→0019) from a reviewed checkout; verify `d1_migrations` remote rows.
3. Deploy Worker (`deploy-staging.yml` exists; requires `CLOUDFLARE_ACCOUNT_ID` + API token as CI secrets) — staging only first.
4. Configure monitoring webhook + dead-man; verify safety probe perimeter.
5. Telegram staging E2E per `docs/TELEGRAM_STAGING_PREVIEW_REPORT.md`.
6. Only after owner approval: flip `SOURCE_POLL_*`/`PUBLICATION_SENDER_*` verified flags — one gate at a time, each recorded.

## D. Backup and recovery (rehearsal NOT YET PERFORMED — procedure)

- **Code:** every phase checkpoint is a git bundle in `/home/user/` (Phase 8: `exam-update-hub-journal-insert-guard-phase8.bundle`, SHA-256 `d6a661feb2cadf7191c889bb5712fd918e4b0d1484e818fa6fe9e90d4f8ca8aa`, fresh-clone verified). Recovery = `git clone <bundle>` → checkout checkpoint → verify `git log -1` + `fsck`.
- **Database:** scheduled D1 time-travel/PITR (enable on hosted DB); local demo DB reproducible from migrations + `phase9_seed.py`.
- **Evidence:** reports carry independent SHA-256 sums recorded in the phase documents; keep `/home/user/phase9-runtime/shots` and `telegram-preview` with the release record.
- **This phase's incident:** sandbox snapshots twice dropped `.git`/`apps`; recovery used the bundle + re-applied diffs + full re-verification (see completion report §10). Drill: after any loss, re-clone → re-run `npm run check` → confirm commit hashes unchanged before continuing.

## E. Rollback

- Worker: `wrangler rollback` / redeploy previous version tag; migrations are forward-only by design (0019 has no down migration — restore from D1 backup instead).
- Flags: unset `SOURCE_POLL_*` / `PUBLICATION_SENDER_*` env → collection/sending fail closed immediately (hard holds are code-level, not flag-level, for egress verification).
- Journal: never delete rows (delete triggers abort); corrections go through successor/resolution/rereview workflows only.
