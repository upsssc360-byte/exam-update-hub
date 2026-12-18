/**
 * Phase 1 + Phase 3 Callback Handler: Private Telegram AI Admin Bot
 * Strictly locked to Admin ID 1138783169 (@Agrikrishna / Krishna Singh).
 *
 * Capabilities:
 * - Natural Hinglish/Hindi/English agentic control via Gemini/Groq tool router.
 * - Live status & portal health inspection from D1.
 * - Dynamic portal management (add / update URL / pause / resume / live scan) in D1 `live_portals`.
 * - Manual Photo or PDF -> AI Hindi summary -> 1-tap Preview -> Publish to @examupdatehubindia (-1005651900575).
 * - Watchdog 1-tap URL switch & Nightly Code Doctor 1-tap PR Merge + Auto-Deploy.
 */

import type { LiveD1Database, ModelAEnv } from './model_a_monitor';
import {
  ensureAgentTables,
  getActiveGeminiModels,
  getActiveGroqModels,
  isKeyInCooldown,
  markKeyCooldown,
} from './self_healing';

export const AUTHORIZED_ADMIN_ID = 1138783169;
const DEFAULT_GROUP_CHAT_ID = '-1005651900575';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface AdminBotEnv extends ModelAEnv {
  ADMIN_API_TOKEN?: string;
  TELEGRAM_ADMIN_CHAT_ID?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  GH_PERSONAL_ACCESS_TOKEN?: string;
}

interface TelegramUpdate {
  message?: {
    message_id: number;
    from?: { id: number; username?: string; first_name?: string };
    chat: { id: number; type: string };
    text?: string;
    caption?: string;
    photo?: Array<{ file_id: string; file_size?: number }>;
    document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
  };
  callback_query?: {
    id: string;
    from: { id: number; username?: string };
    message?: { message_id: number; chat: { id: number } };
    data?: string;
  };
}

interface AgentAction {
  action:
    | 'get_status'
    | 'list_portals'
    | 'add_portal'
    | 'update_portal_url'
    | 'toggle_portal'
    | 'scan_now'
    | 'draft_post'
    | 'chat';
  reply?: string;
  filter?: string;
  portal_id?: string;
  org?: string;
  url?: string;
  tier?: number;
  enabled?: boolean;
  headline?: string;
  bullets?: string[];
}

const ADMIN_AGENT_SYSTEM_PROMPT = `You are the private AI Operations Agent for Exam Update Hub (@examupdatehubindia), talking ONLY to owner Krishna Singh (@Agrikrishna) in natural, concise Hinglish.

Analyze the user's message and return STRICT JSON ONLY (no markdown code fences):
{
  "action": "get_status" | "list_portals" | "add_portal" | "update_portal_url" | "toggle_portal" | "scan_now" | "draft_post" | "chat",
  "reply": "Short friendly Hinglish reply when action is chat",
  "filter": "all | failing | paused | tier1 | <keyword>",
  "portal_id": "lowercase_snake_id",
  "org": "Short Board Name (e.g. UPPSC)",
  "url": "https://...",
  "tier": 1 | 2 | 3,
  "enabled": true | false,
  "headline": "Crisp Hindi headline (for draft_post)",
  "bullets": ["Short Hindi bullet 1", "Short Hindi bullet 2"]
}

Rules:
- Status / kitne notices / system kaisa chal raha hai / health check -> action="get_status".
- Kaunse portals down/fail/paused/active hain -> action="list_portals" with filter="failing"|"paused"|"tier1"|"all".
- Nayi website add karni hai -> action="add_portal" with org, url, portal_id (derived from org), tier (default 1 for UP/central, 2 otherwise).
- Kisi website ka URL badalna hai -> action="update_portal_url" with portal_id (or org) and url.
- Kisi portal ko band/pause/chalu/resume karna hai -> action="toggle_portal" with portal_id (or org) and enabled=false/true.
- Kisi website ko abhi turant scan/test karna hai -> action="scan_now" with portal_id (or url).
- Group (@examupdatehubindia) me koi text update post karna hai -> action="draft_post" with Hindi headline and 2-3 crisp Hindi bullets.
- General question / greeting / advice -> action="chat" with a helpful Hinglish reply.`;

