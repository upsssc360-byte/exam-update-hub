# Phase 7 — Independent Journal Integrity Security Review

**Final decision: INDEPENDENT JOURNAL REVIEW FAILED OR INCOMPLETE — RELEASE BLOCKED**

This review examined the Phase 6 publication journal integrity remediation read-only. No source code, migration, test or workflow was changed; the only file added is this report (untracked; the tracked working tree of the review clone remains clean). No collection was enabled, no message was sent, no deployment, merge, push or remote migration occurred, and no secret was exposed or requested.

## 1. Reviewer identity and independence statement

**INDEPENDENCE NOT ESTABLISHED.**

- This Phase 7 review was performed by the same Arena agent session that implemented Phase 6 in this workspace (the session that created `0018_publication_integrity.sql`, the six caller prefilters, the Phase 6 tests and the Phase 6 report).
- No separate human or agent reviewer identity exists for this review. No reviewer credentials are fabricated. Per the assignment, a reviewer who participated in implementation cannot claim independent approval.
- Consequence: even where the technical checks below pass, this document cannot serve as the independent approval required by the Phase 6 decision line. An independent reviewer who did not implement Phase 6 must repeat Phases A–E against these artifacts and sign their own report.

## 2. Artifact provenance (Phase A — independently reproduced, not trusted as supplied)

| Item | Assignment claim | Independently observed |
|---|---|---|
| Branch | `fix/journal-integrity-phase6` | confirmed in fresh clone |
| Code commit | `c5a01dc57023c44b81efe01ec26a62efdbf0544b` | confirmed (`git log -1`) |
| Parent | `0bf219d8438b4af2658735d7387eac13f0ab313` (39 hex characters — truncated in the assignment) | actual parent `0bf219d8438b4af2658735d7387eac13f0ab3137` = Phase 4 HEAD; the supplied string is missing the final `7` |
| Bundle | `exam-update-hub-journal-phase6.bundle` | present, 2,952,428 bytes |
| Bundle SHA-256 | `43bbdfc280ae64849072d352f082a42127b5ffee683f7723d8207b3ea2058559` | reproduced exactly |
| `git bundle verify` | — | OK: complete history, 6 refs, HEAD → `c5a01dc`, algorithm sha1 |
| Fresh clone | exact HEAD | `/home/user/phase7-review-repo` HEAD = `c5a01dc57023c44b81efe01ec26a62efdbf0544b` |
| Clean working tree | — | fresh clone clean (`## fix/journal-integrity-phase6...origin/fix/journal-integrity-phase6`, no modifications) |
| `git fsck --full` | — | passed, no errors |
| Ancestry | Phase 4 parent, Phase 3 ancestor | `merge-base --is-ancestor a16ee4fa…` passed; log shows `c5a01dc → 0bf219d → a16ee4f` |
| Phase 3/4 bundle hashes | `e8f9f83a…` / `7ce0a7f7…` | both reproduced |
| Phase 6 report | separate handoff file, not in bundle | located at `/home/user/phase6-journal-remediation/docs/PHASE6_JOURNAL_INTEGRITY_REPORT.md`, untracked in that repo; SHA-256 `9a4cc5e753d6ea80168a7643a4996380cec5f7fdf0ebd1dcc5d3baa1987eec6c`; preserved independently at `/home/user/phase7-evidence/PHASE6_JOURNAL_INTEGRITY_REPORT.preserved.md` (identical hash); absent from the bundle and from the fresh clone's `docs/` |

Report-vs-code comparison: the Phase 6 report's commit, parent, bundle hash, test counts (11 Python Phase 6 tests, 88 full Python, 245 Node tests) and its stated limitations all match the committed code and the rerun results in Section 6. The report transparently states that the same agent implemented and self-reviewed Phase 6; this review confirms that statement.

## 3. Original vulnerability reproduction (Phase B — independently reproduced)

Method: two separate checkouts (Phase 4 baseline bundle clone `/home/user/phase7-baseline` at `0bf219d…` and the Phase 6 fresh clone), Python 3.13.18 / SQLite 3.46.1, synthetic fixtures, four configurations (foreign keys OFF/ON × recursive triggers OFF/ON), full-table snapshot of every user table before and after, SHA-256 of each snapshot, `PRAGMA foreign_key_check` after each attempt. Complete machine-readable log: `/home/user/phase7-reproductions.jsonl`.

