# Google Drive strategy — not connected

Goal: a dedicated project folder with restricted access, not broad access to a personal drive. Separate temporary items, approved archives and backups; expose only deliberately shared resources.

- `drive.file` limits an app to files created or explicitly opened/shared with it; it is **not** a strict one-folder scope. Test precise access before use.
- A service account is a separate principal and can be granted narrowly scoped access where supported. It cannot own files and has no storage quota. It must use a supported Workspace Shared Drive, or user OAuth to upload on a human user's behalf. Verify role/permissions and any organizational sharing policies in a proof of concept. A dedicated project account may provide clearer isolation for personal Gmail use. Avoid domain-wide delegation by default.
- Never make the entire working folder public by default. A public link exposes its target; a deleted file's Drive link stops working. Prefer original official URLs and direct Telegram delivery when permitted.
- Before automatic deletion, approve retention, validate ownership and scope, perform a dry run, record delivery confirmation and avoid touching unrelated files. Trash and permanent deletion have different recovery/storage consequences; never empty a user's entire trash.
- Backups and records have independent retention; deletion from Drive does not delete Telegram copies or recipients' downloads.

See Google's [Shared drives overview](https://developers.google.com/workspace/drive/api/guides/about-shareddrives).

## Phase 1 isolation design

**Implemented:** documentation only. **Configured but not deployed:** none. **Planned:** distinct per-environment project storage and credential principals. **Owner action:** choose Workspace Shared Drive versus dedicated project account and approve a least-privilege proof of concept; no account is connected in this phase.

Future hierarchy (each environment gets its own independently permissioned root, not merely a subfolder name):

```text
exam-update-hub-{dev|staging|prod}/
  temporary/       # time-limited, never public by default
  approved-archive/ # only permitted student resources
  reports/         # redacted operational reports
  backups/         # only if independently protected and separately retained
```

A folder ID is **not** an access boundary. For supported Workspace Shared Drives, scope the separate service principal and resource roles as narrowly as the platform actually allows; check inherited permissions, sharing restrictions, ownership, and role required for create/delete. A service account has no storage quota and cannot own personal My Drive files. For personal Google accounts, a dedicated project account plus per-app `drive.file` user OAuth can reduce exposure, but `drive.file` is app/file-scoped, not a strict one-folder grant. Test selection/creation, listing, uploading and trash behavior using synthetic files. Do not grant access to the owner's entire personal Drive. Avoid domain-wide delegation.

Required isolation test before enablement: attempt access to the intended project location **and** unrelated personal and other-environment locations using the selected identity; verify denial for the latter, including inherited access. Record principal type, scope, observed permission and date without credentials or personal file identifiers. Negative tests must use a controlled fixture, not private user files. Do not claim isolation based on configuration names alone.

No public folder sharing by default. Prefer authorized official links or direct Telegram attachments where rights permit. Temporary cleanup must use an explicit allowlist, dry run, minimum age, successful-delivery confirmation and an auditable decision; never empty global trash. Trash behavior and permanent deletion differ; deletion breaks Drive links and does not erase downloaded or Telegram copies. Archive and independent backup retention require separate owner approval and restore testing. Access logs are planned, subject to account/provider capabilities; they are not currently active. Sources checked 2026-12-01: [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [Shared drives](https://developers.google.com/workspace/drive/api/guides/about-shareddrives).
