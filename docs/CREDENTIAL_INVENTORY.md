# Credential Inventory — Phase 2B Audit

**Audit method:** Metadata-only GitHub REST API inspection (`/actions/secrets`, `/actions/variables`, `/environments`) on `upsssc360-byte/exam-update-hub` (`2026-12-02T04:48Z`). No secret values were printed, decoded, or exported.

## GitHub Actions Repository Metadata Summary

- **Repository Secrets present:** 17
- **Repository Variables present:** 1 (`CLOUDFLARE_ACCOUNT_ID`)
- **GitHub Environments configured:** 0

## Expected Configuration Inventory (Present / Missing Only)

| Category | Name | Kind | GitHub Metadata | Effective Status | Notes |
|---|---|---|---|---|---|
| Core Telegram | `TELEGRAM_NEWSPAPER_BOT_TOKEN` | Secret | Missing | `not_configured` | Telegram publishing disabled in Phase 2B |
| Core Telegram | `TELEGRAM_NEWSPAPER_CHAT_ID` | Variable | Missing | `not_configured` | Destination disabled |
| Core Telegram | `TELEGRAM_EXAM_ALERT_BOT_TOKEN` | Secret | Missing | `not_configured` | Telegram publishing disabled |
| Core Telegram | `TELEGRAM_EXAM_CHAT_ID` | Variable | Missing | `not_configured` | Destination disabled |
| Core Telegram | `TELEGRAM_STUDY_BOT_TOKEN` | Secret | Missing | `not_configured` | Telegram publishing disabled |
| Core Telegram | `TELEGRAM_STUDY_CHAT_ID` | Variable | Missing | `not_configured` | Destination disabled |
| Core Telegram | `TELEGRAM_ADMIN_BOT_TOKEN` | Secret | Missing | `not_configured` | Telegram publishing disabled |
| Core Telegram | `TELEGRAM_ADMIN_CHAT_ID` | Variable | Missing | `not_configured` | Destination disabled |
| Cloudflare CI | `CLOUDFLARE_ACCOUNT_ID` | Variable | Present | `configured_unverified` | CI scope only; not a Worker runtime secret |
| Cloudflare CI | `CLOUDFLARE_API_TOKEN` | Secret | Present | `configured_unverified` | CI scope only; not automatically transferred to Workers |
| Google Drive | `GOOGLE_SERVICE_ACCOUNT_JSON` | Secret | Present | `configured_unverified` | Verified locally for OAuth2 + Drive `/about`; CI secret unverified |
| Google Drive | `GOOGLE_DRIVE_FOLDER_ID` | Variable | Missing | `not_configured` | Required before Drive folder operations |
| AI Providers | `GEMINI_API_KEY` | Secret | Present | `configured_unverified` | Also `GEMINI_API_KEY_1`, `GEMINI_API_KEY_2`, `AI_API_KEY` present |
| AI Providers | `GROQ_API_KEY` | Secret | Present | `configured_unverified` | Also `GROQ_API_KEY_2` present |
| AI Providers | `OPENROUTER_API_KEY` | Secret | Missing | `not_configured` | Optional provider |
| AI Providers | `OPENAI_API_KEY` | Secret | Missing | `not_configured` | Optional provider |
| News & Social | `NEWS_API_KEY` | Secret | Present | `configured_unverified` | Optional news provider |
| News & Social | `NEWS_DATA_API_KEY` | Secret | Missing | `not_configured` | Optional news provider |
| News & Social | `GNEWS_API_KEY` | Secret | Present | `configured_unverified` | Optional news provider |
| News & Social | `X_API_BEARER_TOKEN` | Secret | Missing | `not_configured` | Optional; requires paid tier approval |
| News & Social | `X_API_KEY` | Secret | Missing | `not_configured` | Optional |
| News & Social | `X_API_SECRET` | Secret | Missing | `not_configured` | Optional |
| News & Social | `X_ACCESS_TOKEN` | Secret | Missing | `not_configured` | Optional |
| Monitoring | `SENTRY_DSN` | Variable | Missing | `not_configured` | Optional |
| Monitoring | `SENTRY_AUTH_TOKEN` | Secret | Missing | `not_configured` | Optional CI upload token |
| Monitoring | `TURNSTILE_SECRET_KEY` | Secret | Missing | `not_configured` | Optional |
| Newspaper Access | `THE_HINDU_EPAPER_CREDENTIAL` | Secret | Missing | `blocked` / `not_configured` | Policy-disabled without written redistribution rights |
| Newspaper Access | `JAGRAN_EPAPER_CREDENTIAL` | Secret | Missing | `blocked` / `not_configured` | Policy-disabled without written redistribution rights |
| Newspaper Access | `HINDUSTAN_EPAPER_CREDENTIAL` | Secret | Missing | `blocked` / `not_configured` | Policy-disabled without written redistribution rights |

### Additional Present Repository Secrets
- `CLOUDFLARE_GLOBAL_API_KEY` (recommend replacing/removing in favor of least-privilege scoped `CLOUDFLARE_API_TOKEN`)
- `GH_PERSONAL_ACCESS_TOKEN`
- `COHERE_API_KEY`, `HF_TOKEN`, `HUGGINGFACE_API_KEY`, `NVIDIA_API_KEY`, `SERPER_API_KEY`