Attack statements (each run against the pre-existing row):

1. Original journal: `INSERT OR REPLACE INTO publication_journal … SELECT … WHERE id='j'` after the row was in `unknown` with claim token and `AMBIGUOUS_SEND`.
2. Successor: `INSERT OR REPLACE INTO publication_successors … WHERE id='s'` after the successor was in `unknown` with claim fields.
3. Cancellation: `REPLACE INTO publication_cancellations … SELECT publication_id,'cf-access:changed','incorrect_content',…`.
4. Resolution confirmation: `REPLACE INTO publication_resolution_confirmations … SELECT …,'cf-access:changed',…`.

| Scenario | recursive=0, FK=0 | recursive=0, FK=1 | recursive=1 (both FK) |
|---|---|---|---|
| Pre-fix journal REPLACE | **ALLOWED** — `publication_journal` changed (state reset, claim/outcome fields cleared), audit log appended, snapshot hash changed | **ALLOWED** — same | REJECTED by existing `publication journal deletion forbidden` trigger |
| Pre-fix successor REPLACE | **ALLOWED** — successor row reset, audit appended | **ALLOWED** — same | REJECTED by `successor deletion forbidden` |
| Pre-fix cancellation REPLACE | **ALLOWED** — actor/reason replaced, audit appended | **ALLOWED** — same | REJECTED by `cancellation deletion forbidden` |
| Pre-fix resolution confirmation REPLACE | **ALLOWED** — confirmer replaced, audit appended | **ALLOWED** — same | REJECTED by `resolution confirmation deletion forbidden` |
| Same four attacks with migration 0018 | **REJECTED** (`immutable conflict`), zero table changes, `foreign_key_check=[]` in all four configurations | same | same |

This confirms the Phase 5/6 characterization: with recursive triggers off (the default), REPLACE deletes and reinserts regardless of foreign-key setting when no child rows block it; existing delete triggers only help when recursive triggers are on. The Phase 6 fix removes the dependency on recursive triggers and FK children. Earlier session evidence additionally shows that with a cancellation child row and FK=1 the pre-fix REPLACE was rejected by the FK, and with FK=0 it succeeded while retaining the dangling reference (`/home/user/phase6-evidence/reproduce_fk_dependents.txt`).

## 4. Migration 0018 trigger-by-trigger assessment (Phase C)

File: `apps/cloudflare/migrations/0018_publication_integrity.sql`. It contains exactly **17 `CREATE TRIGGER` statements and no other executable content** — no `DROP`, no `ALTER`, no data `INSERT/UPDATE/DELETE`, so it cannot rewrite history or weaken 0016/0017 by removing anything. Every guard body is `SELECT RAISE(ABORT, …)`.

| # | Trigger (line) | Table | Keys guarded |
|---|---|---|---|
| 1 | `phase6_publication_journal_no_conflicting_insert` (L7) | publication_journal | PK `id`; UNIQUE `(exam_update_id,destination)` |
| 2 | `phase6_publication_reviews_no_conflicting_insert` (L11) | publication_reviews | PK `id`; UNIQUE `(exam_update_id,update_content_hash)` |
| 3 | `phase6_publication_observations_no_conflicting_insert` (L15) | publication_observations | PK `id`; UNIQUE `external_message_id` (composite `(publication_id,external_message_id)` is implied by the single-column unique) |
| 4 | `phase6_publication_cancellations_no_conflicting_insert` (L19) | publication_cancellations | UNIQUE `publication_id` |
| 5 | `phase6_publication_resolution_proposals_no_conflicting_insert` (L23) | publication_resolution_proposals | PK `id` (composite `(id,publication_id)` subsumed) |
| 6 | `phase6_publication_resolution_confirmations_no_conflicting_insert` (L27) | publication_resolution_confirmations | UNIQUE `publication_id`; UNIQUE `proposal_id` |
| 7 | `phase6_publication_rereviews_no_conflicting_insert` (L31) | publication_rereviews | PK `id` |
| 8 | `phase6_publication_rereview_revocations_no_conflicting_insert` (L35) | publication_rereview_revocations | UNIQUE `rereview_id` |
| 9 | `phase6_publication_successor_proposals_no_conflicting_insert` (L39) | publication_successor_proposals | PK `id` |
| 10 | `phase6_publication_successors_no_conflicting_insert` (L43) | publication_successors | PK `id`; UNIQUE `parent_id`; UNIQUE `proposal_id` |
| 11 | `phase6_publication_successor_cancellations_no_conflicting_insert` (L47) | publication_successor_cancellations | UNIQUE `successor_id` |
| 12 | `phase6_deliveries_no_conflicting_insert` (L51) | deliveries | PK `id` |
| 13 | `phase6_telegram_delivery_attempts_no_conflicting_insert` (L55) | telegram_delivery_attempts | PK `id`; composite `(exam_update_id,chat_id,message_hash,dry_run)` (NULL `exam_update_id` rows are not deduplicated — SQLite NULL distinct semantics; no REPLACE deletion is possible on NULL keys, so this is a dedup gap, not a reset vector) |
| 14–17 | `phase6_telegram_attempt_no_update/no_delete`, `phase6_delivery_no_update/no_delete` (L60–67) | attempts, deliveries | unconditional update/delete bans (append-only legacy records) |

