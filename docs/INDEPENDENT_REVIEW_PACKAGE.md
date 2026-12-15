# Independent security and operations review package

Status: **NOT PRODUCTION-READY**. This package is a request for independent review, not evidence that such review occurred. Nothing here authorizes deployment, collection, messages, alerts or expenditure.

## Threat model and trust boundaries

Untrusted source HTML, links, DNS, HTTP responses and Telegram/Slack responses may be hostile. A guessed hostname, private address, rebinding answer, malformed redirect or forged provider response must not authorize network access or delivery. Human mistakes, concurrent operators, retries, crashes after network I/O, compromised tokens, a privileged D1 administrator and failed monitoring are distinct risks. D1 triggers are logical controls, not protection against an administrator able to alter schema or restore old backups. Any migration must be reviewed against actual D1 semantics and backup/restore behavior.

| Boundary | Current control | Review question / gap |
|---|---|---|
| User to admin API | Admin bearer token; sensitive publication actions also demand same-origin request and Access assertion from individually allowlisted subjects. | Test real Access issuer, audience, identity uniqueness, token expiry, service token exclusion and permission separation in isolated staging. Shared bearer alone does not prove a human. |
| Source network | Worker scheduler and queue hard-held; Python source entrypoints and CLI hard-held; admin resume hard-held. | No verified DNS-pinning egress exists. See CONTROLLED_EGRESS_HOLD.md. Holds are not infrastructure firewall proof. |
| Source evidence | 0016 stores evidence references, permissions, dates and actor; negative/expired-on-insert evidence and revocation degrade. | Entries are asserted, not proof. There is no signed operator endpoint, independent legal validation, expiry scheduler, automatic detection or full snapshot-to-approval binding. Rights must be independently checked. |
| Source change | Adverse recorded version events disable the source and degrade all its verified updates in the same transaction, fencing subsequent journal claims. | Events are manually inserted by trusted database writers only; source observation, comparison, correction review and notification are not wired. A claim that wins the race may already send; never assert it was stopped. |
| Publication journal | Immutable review content, claim token, unique update/destination, cancelled-parent one-successor limit; signed independent review/confirmation; unknown never retried. | Verify concurrent D1 behavior, mutable approvals/source state and all direct SQL paths. Immutable audit triggers do not prevent privileged schema changes. Evidence references are not provider proof. |
| Telegram | Default-off manual production sender, fixed public destination; adapter bounds response and treats timeout as unknown. | No staging private destination through the same journal exists. Do not repoint production bot or destination to simulate a private E2E. |
| Alerts | Default-off Slack adapter has 15-minute reservation and bounded timeout; 2xx means endpoint response, not human receipt. | No complete event coverage, independent dead-man, operator acknowledgement or verified destination. Logs are not alerts. |
| Drive | Newspaper route hard-held pending ACL enforcement. | Session-owner listing is not proof of effective app-principal isolation or inherited child permissions. |

## Authorization matrix

| Operation | Current required actor/control | Limitation |
|---|---|---|
| Read admin state, pause/degrade source | Shared admin bearer | Does not prove unique human identity. Source resume is hard-held. |
| Approve/re-review, cancel, propose/confirm successor or unknown finding | Admin bearer, feature gate, same-origin JSON, individual Access JWT | Production Access and two-person independence not externally verified. |
| Manual public send | Above signed identity plus default-off sender/deployment/environment/destination gates | No live send approved here. Source lifecycle rights are not yet linked as mandatory preconditions in every send path. |
| Insert source evidence/version event | Trusted database writer only; record carries asserted actor | No authenticated application endpoint or actual proof of identity; direct D1 access is privileged and must be restricted. |
| Change deployment, schema, secrets or backups | Infrastructure owner | Out of band; not exercised or independently checked. |

## Publication and concurrency

`PUBLICATION_RECREATION_POLICY.md` is the governing conservative matrix. Original parent remains pending but immutably cancelled; a successor is allowed only for a never-claimed cancelled parent after fresh exact-text review and independent confirmation. One parent has at most one successor; no chains, no recreation after any claim/unknown/rejection. Claim reserves a daily slot atomically and rechecks source and approval state. A send that may have reached Telegram remains unknown on timeout, worker interruption or unparseable response. Two-person findings are recorded claims, not independent provider proof. Reconciliation never resends. No Telegram exactly-once guarantee exists.

## Secrets, staging, migrations and recovery

Secrets must stay in the platform's secret store; never place tokens in URLs, reports, logs or source control. Signed assertions and provider bodies are not persisted. A staging bot/chat and Access principals must be separately authorized and positively identified, and staging must technically be unable to address production destinations. The current adapter does not implement such a private path.

Review migrations 0001–0016 and back up the isolated staging database before any authorized application. The new 0016 migration adds immutable evidence, revocation and version records plus audit-log UPDATE/DELETE/replace fences and adverse-event invalidation. It has been exercised only in local SQLite and local Wrangler D1. It can block retention/purge workflows; review operational impact. Do not remove protections or discard history for rollback. Rehearse restore from an independently verified backup in a separately isolated database and confirm `integrity_check`, foreign keys, schema versions, row counts, actor attribution and no production access. A schema rollback may require restoring a backup rather than reversing append-only records; design it with the owner before staging. No backup, restore or remote rollback has been tested.

## Monitoring and incident response

Before activation, an independently hosted dead-man must detect missed scheduler heartbeats even when the Worker, D1 or alert endpoint is down. An operator must acknowledge an incident in an independently auditable system; endpoint 2xx is not an acknowledgement. Define escalation and test missed schedules, job/DLQ backlog, journal unknown/stale/pending, auth failures, source unexpectedly enabled, rights/lifecycle holds, schema mismatch, integration failure and backup/restore failure. For unknown Telegram outcome, preserve records, investigate provider evidence, require independent human review, and do not retry automatically. If source rights or content changes, disable the source, preserve evidence, investigate previous publications and require reviewed correction; do not silently alter historical text.

## Required independent acceptance

Reviewer should examine the exact final Git commit, full diff, tests, migration compatibility, all network-capable code, role assignments and real staged configuration. Findings must be recorded outside this self-authored package. Until evidence and a separate production authorization exist, source collection, all 40 source profiles, external alerts and live publication remain off.
