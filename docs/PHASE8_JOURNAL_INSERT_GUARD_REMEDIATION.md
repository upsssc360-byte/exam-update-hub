# Phase 8 — Direct-Insert Journal State-Forgery Remediation (Finding F-2)

**Final decision: F-2 REMEDIATED LOCALLY — INDEPENDENT REVIEW REQUIRED**

This document is implementation evidence produced by the implementation agent. It is **not independent security approval**. A genuinely separate reviewer who did not implement Phase 6 or Phase 8 must independently inspect the preserved Phase 6/7/8 artifacts and reproduce the critical security tests before any journal-integrity approval is considered.

## 1. Starting repository identity and exact commit

| Item | Value |
|---|---|
| Input bundle | `/home/user/exam-update-hub-journal-phase6.bundle`, SHA-256 `43bbdfc280ae64849072d352f082a42127b5ffee683f7723d8207b3ea2058559` (reproduced) |
| `git bundle verify` | OK — complete history, 6 refs, HEAD → Phase 6 commit |
| Starting commit (Phase 6) | `c5a01dc57023c44b81efe01ec26a62efdbf0544b` (full 40 hex characters, verified) |
| Starting parent (Phase 4) | `0bf219d8438b4af2658735d7387eac13f0ab3137` (full 40 hex characters, verified) |
| Phase 7 report | copied unchanged into `docs/PHASE7_INDEPENDENT_JOURNAL_REVIEW.md`; SHA-256 `51242865dbfc157c032ed4f5d377f67e5fd937725fd60c7fae772e25b30d0227` — identical to the source at `/home/user/phase7-review-repo/docs/PHASE7_INDEPENDENT_JOURNAL_REVIEW.md` |
| Initial working-tree status | clean except the newly added Phase 7 report copy; no unrelated user changes existed or were overwritten |
| Migrations inspected before editing | `0008_publication_journal.sql` (table/CHECK/immutable/no-delete/audit triggers), `0015_publication_successors.sql` (`publication_id_not_successor`, successor guards), `0017_source_authority_fences.sql` (`source_original_claim_fence` = `BEFORE UPDATE OF state` only; source/binding no-replace guards), `0018_publication_integrity.sql` (17 conflict/immutability triggers) |
| Next migration identifier | confirmed: highest existing is `0018_…`; no `0019_*` existed, so `0019` is correct |

All Phase 6 and Phase 7 artifacts were preserved unchanged (Phase 6 bundle untouched; Phase 7 report byte-identical, hash recorded above).

## 2. New branch and final commit

- New isolated branch: **`fix/journal-insert-guard-phase8`**, created from the verified Phase 6 checkpoint `c5a01dc57023c44b81efe01ec26a62efdbf0544b` in a fresh clone at `/home/user/phase8-journal-insert-guard`.
- Final code commit: **`c2e00c7a303b47fe72519450f53dd557ce58fa1e`**, parent `c5a01dc57023c44b81efe01ec26a62efdbf0544b`.
- Commit contents (7 files, +883/−3): migration `0019`, new Python test suite, three local-D1 fixture lists plus one new test in `tests/unit/durable-publication.test.ts`, unchanged Phase 7 report copy, and `docs/phase8-evidence/` (reproduction script + before/after JSONL logs).
- Local commit identity `Arena Agent <agent@arena.invalid>`; not a human attestation. No merge, push, or remote operation occurred.

## 3. Migration file and complete trigger behavior

File: `apps/cloudflare/migrations/0019_publication_journal_insert_state_guard.sql` — one statement only:

```sql
CREATE TRIGGER phase8_publication_journal_insert_pending_only BEFORE INSERT ON publication_journal
WHEN NEW.state<>'pending'
  OR NEW.claim_token IS NOT NULL
  OR NEW.claimed_at IS NOT NULL
  OR NEW.claim_day IS NOT NULL
  OR NEW.external_message_id IS NOT NULL
  OR NEW.outcome_code IS NOT NULL
BEGIN
  SELECT RAISE(ABORT,'publication journal insert must start pending without claim or outcome fields');
END;
```