const MEDIA_SUMMARY_PROMPT = `आप @examupdatehubindia के अनुभवी हिंदी एडमिन हैं।
संलग्न आधिकारिक परीक्षा नोटिस (इमेज या PDF) को ध्यान से पढ़कर केवल JSON लौटाएं:
{"headline": "1 स्पष्ट और दमदार हिंदी शीर्षक", "bullets": ["मुख्य तथ्य 1", "मुख्य तथ्य 2", "मुख्य तथ्य 3"]}
नियम: कोई भी तारीख या संख्या अपनी तरफ से न गढ़ें; चेतावनी (⚠️) या disclaimer न लिखें।`;

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function parseJsonObject<T>(raw: string): T | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  const fenced = cleaned.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
  if (fenced) cleaned = fenced[1];
  else {
    const brace = cleaned.match(/\{[\s\S]*\}/);
    if (brace) cleaned = brace[0];
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return null;
  }
}

async function tgApi(token: string, method: string, payload: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return (await resp.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function replyAdmin(
  token: string,
  chatId: number,
  text: string,
  inlineKeyboard?: Array<Array<{ text: string; callback_data: string }>>,
): Promise<boolean> {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text: text.slice(0, 4000),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };
  if (inlineKeyboard && inlineKeyboard.length > 0) {
    payload.reply_markup = { inline_keyboard: inlineKeyboard };
  }
  const res = await tgApi(token, 'sendMessage', payload);
  if (res?.ok === true) return true;
  // Retry without HTML parse_mode in case of malformed tags
  const plain: Record<string, unknown> = {
    chat_id: chatId,
    text: text.replace(/<[^>]+>/g, '').slice(0, 4000),
    disable_web_page_preview: true,
  };
  if (inlineKeyboard && inlineKeyboard.length > 0) {
    plain.reply_markup = { inline_keyboard: inlineKeyboard };
  }
  const retry = await tgApi(token, 'sendMessage', plain);
  return retry?.ok === true;
}

async function recordWebhookEvent(
  db: LiveD1Database,
  info: Record<string, unknown>,
): Promise<void> {
  try {
    const expiresAt = Math.floor(Date.now() / 1000) + 7 * 86400;
    await db
      .prepare('INSERT OR REPLACE INTO ai_model_state (state_key, value_json, expires_at) VALUES (?, ?, ?)')
      .bind('webhook:last_event', JSON.stringify({ ts: new Date().toISOString(), ...info }), expiresAt)
      .run();
  } catch {
    // non-fatal telemetry
  }
}

function fastRouteCommand(text: string): AgentAction | null {
  const low = text.trim().toLowerCase();
  if (/^(\/start|\/help|help|hi|hello|hey|namaste|menu)\b/.test(low) && low.length <= 32) {
    return {
      action: 'chat',
      reply: [
        '👋 <b>Namaste Krishna!</b> Exam Update Hub AI Agent live hai.',
        '',
        '■ <code>status batao</code> — Live system &amp; portals report',
        '■ <code>failing portals</code> — Down/blocked portals list',
        '■ <code>UPPSC scan karo</code> — Kisi bhi website ka turant scan',
        '■ <code>naya portal add karo: https://...</code> — Nayi site add',
        '■ <b>Direct Photo ya PDF bhejein</b> — AI Hindi summary + 1-tap post to @examupdatehubindia',
      ].join('\n'),
    };
  }
  if (/^\/status\b/.test(low) || (/\b(status|health|report)\b/.test(low) && low.length <= 48 && !/https?:\/\//.test(low))) {
    return { action: 'get_status' };
  }
  if (/^\/portals\b/.test(low) || /^(failing|down|paused|tier1|active)\s*(portals?|sites?|websites?)?$/.test(low)) {
    const filter = low.includes('fail') || low.includes('down')
      ? 'failing'
      : low.includes('pause')
        ? 'paused'
        : low.includes('tier1')
          ? 'tier1'
          : 'all';
    return { action: 'list_portals', filter };
  }
  return null;
}

async function callAiJson<T>(
  env: AdminBotEnv,
  db: LiveD1Database,
  systemPrompt: string,
  userText: string,
  media?: { mimeType: string; bytes: Uint8Array },
): Promise<T | null> {
  const geminiKeys = [env.GEMINI_API_KEY, env.GEMINI_API_KEY_1, env.GEMINI_API_KEY_2]
    .map((k) => (k ?? '').trim())
    .filter((k, i, a) => k.length > 0 && a.indexOf(k) === i);

  for (const key of geminiKeys) {
    if (await isKeyInCooldown(db, 'gemini', key)) continue;
    const models = await getActiveGeminiModels(db, key);
    for (const model of models.slice(0, 2)) {
      const parts: Record<string, unknown>[] = [{ text: userText }];
      if (media && media.bytes.byteLength <= 4 * 1024 * 1024) {
        parts.push({ inlineData: { mimeType: media.mimeType, data: bytesToBase64(media.bytes) } });
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
            signal: ctrl.signal,
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: 'user', parts }],
              generationConfig: { temperature: 0.2, maxOutputTokens: 500, responseMimeType: 'application/json' },
            }),
          },
        );
        if (resp.status === 429) {
          await markKeyCooldown(db, 'gemini', key, 45);
          break;
        }
        if (!resp.ok) continue;
        const body = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const out = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
        const parsed = parseJsonObject<T>(out);
        if (parsed) return parsed;
      } catch {
        continue;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  if (!media) {
    const groqKeys = [env.GROQ_API_KEY, env.GROQ_API_KEY_2]
      .map((k) => (k ?? '').trim())
      .filter((k, i, a) => k.length > 0 && a.indexOf(k) === i);
    for (const key of groqKeys) {
      if (await isKeyInCooldown(db, 'groq', key)) continue;
      const models = await getActiveGroqModels(db, key);
      for (const model of models.slice(0, 2)) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 8000);
        try {
          const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'User-Agent': UA },
            signal: ctrl.signal,
            body: JSON.stringify({
              model,
              temperature: 0.2,
              max_tokens: 500,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userText },
              ],
            }),
          });
          if (resp.status === 429) {
            await markKeyCooldown(db, 'groq', key, 45);
            break;
          }
          if (!resp.ok) continue;
          const body = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const parsed = parseJsonObject<T>(body.choices?.[0]?.message?.content ?? '');
          if (parsed) return parsed;
        } catch {
          continue;
        } finally {
          clearTimeout(timer);
        }
      }
    }
  }
  return null;
}

