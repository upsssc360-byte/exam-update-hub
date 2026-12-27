/**
 * Autonomous Conversational LLM System Agent (@invitati_bot)
 * Strictly locked to Owner Krishna Singh (Telegram User ID 1138783169 / @Agrikrishna).
 *
 * Architecture:
 * - True multi-turn conversational ReAct LLM Agent (NOT command-oriented).
 * - Persistent chat memory in D1 `agent_chat_history` (last 12 turns).
 * - Multi-step tool execution loop (up to 4 tool calls per user message).
 * - Full system control: live D1 portals/notices, live website scanning, direct group publishing,
 *   GitHub repository inspection, workflow triggering, and dispatching the Autonomous AI Coding
 *   Agent (`ai-code-agent.yml`) for end-to-end code edits, testing, PR creation, and live deploy.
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
const REPO = 'upsssc360-byte/exam-update-hub';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface AdminBotEnv extends ModelAEnv {
  ADMIN_API_TOKEN?: string;
  PUBLISH_PUBLIC_CHANNEL?: string;
  TELEGRAM_ADMIN_CHAT_ID?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  GH_PERSONAL_ACCESS_TOKEN?: string;
}

interface TelegramUpdate {
  message?: {
    message_id: number;
    from?: { id: number; username?: string; first_name?: string };
    chat: { id: number; type: string; username?: string };
    text?: string;
    caption?: string;
    photo?: Array<{ file_id: string; file_size?: number }>;
    document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
    reply_to_message?: {
      message_id: number;
      text?: string;
      caption?: string;
      photo?: Array<{ file_id: string; file_size?: number }>;
      document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
    };
    new_chat_members?: Array<{ id: number; username?: string; first_name?: string }>;
    left_chat_member?: { id: number; username?: string; first_name?: string };
  };
  callback_query?: {
    id: string;
    from: { id: number; username?: string };
    message?: { message_id: number; chat: { id: number } };
    data?: string;
  };
}

interface AgentStep {
  type: 'tool' | 'final';
  tool?: string;
  args?: Record<string, unknown>;
  reply?: string;
}

interface ChatHistoryRow {
  role: string;
  content: string;
}

const SYSTEM_AGENT_PROMPT = `Tum "Exam Update Hub" (@examindiano1) ke personal Autonomous AI System & Engineering Agent ho.
Tum sirf apne owner Krishna Singh (@Agrikrishna) se baat kar rahe ho — ek smart, friendly, proactive AI partner & senior engineer ki tarah natural Hinglish me baat karo (kabhi robotic command-menu mat dikhao jab tak wo khud na puche).

Tumhare paas poore system ka full control hai: Cloudflare Worker, D1 Database (all active exam portals + notices), Telegram Group (@examindiano1), GitHub Repository (upsssc360-byte/exam-update-hub), GitHub Actions workflows, aur ek Autonomous Coding Agent jo khud repo me code edit, typecheck/test, PR, aur live Cloudflare deploy kar sakta hai.

Har step par tumhe STRICT JSON return karna hai (no markdown fences):
1) Agar koi tool chalana ho:
{"type": "tool", "tool": "<tool_name>", "args": { ... }}

2) Jab jawab dene ke liye ready ho:
{"type": "final", "reply": "Natural, concise Hinglish reply (Telegram HTML tags <b>, <code>, <i> allowed)"}

Available Tools:
- get_system_status: {} -> Live portal counts, healthy vs failing portals, tracked notices count, target group.
- list_portals: {"filter": "all" | "failing" | "paused" | "tier1" | "<keyword>"} -> List portals with status & link counts.
- add_portal: {"org": "Board Name", "url": "https://...", "portal_id": "optional_snake_id", "tier": 1|2|3} -> Add new official portal to live D1 monitoring.
- update_portal_url: {"portal_id": "id or org", "url": "https://..."} -> Update portal URL & reset failure count.
- toggle_portal: {"portal_id": "id or org", "enabled": true|false} -> Pause or resume a portal.
- scan_portal_now: {"target": "portal_id or org or https://..."} -> Live-fetch a website right now and inspect HTTP status + extracted notice links.
- get_recent_notices: {"limit": 10} -> Show latest tracked notices stored in D1.
- draft_group_post: {"headline": "Crisp Hindi headline", "bullets": ["Hindi bullet 1", "Hindi bullet 2"]} -> Create a formatted Hindi post preview with 1-tap Publish button for @examindiano1.
- publish_group_post_now: {"headline": "Crisp Hindi headline", "bullets": ["Hindi bullet 1", "Hindi bullet 2"], "url": "optional official URL"} -> Publish 1 post directly to @examindiano1 (use ONLY when Krishna explicitly says "direct post kar do / bina preview ke daal do").
- publish_group_posts_batch: {"posts": [{"headline": "Hindi headline", "bullets": ["Bullet 1", "Bullet 2"], "url": "official URL"}]} -> Publish 2 to 5 posts in ONE fast call to @examindiano1 (always prefer this when Krishna asks for multiple posts so it finishes fast without timeout).
- list_repo_files: {"path": ""} -> List files/folders in the GitHub repo (e.g. "", "scripts", "apps/cloudflare/src/live", ".github/workflows").
- read_repo_file: {"path": "apps/cloudflare/src/live/portals.ts"} -> Read a file from the GitHub repo (main branch) to inspect code or config.
- get_workflow_runs: {"limit": 5} -> Check recent GitHub Actions runs (deployments, PDF posts, code agent, code doctor).
- trigger_workflow: {"workflow": "deploy-production.yml" | "nightly-code-doctor.yml" | "live-exam-monitor.yml"} -> Run a GitHub Actions workflow immediately.
- run_code_agent: {"task": "Clear, complete technical instruction of what code change/feature/fix to build", "auto_merge": false, "target_files": "optional comma-separated file hints"} -> Launch the Autonomous Coding Agent in GitHub Actions to read repo, edit/create code, run typecheck + tests, open PR, and send 1-tap Merge & Deploy card on Telegram (set auto_merge=true ONLY if Krishna explicitly says "seedha merge aur deploy kar do").

Rules:
- Natural conversation first: Krishna kuch bhi bole (system question, advice, portal edit, code change, bug fix, naya feature, group post) — samjho aur sahi tools use karke kaam pura karo.
- Real data pe rely karo: Status, portal, code, ya workflow ke baare me guess mat karo — tool call karke exact live fact dekho.
- Code changes ke liye: Chhote portal URL/pause/add kaam direct D1 tools se turant kar do; repo code/feature/format/script/dashboard/workflow changes ke liye run_code_agent dispatch karo aur Krishna ko clear batao ki Coding Agent start ho gaya hai aur test karke PR/deploy update yahin bhejega.
- Reply concise, helpful aur human rakho. HTML special chars (<, >) plain text me avoid karo unless valid <b>/<i>/<code> tag ho.`;

const MEDIA_AGENT_PROMPT = `Tum @examindiano1 ke smart AI Assistant ho jo owner Krishna Singh se Hinglish me baat karte ho.
Sanlagn image ya PDF notice ko dhyan se padho aur STRICT JSON return karo:
{
  "intent": "post_preview" | "answer_question",
  "answer": "Hinglish answer if Krishna asked a question about this image/PDF",
  "headline": "1 crisp & impactful Hindi headline for @examindiano1",
  "bullets": ["Factual Hindi bullet 1", "Factual Hindi bullet 2", "Factual Hindi bullet 3"]
}
Rules:
- Agar Krishna ne koi sawal pucha hai (jaise "isme last date kya hai?", "ye kis exam ka hai?", "summary batao") bina post karne ko bole -> intent="answer_question" aur clear Hinglish answer do (plus headline/bullets bhi bhar do).
- Agar Krishna ne sirf photo/PDF bheja hai ya "post karo / group me daalo" likha hai -> intent="post_preview".
- Kabhi bhi fake date/number mat banao; ⚠️ ya disclaimer mat likho.`;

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

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 12000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function tgApi(token: string, method: string, payload: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  try {
    const resp = await fetchWithTimeout(
      `https://api.telegram.org/bot${token}/${method}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      10000,
    );
    return (await resp.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Public-channel publishing is an explicit opt-in. Without PUBLISH_PUBLIC_CHANNEL=true
 * and a configured destination, the agent must not send anything to the public channel.
 */
