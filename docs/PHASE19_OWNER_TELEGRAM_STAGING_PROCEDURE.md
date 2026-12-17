# PHASE 19 — OWNER-RUN PRIVATE TELEGRAM STAGING PROCEDURE

**Purpose:** close blocker **B-05** (private Telegram staging + H-2 ambiguous-delivery evidence) from `docs/PHASE19_BLOCKER_REGISTER.md`.
**Why owner-run:** no bot token or chat exists in this environment, none may be created here, and **tokens must never be pasted into chat, files, screenshots or git URLs**. The public channel `@examupdatehub1` is **never** used for tests.
**Authorization:** proceed only after you explicitly decide to configure staging. Public publishing stays disabled throughout.

## 1. Create a PRIVATE staging bot (5 minutes)

1. In Telegram, open **@BotFather** → `/newbot` → name it e.g. `Exam Hub Staging Bot` (username must end in `test`/`staging`, e.g. `examhub_staging_test_bot`).
2. BotFather returns a token (`123456:ABC-DEF…`). **Copy it straight into your secret store — not into chat, not into files in the repo.**
3. `/setprivacy` → disable not required; `/setjoingroups` → **Prevent** adding to groups.

## 2. Create a PRIVATE test chat

1. Open your new bot → `/start`.
2. Create a **private group** (or use your Saved Messages / a 1:1 chat with the bot) — e.g. “Exam Hub Staging (private)” with only you + the bot.
3. Get the chat id: send a message in the chat, then (as owner, on your machine):

```bash
curl -s "https://api.telegram.org/bot$STAGING_TOKEN/getUpdates" | python3 -c \
  "import json,sys; d=json.load(sys.stdin); print(d['result'][-1]['message']['chat']['id'])"
```

Record the chat id. Verify the chat is **not** a public channel: `getChat` must show `type` = `private`/`group`/`supergroup`, never `channel`.

## 3. Configure staging on the STAGING worker only (never production)

On your machine, with the Cloudflare token from the Phase E procedure:

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN          # paste from secret store (prompted)
npx wrangler secret put TELEGRAM_CHAT_ID            # the private chat id
# enable ONLY the staging-safe flags in the staging environment:
#   PUBLICATION_SENDER_ENABLED=true  (staging env only)
#   PUBLICATION_SENDER_DEPLOYMENT_VERIFIED=true
npx wrangler secret list | grep TELEGRAM            # names only, values never shown
```

**Never** set these on a production worker during this phase.

## 4. Verify identities (bot + chat) before any test message

```bash
curl -s "https://api.telegram.org/bot$STAGING_TOKEN/getMe"      # username must be YOUR staging bot
curl -s "https://api.telegram.org/bot$STAGING_TOKEN/getChat?chat_id=$STAGING_CHAT_ID" \
  | python3 -c "import json,sys; c=json.load(sys.stdin)['result']; print(c['type'], c.get('title',''))"
```

Both must match what you created. Record username + chat type/title (token never recorded).

## 5. Test matrix (staging chat only — every result recorded)

| # | Test | How | Pass criteria |
|---|---|---|---|
| 1 | Authorized send | approve one staged publication via the normal durable path | exactly **one** message in the private chat; journal `pending→sending→sent` with `external_message_id` |
| 2 | Duplicate prevention | re-submit the same publication / trigger send twice | second attempt blocked by UNIQUE journal constraint + attempt uniqueness; **still exactly one message** |
| 3 | Timeout / ambiguous delivery | cut the network mid-send (or use the test hook that simulates a provider timeout) | journal → `unknown`, **no automatic resend**, health flag shown; dashboard never shows `sent` |
| 4 | Safe retry after ambiguity | issue an authenticated observation for the ambiguous row | resolves per policy with a recorded actor; **no blind retry** |
| 5 | 429 / rate limit | (provider-side, if it occurs) | rejected, no auto-retry in the same window |
| 6 | Correction / retraction | run a successor/cancellation workflow on a staged row | old message withdrawn/annotated per policy; new message sent once; journal history keeps both events (append-only) |
| 7 | Failed publication + recovery | simulate send failure (invalid chat id on a throwaway test) | journal `rejected`/`unknown` with reason; recovery procedure from runbook restores a clean state; **no public channel touched** |
| 8 | Unauthorized publication | attempt send with approvals disabled / wrong identity | `503 PUBLICATION_SENDER_NOT_ENABLED` or `401 REVIEW_IDENTITY_REQUIRED`; **zero messages** |

## 6. H-2 (direct-retry semantics) evidence

During tests 3–4, capture: Telegram API response for the timed-out call (if observable), the resulting journal state, and whether any second network call occurred. This is the evidence Phase 5 H-2 requires — record it verbatim (no token) in your staging report.

## 7. Hard rules during staging

- Public channel `@examupdatehub1` / any `channel` chat: **zero messages**.
- Tokens: secret store → `wrangler secret put` prompt only; `unset` afterwards; never in repo, logs, reports or screenshots.
- Staging flags on the **staging worker only**; production stays blocked (Phase J).
- If any test would send outside the private chat → stop and re-check step 2.

## Evidence to return

bot username · chat type/title · test-matrix results (8 rows) · journal state transitions observed · duplicate count (must be 1) · ambiguity row state + retry count (must be 0 automatic) · H-2 observation notes · confirmation `getUpdates` shows no other chats · `wrangler secret list` names only.