function formatGroupCaption(headline: string, bullets: string[]): string {
  const lines = [`🌀 <b>${escapeHtml(headline)}</b>`];
  if (bullets.length > 0) {
    lines.push('');
    for (const b of bullets.slice(0, 3)) {
      const clean = b.replace(/^[\s■•\-*]+/, '').trim();
      if (clean) lines.push(`■ ${escapeHtml(clean)}`);
    }
  }
  lines.push('', '<blockquote>https://t.me/examupdatehubindia</blockquote>');
  return lines.join('\n').slice(0, 1024);
}

async function downloadTelegramFile(token: string, fileId: string): Promise<Uint8Array | null> {
  const meta = await tgApi(token, 'getFile', { file_id: fileId });
  const filePath = (meta?.result as { file_path?: string } | undefined)?.file_path;
  if (!filePath) return null;
  try {
    const resp = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`);
    if (!resp.ok) return null;
    return new Uint8Array(await resp.arrayBuffer());
  } catch {
    return null;
  }
}

async function handleMediaMessage(
  env: AdminBotEnv,
  db: LiveD1Database,
  token: string,
  chatId: number,
  mediaType: 'photo' | 'document',
  fileId: string,
  mimeType: string,
  userHint: string,
): Promise<void> {
  const bytes = await downloadTelegramFile(token, fileId);
  let headline = userHint || 'आधिकारिक परीक्षा अपडेट';
  let bullets: string[] = [];

  if (bytes) {
    const ai = await callAiJson<{ headline?: string; bullets?: string[] }>(
      env,
      db,
      MEDIA_SUMMARY_PROMPT,
      userHint ? `एडमिन निर्देश: ${userHint}` : 'इस आधिकारिक नोटिस का सटीक हिंदी शीर्षक और 2-3 मुख्य बिंदु लिखें।',
      { mimeType, bytes },
    );
    if (ai?.headline) {
      headline = ai.headline;
      bullets = Array.isArray(ai.bullets) ? ai.bullets.map(String) : [];
    }
  }

  const caption = formatGroupCaption(headline, bullets);
  const draftId = crypto.randomUUID().slice(0, 10);
  await db
    .prepare('INSERT INTO admin_drafts (id, media_type, file_id, caption) VALUES (?, ?, ?, ?)')
    .bind(draftId, mediaType, fileId, caption)
    .run();

  const keyboard = [
    [
      { text: '✅ Post to @examupdatehubindia', callback_data: `post_draft:${draftId}` },
      { text: '❌ Cancel', callback_data: `cancel_draft:${draftId}` },
    ],
  ];

  if (mediaType === 'photo') {
    await tgApi(token, 'sendPhoto', {
      chat_id: chatId,
      photo: fileId,
      caption: `<b>Preview:</b>\n\n${caption}`.slice(0, 1024),
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: keyboard },
    });
  } else {
    await tgApi(token, 'sendDocument', {
      chat_id: chatId,
      document: fileId,
      caption: `<b>Preview:</b>\n\n${caption}`.slice(0, 1024),
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: keyboard },
    });
  }
}

async function handleCallback(
  env: AdminBotEnv,
  db: LiveD1Database,
  token: string,
  cb: NonNullable<TelegramUpdate['callback_query']>,
): Promise<void> {
  const data = cb.data ?? '';
  const chatId = cb.message?.chat.id ?? AUTHORIZED_ADMIN_ID;
  const groupChatId = (env.TELEGRAM_EXAM_CHAT_ID ?? DEFAULT_GROUP_CHAT_ID).trim();

  if (data.startsWith('post_draft:')) {
    const id = data.slice('post_draft:'.length);
    const draft = await db
      .prepare('SELECT media_type, file_id, caption FROM admin_drafts WHERE id = ? LIMIT 1')
      .bind(id)
      .first<{ media_type: string; file_id: string; caption: string }>();
    if (!draft) {
      await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Draft expire/delete ho chuka hai.' });
      return;
    }
    let res: Record<string, unknown> | null = null;
    if (draft.media_type === 'photo' && draft.file_id) {
      res = await tgApi(token, 'sendPhoto', {
        chat_id: groupChatId,
        photo: draft.file_id,
        caption: draft.caption,
        parse_mode: 'HTML',
      });
    } else if (draft.media_type === 'document' && draft.file_id) {
      res = await tgApi(token, 'sendDocument', {
        chat_id: groupChatId,
        document: draft.file_id,
        caption: draft.caption,
        parse_mode: 'HTML',
      });
    } else {
      res = await tgApi(token, 'sendMessage', {
        chat_id: groupChatId,
        text: draft.caption,
        parse_mode: 'HTML',
      });
    }
    await db.prepare('DELETE FROM admin_drafts WHERE id = ?').bind(id).run();
    const ok = res?.ok === true;
    await tgApi(token, 'answerCallbackQuery', {
      callback_query_id: cb.id,
      text: ok ? 'Group me post ho gaya!' : 'Post fail ho gaya.',
    });
    await replyAdmin(token, chatId, ok ? '✅ <b>@examupdatehubindia</b> me post ho gaya!' : '❌ Telegram post fail hua.');
    return;
  }

  if (data.startsWith('cancel_draft:')) {
    const id = data.slice('cancel_draft:'.length);
    await db.prepare('DELETE FROM admin_drafts WHERE id = ?').bind(id).run();
    await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Cancel kar diya.' });
    await replyAdmin(token, chatId, '🗑️ Draft cancel kar diya gaya.');
    return;
  }

  if (data.startsWith('apply_url:')) {
    const pid = data.slice('apply_url:'.length);
    const alert = await db
      .prepare('SELECT suggested_url FROM watchdog_alerts WHERE portal_id = ? LIMIT 1')
      .bind(pid)
      .first<{ suggested_url?: string }>();
    const newUrl = (alert?.suggested_url ?? '').trim();
    if (!newUrl) {
      await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Suggested URL nahi mila.' });
      return;
    }
    await db
      .prepare("UPDATE live_portals SET url = ?, enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
      .bind(newUrl, pid)
      .run();
    await db.prepare('UPDATE live_portal_health SET consecutive_failures = 0, last_error = "" WHERE portal_id = ?').bind(pid).run();
    await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'URL update ho gaya!' });
    await replyAdmin(token, chatId, `✅ Portal <code>${escapeHtml(pid)}</code> ka URL update ho gaya:\n${escapeHtml(newUrl)}`);
    return;
  }

  if (data.startsWith('pause_portal:')) {
    const pid = data.slice('pause_portal:'.length);
    await db.prepare('UPDATE live_portals SET enabled = 0 WHERE id = ?').bind(pid).run();
    await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Portal pause kar diya.' });
    await replyAdmin(token, chatId, `⏸️ Portal <code>${escapeHtml(pid)}</code> pause kar diya gaya.`);
    return;
  }

  if (data.startsWith('merge_pr:')) {
    const prNum = data.slice('merge_pr:'.length).replace(/[^0-9]/g, '');
    const gh = (env.GH_PERSONAL_ACCESS_TOKEN ?? '').trim();
    if (!prNum || !gh) {
      await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'GitHub token missing hai.' });
      return;
    }
    const mergeResp = await fetch(
      `https://api.github.com/repos/upsssc360-byte/exam-update-hub/pulls/${prNum}/merge`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${gh}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': UA,
        },
        body: JSON.stringify({ merge_method: 'squash' }),
      },
    );
    if (mergeResp.ok) {
      await fetch(
        'https://api.github.com/repos/upsssc360-byte/exam-update-hub/actions/workflows/deploy-production.yml/dispatches',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${gh}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
            'User-Agent': UA,
          },
          body: JSON.stringify({
            ref: 'main',
            inputs: { apply_migrations: false, sync_worker_secrets: false, deploy_worker: true, verify_telegram: true },
          }),
        },
      ).catch(() => undefined);
      await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: `PR #${prNum} merged!` });
      await replyAdmin(token, chatId, `✅ <b>PR #${prNum} merge ho gaya</b> aur Cloudflare production auto-deploy trigger kar diya gaya hai!`);
    } else {
      await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: `Merge failed (${mergeResp.status})` });
      await replyAdmin(token, chatId, `❌ PR #${prNum} merge nahi ho saka (HTTP ${mergeResp.status}).`);
    }
    return;
  }

  if (data.startsWith('ignore_pr:')) {
    await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Ignored.' });
    await replyAdmin(token, chatId, '👍 Theek hai, PR ignore kar diya gaya.');
  }
}