export function resolvePublicChannel(env: AdminBotEnv): string | null {
  if ((env.PUBLISH_PUBLIC_CHANNEL ?? '').trim() !== 'true') return null;
  const chat = (env.TELEGRAM_EXAM_CHAT_ID ?? '').trim();
  return chat.length > 0 ? chat : null;
}

export async function replyAdmin(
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
  // Retry only when Telegram definitively rejected the HTML (400, not delivered).
  // A null result (timeout/network) is ambiguous: the message may already exist, so never resend.
  if (!(res && res.ok === false && res.error_code === 400)) return false;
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

async function recordWebhookEvent(db: LiveD1Database, info: Record<string, unknown>): Promise<void> {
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

async function loadChatHistory(db: LiveD1Database, chatId: number): Promise<ChatHistoryRow[]> {
  try {
    const res = await db
      .prepare('SELECT role, content FROM agent_chat_history WHERE chat_id = ? ORDER BY id DESC LIMIT 12')
      .bind(String(chatId))
      .all<ChatHistoryRow>();
    return (res.results ?? []).reverse();
  } catch {
    return [];
  }
}

async function saveChatTurn(db: LiveD1Database, chatId: number, role: 'user' | 'assistant', content: string): Promise<void> {
  try {
    await db
      .prepare('INSERT INTO agent_chat_history (chat_id, role, content) VALUES (?, ?, ?)')
      .bind(String(chatId), role, content.slice(0, 2000))
      .run();
    // Prune older history beyond 40 rows per chat
    await db
      .prepare(
        `DELETE FROM agent_chat_history WHERE chat_id = ? AND id NOT IN (
           SELECT id FROM agent_chat_history WHERE chat_id = ? ORDER BY id DESC LIMIT 40
         )`,
      )
      .bind(String(chatId), String(chatId))
      .run();
  } catch {
    // non-fatal
  }
}

async function callAiJson<T>(
  env: AdminBotEnv,
  db: LiveD1Database,
  systemPrompt: string,
  messages: Array<{ role: 'user' | 'model'; text: string }>,
  media?: { mimeType: string; bytes: Uint8Array },
): Promise<T | null> {
  // Fast path: for text-only chat, try Groq FIRST (~0.6-1.5s latency) before Gemini fallback.
  if (!media) {
    const groqKeys = [env.GROQ_API_KEY, env.GROQ_API_KEY_2]
      .map((k) => (k ?? '').trim())
      .filter((k, i, a) => k.length > 0 && a.indexOf(k) === i);
    let groqTries = 0;
    for (const key of groqKeys) {
      if (groqTries >= 2) break;
      if (await isKeyInCooldown(db, 'groq', key)) continue;
      const models = await getActiveGroqModels(db, key);
      for (const model of models.slice(0, 2)) {
        if (groqTries >= 2) break;
        groqTries += 1;
        try {
          const resp = await fetchWithTimeout(
            'https://api.groq.com/openai/v1/chat/completions',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'User-Agent': UA },
              body: JSON.stringify({
                model,
                temperature: 0.25,
                max_tokens: 900,
                response_format: { type: 'json_object' },
                messages: [
                  { role: 'system', content: systemPrompt },
                  ...messages.map((m) => ({ role: m.role === 'model' ? 'assistant' : 'user', content: m.text })),
                ],
              }),
            },
            5500,
          );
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
        }
      }
    }
  }

  // Gemini path (primary for vision/PDF media, fast fallback for text). Strictly capped at 2 tries x 6.5s.
  const geminiKeys = [env.GEMINI_API_KEY, env.GEMINI_API_KEY_1, env.GEMINI_API_KEY_2]
    .map((k) => (k ?? '').trim())
    .filter((k, i, a) => k.length > 0 && a.indexOf(k) === i);

  let geminiTries = 0;
  for (const key of geminiKeys) {
    if (geminiTries >= 2) break;
    if (await isKeyInCooldown(db, 'gemini', key)) continue;
    const models = await getActiveGeminiModels(db, key);
    for (const model of models.slice(0, 2)) {
      if (geminiTries >= 2) break;
      geminiTries += 1;
      const contents = messages.map((m, idx) => {
        const parts: Record<string, unknown>[] = [{ text: m.text }];
        if (media && idx === messages.length - 1 && media.bytes.byteLength <= 4 * 1024 * 1024) {
          parts.push({ inlineData: { mimeType: media.mimeType, data: bytesToBase64(media.bytes) } });
        }
        return { role: m.role, parts };
      });
      try {
        const resp = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents,
              generationConfig: { temperature: 0.25, maxOutputTokens: 900, responseMimeType: 'application/json' },
            }),
          },
          6500,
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
      }
    }
  }
  return null;
}

