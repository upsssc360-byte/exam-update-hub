# Telegram Setup & Secure Token Replacement Runbook (`@examupdatehub1`)

## Credential Policy & Rotation

1. **Previously exposed Telegram bot tokens are compromised.** Never reuse, print, commit, or pass any token in CLI arguments, chat, logs, or source code.
2. Revoke the exposed token in `@BotFather` (`/revoke`) and generate a fresh replacement token.
3. **Scope separation:** GitHub Actions secrets (`github_actions`) are available only to CI workflows and do **not** populate Cloudflare Worker runtime secrets (`cloudflare_runtime`). Configure both independently.

## Step 1 — GitHub Actions Secret & Variable (Owner Terminal)

> For full step-by-step setup without `gh` CLI (including `TELEGRAM_MONITOR_CHAT_ID` discovery), see [`docs/OWNER_SETUP_WIZARD.md`](OWNER_SETUP_WIZARD.md).

```bash
gh auth status
gh secret set TELEGRAM_EXAM_ALERT_BOT_TOKEN --repo upsssc360-byte/exam-update-hub
gh variable set TELEGRAM_EXAM_CHAT_ID --body "@examupdatehub1" --repo upsssc360-byte/exam-update-hub
gh variable set TELEGRAM_MONITOR_CHAT_ID --body "<PRIVATE_GROUP_ID>" --repo upsssc360-byte/exam-update-hub
gh secret list --repo upsssc360-byte/exam-update-hub
gh variable list --repo upsssc360-byte/exam-update-hub
```

## Step 2 — Cloudflare Worker Runtime Secrets (Separate Environment Scope)

```bash
npx wrangler secret put TELEGRAM_EXAM_ALERT_BOT_TOKEN --env staging --config apps/cloudflare/wrangler.jsonc
npx wrangler secret put ADMIN_API_TOKEN --env staging --config apps/cloudflare/wrangler.jsonc
# Optional AI providers (only if AI verification is enabled):
# npx wrangler secret put GEMINI_API_KEY --env staging --config apps/cloudflare/wrangler.jsonc
# npx wrangler secret put GROQ_API_KEY --env staging --config apps/cloudflare/wrangler.jsonc
```

## Step 3 — Bot Permissions, Manual Approval & Dry-Run

1. Add the bot as **Administrator** of `@examupdatehub1` with **`Post Messages`** (`can_post_messages`) enabled.
2. Run `validateBotAndChannelPermissions` (`getMe`, `getChat`, `getChatMember` — read-only, zero messages sent).
3. Manual approval workflow: discovered updates enter `VERIFICATION_PENDING` -> operator reviews/edits Hindi summary in Console -> `/api/admin/updates/:id/approve` -> `publishUpdateToTelegram(..., { dryRun: true })` validates 4096-char HTML formatting and duplicate hashing before any authorized live send.
4. Network timeouts during live `sendMessage` record `delivery_status = 'unknown'` (`ambiguous_unknown`); reconcile channel state before manual replay.