Behavior and design notes:

- **Invariant enforced:** a new `publication_journal` row must start `pending` with NULL `claim_token`, `claimed_at`, `claim_day`, `external_message_id`, `outcome_code`. Forged `sending`/`sent`/`rejected`/`unknown` initial states and pre-populated claim/delivery/outcome fields are rejected before the row exists.
- **Fail closed:** `RAISE(ABORT)` — the statement fails; no fallback path exists; callers that catch the error must not treat it as success (audited in Section 6).
- **Configuration independent:** a `BEFORE INSERT` trigger fires before SQLite conflict handling and before the row is written, regardless of `recursive_triggers` (which only affects REPLACE's internal delete triggers) and regardless of `foreign_keys`.
- **Forward-only, additive:** the file contains no data manipulation, no `DROP`, no `ALTER`, no down-migration. It rewrites nothing and weakens nothing; migrations 0016/0017/0018 triggers are untouched (verified by before/after trigger-set comparison in the upgrade test).
- **Coexistence:** runs alongside 0015's `publication_id_not_successor`, 0018's conflict guard and 0008's audit/immutable/no-delete triggers; all abort on their own conditions, so ordering cannot produce a permissive outcome. Claim-token fencing (`publication_journal_immutable`) and the source-authority fence (`source_original_claim_fence`, UPDATE path) are unchanged.

## 4. Before-fix F-2 reproduction (migrations 0001–0018, no 0019)

Method: disposable in-memory SQLite databases; synthetic approved update `u` + approved review `r` **without** a pre-existing journal intent row (the F-2 window); 12 forged INSERT cases × 4 configurations = 48 attempts; exact SQL, parameters, full-table before/after snapshots with SHA-256, per-case `PRAGMA foreign_key_check` recorded. Evidence: `docs/phase8-evidence/f2-before-fix.jsonl` and `docs/phase8-evidence/reproduce_f2.py` (committed); raw run also at `/home/user/phase8-evidence/f2-before-fix.jsonl`.

Results (identical in all four configurations — FK OFF/ON × recursive OFF/ON):

| Case | Pre-fix result |
|---|---|
| `state='sent'` + claim token/claimed_at/claim_day + external_message_id + outcome_code (full forge) | **ACCEPTED** — row stored exactly as forged; `publication_journal` and `audit_logs` changed (a `publication_enqueued` audit row appended); `foreign_key_check=[]` |
| `state='sending'` + claim fields (bypasses the 0017 `source_original_claim_fence`, which is UPDATE-only) | **ACCEPTED** |
| `state='rejected'` + claim fields + outcome | **ACCEPTED** |
| `state='unknown'` + claim fields + outcome | **ACCEPTED** |
| `state='pending'` + `outcome_code` only | **ACCEPTED** (no CHECK covers `outcome_code`) |
| pending + `claim_token` / `claimed_at` / `claim_day` (alone or combined) | REJECTED by the pre-existing 0008 CHECK |
| pending + `external_message_id` (alone or combined) | REJECTED by the pre-existing 0008 CHECK |

Confirmed: **20 of 48 attempts (5 distinct cases × 4 configurations) were accepted pre-fix** — the F-2 vulnerability is reproducible exactly as classified (High severity within the direct-SQL writer threat model). Acceptances changed only `publication_journal` + `audit_logs`; `foreign_key_check` was empty in every case.

## 5. After-fix adversarial results (0019 applied)

Re-ran the identical script against migrations 0001–0019: `docs/phase8-evidence/f2-after-fix.jsonl`.

- **48/48 attempts REJECTED**, every one with the exact guard message `publication journal insert must start pending without claim or outcome fields` — including the five previously accepted cases (zero survivors: `still accepted post-fix: []`).
- Every rejection left **all table contents byte-identical** (empty `changed_tables`) and `foreign_key_check=[]`, in all four configurations.
- The guard fires before CHECK evaluation (the pending-plus-claim-field cases now report the guard message rather than the CHECK message), so the new trigger — not legacy constraints — is what rejects them.

Dedicated suite `tests/unit/test_phase8_journal_insert_guard.py` (6 tests) additionally asserts, for every case and configuration: rejection, exact guard message, full snapshot equality, and empty `foreign_key_check`.

## 6. Legitimate INSERT callers audited (repository-wide)

Repository-wide case-insensitive search for every `INSERT` into `publication_journal` (tracked code, tests, migrations, docs):

| Caller | Pending only? | Claim/ext/outcome NULL at insert? | Later authorized UPDATE? | Insert-failure handling | Verdict |
|---|---|---|---|---|---|
| `apps/cloudflare/src/telegram/durable_journal.ts` `enqueueReviewedPublication` (line ~60) | yes — literal `'pending'` | yes — column list omits all five fields (SQL default NULL) | yes — claim at line ~101 (`state='pending'` + fences), completion at ~132 (`state='sending'` + `claim_token`) | `.run()` rejection propagates; no checked-in production caller found (exercised by tests); no path converts error to success | **compatible, no exception needed** |
| `apps/cloudflare/src/security/reviewer_approval.ts` intent (line ~51) | yes — literal `'pending'` | yes — column list omits all five fields | yes — same claim/completion UPDATEs | runs inside `db.batch`; rejection propagates to `handleReviewApproval`'s `catch` → `REVIEW_STORAGE_FAILED` 503 (never success) | **compatible, no exception needed** |
| `tests/unit/durable-publication.test.ts` line 718 fixture | yes | yes | n/a (tests drive transitions) | n/a | compatible |
| `tests/unit/test_source_authority.py` line 36 fixture; `tests/unit/test_phase6_journal_integrity.py` lines 54/132/141 (fixtures and attack statements) | yes for fixtures; attack statements are intentionally rejected | yes for fixtures | n/a | n/a | compatible (attacks still rejected) |
| `tests/unit/test_phase8_journal_insert_guard.py` | yes for legitimate fixtures; forged statements intentionally rejected | yes | tested explicitly | n/a | new coverage |
| Docs (`docs/PHASE7_INDEPENDENT_JOURNAL_REVIEW.md` F-2 example) | illustrative SQL only, not executed | — | — | — | not a caller |

**No legitimate checked-in caller requires an exception to the new invariant**, so no guard was weakened. Both real application intent-creation paths insert only `pending` rows with NULL claim/delivery/outcome fields and rely on later fenced `UPDATE`s — exactly what 0019 preserves. (Also verified: no caller inserts a non-pending journal row anywhere in tracked code.)

## 7. Authorized transition and claim-fencing regression results

From `test_phase8_journal_insert_guard.py`, each exercised under all four FK/recursive configurations:

- **Transitions preserved:** pending→sending via the claim UPDATE (authority fence satisfied by fixture binding) → `('sending','token','2098-12-01')`; sending→sent via completion `WHERE state='sending' AND claim_token='token'` → rowcount 1; sending→unknown via the stale/ambiguous path → rowcount 1; sending→rejected via terminal completion → rowcount 1. No new transitions were invented — only the four schema-defined transitions were used.
- **Claim fencing preserved:** wrong-token completion → rowcount 0, snapshot unchanged; direct pending→terminal UPDATE → rejected by `publication_journal_immutable`; second claim on non-pending row → rowcount 0; `claim_token` mutation after claim → rejected, snapshot unchanged; after stale→unknown, the original token's completion → rowcount 0, state remains `unknown`.
- **Existing suites:** Phase 6's REPLACE/UPSERT/cancellation/successor/review/audit/concurrency tests (11) and the source-authority fence tests all still pass (see Section 10), confirming 0019 did not disturb 0016/0017/0018 controls.

## 8. Four-configuration test matrix

Every adversarial case in Section 5 and every transition/fencing check in Section 7 ran under all four combinations:

| foreign_keys | recursive_triggers | Forged INSERTs rejected (of 48) | Transitions/fencing |
|---|---|---|---|
| OFF | OFF | 48/48 | pass |
| OFF | ON | 48/48 | pass |
| ON | OFF | 48/48 | pass |
| ON | ON | 48/48 | pass |

## 9. Fresh migration and 0018→0019 upgrade results

**Fresh (two independent paths):**

1. Stdlib SQLite, migrations 0001→0019 in order: all apply; `integrity_check=ok`; `foreign_key_check=[]`; expected security triggers present (`phase8_publication_journal_insert_pending_only`, all checked `phase6_*`, `publication_journal_immutable`, `publication_journal_no_delete`, `source_original_claim_fence`, `source_successor_creation_fence`, `publication_source_binding_no_replace`, `source_rights_no_replace`, `audit_no_replace`, `successor_creation_guard`).
2. Project's local D1 path — `npx wrangler d1 migrations apply DB --local` with a Phase 8 local config (fresh persist directory): exit 0, **19/19 migrations ✅ including 0019**; direct inspection of the resulting D1 SQLite file: `integrity_check=ok`, `foreign_key_check=[]`, 19 migration records, 114 triggers, all expected guards present, and a forged direct INSERT rejected with the 0019 guard message.

**Upgrade (0018→0019):** applied 0001–0018, then created synthetic legitimate records through authorized paths only — pending intent `j`, claimed `sending` intent `j2`, stale-marked `unknown` intent `j3` (plus review/authority fixtures) — snapshotted every table, applied 0019, and compared:

- **All table contents byte-identical** (`before == after`); no journal history rewritten; no legacy row fabricated.
- Trigger-set delta = exactly `{phase8_publication_journal_insert_pending_only}`; **no existing trigger dropped** (prior set ⊆ post set).
- `integrity_check=ok`, `foreign_key_check=[]`.
- Post-upgrade forged `sent` INSERT → rejected with the guard message; snapshot unchanged; `j/pending, j2/sending, j3/unknown` intact.

No production data and no remote D1 were used. **Hosted Cloudflare D1 compatibility remains unverified** unless a separately authorized isolated hosted test is later performed; local miniflare D1 and wrangler-local exercises are not hosted-service evidence.

## 10. Complete regression test counts

Environment: Node **v22.24.0** (installed locally; project engines require ≥22.12), Python **3.13.18** (fresh `phase8-venv` with `requirements-dev.txt`, Ruff 0.17.7), SQLite **3.46.1** (Python stdlib), wrangler local D1 via project dependency, gitleaks 8.30.1 (copied from `security-tools`, made executable).

| Check | Command | Exit | Result |
|---|---|---|---|
| Phase 8 suite | `python -m unittest discover -s tests/unit -p 'test_phase8_*.py'` | 0 | **6/6 OK** (includes 48 forged-INSERT subtests, 4-config transition/fencing matrices, fresh and upgrade tests) |
| Full Python suite | `python -m unittest discover -s tests/unit -p 'test_*.py'` | 0 | **94/94 OK** (88 prior + 6 new); log `/home/user/phase8-evidence/python-full.log` |
| Full Node suite + typecheck + build | `npm run check` (Node 22.24.0) | 0 | **246/246 tests, 28 files** (245 prior + 1 new D1 forgery test), `tsc` clean, Vite build ✓; log `/home/user/phase8-evidence/node-full.log` |
| Local D1 publication tests (miniflare, migration 0019 in all three fixture lists) | included in `npm run check` | 0 | included in 246; new test asserts forged INSERT rejected via D1 and the legitimate pending fixture intact (`n=1`, state `pending`) |
| Python lint | `ruff check .` | 0 | All checks passed |
| Project validators | `scripts/validate.py` | 0 | PASS: 260 files (YAML/JSON/links/registry/basic credential patterns) |
| Environment validator | `scripts/validate_environments.py` | 0 | PASS: 3 disabled environment examples; no resources provisioned |
| Source registry validator | `scripts/validate_source_registry.py` | 0 | PASS: 40 disabled source profiles |
| Local D1 migrations | `npx wrangler d1 migrations apply DB --local …` | 0 | 19/19 ✅ (see Section 9) |
| Gitleaks working tree | `gitleaks dir --no-banner --redact .` | 0 | no leaks found |
| Gitleaks Git history | `gitleaks git --no-banner --redact .` | 0 | **65 commits scanned, no leaks found** |
| Diff/fsck | `git diff --check`, `git fsck --full` | 0 | clean / no errors |

These are **local, mocked/emulated tests only**. They are not real provider, live network, hosted-D1 or production security tests, and they are not an independent review.

## 11. Remaining risks and unverified claims

- **Not independent approval:** this is implementation evidence; Phase 7's decision (`INDEPENDENT JOURNAL REVIEW FAILED OR INCOMPLETE — RELEASE BLOCKED`) is unchanged until a separate reviewer signs off.
- **Scope:** only F-2 was remediated. The following Phase 7 findings were **not** modified and remain open as separate findings: **F-3** (duplicate-trigger errors may surface as 503 rather than 409 — availability only, fail-closed); **F-4** (NULL `exam_update_id` does not deduplicate the attempt composite key — no reset vector); **F-5** (unknown external writers of legacy delivery tables remain unverified); **F-6** (rereview time-window uniqueness is not database-enforced under concurrency). Recommendations only: map trigger aborts to 409 where UX requires; consider a partial unique index for F-4; inventory delivery-table writers before deployment; reviewed migration for rereview-window uniqueness. No unrelated schema changes were introduced.
- **Privileged-writer boundary:** a principal who can drop triggers or alter the schema can still bypass guards; database grants/identities remain unverified. 0019 does not change that boundary.
- **Hosted Cloudflare D1 trigger behavior unverified** (local wrangler/miniflare only). Backup/restore rehearsal, external-client inventory (F-5) and production migration remain future, separately authorized steps. No down-migration was authored (removing the guard would reopen F-2).
- **Phase 5 blockers preserved unchanged:** controlled source egress; source-rights authenticity and lifecycle; Telegram ambiguous-delivery retry behavior (H-2); private same-journal Telegram E2E; correction/retraction workflows; independent dead-man and alert acknowledgement; Cloudflare and Drive principal isolation; independent security approval.
- **No live actions:** no collection enablement/resume, no Telegram/Slack messages, no deployment, no hosted/remote migration, no merge/push, no infrastructure or credential changes, no secrets requested or exposed. Local toolchains (Node 22, Python venv, gitleaks copy) were installed in the workspace only.

## 12. Git status and bundle verification

- Working tree after commit: **clean** on `fix/journal-insert-guard-phase8` (only this report file is untracked, added after the commit — see below).
- `git diff --check`: clean. `git fsck --full`: no errors.
- Code bundle: `/home/user/exam-update-hub-journal-insert-guard-phase8.bundle`
  - **SHA-256: `d6a661feb2cadf7191c889bb5712fd918e4b0d1484e818fa6fe9e90d4f8ca8aa`**
  - `git bundle verify`: OK — complete history, 6 refs, HEAD → `c2e00c7a303b47fe72519450f53dd557ce58fa1e`.
  - Fresh clone `/home/user/phase8-bundle-verification`: exact HEAD `c2e00c7a303b47fe72519450f53dd557ce58fa1e`, branch `fix/journal-insert-guard-phase8`, **clean tracked status**, `git fsck --full` passed, ancestry to Phase 6 `c5a01dc…` and Phase 4 `0bf219d…` confirmed.
- This report (`docs/PHASE8_JOURNAL_INSERT_GUARD_REMEDIATION.md`) is written **after** the code commit and is therefore **not included in the bundle** (a commit cannot contain its own hash; a bundle cannot contain its own checksum). It is preserved as a separate handoff file; its SHA-256 is recorded in the delivery message accompanying this report. The committed `docs/phase8-evidence/` JSONL files carry the reproduction evidence inside the bundle.

## 13. Status statement

This report is **implementation evidence, not independent approval.** Local tests passing do not make the platform production-ready. The next phase must be performed by a genuinely separate reviewer who did not implement Phase 6 or Phase 8; that reviewer must independently inspect the preserved Phase 6/7/8 artifacts and reproduce the critical security tests before any journal-integrity approval is considered.

## Final decision

**F-2 REMEDIATED LOCALLY — INDEPENDENT REVIEW REQUIRED**