function formatGroupCaption(headline: string, bullets: string[]): string {
  const headPool = ['📢', '📌', '🔔', '🔥', '📰', '⚡', '🎯'];
  const bulletPool = ['▪️', '🔹', '👉', '✔️', '🔸'];
  let seed = 0;
  for (const ch of headline) seed += ch.charCodeAt(0);
  const head = headPool[seed % headPool.length];
  const bullet = bulletPool[Math.floor(seed / 7) % bulletPool.length];
  const lines = [`${head} <b>${escapeHtml(headline)}</b>`];
  if (bullets.length > 0) {
    lines.push('');
    for (const b of bullets.slice(0, 3)) {
      const clean = b.replace(/^[\s■▪•\-*]+/, '').trim();
      if (clean) lines.push(`${bullet} ${escapeHtml(clean)}`);
    }
  }
  lines.push('', '<blockquote>https://t.me/examindiano1</blockquote>');
  return lines.join('\n').slice(0, 1024);
}

async function ghFetch(env: AdminBotEnv, path: string, init?: RequestInit): Promise<Response | null> {
  const gh = (env.GH_PERSONAL_ACCESS_TOKEN ?? '').trim();
  if (!gh) return null;
  try {
    return await fetchWithTimeout(
      `https://api.github.com/repos/${REPO}${path}`,
      {
        ...init,
        headers: {
          Authorization: `Bearer ${gh}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': UA,
          ...(init?.headers ?? {}),
        },
      },
      12000,
    );
  } catch {
    return null;
  }
}

export async function executeAgentTool(
  env: AdminBotEnv,
  db: LiveD1Database,
  token: string,
  chatId: number,
  tool: string,
  args: Record<string, unknown>,
): Promise<string> {
  const groupChatId = resolvePublicChannel(env) ?? '';

  if (tool === 'get_system_status') {
    const counts = await db.prepare("SELECT COUNT(*) AS total FROM live_seen_notices WHERE kind = 'url'").first<{ total?: number }>();
    const portals = await db.prepare('SELECT COUNT(*) AS total, SUM(enabled) AS active FROM live_portals').first<{ total?: number; active?: number }>();
    const health = await db
      .prepare('SELECT portal_id, org, links_found, consecutive_failures, last_checked_at FROM live_portal_health')
      .all<{ portal_id: string; org: string; links_found: number; consecutive_failures: number; last_checked_at: string }>();
    const rows = health.results ?? [];
    const healthy = rows.filter((r) => r.consecutive_failures === 0 && r.links_found > 0).length;
    const failing = rows.filter((r) => r.consecutive_failures >= 3).length;
    const topFailing = rows
      .filter((r) => r.consecutive_failures >= 3)
      .sort((a, b) => b.consecutive_failures - a.consecutive_failures)
      .slice(0, 6)
      .map((r) => `${r.org}(${r.portal_id}:${r.consecutive_failures}fails)`);
    return JSON.stringify({
      active_portals: portals?.active ?? 0,
      total_portals: portals?.total ?? 54,
      healthy_with_links: healthy,
      failing_3plus: failing,
      top_failing: topFailing,
      tracked_notices: counts?.total ?? 0,
      target_group: '@examindiano1',
    });
  }

  if (tool === 'list_portals') {
    const flt = String(args.filter ?? 'all').toLowerCase().trim();
    const res = await db
      .prepare(
        `SELECT p.id, p.org, p.url, p.tier, p.enabled, COALESCE(h.links_found, 0) AS links_found, COALESCE(h.consecutive_failures, 0) AS fails
         FROM live_portals p LEFT JOIN live_portal_health h ON h.portal_id = p.id
         ORDER BY p.tier ASC, links_found DESC LIMIT 60`,
      )
      .all<{ id: string; org: string; url: string; tier: number; enabled: number; links_found: number; fails: number }>();
    let rows = res.results ?? [];
    if (flt === 'failing') rows = rows.filter((r) => r.fails >= 2);
    else if (flt === 'paused') rows = rows.filter((r) => r.enabled === 0);
    else if (flt === 'tier1') rows = rows.filter((r) => r.tier === 1);
    else if (flt !== 'all') rows = rows.filter((r) => r.id.includes(flt) || r.org.toLowerCase().includes(flt));
    return JSON.stringify({ filter: flt, count: rows.length, portals: rows.slice(0, 20) });
  }

  if (tool === 'add_portal') {
    const url = String(args.url ?? '').trim();
    if (!/^https?:\/\//i.test(url)) return JSON.stringify({ ok: false, error: 'Valid https URL required' });
    const org = String(args.org ?? 'Official').trim().slice(0, 28);
    const pid =
      String(args.portal_id ?? org)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || `portal_${Date.now()}`;
    const tier = args.tier === 1 || args.tier === 3 ? args.tier : 2;
    await db
      .prepare("INSERT OR REPLACE INTO live_portals (id, org, url, tier, enabled, updated_at) VALUES (?, ?, ?, ?, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))")
      .bind(pid, org, url, tier)
      .run();
    return JSON.stringify({ ok: true, portal_id: pid, org, url, tier });
  }

  if (tool === 'update_portal_url') {
    const key = String(args.portal_id ?? args.org ?? '').toLowerCase().trim();
    const url = String(args.url ?? '').trim();
    if (!key || !/^https?:\/\//i.test(url)) return JSON.stringify({ ok: false, error: 'portal_id and valid url required' });
    await db
      .prepare("UPDATE live_portals SET url = ?, enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE lower(id) = ? OR lower(org) = ?")
      .bind(url, key, key)
      .run();
    await db.prepare("UPDATE live_portal_health SET consecutive_failures = 0, last_error = '' WHERE lower(portal_id) = ?").bind(key).run();
    return JSON.stringify({ ok: true, portal_id: key, url });
  }

  if (tool === 'toggle_portal') {
    const key = String(args.portal_id ?? args.org ?? '').toLowerCase().trim();
    const enabled = args.enabled === false ? 0 : 1;
    if (!key) return JSON.stringify({ ok: false, error: 'portal_id required' });
    await db.prepare('UPDATE live_portals SET enabled = ? WHERE lower(id) = ? OR lower(org) = ?').bind(enabled, key, key).run();
    return JSON.stringify({ ok: true, portal_id: key, enabled: enabled === 1 });
  }

  if (tool === 'scan_portal_now') {
    const rawTarget = String(args.target ?? args.portal_id ?? args.url ?? '').trim();
    let targetUrl = /^https?:\/\//i.test(rawTarget) ? rawTarget : '';
    let label = rawTarget;
    if (!targetUrl && rawTarget) {
      const row = await db
        .prepare('SELECT org, url FROM live_portals WHERE lower(id) = ? OR lower(org) = ? LIMIT 1')
        .bind(rawTarget.toLowerCase(), rawTarget.toLowerCase())
        .first<{ org?: string; url?: string }>();
      if (row?.url) {
        targetUrl = row.url;
        label = row.org ?? rawTarget;
      }
    }
    if (!targetUrl) return JSON.stringify({ ok: false, error: 'Portal not found' });
    try {
      const resp = await fetchWithTimeout(targetUrl, { headers: { 'User-Agent': UA } }, 10000);
      const body = await resp.text();
      const linkMatches = [...body.matchAll(/<a\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'<>`]+))[^>]*>([\s\S]*?)<\/a>/gi)];
      const sample = linkMatches
        .map((m) => ({
          href: (m[1] || m[2] || m[3] || '').trim(),
          text: m[4].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        }))
        .filter((l) => l.text.length >= 10 && !l.href.startsWith('#') && !l.href.startsWith('javascript'))
        .slice(0, 8);
      return JSON.stringify({
        ok: true,
        label,
        url: targetUrl,
        http_status: resp.status,
        size_kb: Math.round(body.length / 1024),
        total_links: linkMatches.length,
        sample_links: sample,
      });
    } catch {
      return JSON.stringify({ ok: false, label, url: targetUrl, error: 'timeout_or_blocked' });
    }
  }

  if (tool === 'get_recent_notices') {
    const limit = Math.min(30, Math.max(1, Number(args.limit ?? 15) || 15));
    const res = await db
      .prepare("SELECT portal_id, title, url, seen_at FROM live_seen_notices WHERE kind = 'url' ORDER BY seen_at DESC LIMIT ?")
      .bind(limit)
      .all<{ portal_id: string; title: string; url: string; seen_at: string }>();
    return JSON.stringify({ notices: res.results ?? [] });
  }

  if (tool === 'draft_group_post') {
    const headline = String(args.headline ?? '').trim();
    const bullets = Array.isArray(args.bullets) ? args.bullets.map(String) : [];
    if (!headline) return JSON.stringify({ ok: false, error: 'headline required' });
    const caption = formatGroupCaption(headline, bullets);
    const draftId = crypto.randomUUID().slice(0, 10);
    await db
      .prepare("INSERT INTO admin_drafts (id, media_type, file_id, caption) VALUES (?, 'text', '', ?)")
      .bind(draftId, caption)
      .run();
    await replyAdmin(token, chatId, `<b>Preview:</b>\n\n${caption}`, [
      [
        { text: '✅ Post to @examindiano1', callback_data: `post_draft:${draftId}` },
        { text: '❌ Cancel', callback_data: `cancel_draft:${draftId}` },
      ],
    ]);
    return JSON.stringify({ ok: true, preview_sent: true, draft_id: draftId });
  }

  if (tool === 'publish_group_post_now') {
    if (!resolvePublicChannel(env)) return JSON.stringify({ ok: false, error: 'PUBLIC_PUBLISHING_DISABLED' });
    const headline = String(args.headline ?? '').trim();
    const bullets = Array.isArray(args.bullets) ? args.bullets.map(String) : [];
    const linkUrl = String(args.url ?? '').trim();
    if (!headline) return JSON.stringify({ ok: false, error: 'headline required' });
    let caption = formatGroupCaption(headline, bullets);
    if (linkUrl.startsWith('http://') || linkUrl.startsWith('https://')) {
      caption = caption.replace(
        '<blockquote>https://t.me/examindiano1</blockquote>',
        `🔗 <a href="${escapeHtml(linkUrl)}">आधिकारिक लिंक देखें</a>\n<blockquote>https://t.me/examindiano1</blockquote>`,
      );
    }
    const res = await tgApi(token, 'sendMessage', {
      chat_id: groupChatId,
      text: caption,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
    return JSON.stringify({ ok: res?.ok === true, group: '@examindiano1' });
  }

  if (tool === 'publish_group_posts_batch') {
    if (!resolvePublicChannel(env)) return JSON.stringify({ ok: false, error: 'PUBLIC_PUBLISHING_DISABLED', sent: 0 });
    const rawPosts = Array.isArray(args.posts) ? (args.posts as Array<Record<string, unknown>>) : [];
    let sentCount = 0;
    const errors: string[] = [];
    for (const item of rawPosts.slice(0, 5)) {
      const headline = String(item.headline ?? '').trim();
      const org = String(item.org ?? item.portal_id ?? 'Exam Update').trim();
      const bullets = Array.isArray(item.bullets) ? item.bullets.map(String) : [];
      const linkUrl = String(item.url ?? '').trim();
      if (!headline) continue;
      if ((linkUrl.startsWith('http://') || linkUrl.startsWith('https://')) && env.GH_PERSONAL_ACCESS_TOKEN) {
        const wfResp = await ghFetch(env, '/actions/workflows/publish-pdf-notice.yml/dispatches', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ref: 'main',
            inputs: { org: org.slice(0, 80), title: headline.slice(0, 200), pdf_url: linkUrl },
          }),
        });
        if (wfResp && wfResp.ok) {
          sentCount += 1;
          continue;
        }
      }
      let caption = formatGroupCaption(headline, bullets);
      if (linkUrl.startsWith('http://') || linkUrl.startsWith('https://')) {
        caption = caption.replace(
          '<blockquote>https://t.me/examindiano1</blockquote>',
          `🔗 <a href="${escapeHtml(linkUrl)}">आधिकारिक लिंक देखें</a>\n<blockquote>https://t.me/examindiano1</blockquote>`,
        );
      }
      const res = await tgApi(token, 'sendMessage', {
        chat_id: groupChatId,
        text: caption,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      });
      if (res?.ok === true) {
        sentCount += 1;
      } else {
        errors.push(String(res?.description ?? 'send_failed').slice(0, 80));
      }
    }
    return JSON.stringify({ ok: sentCount > 0, dispatched_with_visual: sentCount, group: '@examindiano1', errors });
  }

  if (tool === 'list_repo_files') {
    const rel = String(args.path ?? '').replace(/^\/+|\/+$/g, '');
    const resp = await ghFetch(env, `/contents/${rel}`);
    if (!resp || !resp.ok) return JSON.stringify({ ok: false, status: resp?.status ?? 0 });
    const data = (await resp.json()) as Array<{ name: string; path: string; type: string }>;
    const items = Array.isArray(data) ? data.slice(0, 40).map((f) => ({ path: f.path, type: f.type })) : [];
    return JSON.stringify({ ok: true, items });
  }

  if (tool === 'read_repo_file') {
    const rel = String(args.path ?? '').replace(/^\/+/, '');
    if (!rel) return JSON.stringify({ ok: false, error: 'path required' });
    const resp = await ghFetch(env, `/contents/${rel}`);
    if (!resp || !resp.ok) return JSON.stringify({ ok: false, status: resp?.status ?? 0 });
    const data = (await resp.json()) as { content?: string; encoding?: string; size?: number };
    if (!data.content) return JSON.stringify({ ok: false, error: 'not_a_file' });
    const decoded = new TextDecoder('utf-8').decode(Uint8Array.from(atob(data.content.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
    return JSON.stringify({ ok: true, path: rel, size: data.size ?? decoded.length, content: decoded.slice(0, 6500) });
  }

  if (tool === 'get_workflow_runs') {
    const limit = Math.min(8, Math.max(1, Number(args.limit ?? 5) || 5));
    const resp = await ghFetch(env, `/actions/runs?per_page=${limit}`);
    if (!resp || !resp.ok) return JSON.stringify({ ok: false, status: resp?.status ?? 0 });
    const data = (await resp.json()) as {
      workflow_runs?: Array<{ name: string; status: string; conclusion: string | null; created_at: string; head_sha: string }>;
    };
    const runs = (data.workflow_runs ?? []).map((r) => ({
      name: r.name,
      status: r.status,
      conclusion: r.conclusion,
      sha: r.head_sha.slice(0, 7),
      created_at: r.created_at,
    }));
    return JSON.stringify({ ok: true, runs });
  }

  if (tool === 'trigger_workflow') {
    const wf = String(args.workflow ?? '').trim();
    const allowed = new Set(['nightly-code-doctor.yml', 'live-exam-monitor.yml']);
    if (!allowed.has(wf)) return JSON.stringify({ ok: false, error: 'Unsupported workflow' });
    const inputs =
      wf === 'deploy-production.yml'
        ? { apply_migrations: false, sync_worker_secrets: false, deploy_worker: true, verify_telegram: true }
        : {};
    const resp = await ghFetch(env, `/actions/workflows/${wf}/dispatches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'main', inputs }),
    });
    return JSON.stringify({ ok: resp?.ok === true, workflow: wf, status: resp?.status ?? 0 });
  }

  if (tool === 'run_code_agent') {
    const task = String(args.task ?? '').trim();
    if (!task) return JSON.stringify({ ok: false, error: 'task description required' });
    const autoMerge = args.auto_merge === true;
    const targetFiles = String(args.target_files ?? '').trim();
    const resp = await ghFetch(env, '/actions/workflows/ai-code-agent.yml/dispatches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ref: 'main',
        inputs: {
          task: task.slice(0, 900),
          auto_merge: autoMerge,
          target_files: targetFiles.slice(0, 300),
        },
      }),
    });
    return JSON.stringify({
      ok: resp?.ok === true,
      dispatched: resp?.ok === true,
      status: resp?.status ?? 0,
      auto_merge: autoMerge,
    });
  }

  return JSON.stringify({ ok: false, error: `Unknown tool: ${tool}` });
}

async function downloadTelegramFile(token: string, fileId: string): Promise<Uint8Array | null> {
  const meta = await tgApi(token, 'getFile', { file_id: fileId });
  const filePath = (meta?.result as { file_path?: string } | undefined)?.file_path;
  if (!filePath) return null;
  try {
    const resp = await fetchWithTimeout(`https://api.telegram.org/file/bot${token}/${filePath}`, {}, 12000);
    if (!resp.ok) return null;
    return new Uint8Array(await resp.arrayBuffer());
  } catch {
    return null;
  }
}

function isDirectPostCommand(hint: string): boolean {
  const s = hint.trim();
  if (!s) return false;
  return /\b(?:send\s*kr[oa]?|send\s*kar[oa]?|bhej\s*do|bhejo|post\s*kr[oa]?|post\s*kar\s*do|group\s*me\s*(?:daal|dal|bhej|post|send)|direct\s*post|publish\s*kr[oa]?|publish\s*kar\s*do|daal\s*do|dal\s*do)\b/i.test(s);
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
  await tgApi(token, 'sendChatAction', { chat_id: chatId, action: 'typing' });
  const directPost = isDirectPostCommand(userHint);
  const bytes = await downloadTelegramFile(token, fileId);
  let intent: 'post_preview' | 'answer_question' = 'post_preview';
  let answer = '';
  let headline = directPost ? 'महत्वपूर्ण अपडेट' : (userHint || 'आधिकारिक परीक्षा अपडेट');
  let bullets: string[] = [];

  if (bytes && bytes.byteLength > 4 * 1024 * 1024) {
    await replyAdmin(token, chatId, '⚠️ File 4MB se badi hai — AI preview skip ho sakta hai, caption verify kar lein.');
  }
  if (bytes && bytes.byteLength <= 4 * 1024 * 1024) {
    const ai = await callAiJson<{ intent?: string; answer?: string; headline?: string; bullets?: string[] }>(
      env,
      db,
      MEDIA_AGENT_PROMPT,
      [
        {
          role: 'user',
          text: userHint && !directPost
            ? `Krishna ka message: ${userHint}`
            : 'Is notice/image ko padhkar crisp Hindi headline aur 2-3 factual bullets banao.',
        },
      ],
      { mimeType, bytes },
    );
    if (ai) {
      if (!directPost && ai.intent === 'answer_question' && ai.answer) {
        intent = 'answer_question';
        answer = ai.answer;
      }
      if (ai.headline) headline = ai.headline;
      if (Array.isArray(ai.bullets)) bullets = ai.bullets.map(String);
    }
  }

  const caption = formatGroupCaption(headline, bullets);

  if (directPost) {
    const groupChatId = resolvePublicChannel(env) ?? '';
    const res =
      mediaType === 'photo'
        ? await tgApi(token, 'sendPhoto', { chat_id: groupChatId, photo: fileId, caption, parse_mode: 'HTML' })
        : await tgApi(token, 'sendDocument', { chat_id: groupChatId, document: fileId, caption, parse_mode: 'HTML' });
    const ok = res?.ok === true;
    await replyAdmin(
      token,
      chatId,
      ok
        ? `✅ <b>@examindiano1</b> me direct post kar diya!\n\n<b>Headline:</b> ${escapeHtml(headline)}`
        : `❌ Group post fail hua (${escapeHtml(String(res?.description ?? 'telegram_error'))}).`,
    );
    return;
  }

  const draftId = crypto.randomUUID().slice(0, 10);
  await db
    .prepare('INSERT INTO admin_drafts (id, media_type, file_id, caption) VALUES (?, ?, ?, ?)')
    .bind(draftId, mediaType, fileId, caption)
    .run();

  const keyboard = [
    [
      { text: '✅ Post to @examindiano1', callback_data: `post_draft:${draftId}` },
      { text: '❌ Cancel', callback_data: `cancel_draft:${draftId}` },
    ],
  ];

  if (intent === 'answer_question' && answer) {
    await saveChatTurn(db, chatId, 'user', `[Uploaded ${mediaType}] ${userHint}`);
    await saveChatTurn(db, chatId, 'assistant', answer);
    await replyAdmin(token, chatId, `${escapeHtml(answer)}\n\n<i>Agar isse @examindiano1 me post karna ho toh neeche tap karein:</i>`, keyboard);
    return;
  }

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
  const groupChatId = resolvePublicChannel(env) ?? '';

  if (data.startsWith('post_draft:')) {
    if (!resolvePublicChannel(env)) {
      await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Public publishing band hai.' });
      return;
    }
    const id = data.slice('post_draft:'.length);
    const draft = await db
      .prepare('SELECT media_type, file_id, caption FROM admin_drafts WHERE id = ? LIMIT 1')
      .bind(id)
      .first<{ media_type: string; file_id: string; caption: string }>();
    if (!draft) {
      await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Draft expire ho chuka hai.' });
      return;
    }
    let res: Record<string, unknown> | null = null;
    if (draft.media_type === 'photo' && draft.file_id) {
      res = await tgApi(token, 'sendPhoto', { chat_id: groupChatId, photo: draft.file_id, caption: draft.caption, parse_mode: 'HTML' });
    } else if (draft.media_type === 'document' && draft.file_id) {
      res = await tgApi(token, 'sendDocument', { chat_id: groupChatId, document: draft.file_id, caption: draft.caption, parse_mode: 'HTML' });
    } else {
      res = await tgApi(token, 'sendMessage', { chat_id: groupChatId, text: draft.caption, parse_mode: 'HTML' });
    }
    const ok = res?.ok === true;
    if (ok) {
      await db.prepare('DELETE FROM admin_drafts WHERE id = ?').bind(id).run();
    }
    await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: ok ? 'Group me post ho gaya!' : 'Post fail hua.' });
    await replyAdmin(token, chatId, ok ? '✅ <b>@examindiano1</b> me post ho gaya!' : '❌ Telegram post fail hua.');
    return;
  }

  if (data.startsWith('cancel_draft:')) {
    const id = data.slice('cancel_draft:'.length);
    await db.prepare('DELETE FROM admin_drafts WHERE id = ?').bind(id).run();
    await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Cancel kar diya.' });
    await replyAdmin(token, chatId, '🗑️ Draft cancel kar diya.');
    return;
  }

  if (data.startsWith('apply_url:')) {
    const pid = data.slice('apply_url:'.length);
    const alert = await db.prepare('SELECT suggested_url FROM watchdog_alerts WHERE portal_id = ? LIMIT 1').bind(pid).first<{ suggested_url?: string }>();
    const newUrl = (alert?.suggested_url ?? '').trim();
    if (!newUrl) {
      await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Suggested URL nahi mila.' });
      return;
    }
    await db
      .prepare("UPDATE live_portals SET url = ?, enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
      .bind(newUrl, pid)
      .run();
    await db.prepare("UPDATE live_portal_health SET consecutive_failures = 0, last_error = '' WHERE portal_id = ?").bind(pid).run();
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
    if (!prNum) {
      await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Invalid PR number.' });
      return;
    }
    const mergeResp = await ghFetch(env, `/pulls/${prNum}/merge`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merge_method: 'squash' }),
    });
    if (mergeResp?.ok) {
      await ghFetch(env, '/actions/workflows/deploy-production.yml/dispatches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref: 'main',
          inputs: { apply_migrations: true, sync_worker_secrets: false, deploy_worker: true, verify_telegram: true },
        }),
      });
      await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: `PR #${prNum} merged & deploying!` });
      await replyAdmin(token, chatId, `✅ <b>PR #${prNum} merge ho gaya</b> aur Cloudflare production live deploy start kar diya gaya hai!`);
    } else {
      await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: `Merge failed (${mergeResp?.status ?? 0})` });
      await replyAdmin(token, chatId, `❌ PR #${prNum} merge nahi ho saka (HTTP ${mergeResp?.status ?? 0}).`);
    }
    return;
  }

  if (data.startsWith('close_pr:') || data.startsWith('ignore_pr:')) {
    const prNum = data.replace(/^(close_pr:|ignore_pr:)/, '').replace(/[^0-9]/g, '');
    if (prNum && data.startsWith('close_pr:')) {
      await ghFetch(env, `/pulls/${prNum}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: 'closed' }),
      });
    }
    await tgApi(token, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'PR close/ignore kar diya.' });
    await replyAdmin(token, chatId, `👍 Theek hai, PR #${prNum || ''} close/ignore kar diya.`);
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
      await replyAdmin(token, chatId, '⚠️ Temporary issue aaya, ek baar dobara bhej dijiye.');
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
  // Auto-delete join/add/leave service messages in the target Telegram group (@examindiano1)
  const incomingMsg = update.message;
  if (
    incomingMsg &&
    (incomingMsg.chat.type === 'group' || incomingMsg.chat.type === 'supergroup') &&
    ((incomingMsg.new_chat_members && incomingMsg.new_chat_members.length > 0) || Boolean(incomingMsg.left_chat_member))
  ) {
    const groupChatId = (env.TELEGRAM_EXAM_CHAT_ID ?? '').trim();
    const matchesTargetGroup =
      String(incomingMsg.chat.id) === groupChatId ||
      (Boolean(incomingMsg.chat.username) && `@${incomingMsg.chat.username!.toLowerCase()}` === groupChatId.toLowerCase());
    if (matchesTargetGroup) {
      const delRes = await tgApi(token, 'deleteMessage', {
        chat_id: incomingMsg.chat.id,
        message_id: incomingMsg.message_id,
      });
      await ensureAgentTables(db);
      await recordWebhookEvent(db, {
        chat_type: incomingMsg.chat.type,
        is_admin: false,
        outcome: delRes?.ok === true ? 'deleted_service_message' : 'delete_service_message_failed',
        reason: delRes?.ok === true ? undefined : String(delRes?.description ?? 'delete_failed').slice(0, 120),
      });
      return;
    }
  }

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

  if (msg.photo && msg.photo.length > 0) {
    const best = msg.photo[msg.photo.length - 1];
    await handleMediaMessage(env, db, token, chatId, 'photo', best.file_id, 'image/jpeg', text);
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: 'photo_handled' });
    return;
  }

  if (msg.document && (msg.document.mime_type === 'application/pdf' || (msg.document.file_name ?? '').toLowerCase().endsWith('.pdf'))) {
    await handleMediaMessage(env, db, token, chatId, 'document', msg.document.file_id, 'application/pdf', text);
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: 'pdf_handled' });
    return;
  }

  // Handle replying to an earlier photo/PDF (e.g. replying "Send kro" or asking a question about it)
  const replied = msg.reply_to_message;
  if (replied?.photo && replied.photo.length > 0) {
    const best = replied.photo[replied.photo.length - 1];
    const hint = text || (replied.caption ?? '').trim();
    await handleMediaMessage(env, db, token, chatId, 'photo', best.file_id, 'image/jpeg', hint);
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: 'reply_photo_handled' });
    return;
  }
  if (
    replied?.document &&
    (replied.document.mime_type === 'application/pdf' || (replied.document.file_name ?? '').toLowerCase().endsWith('.pdf'))
  ) {
    const hint = text || (replied.caption ?? '').trim();
    await handleMediaMessage(env, db, token, chatId, 'document', replied.document.file_id, 'application/pdf', hint);
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: 'reply_pdf_handled' });
    return;
  }

  if (!text) {
    await recordWebhookEvent(db, { chat_type: 'private', is_admin: true, outcome: 'empty_text' });
    return;
  }

  // Show live "typing..." status immediately while LLM Agent thinks & runs tools
  await tgApi(token, 'sendChatAction', { chat_id: chatId, action: 'typing' });

  const history = await loadChatHistory(db, chatId);
  const messages: Array<{ role: 'user' | 'model'; text: string }> = [
    ...history.map((h) => ({ role: (h.role === 'assistant' ? 'model' : 'user') as 'user' | 'model', text: h.content })),
    { role: 'user', text },
  ];

  let finalReply = '';
  const toolsUsed: string[] = [];

  // ReAct Multi-Step Autonomous Agent Loop (up to 4 tool calls, 18s wall-clock guard before CF 30s timeout)
  const loopStartedAt = Date.now();
  for (let step = 0; step < 4; step++) {
    if (step > 0 && Date.now() - loopStartedAt > 18_000) break;
    const decision = await callAiJson<AgentStep>(env, db, SYSTEM_AGENT_PROMPT, messages);
    if (!decision) break;

    if (decision.type === 'tool' && decision.tool) {
      await tgApi(token, 'sendChatAction', { chat_id: chatId, action: 'typing' });
      toolsUsed.push(decision.tool);
      const observation = await executeAgentTool(env, db, token, chatId, decision.tool, decision.args ?? {});
      messages.push({ role: 'model', text: JSON.stringify(decision) });
      messages.push({ role: 'user', text: `TOOL_RESULT(${decision.tool}): ${observation}` });
      continue;
    }

    if (decision.reply) {
      finalReply = decision.reply.trim();
      break;
    }
  }

  if (!finalReply) {
    finalReply =
      toolsUsed.length > 0
        ? `✅ Kaam process ho gaya (${toolsUsed.join(', ')}). Koi aur change karna ho toh seedha bol dijiye.`
        : 'Haan Krishna, bataiye kya karna hai? System status, portal update, group post, ya code me koi bhi change — seedha natural language me bol dijiye.';
  }

  await saveChatTurn(db, chatId, 'user', text);
  await saveChatTurn(db, chatId, 'assistant', finalReply);
  await replyAdmin(token, chatId, finalReply);
  await recordWebhookEvent(db, {
    chat_type: 'private',
    is_admin: true,
    tools: toolsUsed,
    outcome: 'agent_replied',
  });
}
