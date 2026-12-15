# Staging validation evidence template

**Current revision: real end-to-end staging not verified.** This document is a recording template, not proof that tests ran or an instruction to provision paid resources. Owner authorization and isolated resources are prerequisites. Refer to [safety operations](SAFETY_OPERATIONS_RUNBOOK.md) and [security findings](SECURITY_FINDINGS.md).

For each test, record: exact commit and deployment revision; timestamp; responsible operator/reviewer; staging account, database, Queue and destination identifiers in an access-controlled record; status (PASS / FAIL / BLOCKED / NOT TESTED / NOT APPLICABLE); sanitized evidence; cleanup and rollback. Do not copy secrets, tokens, user data or full API response bodies into this file.

| Check | Present status | Expected evidence |
|---|---|---|
| Target isolation and no-cost entitlement | NOT TESTED | Distinct stage/prod resources and bot identities; verify allowed and denied access. |
| D1 migrations and recovery | NOT TESTED | All migrations applied to verified staging database; backup and restore rehearsal. |
| Source through Queue to pending review | NOT TESTED | Verified source and permission; real source fetch, duplicate handling, journaled queue acknowledgement. |
| Signed individual review | NOT TESTED | Real Access subject, allowlist and negative authorization cases; content/hash binding. |
| Private publication and journal | NOT TESTED | Only after a real staging-specific journal path and authorized private destination exist. Capture actual provider response evidence securely; never claim a mock is delivery. |
| Failure injection and DLQ | NOT TESTED | Controlled timeout, duplicate, worker crash, D1/Queue failure and safe recovery evidence. |
| Monitoring | NOT TESTED | Independent missed-schedule heartbeat, notification delivery, rate limits, deduplication and operator action verified. |
| Rights and access | BLOCKED | Written publisher permission where needed and dedicated Drive principal denial of an unrelated file. |

The manual private Telegram transport probe is not a full pipeline test and can send again on a new dispatch. Unknown delivery outcomes require investigation, not a blind retry. No production deployment or public message is authorized by this template.
