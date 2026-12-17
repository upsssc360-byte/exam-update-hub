# PHASE 19 — OWNER-RUN CLOUDFLARE / HOSTED D1 STAGING PROCEDURE

**Purpose:** close blockers **B-04** (hosted D1 + backup/restore) and **B-11** (hosted rollback rehearsal) from `docs/PHASE19_BLOCKER_REGISTER.md`.
**Why owner-run:** this environment has **no Cloudflare authentication** (`npx wrangler whoami` → “You are not authenticated”, no `CLOUDFLARE_*` variables). Credentials must never be pasted into chat, files, screenshots or git URLs — supply them only as process secrets or `wrangler` interactive login on your machine.
**Safety:** staging only. No production deployment, no destructive migration, no production database touched at any step.

## 0. Prerequisites

- Node ≥ 22.12, `npm ci` completed in the repo clone (branch `feat/final-system-integration`, exact SHA you intend to stage).
- A Cloudflare account with Workers + D1 enabled (free/zero-budget tier is sufficient).
- A **scoped** API token (Edit Cloudflare Workers, Edit D1) created by you at dash.cloudflare.com → My Profile → API Tokens. Keep it as a secret.

## 1. Authenticate (interactive — token never printed)

```bash
npx wrangler login                      # browser flow, recommended
# or, non-interactive: export CLOUDFLARE_API_TOKEN='…'  (process env only; unset after)
npx wrangler whoami                     # must show your account; record the account ID shown
```

## 2. Create/verify the STAGING project and database identity

```bash
npx wrangler d1 create exam-update-hub-staging
npx wrangler d1 list | grep exam-update-hub-staging      # record database_id
```

Record in your evidence file: account ID, database name, database_id, date.

## 3. Apply migrations 0001→0019 to STAGING (non-destructive, first-time only)

```bash
npx wrangler d1 migrations apply exam-update-hub-staging --remote
npx wrangler d1 execute exam-update-hub-staging --remote --command \
  "SELECT name FROM d1_migrations ORDER BY applied_at"     # expect 19 rows, last = 0019_…
npx wrangler d1 execute exam-update-hub-staging --remote --command \
  "PRAGMA integrity_check; PRAGMA foreign_key_check;"       # expect ok / empty
npx wrangler d1 execute exam-update-hub-staging --remote --command \
  "SELECT count(*) FROM sqlite_master WHERE type='trigger'" # expect 114
```

If the migration command reports an interrupted run, re-run step 3 — the ledger is transactional per file; verify the count reaches 19 and integrity stays `ok` (**interrupted-migration recovery evidence**).

## 4. Backup creation

```bash
npx wrangler d1 export exam-update-hub-staging --remote \
  --output staging-backup-$(date +%Y%m%d).sql
shasum -a 256 staging-backup-*.sql      # record the hash with your evidence
```

## 5. Restore into an ISOLATED staging database (never overwrite the source)

```bash
npx wrangler d1 create exam-update-hub-staging-restore-test
npx wrangler d1 execute exam-update-hub-staging-restore-test --remote \
  --file staging-backup-$(date +%Y%m%d).sql
npx wrangler d1 execute exam-update-hub-staging-restore-test --remote --command \
  "PRAGMA integrity_check; SELECT count(*) FROM d1_migrations;"   # ok / 19
```

Row-count comparison source vs restored (pick 3–4 key tables):

```bash
for t in publication_journal publication_reviews audit_log source_rights_evidence; do
  echo "== $t"
  npx wrangler d1 execute exam-update-hub-staging --remote --command "SELECT count(*) FROM $t"
  npx wrangler d1 execute exam-update-hub-staging-restore-test --remote --command "SELECT count(*) FROM $t"
done
```

## 6. Rollback rehearsal (B-11)

1. Take the backup from step 4.
2. On the **restore-test** database, apply a harmless reversible change (e.g. insert a clearly-labelled `SYNTHETIC TEST` audit row).
3. Drop `exam-update-hub-staging-restore-test`, re-create it, re-import the backup (step 5), verify the synthetic row is gone and counts match.
4. Record: time taken, commands, before/after counts — this is your rollback evidence for the runbook.

## 7. Deploy the Worker to STAGING only

```bash
# staging vars (booleans stay false — nothing gets enabled by this procedure):
npx wrangler secret put ADMIN_API_TOKEN            # prompted; value never displayed
npx wrangler deploy --env staging                  # if wrangler.toml env defined; else:
# npx wrangler deploy --name exam-update-hub-staging-worker
curl -s https://<staging-worker>/healthz           # expect {"project":"EXAM UPDATE HUB",…}
```

## 8. Dashboard → Worker authentication check

- Point the dashboard dev proxy at the staging worker URL; open `/admin`; paste a bearer token that does **not** match `ADMIN_API_TOKEN` → expect `401`; correct token → `200`. Record both status codes (never the values).

## 9. Secrets presence check (values never printed)

```bash
npx wrangler secret list                          # names only — expect ADMIN_API_TOKEN present,
                                                  # TELEGRAM_* ABSENT (staging not authorized yet),
                                                  # SAFETY_ALERT_* ABSENT until B-07 is actioned
```

## 10. Resource limits / zero-budget assumptions to record

- Workers free tier: 100k requests/day, 10ms CPU — scheduler stays cron-only.
- D1 free tier: 5M rows read/day, 100k writes/day, 5 GB storage.
- No queues/SMS/R2/Durability Object paid plans; alerting = Slack webhook only (free).
- Cost alert: enable the account’s budget alert email at $0 threshold.

## Evidence to return (all values, no secrets)

account ID · database IDs · `d1_migrations` count 19 · integrity `ok` · trigger count · backup SHA-256 · restore row-count comparison · interrupted-migration retry result · rollback rehearsal result · staging `/healthz` status · `wrangler secret list` names · dashboard 401/200 codes.
