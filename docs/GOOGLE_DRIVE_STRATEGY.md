# Google Drive strategy — not connected

Goal: a dedicated project folder with restricted access, not broad access to a personal drive. Separate temporary items, approved archives and backups; expose only deliberately shared resources.

- `drive.file` limits an app to files created or explicitly opened/shared with it; it is **not** a strict one-folder scope. Test precise access before use.
- A service account is a separate principal and can be granted narrowly scoped access where supported. It cannot own files and has no storage quota. It must use a supported Workspace Shared Drive, or user OAuth to upload on a human user's behalf. Verify role/permissions and any organizational sharing policies in a proof of concept. A dedicated project account may provide clearer isolation for personal Gmail use. Avoid domain-wide delegation by default.
- Never make the entire working folder public by default. A public link exposes its target; a deleted file's Drive link stops working. Prefer original official URLs and direct Telegram delivery when permitted.
- Before automatic deletion, approve retention, validate ownership and scope, perform a dry run, record delivery confirmation and avoid touching unrelated files. Trash and permanent deletion have different recovery/storage consequences; never empty a user's entire trash.
- Backups and records have independent retention; deletion from Drive does not delete Telegram copies or recipients' downloads.

See Google's [Shared drives overview](https://developers.google.com/workspace/drive/api/guides/about-shareddrives).
