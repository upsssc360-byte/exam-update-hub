# Release checklist — safety hold

Use **PASS**, **FAIL**, **BLOCKED**, **NOT TESTED**, or **NOT APPLICABLE** with dated evidence, exact revision and responsible reviewer. This checklist does not authorize production deployment. The current branch is not production-ready.

| Gate | Current status | Evidence required before pass |
|---|---|---|
| Local repository and bundle recovery | PASS for recovered local checkout | Git history, bundle verification and original changes preserved; see execution record supplied with handover. |
| GitHub integration | BLOCKED | Compare current remote ancestry, push normally to feature branch, preserve draft PR history. |
| CI and independent review of local-only commits | NOT TESTED | CI results for exact pushed SHA and independent review; historical CI for an older SHA is insufficient. |
| Local tests and build | PASS only for recorded local revision | Exact commands/counts in handover; no implication of live operation. |
| Critical/high security | BLOCKED | Review and close applicable items in [security findings](SECURITY_FINDINGS.md) with real evidence. |
| Staging D1 migrations, restore and isolation | NOT TESTED for current revision | Exact account/database identifiers, migrations, backup/restore rehearsal, denied production access. |
| Staging Queue, native DLQ and recovery | NOT TESTED | Actual bindings, duplicates, crash windows, poison jobs and recovery evidence. |
| Individual reviewer identity and authorization | NOT TESTED | Actual Access assertion, approved individual and negative tests, same-origin routing, bypass denial. |
| Private Telegram end-to-end delivery | NOT TESTED | Isolated bot, authorized verified private destination, actual response and journal evidence. Do not use public chat. |
| Monitoring and actionable alerts | NOT TESTED | Actual monitor principal, perimeter, heartbeat, notification and alert-deduplication tests. |
| Source ownership/crawl permissions, Drive isolation and publisher rights | BLOCKED | Independent evidence for each configured source, principal denial test and signed publisher permissions. |
| Production deployment | BLOCKED | Explicit owner approval only after all applicable gates pass, release review and rollback plan. |

Do not treat local tests, CI or an operator-supplied verification flag as proof of a live integration. Do not bypass holds, publish to a public Telegram destination or merge to main to close this checklist.


### Additional mandatory holds for migrations 0012–0014

- [ ] Independently review and stage-test two-person resolution, protected evidence, real Access identity and D1 concurrency. A human attestation is not provider proof and never authorizes a retry.
- [ ] Independently security-review and stage-test same-hash re-review, and implement a separately authorized retry/recreation lifecycle; cancelled and uncertain sends must not bypass the journal.
- [ ] Independently review the default-off manual public sender, secure its production-only gates and verify an isolated private end-to-end path; do not enable it or send public tests.
- [ ] Verify actual isolated alert destination, heartbeat/dead-man monitor, alert delivery, incident response and remaining alert classes. Slack endpoint acknowledgement is not proof of human receipt.
- [ ] Implement and independently verify DNS rebinding/private network egress enforcement for source fetches; hostname validation alone is insufficient.
- [ ] Apply migrations 0012–0014 only after confirming isolated staging identity and backup/rollback procedures; no production migration without separate approval.
