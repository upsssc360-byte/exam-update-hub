# Telegram Setup & Secure Token Replacement Runbook (`@examupdatehub1`)

## Credential Security Rules

1. **Never reuse, print, commit, or pass in CLI arguments** any previously exposed Telegram bot token.
2. Revoke the exposed bot token in `@BotFather` (`/revoke`) and generate a fresh replacement token.
3. GitHub Actions secrets and Cloudflare Worker runtime secrets are **independent scopes** — setting a GitHub secret does not automatically configure the Cloudflare Worker.

## Step 1 — GitHub Actions Secret & Variable (Owner Terminal)

Verify authentication, set the replacement token interactively (terminal prompts securely without echoing to shell history or logs), and configure the channel variable:

```bash
gh auth status
gh secret set TELEGRAM_EXAM_ALERT_BOT_TOKEN --repo upsssc360-byte/exam-update-hub
gh variable set TELEGRAM_EXAM_CHAT_ID --body "@examupdatehub1" --repo upsssc360-byte/exam-update-hub
gh secret list --repo upsssc360-byte/exam-update-hub
gh variable list --repo upsssc360-byte/exam-update-hub
```

## Step 2 — Cloudflare Worker Runtime Secrets (Separate Environment Scope)

Configure staging and production Workers independently via Wrangler interactive prompts:

```bash
npx wrangler secret put TELEGRAM_EXAM_ALERT_BOT_TOKEN --env staging
npx wrangler secret put ADMIN_API_TOKEN --env staging
```

## Step 3 — Channel Permissions & Dry-Run Verification

1. Add the bot as an **Administrator** of `@examupdatehub1` with **`Post Messages`** permission enabled.
2. Run `validateBotAndChannelPermissions` (uses read-only `getMe`, `getChat`, and `getChatMember` without sending any public message).
3. Run `publishUpdateToTelegram(..., { dryRun: true })` to verify template rendering and duplicate-delivery hashing before any live send is authorized.
