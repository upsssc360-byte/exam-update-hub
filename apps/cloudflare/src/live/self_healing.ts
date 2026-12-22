/**
 * Phase 2: Self-Healing Engine — Live AI Model Auto-Discovery, Key Cooldown,
 * and Portal Health Watchdog with automatic replacement-URL discovery.
 */

import type { LiveD1Database, ModelAEnv } from './model_a_monitor';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DEFAULT_ADMIN_ID = '1138783169';

export const DEFAULT_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-2.5-flash',
  'gemini-3.8-flash',
] as const;

export const DEFAULT_GROQ_MODELS = [
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
] as const;

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function ensureAgentTables(db: LiveD1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS live_portals (
        id TEXT PRIMARY KEY,
        org TEXT NOT NULL,
        url TEXT NOT NULL,
        tier INTEGER NOT NULL DEFAULT 2,
        enabled INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS admin_drafts (
        id TEXT PRIMARY KEY,
        media_type TEXT NOT NULL DEFAULT 'text',
        file_id TEXT DEFAULT '',
        caption TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS ai_model_state (
        state_key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      )`,
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS watchdog_alerts (
        portal_id TEXT PRIMARY KEY,
        last_alert_at INTEGER NOT NULL,
        suggested_url TEXT DEFAULT ''
      )`,
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS agent_chat_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS exam_deadlines (
        id TEXT PRIMARY KEY,
        org TEXT NOT NULL,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        last_date TEXT NOT NULL,
        reminded_3d INTEGER NOT NULL DEFAULT 0,
        reminded_0d INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
    )
    .run();
}

async function shortKeyId(key: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(buf))
    .slice(0, 6)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function isKeyInCooldown(db: LiveD1Database, provider: string, apiKey: string): Promise<boolean> {
  const kid = await shortKeyId(apiKey);
  const nowSec = Math.floor(Date.now() / 1000);
  const row = await db
    .prepare('SELECT expires_at FROM ai_model_state WHERE state_key = ? LIMIT 1')
    .bind(`cooldown:${provider}:${kid}`)
    .first<{ expires_at?: number }>();
  return Boolean(row && Number(row.expires_at ?? 0) > nowSec);
}

export async function markKeyCooldown(
  db: LiveD1Database,
  provider: string,
  apiKey: string,
  minutes = 45,
): Promise<void> {
  const kid = await shortKeyId(apiKey);
  const expiresAt = Math.floor(Date.now() / 1000) + minutes * 60;
  await db
    .prepare(
      'INSERT OR REPLACE INTO ai_model_state (state_key, value_json, expires_at) VALUES (?, ?, ?)',
    )
    .bind(`cooldown:${provider}:${kid}`, JSON.stringify({ provider, minutes }), expiresAt)
    .run();
}

export async function getActiveGeminiModels(db: LiveD1Database, apiKey: string): Promise<string[]> {
  const nowSec = Math.floor(Date.now() / 1000);
  const cached = await db
    .prepare('SELECT value_json, expires_at FROM ai_model_state WHERE state_key = ? LIMIT 1')
    .bind('models:gemini')
    .first<{ value_json?: string; expires_at?: number }>();
  if (cached && Number(cached.expires_at ?? 0) > nowSec && cached.value_json) {
    try {
      const parsed = JSON.parse(cached.value_json) as string[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall through to refresh
    }
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { headers: { 'User-Agent': UA }, signal: ctrl.signal },
    );
    clearTimeout(timer);
    if (resp.ok) {
      const data = (await resp.json()) as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
      };
      const discovered = (data.models ?? [])
        .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
        .map((m) => String(m.name ?? '').replace(/^models\//, ''))
        .filter((name) => /^(?:gemini-(?:3|4|2\.5)|gemma-4)/.test(name) && !/embedding|tts|imagen|veo|live/i.test(name));
      const merged = [
        ...DEFAULT_GEMINI_MODELS.filter((m) => discovered.includes(m)),
        ...discovered.filter((m) => !(DEFAULT_GEMINI_MODELS as readonly string[]).includes(m)),
        ...DEFAULT_GEMINI_MODELS,
      ].filter((v, i, arr) => arr.indexOf(v) === i).slice(0, 6);

      if (merged.length > 0) {
        await db
          .prepare('INSERT OR REPLACE INTO ai_model_state (state_key, value_json, expires_at) VALUES (?, ?, ?)')
          .bind('models:gemini', JSON.stringify(merged), nowSec + 12 * 3600)
          .run();
        return merged;
      }
    }
  } catch {
    // fallback below
  }
  return [...DEFAULT_GEMINI_MODELS];
}

export async function getActiveGroqModels(db: LiveD1Database, apiKey: string): Promise<string[]> {
  const nowSec = Math.floor(Date.now() / 1000);
  const cached = await db
    .prepare('SELECT value_json, expires_at FROM ai_model_state WHERE state_key = ? LIMIT 1')
    .bind('models:groq')
    .first<{ value_json?: string; expires_at?: number }>();
  if (cached && Number(cached.expires_at ?? 0) > nowSec && cached.value_json) {
    try {
      const parsed = JSON.parse(cached.value_json) as string[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall through
    }
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const resp = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}`, 'User-Agent': UA },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (resp.ok) {
      const data = (await resp.json()) as { data?: Array<{ id?: string }> };
      const discovered = (data.data ?? [])
        .map((m) => String(m.id ?? ''))
        .filter((id) => /(?:gpt-oss|qwen|llama-4)/i.test(id) && !/whisper|guard|tts/i.test(id));
      const merged = [
        ...DEFAULT_GROQ_MODELS.filter((m) => discovered.includes(m)),
        ...discovered.filter((m) => !(DEFAULT_GROQ_MODELS as readonly string[]).includes(m)),
        ...DEFAULT_GROQ_MODELS,
      ].filter((v, i, arr) => arr.indexOf(v) === i).slice(0, 5);
      if (merged.length > 0) {
        await db
          .prepare('INSERT OR REPLACE INTO ai_model_state (state_key, value_json, expires_at) VALUES (?, ?, ?)')
          .bind('models:groq', JSON.stringify(merged), nowSec + 12 * 3600)
          .run();
        return merged;
      }
    }
  } catch {
    // fallback below
  }
  return [...DEFAULT_GROQ_MODELS];
}

async function discoverAlternativeNoticeUrl(portalUrl: string): Promise<string> {
  try {
    const origin = new URL(portalUrl).origin;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const resp = await fetch(origin, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return '';
    const htmlText = await resp.text();
    const re = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'<>`]+))[^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(htmlText)) !== null) {
      const href = (m[1] || m[2] || m[3] || '').trim();
      const txt = (m[4] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (!/(?:notice|notif|recruit|whats-new|career|advt|latest|सूचना|भर्ती)/i.test(`${href} ${txt}`)) {
        continue;
      }
      try {
        const abs = new URL(href, origin).toString();
        if (abs !== portalUrl && new URL(abs).hostname.replace(/^www\./, '') === new URL(portalUrl).hostname.replace(/^www\./, '')) {
          return abs;
        }
      } catch {
        continue;
      }
    }
    return '';
  } catch {
    return '';
  }
}