export async function handleTelegramWebhook(
  request: Request,
  env: AdminBotEnv,
  ctx?: { waitUntil(promise: Promise<unknown>): void },
): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }
  const expectedSecret = (env.TELEGRAM_WEBHOOK_SECRET ?? '').trim();
  if (expectedSecret) {
    const got = (request.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '').trim();
    if (got !== expectedSecret) {
      return new Response('Forbidden', { status: 403 });
    }
  }

  const token = (env.TELEGRAM_EXAM_ALERT_BOT_TOKEN ?? '').trim();
  const db = env.DB as LiveD1Database | undefined;
  if (!token || !db || typeof db.prepare !== 'function') {
    return Response.json({ ok: true });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return Response.json({ ok: true });
  }

  const work = processTelegramUpdate(env, db, token, update).catch(async (err: unknown) => {
    const reason = err instanceof Error ? err.message.slice(0, 120) : 'unknown_error';
    await recordWebhookEvent(db, { outcome: 'error', reason });
    const chatId = update.message?.chat.id ?? update.callback_query?.message?.chat.id;
    const adminId = Number((env.TELEGRAM_ADMIN_CHAT_ID ?? String(AUTHORIZED_ADMIN_ID)).trim()) || AUTHORIZED_ADMIN_ID;
    const senderId = update.message?.from?.id ?? update.callback_query?.from?.id;
    if (chatId && senderId === adminId && (update.message?.chat.type === 'private' || Boolean(update.callback_query))) {
      await replyAdmin(token, chatId, '⚠️ Temporary error aaya, kripya 2 second baad dobara bhejein.');
    }
  });

  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(work);
    return Response.json({ ok: true });
  }
  await work;
  return Response.json({ ok: true });
}