Assessment against the Phase C checklist:

- **Every PK/UNIQUE covered:** verified against `PRAGMA index_list` for all 13 tables after applying 0001–0018; all conflict keys map to a guarded predicate. Audit (`audit_no_replace`, 0016), source rights/version/revocation/fetch-permission and publication binding guards (0017) are separate and retained (38 pre-existing `audit_*`/`source_*`/`publication_source_binding_*` triggers verified present after 0018).
- **`INSERT OR REPLACE`/`REPLACE INTO` cannot delete or reset:** the `BEFORE INSERT` trigger runs before SQLite's conflict-resolution delete, in every recursive/FK configuration (Section 6 matrix: 312/312 rejected, zero changes).
- **`UPDATE OR REPLACE` cannot silently overwrite:** any REPLACE-style update must change a unique-key column to collide; every protected table has a `BEFORE UPDATE` guard covering those columns — unconditional `no_update` triggers on observations, cancellations, resolutions, rereviews/revocations, successor proposals/cancellations, deliveries, attempts, audit, source tables; conditional but key-covering `publication_journal_immutable`, `publication_review_immutable`, `successor_transition` on the rest. Empirically spot-checked on `publication_observations` in all four FK/recursive configurations: rejected with zero changes; journal/reviews also covered by the Phase 6 test executed in Section 6.
- **Conflicting UPSERTs:** `INSERT … ON CONFLICT DO UPDATE` attempts hit the same `BEFORE UPDATE` guards (and the `BEFORE INSERT` guard when the row does not yet exist); matrix form 3 all rejected.
- **Recursive ON/OFF, FK ON/OFF:** guards are `BEFORE INSERT`/`BEFORE UPDATE` statements, which fire independently of `recursive_triggers` (that pragma only governs whether REPLACE's internal deletes fire triggers) and independently of FK enforcement; 4-configuration matrix confirms.
- **Trigger ordering:** all guards abort; several tables carry both 0015/0017 guards and 0018 guards — creation order does not change abort semantics; no guard can "win" into a permissive path because every body is `RAISE(ABORT)` with no fallback.
- **No weakening of 0016/0017:** no DROP/ALTER in 0018; retained-trigger check passed; 0016/0017 contain no REPLACE statements to conflict with.

Residual observations: `publication_caps` (mutable by design, publisher `DO UPDATE`) and job/metadata tables are deliberately out of scope. A schema-administrator principal can drop triggers — same privileged-writer boundary Phase 6 already declared.

## 5. Application caller compatibility (Phase D)

All six modified callers plus `security/review_api.ts` handlers were read in full at the reviewed commit.

| Caller | Prefilter added by Phase 6 | Assessment |
|---|---|---|
| `telegram/durable_journal.ts` `enqueueReviewedPublication` | `NOT EXISTS(… exam_update_id,destination)` with bound `PUBLIC_DESTINATION` | Correct; duplicate → SELECT yields no row → `changes=0` → returns `false`, no trigger touched. Random UUID id collision with a different key pair is not matched by the prefilter → `BEFORE INSERT` id guard aborts → exception → fail closed. |
| `security/reviewer_approval.ts` `approveReviewedText` | review prefilter on `(exam_update_id,update_content_hash)` before `ON CONFLICT DO NOTHING` | Correct; the journal intent insert has no prefilter but runs only for a freshly created review; a same-update pre-existing journal row (content re-approved after change) aborts — identical failure class to the pre-0018 `UNIQUE` violation (no behavior regression), surfaced as `REVIEW_STORAGE_FAILED` 503. |
| `telegram/reconciliation.ts` `recordObservedMessage` | `NOT EXISTS(external_message_id)` | Correct; duplicate → `already_recorded_or_not_unknown` (409). Concurrent same-message race aborts → 503, fail closed. |
| `telegram/reconciliation.ts` `cancelPendingPublication` | `NOT EXISTS(publication_id)` | Correct; matches UNIQUE `publication_id`; pending-state predicate untouched. |
| `telegram/resolution.ts` `confirmResolution` | `NOT EXISTS(publication_id OR proposal_id)` | Correct; covers both uniques; two-person predicate (`proposer_id<>confirmer`) untouched. |
| `telegram/successor.ts` `confirmSuccessor` | `NOT EXISTS(parent_id OR proposal_id)` | Correct; covers both uniques; independent-confirmer and freshness predicates untouched. |
| `telegram/successor.ts` `cancelSuccessor` | `NOT EXISTS(successor_id)` | Correct. |
| `security/publication_rereview.ts` `revokeRereview` | `NOT EXISTS(rereview_id)` | Correct. (`rereviewPublication` intentionally has no business-key unique; only id is guarded — see F-6.) |

Phase D checklist results:

- **Concurrent duplicate → unsafe state?** No. Both racing inserts pass their prefilter; the loser hits `RAISE(ABORT)`; every handler in `review_api.ts` wraps its call in `try/catch` and returns a 503 storage-failed error (or 409 on the prefilter path). No partial state: SQLite statement atomicity plus the abort means zero row changes (verified by snapshot comparisons).
- **Random identifier collision fails closed?** Yes — prefilters match business keys, not random ids, so an id collision reaches the trigger and aborts as an exception (never silently swallowed by `ON CONFLICT DO NOTHING`, because `BEFORE INSERT` runs first).
- **Prefilter suppresses a legitimate transition?** No — prefilters gate only insertion of duplicate history rows; all state transitions are `UPDATE` statements untouched by the change. One-intent-per-update/destination and one-successor-per-parent were already schema uniques.
- **Trigger abort mistaken for idempotent success?** No — no handler catches an error and returns success; success is only returned on `meta.changes > 0`.
- **Stale worker overwriting newer state?** No — completion is `UPDATE … WHERE id=? AND state='sending' AND claim_token=?`; after `markOneStalePublicationUnknown` flips the row to `unknown`, a late completion matches zero rows and the worker reports `unknown` without writing. Claim tokens/`claimed_at`/`claim_day` are frozen by `publication_journal_immutable`/`successor_transition` once set (not-null guard on change); the 0017 source-authority fence still gates `state→sending`.
- **Legacy deliveries/attempts append-only compatibility:** checked-in code contains only `INSERT` sites for both tables (8 in `telegram/publisher.ts`), each preceded by an application-level composite pre-gate (`SELECT … existing` → `duplicate_blocked`, publisher line ~278); no checked-in `UPDATE`/`DELETE` exists. The new update/delete bans therefore do not break any checked-in caller; an unknown external client expecting update/delete behavior cannot be ruled out by static search (F-5).

## 6. Adversarial test results (Phase E)

**Executed from the implementation repository (not independently designed):**

- Phase 6 `tests/unit/test_phase6_journal_integrity.py` — **11/11 pass** (duplicate-ID REPLACE/UPSERT/UPDATE-OR-REPLACE, recursive on/off, stale fencing, two-connection concurrent claims, rollback, legacy attempt immutability, 0017→0018 upgrade fixture).
- Full Python suite — **88/88 pass** (`Ran 88 tests … OK`).
- Full Node suite `npm run check` (Node 22.24.0) — **245 tests / 28 files pass**, typecheck and build pass.
- Local D1 suite `tests/unit/durable-publication.test.ts` (miniflare, migration 0018 in fixtures) — **54/54 pass**, including the direct REPLACE/UPSERT conflict test.

**Independently written and run during this review (fresh clone / separate databases, no files added to the repository):**

1. Pre/post-fix 32-case matrix (4 scenarios × 4 FK/recursive configurations × before/after) — Section 3; log `/home/user/phase7-reproductions.jsonl`.
2. Conflict-key matrix: 26 unique-key conflict cases (including alternate keys, all 13 guarded tables plus audit/source/binding tables) × 4 configurations × 3 forms (`INSERT OR REPLACE`, `REPLACE INTO`, `INSERT … ON CONFLICT DO UPDATE`) = **312 operations, 0 failures; every attack rejected with complete before/after snapshot equality** — log `/home/user/phase7-key-matrix.log`.
3. `UPDATE OR REPLACE` external-message-id collision on `publication_observations` × 4 configurations — all rejected (`observation immutable`), zero changes.
4. Fresh `0001–0018` apply on empty SQLite — OK, `integrity_check=ok`, `foreign_key_check=[]`.
5. Independent `0017→0018` upgrade with pre-existing unknown claimed journal, legacy delivery and attempt rows — all data byte-identical after upgrade, 17 triggers added, all 38 prior audit/source/binding triggers retained, `integrity ok`, `fk []`; post-upgrade REPLACE attacks rejected with data unchanged.
6. Forged-insert probe (Finding F-2) — reproduced as described below.

Not run: hosted Cloudflare D1, production systems, live network or provider calls (out of authorization).

## 7. Migration and recovery risks (Phase F)

- **Fresh migration and upgrade:** both verified locally (Section 6 items 4–5). 0018 is DDL-only; no legacy row is created, altered or deleted, so no history is fabricated; existing `unknown`/claimed/cancelled rows persist exactly as stored.
- **Backup/restore:** no real database exists under this review's authorization; a production-grade backup/restore rehearsal remains a pre-deployment requirement. Restore-from-verified-backup is the only safe recovery that preserves protection.
- **Hosted D1 trigger compatibility:** `BEFORE INSERT`/`BEFORE UPDATE` triggers with `RAISE(ABORT)` are core SQLite features exercised through miniflare's D1 implementation (54 tests) and SQLite 3.46.1; behavior on the hosted D1 service was **not** tested here and must be validated on an isolated hosted instance before any authorized deployment.
- **Production grants / privileged writer:** unchanged by 0018. Any principal able to `DROP TRIGGER` or write arbitrary SQL bypasses the guards — the same trust boundary Phase 6 declared; database identity and grants remain unverified.
- **External clients:** checked-in callers are insert-only for `deliveries`/`telegram_delivery_attempts`; unknown external clients expecting UPDATE/DELETE behavior are statically unknowable (F-5).
- **Recovery without removing protection:** never drop 0018 (dropping reopens the reset vulnerability). Use verified backup restore or a separately reviewed forward-only correction; a down-migration is inherently unsafe and must not be authored.

## 8. Remaining release gates (Phase G — separate from journal integrity)

| Gate | Status |
|---|---|
| Controlled source egress (validated-IP pinning, redirect/private-IP deny, fail-closed) | **BLOCKED / NOT VERIFIED** — Phase 3 holds are code-level only; no independent egress verification |
| Authenticated source rights and lifecycle | **BLOCKED** — evidence authenticity not independently verified; collection/resume must stay disabled |
| Correction/retraction workflows | **NOT VERIFIED** — manual reviewed sender default-off; no witnessed operation |
| Private same-journal Telegram E2E | **NOT RUN** — no verified private staging bot/chat |
| Ambiguous delivery and retry controls | **BLOCKED** — Phase 5 H-2 (direct `_post_telegram` up to three retries; Worker monitoring retries) remains open |
| Independent dead-man and alert acknowledgement | **NOT VERIFIED** |
| Cloudflare and Drive principal isolation | **NOT VERIFIED** — a user session does not prove app-principal isolation |
| Independent security approval | **NOT ESTABLISHED** — Phase 5 noted same-session implementation and review; this Phase 7 review has the same defect (F-1) |

## 9. Findings register

### F-1 — Independence not established (process)
- **Severity:** Critical (blocks the required approval, not a code defect).
- **Exact location:** this report, Section 1; Phase 6 report `docs/PHASE6_JOURNAL_INTEGRITY_REPORT.md` (decision line “INDEPENDENT REVIEW REQUIRED”).
- **Reproduction:** compare session history: the same agent session created commit `c5a01dc` and this review.
- **Observed behavior:** the reviewer participated in implementation; no other reviewer exists.
- **Security impact:** without a separate reviewer, the remediation remains unapproved; treating this report as approval would defeat the two-person control the phase model requires.
- **Required remediation:** a reviewer who did not implement Phase 6 repeats Phases A–E against the preserved bundle and report and signs an independent report.
- **Objective acceptance criterion:** a report whose author can attest no contribution to Phase 6 code, tests, migration or report, reproducing provenance, the 32-case matrix and at least the key-matrix subset, with its own artifact hashes.

### F-2 — Direct non-conflicting INSERT can fabricate claimed/sent journal state (bypasses claim fencing)
- **Severity:** High within the direct-SQL threat model that motivated Phase 6 (application-layer paths unaffected; pre-existing, not introduced by 0018).
- **Exact location:** table `publication_journal`; `apps/cloudflare/migrations/0008_publication_journal.sql` L34–36 (CHECK permits non-pending rows with claim fields), `apps/cloudflare/migrations/0017_source_authority_fences.sql` L79–84 (`source_original_claim_fence` fires only `BEFORE UPDATE OF state`, never on INSERT), `apps/cloudflare/migrations/0018_publication_integrity.sql` L7–9 (conflict guard only). Successors are already safe: `successor_creation_guard` (0015 L60) requires `NEW.state='pending'`.
- **Reproduction (fresh clone, approved update `u` + review `r` fixture, all FK/recursive configurations):**
  ```sql
  INSERT INTO publication_journal(id,exam_update_id,review_id,destination,state,
    claim_token,claimed_at,claim_day,external_message_id,outcome_code,created_at,updated_at)
  VALUES('j','u','r','@examupdatehub1','sent','forged',
    '2098-12-01T01:00:00.000Z','2098-12-01','123','TELEGRAM_CONFIRMED',
    '2098-12-01T00:00:00.000Z','2098-12-01T01:00:00.000Z');
  ```
- **Observed behavior:** statement accepted; row exists as terminal `sent` with attacker-chosen token/outcome; a `publication_enqueued` audit row is appended; `foreign_key_check=[]`. Inserting directly as `sending` likewise bypasses the 0017 authority fence (it is an UPDATE-only trigger), after which a completion `UPDATE … WHERE claim_token='forged'` is a legal `sending→sent` transition.
- **Security impact:** a direct SQL writer (the same threat class as the original REPLACE vulnerability) can fabricate delivery evidence or block a legitimate publication by pre-creating the journal row — the integrity property Phase 6 set out to protect, reachable through a non-conflict insert path that 0018 does not guard.
- **Required remediation:** forward-only migration adding `BEFORE INSERT ON publication_journal` guard: `WHEN NEW.state<>'pending' OR NEW.claim_token IS NOT NULL OR NEW.claimed_at IS NOT NULL OR NEW.claim_day IS NOT NULL OR NEW.external_message_id IS NOT NULL OR NEW.outcome_code IS NOT NULL THEN RAISE(ABORT,…)` (mirroring `successor_creation_guard`). Do not weaken any existing control to accommodate it.
- **Objective acceptance criterion:** in all four FK/recursive configurations, every direct INSERT with `state<>'pending'` or any claim/outcome/message field non-NULL is rejected with zero table changes, while all existing tests (including both intent-creation paths that insert `'pending'`) still pass; independent reviewer confirms.

### F-3 — Concurrent duplicate now surfaces as 503 instead of idempotent response (availability only)
- **Severity:** Low.
- **Exact location:** all 17 triggers in `0018_publication_integrity.sql` (abort precedes `ON CONFLICT DO NOTHING`); callers in the six files of Section 5; handlers in `apps/cloudflare/src/security/review_api.ts`.
- **Reproduction:** two concurrent identical inserts passing the same prefilter; second statement raises the trigger.
- **Observed behavior:** handler `catch` returns `*_STORAGE_FAILED` 503 (or 409 on the prefilter path); zero row changes; no success returned.
- **Security impact:** none to integrity — fail closed; a duplicate operator request may see 503 instead of a clean conflict answer, and a retry of that request then returns the normal 409/false path.
- **Required remediation:** optional UX-only mapping of the abort to a 409 in handlers; must not convert aborts into success.
- **Objective acceptance criterion:** any change preserves fail-closed behavior: no code path returns success after a trigger abort (snapshot-equality test retained).

### F-4 — Attempt composite unique key does not deduplicate NULL `exam_update_id`
- **Severity:** Informational (acknowledged in the Phase 6 report).
- **Exact location:** `0018_publication_integrity.sql` L55–57; SQLite NULL-distinct UNIQUE semantics.
- **Reproduction:** insert two attempt rows with different ids and NULL `exam_update_id`, identical other composite columns — both accepted (no conflict exists, hence no REPLACE deletion is possible either).
- **Security impact:** no state-reset vector (conflict resolution never engages on NULLs); only logical duplicate-attempt records are possible for NULL-update rows. Checked-in publisher always binds `record.id`, so the path is not reached by checked-in code.
- **Required remediation:** optional partial unique index or NOT NULL backfill decision in a future reviewed migration; no urgent action.
- **Objective acceptance criterion:** if remediated, two NULL-update duplicate attempts are rejected while all existing publisher tests pass.

### F-5 — Unknown external clients of `deliveries` / `telegram_delivery_attempts`
- **Severity:** Informational (static analysis limit).
- **Exact location:** `0018` L59–67 (append-only update/delete bans).
- **Reproduction:** repository-wide search finds only `INSERT` sites in `telegram/publisher.ts`; absence of other clients cannot be proven statically.
- **Security impact:** an unlocated external client performing UPDATE/DELETE would start failing after 0018 — an availability risk, not an integrity bypass.
- **Required remediation:** inventory all writers of these tables before any authorized deployment (runbook item).
- **Objective acceptance criterion:** deployment review lists every writer and confirms insert-only behavior, or documents an approved exception.

### F-6 — Rereview time-window uniqueness relies on a racy `NOT EXISTS` (pre-existing, out of Phase 6 scope)
- **Severity:** Low.
- **Exact location:** `apps/cloudflare/src/security/publication_rereview.ts` `rereviewPublication` (window `NOT EXISTS`, no unique backstop; 0018 guards only the `id` key).
- **Reproduction:** two concurrent rereview inserts with distinct UUIDs both pass the window predicate; both rows commit.
- **Security impact:** duplicate fresh-attestation rows in one window; claim/cancellation predicates tolerate extras, so no claim bypass observed, but the “one fresh decision per window” intent is not schema-enforced.
- **Required remediation:** separate reviewed migration adding a deterministic uniqueness rule for the rereview window if the one-per-window intent must be enforced.
- **Objective acceptance criterion:** concurrent same-window rereview results in exactly one row, all rereview tests pass.

## 10. Explicit limitations

- This report is not independent approval (F-1); it must not be cited as the Phase 6 “independent review required” deliverable.
- All testing was local: Python 3.13.18 / SQLite 3.46.1 stdlib, Node 22.24.0, miniflare/local D1 emulation. Hosted D1, production, real Telegram/Slack, real network paths and provider delivery were not tested; mocks and local emulators are not live security tests.
- No remote migration, deployment, merge, push, infrastructure provisioning, collection enablement, message send, secret access or production inspection was performed.
- The review clone received only this new untracked report file; tracked status remains clean. Evidence logs live outside the repository: `/home/user/phase7-reproductions.jsonl`, `/home/user/phase7-key-matrix.log`, `/home/user/phase7-existing-tests.log`, `/home/user/phase7-vitest.log`, `/home/user/phase7-python-full.log`, `/home/user/phase7-node-full.log`, preserved Phase 6 report under `/home/user/phase7-evidence/`.
- The assignment's supplied parent hash was 39 characters (truncated); all provenance conclusions use the reproduced 40-character hashes above.
- Exactly-once delivery is not claimed; human attestations are not provider proof; a send already claimed or in flight cannot necessarily be recalled.
- Phase 5's outstanding findings (H-2 retry behavior, egress, rights, monitoring, isolation) are unchanged by Phase 6 and remain blockers.

## Final decision

**INDEPENDENT JOURNAL REVIEW FAILED OR INCOMPLETE — RELEASE BLOCKED**

Rationale: independence cannot be established (F-1), so the required independent review did not occur; additionally, F-2 documents a High-severity direct-SQL state-fabrication path in the reviewed surface that requires a reviewed follow-up migration. Phase 6's local remediation evidence is technically consistent with the committed artifacts, and all separate release gates in Section 8 remain blocked regardless.
