# TELEGRAM STAGING PREVIEW REPORT

**Date:** 2026-12-16 · **Branch:** `feat/final-system-integration` @ `d96b133dcb0c3f4c09b4ff4ad50def0bd467f1cb`
**Result: PREVIEW RENDERED LOCALLY — NO MESSAGE SENT. Private staging E2E NOT VERIFIED (blocked: configuration absent).**

## 1. Bot identity and staging chat verification — what exists

Checked (all negative — nothing guessed, nothing invented):

| Check | Result |
|---|---|
| `TELEGRAM_EXAM_ALERT_BOT_TOKEN` / `TELEGRAM_EXAM_CHAT_ID` (and newspaper/study/admin/monitoring variants) in process env | **not set** |
| `.env` in repo / `.dev.vars` (local Worker) | `.env` absent; `.dev.vars` contains only `ADMIN_API_TOKEN` and `REVIEW_APPROVAL_ENABLED` (both local, gitignored) |
| Any verified private staging chat recorded in config | **none** |
| Public channel target on landing page (`@examupdatehub1`) | exists as display text only — **public sends are prohibited before release gates pass and were not attempted** |

Because no verified private staging bot identity and no verified private chat ID exist, **no Telegram API call was made, no message ID exists, and none is fabricated.** A chat ID was never guessed; the public channel was never used.

## 2. What was produced instead — genuine local preview via the actual renderer

Rendered with the repository's production code (no hand-written imitation):

| Preview | Source of truth | Output |
|---|---|---|
| `template-new-recruitment` | `apps/cloudflare/src/telegram/templates.ts` → `renderTelegramPostHtml` (`new_recruitment`, parse_mode HTML) | `/home/user/phase9-runtime/telegram-preview/template-new-recruitment.html` + `shots/tg-template-new-recruitment.png` |
| `template-admit-card` | same renderer, `admit_card` kind | `template-admit-card.html` + `shots/tg-template-admit-card.png` |
| `reviewed-text-transport` | exact durable-journal transport format (`reviewed_text` verbatim, `link_preview_options.is_disabled=true`, plain text — `telegram/reviewed_text_transport.ts`) | `reviewed-text-transport.html` + `shots/tg-reviewed-text-transport.png` |
| `formatting-target-sample` | mission structured sample (bold header, italic source, labels, apply link) escaped via `escapeTelegramHtml` | `formatting-target-sample.html` + `shots/tg-formatting-target-sample.png` |

- Every preview is prefixed **`STAGING PREVIEW — NOT OFFICIAL`** and suffixed with "Local preview only. No Telegram message was sent."
- Renderer chain used esbuild bundle of the real TS module (`render-preview.ts` → `render-preview.mjs`); JSON catalogue: `/home/user/phase9-runtime/telegram-preview/previews.json`.
- Formatting verified in headless-Chromium screenshots: bold headers, Hindi text, label/value rows, links, separators render correctly; the transport preview shows the plain-text experience students would receive.

## 3. Exact missing staging configuration (blocker)

To complete the mandatory private staging E2E, the owner must provide and authorize:

1. **A dedicated staging bot token** for a bot that is NOT the production public-channel bot (owner creates via @BotFather; token stored as a secret — never pasted in chat, never committed).
2. **A verified private staging chat ID** (numeric, e.g. `-100…`): the owner adds the staging bot to a private group/channel used only for tests, and reads the ID from the bot's `getUpdates` — never guessed, never a public channel.
3. Written authorization to send clearly-labelled test messages to that chat.
4. Local/worker configuration: `TELEGRAM_EXAM_ALERT_BOT_TOKEN` (staging bot) + `TELEGRAM_EXAM_CHAT_ID` (private staging chat) as secrets; sender remains default-off (`PUBLICATION_SENDER_ENABLED` unset until release gates pass).

## 4. Planned E2E procedure once configuration exists (not yet executed)

1. Verify identity live: `getMe` (bot username) and confirm the chat via `getChat` — record both in this report.
2. Create a real journal intent for a synthetic fixture through the approval path with an individual reviewer identity.
3. Send the labelled `STAGING PREVIEW — NOT OFFICIAL` message using the production template/transport.
4. Capture the Telegram API JSON response and `result.message_id` — recorded here verbatim when it happens (no ID exists today).
5. Verify: journal row transitions with the real `external_message_id`; dashboard Publication Journal shows it; message link `https://t.me/<bot>/<message_id>` opens; formatting matches §2 screenshots.
6. Exercise ambiguous/timeout/stale-worker controls against the staging chat; confirm no blind resend.

## 5. Journal verification status (current)

- Local journal shows all five states created through legitimate fenced transitions (pending/sending/sent/rejected/unknown), integrity **PROTECTED (9/9 guards)**, health flags raised for aged-pending/stale-sending/unknown/rejected.
- **No journal row references a real Telegram message** — `external_message_id` values visible (`78010`, `78011`) belong to clearly-labelled synthetic fixtures in the local demo database, not to live sends.
- Delivery confirmation, duplicate-prevention and retry-block behavior were displayed on the dashboard and exercised in the automated suites (249 Node tests), not against live Telegram.