async function processTelegramUpdate(
  env: AdminBotEnv,
  db: LiveD1Database,
  token: string,
  update: TelegramUpdate,
): Promise<void> {
  await ensureAgentTables(db);

  // HARD SECURITY LOCK: Ignore EVERY user except Krishna Singh (1138783169)
  const adminId = Number((env.TELEGRAM_ADMIN_CHAT_ID ?? String(AUTHORIZED_ADMIN_ID)).trim()) || AUTHORIZED_ADMIN_ID;
  const senderId = update.message?.from?.id ?? update.callback_query?.from?.id;
  const chatType = update.message?.chat.type ?? (update.callback_query ? 'callback' : 'unknown');

  if (senderId !== adminId) {
    await recordWebhookEvent(db, { chat_type: chatType, is_admin: false, outcome: 'ignored_non_admin' });
    return;
  }

  if (update.callback_query) {
    await handleCallback(env, db, token, update.callback_query);
    await recordWebhookEvent(db, { chat_type: 'callback', is_admin: true, outcome: 'callback_ok' });
    return;
  }

  const msg = update.message;
  if (!msg || msg.chat.type !== 'private') {
    await recordWebhookEvent(db, { chat_type: chatType, is_admin: true, outcome: 'ignored_non_private_chat' });
    return;
  }

  const chatId = msg.chat.id;
  const text = (msg.text ?? msg.caption ?? '').trim();

  // Direct Photo upload -> Gemini Vision summary -> 1-tap preview
  if (msg.photo && msg.photo.length > 0) {
    const best = msg.photo[msg.photo.length - 1];
    await handleMediaMessage(env, db, token, chatId, 'photo', best.file_id, 'image/jpeg', text);
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: 'photo_preview_sent' });
    return;
  }

  // Direct PDF document upload -> Gemini PDF summary -> 1-tap preview
  if (msg.document && (msg.document.mime_type === 'application/pdf' || (msg.document.file_name ?? '').toLowerCase().endsWith('.pdf'))) {
    await handleMediaMessage(env, db, token, chatId, 'document', msg.document.file_id, 'application/pdf', text);
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: 'pdf_preview_sent' });
    return;
  }

  if (!text) {
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: 'empty_text' });
    return;
  }

  const plan =
    fastRouteCommand(text) ??
    (await callAiJson<AgentAction>(env, db, ADMIN_AGENT_SYSTEM_PROMPT, text)) ?? {
      action: 'get_status',
    };

  if (plan.action === 'get_status') {
    const counts = await db.prepare("SELECT COUNT(*) AS total FROM live_seen_notices WHERE kind = 'url'").first<{ total?: number }>();
    const portals = await db.prepare('SELECT COUNT(*) AS total, SUM(enabled) AS active FROM live_portals').first<{ total?: number; active?: number }>();
    const health = await db
      .prepare('SELECT portal_id, org, links_found, consecutive_failures FROM live_portal_health')
      .all<{ portal_id: string; org: string; links_found: number; consecutive_failures: number }>();
    const rows = health.results ?? [];
    const healthy = rows.filter((r) => r.consecutive_failures === 0 && r.links_found > 0).length;
    const failing = rows.filter((r) => r.consecutive_failures >= 3).length;
    await replyAdmin(
      token,
      chatId,
      `📊 <b>Exam Update Hub — Live Status</b>\n\n` +
        `■ Active Portals: <b>${portals?.active ?? 0} / ${portals?.total ?? 59}</b>\n` +
        `■ Healthy (with live links): <b>${healthy}</b>\n` +
        `■ Failing (3+ errors): <b>${failing}</b>\n` +
        `■ Tracked Notices in D1: <b>${counts?.total ?? 0}</b>\n` +
        `■ Target Group: <code>@examupdatehubindia</code>`,
    );
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: `replied:${plan.action}` });
    return;
  }

  if (plan.action === 'list_portals') {
    const flt = (plan.filter ?? 'all').toLowerCase();
    const res = await db
      .prepare(
        `SELECT p.id, p.org, p.tier, p.enabled, COALESCE(h.links_found, 0) AS links_found, COALESCE(h.consecutive_failures, 0) AS fails
         FROM live_portals p LEFT JOIN live_portal_health h ON h.portal_id = p.id
         ORDER BY p.tier ASC, links_found DESC LIMIT 40`,
      )
      .all<{ id: string; org: string; tier: number; enabled: number; links_found: number; fails: number }>();
    let rows = res.results ?? [];
    if (flt === 'failing') rows = rows.filter((r) => r.fails >= 2);
    else if (flt === 'paused') rows = rows.filter((r) => r.enabled === 0);
    else if (flt === 'tier1') rows = rows.filter((r) => r.tier === 1);
    else if (flt !== 'all') rows = rows.filter((r) => r.id.includes(flt) || r.org.toLowerCase().includes(flt));

    const lines = rows.slice(0, 20).map(
      (r) => `${r.enabled ? (r.fails >= 2 ? '🔴' : '🟢') : '⏸️'} <b>${escapeHtml(r.org)}</b> (<code>${r.id}</code>) — ${r.links_found} links${r.fails ? `, ${r.fails} fails` : ''}`,
    );
    await replyAdmin(
      token,
      chatId,
      lines.length > 0 ? `🌐 <b>Portals (${escapeHtml(flt)}):</b>\n\n${lines.join('\n')}` : `Koi portal filter "${escapeHtml(flt)}" me nahi mila.`,
    );
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: `replied:${plan.action}` });
    return;
  }

  if (plan.action === 'add_portal' && plan.url) {
    const org = (plan.org ?? 'Official').trim().slice(0, 28);
    const pid = (plan.portal_id ?? org).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `portal_${Date.now()}`;
    const tier = plan.tier === 1 || plan.tier === 3 ? plan.tier : 2;
    await db
      .prepare("INSERT OR REPLACE INTO live_portals (id, org, url, tier, enabled, updated_at) VALUES (?, ?, ?, ?, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))")
      .bind(pid, org, plan.url.trim(), tier)
      .run();
    await replyAdmin(token, chatId, `✅ Naya portal add ho gaya:\n<b>${escapeHtml(org)}</b> (<code>${pid}</code>, Tier ${tier})\n${escapeHtml(plan.url)}`);
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: `replied:${plan.action}` });
    return;
  }

  if (plan.action === 'update_portal_url' && plan.url && (plan.portal_id || plan.org)) {
    const key = (plan.portal_id ?? plan.org ?? '').toLowerCase().trim();
    await db
      .prepare("UPDATE live_portals SET url = ?, enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE lower(id) = ? OR lower(org) = ?")
      .bind(plan.url.trim(), key, key)
      .run();
    await db.prepare('UPDATE live_portal_health SET consecutive_failures = 0, last_error = "" WHERE lower(portal_id) = ?').bind(key).run();
    await replyAdmin(token, chatId, `✅ Portal <code>${escapeHtml(key)}</code> ka URL update ho gaya:\n${escapeHtml(plan.url)}`);
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: `replied:${plan.action}` });
    return;
  }

  if (plan.action === 'toggle_portal' && (plan.portal_id || plan.org)) {
    const key = (plan.portal_id ?? plan.org ?? '').toLowerCase().trim();
    const enabled = plan.enabled === false ? 0 : 1;
    await db
      .prepare('UPDATE live_portals SET enabled = ? WHERE lower(id) = ? OR lower(org) = ?')
      .bind(enabled, key, key)
      .run();
    await replyAdmin(token, chatId, `${enabled ? '▶️ Resume' : '⏸️ Pause'} kar diya: <code>${escapeHtml(key)}</code>`);
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: `replied:${plan.action}` });
    return;
  }

  if (plan.action === 'scan_now') {
    let targetUrl = (plan.url ?? '').trim();
    let label = plan.portal_id ?? plan.org ?? targetUrl;
    if (!targetUrl && label) {
      const row = await db
        .prepare('SELECT org, url FROM live_portals WHERE lower(id) = ? OR lower(org) = ? LIMIT 1')
        .bind(label.toLowerCase(), label.toLowerCase())
        .first<{ org?: string; url?: string }>();
      if (row?.url) {
        targetUrl = row.url;
        label = row.org ?? label;
      }
    }
    if (!targetUrl) {
      await replyAdmin(token, chatId, 'Kaunse portal ko scan karna hai? Naam ya URL bata dein (jaise: "UPPSC scan karo").');
      await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: `replied:${plan.action}` });
    return;
    }
    try {
      const resp = await fetch(targetUrl, { headers: { 'User-Agent': UA } });
      const body = await resp.text();
      const linkCount = (body.match(/<a\b/gi) ?? []).length;
      await replyAdmin(
        token,
        chatId,
        `🔍 <b>Live Scan: ${escapeHtml(label)}</b>\n■ HTTP Status: <b>${resp.status}</b>\n■ Page Size: <b>${Math.round(body.length / 1024)} KB</b>\n■ Total Links: <b>${linkCount}</b>`,
      );
    } catch {
      await replyAdmin(token, chatId, `❌ <b>${escapeHtml(label)}</b> scan fail hua (timeout/blocked).`);
    }
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: `replied:${plan.action}` });
    return;
  }

  if (plan.action === 'draft_post' && plan.headline) {
    const caption = formatGroupCaption(plan.headline, plan.bullets ?? []);
    const draftId = crypto.randomUUID().slice(0, 10);
    await db
      .prepare("INSERT INTO admin_drafts (id, media_type, file_id, caption) VALUES (?, 'text', '', ?)")
      .bind(draftId, caption)
      .run();
    await replyAdmin(token, chatId, `<b>Preview:</b>\n\n${caption}`, [
      [
        { text: '✅ Post to @examupdatehubindia', callback_data: `post_draft:${draftId}` },
        { text: '❌ Cancel', callback_data: `cancel_draft:${draftId}` },
      ],
    ]);
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: `replied:${plan.action}` });
    return;
  }

  await replyAdmin(
    token,
    chatId,
    plan.reply || 'Namaste Krishna! Main aapka Exam Update Hub AI Agent hoon. Status, portal add/pause, scan, ya koi PDF/Photo bhejkar seedha group me post karwa sakte hain.',
  );
  await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: `replied:${plan.action}` });
    return;
}
