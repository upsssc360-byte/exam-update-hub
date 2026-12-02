# Verification and Deduplication — Phase 2B

Implemented in [`apps/cloudflare/src/verification/engine.ts`](../apps/cloudflare/src/verification/engine.ts).

## Lifecycle State Machine

Allowed lifecycle states:
`DISCOVERED` -> `FETCHED` -> `PARSED` -> `VERIFICATION_PENDING` -> `VERIFIED` -> `PUBLISHED` | `SUPERSEDED` | `REJECTED` | `DEGRADED`.

- Unverified items cannot transition directly to `PUBLISHED`.
- Critical categories (`recruitment_announcement`, `new_vacancy`, `application_deadline`, `eligibility_change`, `corrigendum`, `exam_schedule`, `exam_postponement`, `admit_card`, `answer_key`, `result`, `merit_list`, `document_verification`, `final_selection`) require explicit `humanApproved` actor metadata before `PUBLISHED`.
- Items carrying unresolved `conflictFlags` are blocked from `PUBLISHED`.

## Cross-Page and HTML+PDF Deduplication

`evaluateDeduplication` matches incoming records against existing records using:
1. Exact 64-char SHA-256 `contentHash`
2. Same `sourceId` + `deduplicationKey`
3. Same `sourceId` + canonical `documentUrl` (hostname + pathname)
4. Same `sourceId` + normalized title + `officialPublishedAt`

When HTML and PDF notices refer to the same announcement without conflicts, the PDF link and higher-confidence basis are merged into the primary record. When critical fields (e.g., `applicationDeadline`) conflict, the record is downgraded to `VERIFICATION_PENDING` with `DEADLINE_MISMATCH_DETECTED` for manual review.

## Corrigendum & Version History Preservation

`applyCorrigendumRevision` never overwrites or deletes the prior official document:
- The prior notice transitions to `SUPERSEDED` with `supersededById` pointing to the corrigendum.
- The new notice enters `VERIFICATION_PENDING` with `version = prior.version + 1` and `supersedesId` pointing to the prior notice.
