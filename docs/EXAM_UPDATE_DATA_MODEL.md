# Exam Update Data Model — Phase 2B

Implemented in [`apps/cloudflare/src/models/exam_update.ts`](../apps/cloudflare/src/models/exam_update.ts) and persisted via [`apps/cloudflare/migrations/0005_source_intelligence.sql`](../apps/cloudflare/migrations/0005_source_intelligence.sql).

## Supported Update Categories (19)

`recruitment_announcement`, `new_vacancy`, `application_opening`, `application_deadline`, `application_correction_window`, `eligibility_change`, `corrigendum`, `exam_schedule`, `exam_postponement`, `exam_city_slip`, `admit_card`, `answer_key`, `objection_window`, `result`, `cut_off`, `merit_list`, `document_verification`, `final_selection`, `official_clarification`.

## Timestamp Separation Policy

- `officialPublishedAt`: Official publication timestamp extracted from source notice/PDF; **`null` when unknown** (never populated from detection time).
- `firstDetectedAt`: UTC ISO-8601 timestamp when our system first observed the notice.
- `lastCheckedAt`: Latest poll/verification timestamp.
- `lastModifiedAt`: Timestamp of revision or supersession event.

## Core Record Fields

Each `ExamUpdateRecord` contains `id`, `sourceId`, `organization`, `examName`, `category`, `title`, `officialSourceUrl`, `officialPublishedAt`, `firstDetectedAt`, `lastCheckedAt`, `lastModifiedAt`, `applicationDeadline`, `documentUrl`, `verificationStatus`, `confidence` (`score`, `basis`, `evidenceNotes`), `contentHash` (64-char SHA-256), `deduplicationKey`, `sourceAdapterId`, and `auditMetadata` (`createdBy`, `approvedBy`, `approvedAt`, `conflictFlags`, `version`, `supersedesId`, `supersededById`).