export async function runWatchdogCheck(
  env: ModelAEnv & { TELEGRAM_ADMIN_CHAT_ID?: string },
  db: LiveD1Database,
): Promise<{ alerted: number }> {
  const token = (env.TELEGRAM_EXAM_ALERT_BOT_TOKEN ?? '').trim();
  const adminId = (env.TELEGRAM_ADMIN_CHAT_ID ?? DEFAULT_ADMIN_ID).trim();
  if (!token || !adminId) return { alerted: 0 };

  await ensureAgentTables(db);
  const failing = await db
    .prepare(
      `SELECT h.portal_id, h.org, h.url, h.last_status, h.last_error, h.consecutive_failures
       FROM live_portal_health h
       INNER JOIN live_portals p ON p.id = h.portal_id AND p.enabled = 1
       WHERE h.consecutive_failures >= 15
       ORDER BY h.consecutive_failures DESC
       LIMIT 2`,
    )
    .all<{
      portal_id: string;
      org: string;
      url: string;
      last_status: number;
      last_error: string;
      consecutive_failures: number;
    }>();

  const rows = failing.results ?? [];
  const nowSec = Math.floor(Date.now() / 1000);
  let alerted = 0;

  for (const row of rows) {
    const prev = await db
      .prepare('SELECT last_alert_at FROM watchdog_alerts WHERE portal_id = ? LIMIT 1')
      .bind(row.portal_id)
      .first<{ last_alert_at?: number }>();
    if (prev && nowSec - Number(prev.last_alert_at ?? 0) < 48 * 3600) {
      continue;
    }

    const suggested = await discoverAlternativeNoticeUrl(row.url);

    let msg =
      `🛡️ <b>Watchdog Alert: ${escapeHtml(row.org)}</b>\n\n` +
      `■ Portal <code>${escapeHtml(row.portal_id)}</code> lagataar <b>${row.consecutive_failures}</b> baar fail hua.\n` +
      `■ Error: <code>${escapeHtml(row.last_error || `http_${row.last_status}`)}</code>\n` +
      `■ Current URL: ${escapeHtml(row.url)}`;
    const buttons: Array<Array<{ text: string; callback_data: string }>> = [];
    if (suggested) {
      msg += `\n\n💡 <b>Auto-Discovered Notice URL:</b>\n${escapeHtml(suggested)}`;
      buttons.push([
        { text: '✅ Switch to New URL', callback_data: `apply_url:${row.portal_id}` },
        { text: '⏸️ Pause Portal', callback_data: `pause_portal:${row.portal_id}` },
      ]);
    } else {
      buttons.push([{ text: '⏸️ Pause Portal', callback_data: `pause_portal:${row.portal_id}` }]);
    }

    const sendResp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: adminId,
        text: msg,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buttons },
      }),
    }).catch(() => null);
    if (sendResp?.ok) {
      await db
        .prepare('INSERT OR REPLACE INTO watchdog_alerts (portal_id, last_alert_at, suggested_url) VALUES (?, ?, ?)')
        .bind(row.portal_id, nowSec, suggested)
        .run();
      alerted += 1;
    }
  }
  return { alerted };
}
