# Environment variables and secret reference

**Implemented:** disabled examples and an opt-in offline helper. **Configured but not deployed:** `EXAM_HUB_ENV` in illustrative Wrangler env sections. **Planned:** injection of environment-specific provider secrets only when each integration is implemented. **Owner action:** provision and verify access controls later; do not send credentials through chat.

The Phase 0 health Worker requires no variables or credentials. `EXAM_HUB_ENV` is a non-secret selector in the example only; the current Worker ignores it. Future services must require an explicit canonical name and must not default to development or read a generic secret as fallback. Config file paths, user-supplied identifiers and names are not authorization controls.

The examples list the following **names only**, substituting `DEV`, `STAGING` or `PROD` in `EXAM_HUB_<ENV>_...`:

| Suffix | Future use | Handling |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | Separate bot token | Secret |
| `TELEGRAM_CHANNEL_ID` | Separate test/production destination | Sensitive operational configuration; restrict and avoid public logs |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Separate OAuth client if required | Secret |
| `GOOGLE_DRIVE_FOLDER_ID` | Separate project area, not a boundary by itself | Sensitive identifier; store privately |
| `CLOUDFLARE_API_TOKEN` | Deployment credential if needed | Deployment secret, not application runtime secret |
| `AI_API_KEY` | Only after AI is separately approved | Secret |

Database credentials and service account identity are not assumed: Workers/D1 bindings may use provider-managed binding authorization rather than passwords. Add scoped names only after a need is reviewed. Do not pass real secrets as command-line arguments, commit files, print them, or include them in test fixtures. Environment names/variables are not security boundaries; identity and permissions must independently enforce separation. Never validate credentials by echoing them.
