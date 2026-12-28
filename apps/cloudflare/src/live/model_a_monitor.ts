/**
 * Model A: 100% Cloudflare Real-Time Exam Monitor (1-min cron + D1 + Gemini/Groq + Telegram sendDocument).
 *
 * - Scans Tier-1 national & UP portals every 2 minutes (round-robin 7/min)
 *   and Tier-2/3 state & court portals every ~22 minutes (2/min).
 * - Deduplicates permanently in Cloudflare D1 (`live_seen_notices`) by both URL and canonical topic.
 * - Sends real PDFs directly via Telegram `sendDocument` with AI-extracted Hindi headline + `■` bullets.
 */

import { ALL_EXAM_PORTALS, type ExamPortal } from './portals';
import {
  EXPANSION_LIVE_PORTALS,
  EXPANSION_MONITORING_POLICY,
  EXPANSION_REGISTRY_METADATA,
  EXPANSION_SOURCES,
  EXPANSION_SOURCE_BY_ID,
} from './expansion_portals';
import {
  ensureAgentTables,
  getActiveGeminiModels,
  getActiveGroqModels,
  isKeyInCooldown,
  markKeyCooldown,
  runWatchdogCheck,
} from './self_healing';
import {
  PACING_CONFIG,
  NOISE_FILTER_RE,
  STUDENT_RELEVANCE_RE,
  classifyStudentNotice,
  normalizeDevanagariDigits,
  parseFlexibleNoticeDate,
  canonicalizeNoticeUrl,
  evaluateNoticeDeduplication,
  extractNextPageUrls,
  selectRotatedSections,
  recordSectionScanState,
  evaluatePortalAuthorization,
  ensureDurableQueueTables,
  constantTimeEquals,
  enqueuePendingNotice,
  extendPendingNoticeLease,
  recoverExpiredLeases,
  claimNextFairPendingNotice,
  markPendingNoticePublished,
  markPendingNoticeSkipped,
  markPendingNoticeRetryOrDeadLetter,
  recordSchedulerRun,
  recordDeliveryMetric,
  getLiveObservabilityMetrics,
} from './durable_queue';
import type { D1Database } from './durable_queue';

export interface LiveD1Prepared {
  bind(...values: unknown[]): LiveD1Prepared;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
}

export interface LiveD1Database {
  prepare(query: string): LiveD1Prepared;
}

export interface ModelAEnv {
  DB?: unknown;
  LIVE_MODEL_A_ENABLED?: string;
  ENABLE_AUTOMATED_COLLECTION?: string;
  PUBLISH_PUBLIC_CHANNEL?: string;
  TELEGRAM_EXAM_ALERT_BOT_TOKEN?: string;
  TELEGRAM_EXAM_CHAT_ID?: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEY_1?: string;
  GEMINI_API_KEY_2?: string;
  GROQ_API_KEY?: string;
  GROQ_API_KEY_2?: string;
  GH_PERSONAL_ACCESS_TOKEN?: string;
  TELEGRAM_ADMIN_CHAT_ID?: string;
  INDIA_RELAY_URL?: string;
  INDIA_RELAY_TOKEN?: string;
  ADMIN_API_TOKEN?: string;
  MIN_PUBLISH_GAP_MS?: string;
}

const DEFAULT_INDIA_RELAY_URL = 'https://test-8182.onvoroa.com';
let activeRelayUrl = DEFAULT_INDIA_RELAY_URL;
let activeRelayToken = '';

export interface NoticeSummary {
  headline: string;
  bullets: string[];
  skip: boolean;
  usedAi: boolean;
}

export interface ModelATickResult {
  executed: boolean;
  reason: string;
  checkedPortals: number;
  seededPortals: number;
  published: number;
  enqueued?: number;
  heldUnauthorized?: number;
  recoveredLeases?: number;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const OFFICIAL_SUFFIXES = ['.gov.in', '.nic.in', '.ac.in', '.org.in'];
const MAX_PDF_BYTES = 7 * 1024 * 1024;



const NOISE_RE = NOISE_FILTER_RE;
const EXAM_RE = STUDENT_RELEVANCE_RE;
const NAV_GARBAGE_RE =
  /^(?:home|about(?:\s+us)?|contact(?:\s+us)?|privacy\s*policy|terms(?:\s+and\s+conditions)?|disclaimer|sitemap|site\s*map|faq|help|feedback|gallery|photo\s*gallery|video\s*gallery|rti|right\s+to\s+information|citizen\s+charter|screen\s+reader|skip\s+to\s+main|archive|login|sign\s*in|logout|register|downloads?|links?|important\s+links?|useful\s+links?|copyright|web\s+information\s+manager|accessibility|hyperlinking\s+policy)$/i;
const LINK_RE = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'<>`]+))[^>]*>([\s\S]*?)<\/a>/gi;
const MIRROR_SUFFIX_RE =
  /\s*(?:[([{]\s*(?:link|server|mirror|part)\s*[-_#:]?\s*\d*\s*[)\]}]|\b(?:link|server)\s*[-_#:]?\s*\d+\b|\bnew\s*!*\b|\bclick\s+here\b)/gi;
const GENERIC_LINK_RE =
  /^(?:click\s+here|view(?:\s+more|\s+notice|\s+pdf)?|download(?:\s+pdf)?|link\s*\d*|server\s*\d*|read\s+more|more|archive|login|home|notice)$/i;

const SYSTEM_PROMPT = `आप भारत के प्रमुख सरकारी परीक्षा अपडेट टेलीग्राम चैनल (@examindiano1) के अनुभवी हिंदी एडमिन हैं।
आपको एक आधिकारिक सरकारी परीक्षा नोटिस/PDF या पोर्टल पेज की जानकारी दी जाएगी।

सख्त नियम:
1. केवल JSON लौटाएं — कोई markdown code fence या अतिरिक्त टेक्स्ट नहीं:
   {"headline": "...", "bullets": ["...", "..."], "skip": false}
2. headline: 1 छोटा, स्पष्ट और दमदार हिंदी शीर्षक लिखें जिससे छात्र को तुरंत पता चले कि किस बोर्ड/परीक्षा का क्या अपडेट आया है।
   "(link1)", "(link2)", "Click Here" जैसे कच्चे वेब शब्द कभी न लिखें।
3. bullets: 2 से 3 ठोस, काम के तथ्य लिखें जिनसे छात्र को 3 सेकंड में पूरा Overview मिल जाए कि यह नोटिस उनके काम का है या skip करना है (पद का नाम, कुल पद संख्या, योग्यता/विभाग, आवेदन शुरू/अंतिम तिथि, परीक्षा तिथि/शिफ्ट, रिजल्ट/कट-ऑफ/आपत्ति तिथि या मुख्य बदलाव)।
   - सख्त मनाही (NEVER write generic filler): "आधिकारिक अपडेट जारी", "विस्तृत विवरण आधिकारिक वेबसाइट/PDF पर देखें", "अभ्यर्थी नवीनतम जानकारी लिंक से प्राप्त कर सकते हैं" जैसी खाली लाइनें कभी न लिखें।
   - कोई भी तारीख, संख्या या तथ्य अपनी तरफ से न गढ़ें; चेतावनी (⚠️) या "(सत्यापित)" न लिखें।
4. skip: true करें अगर सामग्री टेंडर, कोटेशन, ट्रांसफर, 404/Error, या सिर्फ एक सामान्य वेबसाइट होमपेज/कैटेगरी लिंक हो जिसमें कोई नया ठोस परीक्षा नोटिस नहीं है।`;

const SECTION_LINK_RE =
  /\b(?:notice\s*board|latest\s*news|what'?s\s*new|result|admit\s*card|hall\s*ticket|answer\s*key|model\s*answer|recruit|vacanc|advertisement|notification|press\s*(?:note|release)|announcement)\b|सूचना|परिणाम|प्रवेश\s*पत्र|उत्तर\s*कुंजी|विज्ञापन|भर्ती/i;

const PORTAL_SECTIONS_MAP: ReadonlyMap<string, readonly string[]> = new Map(
  ALL_EXAM_PORTALS.filter((p) => p.sections && p.sections.length > 0).map((p) => [p.id, p.sections!]),
);

const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  ...ALL_EXAM_PORTALS.flatMap((p) => {
    const urls = [p.url, ...(p.sections ?? [])];
    return urls.flatMap((u) => {
      try {
        const host = new URL(u).hostname.toLowerCase().replace(/\.$/, '');
        return host.startsWith('www.') ? [host, host.slice(4)] : [host];
      } catch {
        return [];
      }
    });
  }),
  ...EXPANSION_SOURCES.flatMap((s) => {
    const rawDomains = [s.official_domain, ...(s.allowed_subdomains ?? [])];
    return rawDomains.flatMap((d) => {
      const host = String(d || '').toLowerCase().replace(/^https?:\/\//, '').split('/')[0].replace(/\.$/, '');
      if (!host) return [];
      return host.startsWith('www.') ? [host, host.slice(4)] : [host];
    });
  }),
  'westbengalssc.com',
  'licindia.in',
  'aai.aero',
  'aai.aero.in',
]);

const MONTH_MAP: Readonly<Record<string, number>> = {
  jan: 1, january: 1, 'जनवरी': 1,
  feb: 2, february: 2, 'फरवरी': 2, 'फ़रवरी': 2,
  mar: 3, march: 3, 'मार्च': 3,
  apr: 4, april: 4, 'अप्रैल': 4,
  may: 5, 'मई': 5,
  jun: 6, june: 6, 'जून': 6,
  jul: 7, july: 7, 'जुलाई': 7,
  aug: 8, august: 8, 'अगस्त': 8,
  sep: 9, sept: 9, september: 9, 'सितंबर': 9, 'सितम्बर': 9,
  oct: 10, october: 10, 'अक्टूबर': 10, 'अक्तूबर': 10,
  nov: 11, november: 11, 'नवंबर': 11, 'नवम्बर': 11,
  dec: 12, december: 12, 'दिसंबर': 12, 'दिसम्बर': 12,
};

function extractPastOrTodayDatesIso(rawText: string, todayIso: string): string[] {
  const text = normalizeDevanagariDigits(rawText);
  const found: string[] = [];
  const flex = parseFlexibleNoticeDate(text);
  if (flex && flex <= todayIso) found.push(flex);
  const addDate = (y: number, m: number, d: number) => {
    if (y < 2015 || y > 2035 || m < 1 || m > 12 || d < 1 || d > 31) return;
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (iso <= todayIso) found.push(iso);
  };

  for (const m of text.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/g)) {
    addDate(Number(m[3]), Number(m[2]), Number(m[1]));
  }
  for (const m of text.matchAll(/\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/g)) {
    addDate(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  for (const m of text.matchAll(/\b(\d{1,2})\s*(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[,.]?\s+(20\d{2}|\d{2})\b/gi)) {
    const mon = MONTH_MAP[m[2].toLowerCase()];
    const yr = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (mon) addDate(yr, mon, Number(m[1]));
  }
  for (const m of text.matchAll(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?[,.]?\s+(20\d{2})\b/gi)) {
    const mon = MONTH_MAP[m[1].toLowerCase()];
    if (mon) addDate(Number(m[3]), mon, Number(m[2]));
  }
  for (const m of text.matchAll(/(?:^|[^\d])(\d{2})(\d{2})(20\d{2})(?:$|[^\d])/g)) {
    addDate(Number(m[3]), Number(m[2]), Number(m[1]));
  }
  for (const m of text.matchAll(/(?:^|[^\d])(20\d{2})(\d{2})(\d{2})(?:$|[^\d])/g)) {
    addDate(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  return found;
}

export function isStalePreTodayNotice(
  title: string,
  url: string,
  pageText = '',
  now: Date = new Date(),
): boolean {
  const todayIso = istDateIso(now, 0);
  const minFreshIso = istDateIso(now, -1); // Allow Today + Yesterday (IST) so late-night sleep-window notices aren't dropped at 5 AM
  const currentYear = Number(todayIso.slice(0, 4));
  const metaText = `${title} ${url}`;
  const dates = extractPastOrTodayDatesIso(metaText, todayIso);

  if (pageText) {
    const header = pageText.slice(0, 1200);
    for (const m of header.matchAll(/(?:dated|date|दिनांक|published\s*on|upload\s*date)\s*[:\-]?\s*([^\n]{6,40})/gi)) {
      dates.push(...extractPastOrTodayDatesIso(m[1], todayIso));
    }
  }

  if (dates.length > 0) {
    const latest = dates.sort().at(-1)!;
    return latest < minFreshIso;
  }

  // Never reject based on bare recruitment/advt year (e.g. 2016/2020/2022/2025);
  // only explicit full publication dates determine staleness!
  void currentYear;
  return false;
}

export function isFreshListedDate(listedDate: string, now: Date): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(listedDate) &&
    listedDate >= istDateIso(now, -1) && listedDate <= istDateIso(now, 0);
}

export function getIstClock(now: Date = new Date()): { hour: number; minute: number; totalMinutes: number } {
  const istMs = now.getTime() + 330 * 60_000;
  const d = new Date(istMs);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  return { hour, minute, totalMinutes: hour * 60 + minute };
}

export function isSleepHoursIst(now: Date = new Date()): boolean {
  const { hour } = getIstClock(now);
  return hour >= 23 || hour < 5;
}

/**
 * Select a bounded batch of portals for this 1-minute tick:
 * - Tier 1 (14 portals): 7 portals per minute -> every Tier-1 portal scanned every 2 minutes!
 * - Tier 2 & 3 (45 portals): 2 portals per minute -> every remaining portal scanned every ~22 minutes!
 */
function insertedChanges(result: unknown): number {
  if (result && typeof result === 'object' && 'meta' in result) {
    const meta = (result as { meta?: { changes?: unknown } }).meta;
    if (meta && typeof meta.changes === 'number' && Number.isFinite(meta.changes)) {
      return meta.changes;
    }
  }
  return 0;
}

/**
 * Seed the 29 non-blocked expansion portals as DISABLED rows (enabled=0).
 * Used only when the live_portals table is empty; existing rows are preserved
 * via INSERT OR IGNORE and are never enabled by registry presence.
 */
export async function seedDisabledExpansionPortals(db: LiveD1Database): Promise<number> {
  let inserted = 0;
  for (const portal of EXPANSION_LIVE_PORTALS) {
    const result = await db
      .prepare('INSERT OR IGNORE INTO live_portals (id, org, url, tier, enabled) VALUES (?, ?, ?, ?, 0)')
      .bind(portal.id, portal.org, portal.url, portal.tier)
      .run();
    inserted += insertedChanges(result);
  }
  return inserted;
}

export async function loadDynamicPortals(db: LiveD1Database): Promise<ExamPortal[]> {
  await ensureAgentTables(db);
  const existing = await db.prepare('SELECT COUNT(*) AS cnt FROM live_portals').first<{ cnt?: number }>();
  if (!existing || Number(existing.cnt ?? 0) === 0) {
    for (const p of ALL_EXAM_PORTALS) {
      await db
        .prepare('INSERT OR IGNORE INTO live_portals (id, org, url, tier, enabled) VALUES (?, ?, ?, ?, 1)')
        .bind(p.id, p.org, p.url, p.tier)
        .run();
    }
    // Expansion rows are seeded only in this empty-table branch, always disabled.
    await seedDisabledExpansionPortals(db);
    return [...ALL_EXAM_PORTALS];
  }
  // Migrations 0028/0030 insert a couple of protected portals on a fresh DB.
  // Make sure every protected runtime portal exists without overwriting or
  // re-enabling existing rows controlled by operators.
  const presentRows = await db
    .prepare('SELECT id FROM live_portals')
    .all<{ id: string }>();
  const presentIds = new Set((presentRows.results ?? []).map((r) => r.id));
  for (const p of ALL_EXAM_PORTALS) {
    if (presentIds.has(p.id)) continue;
    await db
      .prepare('INSERT OR IGNORE INTO live_portals (id, org, url, tier, enabled) VALUES (?, ?, ?, ?, 1)')
      .bind(p.id, p.org, p.url, p.tier)
      .run();
  }
  const rows = await db
    .prepare('SELECT id, org, url, tier FROM live_portals WHERE enabled = 1 ORDER BY tier ASC, id ASC')
    .all<{ id: string; org: string; url: string; tier: number }>();
  const list = (rows.results ?? []).map((r) => ({
    id: r.id,
    org: r.org,
    url: r.url,
    tier: (r.tier === 1 || r.tier === 3 ? r.tier : 2) as 1 | 2 | 3,
    sections: PORTAL_SECTIONS_MAP.get(r.id),
  }));
  return list.length > 0 ? list : [...ALL_EXAM_PORTALS];
}

export function selectPortalsForMinute(
  now: Date = new Date(),
  sourcePortals: readonly ExamPortal[] = ALL_EXAM_PORTALS,
): ExamPortal[] {
  const { totalMinutes } = getIstClock(now);
  const tier1 = sourcePortals.filter((p) => p.tier === 1);
  const rest = sourcePortals.filter((p) => p.tier !== 1);

  let t1Slice: ExamPortal[];
  if (tier1.length > 14) {
    const batchSize = 6;
    const t1Start = (totalMinutes * batchSize) % tier1.length;
    t1Slice = [];
    for (let i = 0; i < batchSize; i++) {
      t1Slice.push(tier1[(t1Start + i) % tier1.length]);
    }
  } else {
    const half = Math.ceil(tier1.length / 2);
    t1Slice = totalMinutes % 2 === 0 ? tier1.slice(0, half) : tier1.slice(half);
  }

  const restBatch: ExamPortal[] = [];
  if (rest.length > 0) {
    const start = (totalMinutes * 2) % rest.length;
    restBatch.push(rest[start]);
    if (rest.length > 1) {
      restBatch.push(rest[(start + 1) % rest.length]);
    }
  }
  return [...t1Slice, ...restBatch];
}

export function isOfficialUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (OFFICIAL_SUFFIXES.some((sfx) => host.endsWith(sfx))) return true;
    if (ALLOWED_HOSTS.has(host)) return true;
    for (const h of ALLOWED_HOSTS) {
      if (host.endsWith(`.${h}`)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function cleanRawTitle(title: string): string {
  return (title || '')
    .replace(MIRROR_SUFFIX_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-:|,/•]+|[\s\-:|,/•]+$/g, '');
}

export function canonicalTopicKey(org: string, title: string): string {
  const base = cleanRawTitle(title)
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .trim();
  return `${org.toLowerCase().trim()}|${base}`;
}

const TEMPLATE_OR_UI_GARBAGE_RE = /\{\{|\}\}|\|\s*translate|\bsetting_hm\b|\bsitesettings\b/i;

export function isGenericAnchor(title: string): boolean {
  const cleaned = cleanRawTitle(title);
  return cleaned.length < 8 || GENERIC_LINK_RE.test(cleaned) || TEMPLATE_OR_UI_GARBAGE_RE.test(cleaned);
}

function decodeBasicEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (orig, dec) => {
      const code = Number(dec);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : orig;
    })
    .replace(/&#x([0-9a-f]+);/gi, (orig, hex) => {
      const code = parseInt(hex, 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : orig;
    })
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;|&#160;/gi, ' ');
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function extractVisibleHtmlText(htmlText: string, maxChars = 3200): string {
  return decodeBasicEntities(
    htmlText
      .replace(/<(script|style|noscript|svg|nav|footer)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
}

export function classifyTitle(title: string): { emoji: string; label: string } {
  const low = title.toLowerCase();
  if (/admit\s*card|hall\s*ticket|district\s+information\s+slip|प्रवेश\s+पत्र/.test(low)) {
    return { emoji: '🎫', label: 'एडमिट कार्ड अपडेट' };
  }
  if (/result|merit|selected|परिणाम/.test(low)) {
    return { emoji: '🏆', label: 'परीक्षा परिणाम अपडेट' };
  }
  if (/answer\s*key|उत्तर\s+कुंजी/.test(low)) {
    return { emoji: '📝', label: 'उत्तर कुंजी (Answer Key)' };
  }
  if (/calendar|schedule|time\s*table|परीक्षा/.test(low)) {
    return { emoji: '📅', label: 'परीक्षा कार्यक्रम' };
  }
  if (/advt|recruit|vacanc|भर्ती|विज्ञापन/.test(low)) {
    return { emoji: '🔥', label: 'नई भर्ती सूचना' };
  }
  return { emoji: '🌀', label: 'आधिकारिक परीक्षा सूचना' };
}

export function buildBrandedPdfFilename(org: string, title: string): string {
  const o = (org || 'Official').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20) || 'Official';
  const t =
    cleanRawTitle(title)
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40) || 'Notice';
  return `${o}_${t}_@examindiano1.pdf`;
}

function pickNaturalEmojis(rawTitle: string, url: string): { head: string; bullet: string; link: string } {
  const low = rawTitle.toLowerCase();
  let seed = 0;
  for (const ch of `${rawTitle}|${url}`) seed += ch.charCodeAt(0);
  const headPool = /admit\s*card|hall\s*ticket|call\s*letter|प्रवेश\s+पत्र/.test(low)
    ? ['🎫', '🪪', '📄', '📢', '📌']
    : /result|merit|score\s*card|scorecard|marks|cut-?off|परिणाम|स्कोरकार्ड/.test(low)
      ? ['🏆', '🎉', '📊', '✅', '🎯']
      : /answer\s*key|objection|response\s*sheet|उत्तर\s+कुंजी/.test(low)
        ? ['📝', '📋', '🔍', '✏️', '📌']
        : /calendar|schedule|time\s*table|exam\s*date|postpone|परीक्षा\s+तिथि/.test(low)
          ? ['📅', '🗓️', '⏰', '📢', '🔔']
          : /advt|recruit|vacanc|apply|भर्ती|विज्ञापन/.test(low)
            ? ['🔥', '🚨', '📣', '🆕', '💼']
            : ['📢', '📌', '🔔', '📰', '⚡', '🗞️'];
  const bulletPool = ['▪️', '🔹', '👉', '✔️', '🔸', '•'];
  const linkPool = ['🔗', '📥', '🌐', '📎', '👉'];
  return {
    head: headPool[seed % headPool.length],
    bullet: bulletPool[Math.floor(seed / 7) % bulletPool.length],
    link: linkPool[Math.floor(seed / 13) % linkPool.length],
  };
}

export function buildTelegramCaption(
  org: string,
  rawTitle: string,
  url: string,
  hasPdf: boolean,
  summary: NoticeSummary,
): string {
  const { head, bullet, link } = pickNaturalEmojis(rawTitle, url);
  const linkLabel = hasPdf
    ? `आधिकारिक PDF लिंक (${escapeHtml(org)})`
    : `आधिकारिक नोटिस लिंक (${escapeHtml(org)})`;
  const lines = [`${head} <b>${escapeHtml(summary.headline)}</b>`];
  if (summary.bullets.length > 0) {
    lines.push('');
    for (const b of summary.bullets.slice(0, 3)) {
      lines.push(`${bullet} ${escapeHtml(b)}`);
    }
  }
  const footerPool = [
    '<blockquote>📢 Exam India — https://t.me/examindiano1</blockquote>',
    '<blockquote>🎓 Join Exam India: https://t.me/examindiano1</blockquote>',
    '<blockquote>📌 Exam India Updates • https://t.me/examindiano1</blockquote>',
    '<blockquote>🔔 Exam India: https://t.me/examindiano1</blockquote>',
  ];
  let fSeed = 0;
  for (let i = 0; i < url.length; i++) fSeed = (fSeed * 31 + url.charCodeAt(i)) >>> 0;
  lines.push('', `${link} <a href="${escapeHtml(url)}">${linkLabel}</a>`, footerPool[fSeed % footerPool.length]);
  return lines.join('\n').slice(0, 1024);
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function parseSummaryJson(raw: string): NoticeSummary | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  const fenced = cleaned.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
  if (fenced) {
    cleaned = fenced[1];
  } else {
    const brace = cleaned.match(/\{[\s\S]*\}/);
    if (brace) cleaned = brace[0];
  }
  try {
    const data = JSON.parse(cleaned) as Record<string, unknown>;
    if (data.skip === true) {
      return { headline: '', bullets: [], skip: true, usedAi: true };
    }
    const headline = cleanRawTitle(String(data.headline ?? '').trim()).slice(0, 180);
    if (!headline) return null;
    const rawBullets = Array.isArray(data.bullets) ? data.bullets : [];
    const bullets = rawBullets
      .slice(0, 3)
      .map((item) =>
        String(item ?? '')
          .replace(/^[\s■•\-*]+/, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 220),
      )
      .filter((b) => b.length > 0 && !b.includes('⚠️') && !b.includes('आधिकारिक वेबसाइट पर सत्यापित'));
    return { headline, bullets, skip: false, usedAi: true };
  } catch {
    return null;
  }
}

export function buildFallbackSummary(org: string, rawTitle: string, label: string): NoticeSummary {
  const cleaned = cleanRawTitle(rawTitle) || rawTitle.trim();
  const low = cleaned.toLowerCase();
  if (/admit\s*card|hall\s*ticket|प्रवेश\s+पत्र/.test(low)) {
    return {
      headline: `${org}: ${cleaned} — एडमिट कार्ड जारी!`.slice(0, 180),
      bullets: [
        `${org} द्वारा ${cleaned} से जुड़ा प्रवेश पत्र लिंक आधिकारिक पोर्टल पर जारी कर दिया गया है।`,
        'अभ्यर्थी नीचे दिए गए आधिकारिक लिंक से अपना एडमिट कार्ड डाउनलोड कर सकते हैं।',
      ],
      skip: false,
      usedAi: false,
    };
  }
  if (/result|merit|परिणाम/.test(low)) {
    return {
      headline: `${org}: ${cleaned} — परिणाम घोषित!`.slice(0, 180),
      bullets: [
        `${org} ने ${cleaned} का आधिकारिक परिणाम जारी कर दिया है।`,
        'अभ्यर्थी नीचे दिए लिंक या संलग्न PDF से परिणाम विवरण देख सकते हैं।',
      ],
      skip: false,
      usedAi: false,
    };
  }
  return {
    headline: `${org}: ${cleaned}`.slice(0, 180),
    bullets: [
      `${org} द्वारा ${label} से जुड़ा नया आधिकारिक अपडेट जारी किया गया है।`,
      'संपूर्ण विवरण के लिए नीचे दिया गया आधिकारिक नोटिस/PDF देखें।',
    ],
    skip: false,
    usedAi: false,
  };
}

// Indian gov hosts that consistently geo-block Cloudflare datacenter IPs;
// route them via Mumbai India Relay first to avoid wasting 12s on edge timeout.
const INDIA_RELAY_FIRST_HOSTS = new Set<string>([
  'www.rrbcdg.gov.in',
  'rrbcdg.gov.in',
  'hpsc.gov.in',
  'www.hpsc.gov.in',
  'www.asrb.org.in',
  'asrb.org.in',
  'sssb.punjab.gov.in',
  'rac.gov.in',
  'www.rac.gov.in',
  'fci.gov.in',
  'www.fci.gov.in',
  'uppbpb.gov.in',
  'www.uppbpb.gov.in',
  'nabard.org',
  'www.nabard.org',
  'rpsc.rajasthan.gov.in',
  'recruitment.rajasthan.gov.in',
  'rrb.indianrailways.gov.in',
  'www.rrbpatna.gov.in',
  'www.rrbbnc.gov.in',
  'www.rrbsecunderabad.gov.in',
  'www.rrbkolkata.gov.in',
  'www.rrcb.gov.in',
]);

// JS-rendered / SPA portals whose notice boards are populated by Layer-2 Playwright scanner.
// When the 1-min static Worker gets HTTP 200 with 0 links, preserve any prior non-zero link count
// so the Worker does not overwrite Playwright's healthy link count back to 0.
const JS_SPA_PORTAL_IDS = new Set<string>([
  'up_essc',
  'fci',
  'aai',
  'fssai',
  'mpesb',
  'nvs',
  'rbi',
  'rssb',
  'lic',
]);

async function fetchViaRelay(url: string): Promise<Response | null> {
  if (!activeRelayUrl || !activeRelayToken) return null;
  const rCtrl = new AbortController();
  // Relay upstream timeout is 20s; keep the Worker abort slightly above it so
  // the relay can return a structured error/response instead of being cut off.
  const rTimer = setTimeout(() => rCtrl.abort(), 21_000);
  try {
    const rResp = await fetch(`${activeRelayUrl}/fetch?url=${encodeURIComponent(url)}`, {
      headers: { Authorization: `Bearer ${activeRelayToken}`, 'User-Agent': UA },
      signal: rCtrl.signal,
    });
    if (rResp.ok) return rResp;
  } catch {
    return null;
  } finally {
    clearTimeout(rTimer);
  }
  return null;
}

async function fetchDirectWithTimeout(url: string, timeoutMs: number): Promise<Response | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
      },
      redirect: 'follow',
      signal: ctrl.signal,
    });
    if (resp.ok && isOfficialUrl(resp.url || url)) return resp;
  } catch {
    // Direct fetch from Cloudflare edge failed/timed out
  } finally {
    clearTimeout(timer);
  }
  return null;
}

async function fetchWithTimeout(url: string, timeoutMs = 12000): Promise<Response | null> {
  if (!isOfficialUrl(url)) return null;
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (INDIA_RELAY_FIRST_HOSTS.has(host) && activeRelayUrl && activeRelayToken) {
    const relayResp = await fetchViaRelay(url);
    if (relayResp) return relayResp;
    return await fetchDirectWithTimeout(url, Math.min(timeoutMs, 8000));
  }
  const directResp = await fetchDirectWithTimeout(url, timeoutMs);
  if (directResp) return directResp;
  return await fetchViaRelay(url);
}

async function postJsonWithTimeout(
  url: string,
  timeoutMs = 8000,
  referer = 'https://upsssc.gov.in/Default.aspx',
): Promise<Response | null> {
  if (!isOfficialUrl(url)) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        Accept: 'application/json, text/plain, */*',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: referer,
      },
      body: '{}',
      redirect: 'follow',
      signal: ctrl.signal,
    });
    if (resp.ok && isOfficialUrl(resp.url || url)) return resp;
  } catch {
    // Direct official POST API failed/timed out.
  } finally {
    clearTimeout(timer);
  }
  return null;
}

function findEmbeddedPdfUrl(htmlText: string, pageUrl: string): string | null {
  LINK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = LINK_RE.exec(htmlText)) !== null) {
    const href = decodeBasicEntities(m[1] || m[2] || m[3] || '').trim();
    if (!isPdfLikeUrl(href)) continue;
    try {
      const abs = new URL(href, pageUrl).toString();
      if (isOfficialUrl(abs)) return abs;
    } catch {
      continue;
    }
  }
  return null;
}

async function callGemini(
  apiKey: string,
  model: string,
  userPrompt: string,
  pdfBytes: Uint8Array | null,
): Promise<NoticeSummary | null> {
  const parts: Record<string, unknown>[] = [{ text: userPrompt }];
  if (pdfBytes && pdfBytes.byteLength > 0 && pdfBytes.byteLength <= 4 * 1024 * 1024) {
    parts.push({
      inlineData: {
        mimeType: 'application/pdf',
        data: bytesToBase64(pdfBytes),
      },
    });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 18_000);
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
        signal: ctrl.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 420,
            responseMimeType: 'application/json',
          },
        }),
      },
    );
    if (!resp.ok) return null;
    const body = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    return parseSummaryJson(text);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq(apiKey: string, model: string, userPrompt: string): Promise<NoticeSummary | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'User-Agent': UA,
      },
      signal: ctrl.signal,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 420,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!resp.ok) return null;
    const body = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return parseSummaryJson(body.choices?.[0]?.message?.content ?? '');
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function summarizeNotice(
  env: ModelAEnv,
  db: LiveD1Database,
  org: string,
  rawTitle: string,
  url: string,
  label: string,
  pageText: string,
  pdfBytes: Uint8Array | null,
): Promise<NoticeSummary> {
  const cleanedTitle = cleanRawTitle(rawTitle) || rawTitle.trim();
  let prompt = `बोर्ड/संस्थान: ${org}\nश्रेणी: ${label}\nलिंक शीर्षक: ${cleanedTitle}\nआधिकारिक URL: ${url}\n`;
  if (pdfBytes) {
    prompt += '\n(संलग्न आधिकारिक PDF के पहले पृष्ठ व मुख्य सामग्री को ध्यान से पढ़कर सटीक हिंदी शीर्षक और 2-3 मुख्य बिंदु लिखें।)\n';
  } else if (pageText.length >= 60) {
    prompt += `\nपेज से प्राप्त सामग्री:\n${pageText.slice(0, 3200)}\n`;
  } else {
    prompt += '\n(पेज पर केवल आधिकारिक लिंक उपलब्ध है — शीर्षक और बोर्ड के आधार पर स्पष्ट हिंदी अपडेट लिखें, कोई अनवेरिफाइड तारीख न जोड़ें।)\n';
  }

  const geminiKeys = [env.GEMINI_API_KEY, env.GEMINI_API_KEY_1, env.GEMINI_API_KEY_2]
    .map((k) => (k ?? '').trim())
    .filter((k, idx, arr) => k.length > 0 && arr.indexOf(k) === idx);

  for (const key of geminiKeys) {
    if (await isKeyInCooldown(db, 'gemini', key)) continue;
    const activeModels = await getActiveGeminiModels(db, key);
    for (const model of activeModels.slice(0, 4)) {
      const res = await callGemini(key, model, prompt, pdfBytes);
      if (res) return res;
    }
    await markKeyCooldown(db, 'gemini', key, 10);
  }

  if (!pdfBytes) {
    const groqKeys = [env.GROQ_API_KEY, env.GROQ_API_KEY_2]
      .map((k) => (k ?? '').trim())
      .filter((k, idx, arr) => k.length > 0 && arr.indexOf(k) === idx);
    for (const key of groqKeys) {
      if (await isKeyInCooldown(db, 'groq', key)) continue;
      const activeModels = await getActiveGroqModels(db, key);
      for (const model of activeModels.slice(0, 3)) {
        const res = await callGroq(key, model, prompt);
        if (res) return res;
      }
      await markKeyCooldown(db, 'groq', key, 10);
    }
  }

  return buildFallbackSummary(org, cleanedTitle, label);
}

export async function dispatchPdfFrontPageWorkflow(
  ghToken: string,
  org: string,
  title: string,
  pdfUrl: string,
  listedDate = '',
  noticeId = '',
  observedAt = '',
): Promise<boolean> {
  const token = ghToken.trim();
  if (!token) return false;
  const cleanListedDate = /^\d{4}-\d{2}-\d{2}$/.test(listedDate.trim()) ? listedDate.trim() : '';
  try {
    const inputs: Record<string, string> = {
      org: org.slice(0, 60),
      title: title.slice(0, 220),
      pdf_url: pdfUrl,
      listed_date: cleanListedDate,
    };
    if (noticeId.trim()) inputs.notice_id = noticeId.trim().slice(0, 80);
    if (observedAt && !Number.isNaN(Date.parse(observedAt))) inputs.observed_at = observedAt;
    const resp = await fetch(
      'https://api.github.com/repos/upsssc360-byte/exam-update-hub/actions/workflows/publish-pdf-notice.yml/dispatches',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': UA,
        },
        body: JSON.stringify({
          ref: 'main',
          inputs,
        }),
      },
    );
    return resp.status === 204 || resp.ok;
  } catch {
    return false;
  }
}

async function sendTelegramDocument(
  token: string,
  chatId: string,
  pdfBytes: Uint8Array,
  filename: string,
  caption: string,
): Promise<boolean> {
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption);
  form.append('parse_mode', 'HTML');
  const ab = pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength) as ArrayBuffer;
  form.append('document', new Blob([ab], { type: 'application/pdf' }), filename);
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: 'POST',
      body: form,
    });
    if (!resp.ok) return false;
    const data = (await resp.json()) as { ok?: boolean };
    return data.ok === true;
  } catch {
    return false;
  }
}

async function sendTelegramMessage(token: string, chatId: string, text: string): Promise<boolean> {
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
    });
    if (!resp.ok) return false;
    const data = (await resp.json()) as { ok?: boolean };
    return data.ok === true;
  } catch {
    return false;
  }
}

async function ensureTable(db: LiveD1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS live_seen_notices (
        hash TEXT PRIMARY KEY,
        portal_id TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'url',
        title TEXT,
        url TEXT,
        seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS live_portal_health (
        portal_id TEXT PRIMARY KEY,
        org TEXT NOT NULL,
        url TEXT NOT NULL,
        last_status INTEGER NOT NULL DEFAULT 0,
        links_found INTEGER NOT NULL DEFAULT 0,
        last_error TEXT DEFAULT '',
        consecutive_failures INTEGER NOT NULL DEFAULT 0,
        last_checked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        last_ok_at TEXT
      )`,
    )
    .run();
}

async function recordPortalHealth(
  db: LiveD1Database,
  portal: ExamPortal,
  status: number,
  linksFound: number,
  errorMsg: string,
): Promise<void> {
  const ok = status >= 200 && status < 400 && !errorMsg;
  const preserveSpaLinks = ok && linksFound === 0 && JS_SPA_PORTAL_IDS.has(portal.id) ? 1 : 0;
  await db
    .prepare(
      `INSERT INTO live_portal_health (
        portal_id, org, url, last_status, links_found, last_error, consecutive_failures, last_checked_at, last_ok_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), CASE WHEN ? = 1 THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ELSE NULL END)
      ON CONFLICT(portal_id) DO UPDATE SET
        org = excluded.org,
        url = excluded.url,
        last_status = excluded.last_status,
        links_found = CASE WHEN ? = 1 AND live_portal_health.links_found > 0 THEN live_portal_health.links_found ELSE excluded.links_found END,
        last_error = excluded.last_error,
        consecutive_failures = CASE WHEN ? = 1 THEN 0 ELSE live_portal_health.consecutive_failures + 1 END,
        last_checked_at = excluded.last_checked_at,
        last_ok_at = CASE WHEN ? = 1 THEN excluded.last_ok_at ELSE live_portal_health.last_ok_at END`,
    )
    .bind(
      portal.id,
      portal.org,
      portal.url,
      status,
      linksFound,
      errorMsg.slice(0, 120),
      ok ? 0 : 1,
      ok ? 1 : 0,
      preserveSpaLinks,
      ok ? 1 : 0,
      ok ? 1 : 0,
    )
    .run();
}


const BORDERLINE_REVIEW_PROMPT = `Tum Indian sarkari exam portal monitor (@examindiano1) ke AI Quality Reviewer ho.
Tumhe kuch filtered-out links ki list di jayegi jo regex filter se miss ho gayi thi.
Check karo ki inme se KOI BHI link competitive exam students ke liye important hai kya (jaise: notification, vacancy, result, scorecard/marks, admit card/call letter, exam date/schedule, answer key, cutoff, interview, document verification, provisional allotment, corrigendum, revised result, application date).
Strict rules:
- Navigation/menu/about/contact/tender/transfer/press-release/generic website links ko IGNORE karo.
- Sirf wahi indexes return karo jo sach me exam students ke liye important hon.
STRICT JSON ONLY: {"important_indexes": [0, 2]}`;

async function aiReviewBorderlineLinks(
  env: ModelAEnv,
  db: LiveD1Database,
  org: string,
  items: Array<{ title: string; absUrl: string; isPdf: boolean; topicKey: string }>,
): Promise<Set<number>> {
  const important = new Set<number>();
  if (items.length === 0) return important;
  const slice = items.slice(0, 12);
  const listing = slice.map((item, idx) => `${idx}: ${item.title} (${item.absUrl})`).join('\n');
  const prompt = `Portal: ${org}\nFiltered-out links:\n${listing}\n\nKaunse index numbers students ke liye important exam updates hain?`;

  const geminiKeys = [env.GEMINI_API_KEY, env.GEMINI_API_KEY_1, env.GEMINI_API_KEY_2]
    .map((k) => (k ?? '').trim())
    .filter((k, i, a) => k.length > 0 && a.indexOf(k) === i);

  for (const key of geminiKeys) {
    if (await isKeyInCooldown(db, 'gemini', key)) continue;
    const models = await getActiveGeminiModels(db, key);
    for (const model of models.slice(0, 2)) {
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
              systemInstruction: { parts: [{ text: BORDERLINE_REVIEW_PROMPT }] },
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.1, maxOutputTokens: 200, responseMimeType: 'application/json' },
            }),
          },
        );
        if (resp.status === 429) {
          await markKeyCooldown(db, 'gemini', key, 45);
          break;
        }
        if (!resp.ok) continue;
        const body = (await resp.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        const raw = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as { important_indexes?: unknown[] };
          if (Array.isArray(parsed.important_indexes)) {
            for (const v of parsed.important_indexes) {
              const n = Number(v);
              if (Number.isInteger(n) && n >= 0 && n < slice.length) important.add(n);
            }
            return important;
          }
        }
      } catch {
        continue;
      } finally {
        clearTimeout(timer);
      }
    }
  }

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
            temperature: 0.1,
            max_tokens: 200,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: BORDERLINE_REVIEW_PROMPT },
              { role: 'user', content: prompt },
            ],
          }),
        });
        if (resp.status === 429) {
          await markKeyCooldown(db, 'groq', key, 45);
          break;
        }
        if (!resp.ok) continue;
        const body = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const raw = body.choices?.[0]?.message?.content ?? '';
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as { important_indexes?: unknown[] };
          if (Array.isArray(parsed.important_indexes)) {
            for (const v of parsed.important_indexes) {
              const n = Number(v);
              if (Number.isInteger(n) && n >= 0 && n < slice.length) important.add(n);
            }
            return important;
          }
        }
      } catch {
        continue;
      } finally {
        clearTimeout(timer);
      }
    }
  }
  return important;
}

/**
 * Normalize an SSC portal API attachment path into an official, HTTPS-only
 * attachment URL. SSC API paths look like `uploads\masterData\NoticeBoards\x.pdf`
 * and may contain spaces, which URL() safely percent-encodes.
 */
export function sscApiAttachmentUrl(rawPath: string): string | null {
  const normalized = String(rawPath ?? '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || /[\x00-\x1f\x7f]/.test(normalized)) return null;
  if (normalized.split('/').some((seg) => seg === '..')) return null;
  try {
    const candidate = /^https?:\/\//i.test(normalized)
      ? normalized
      : `https://ssc.gov.in/api/attachment/${normalized}`;
    const u = new URL(candidate);
    if (u.protocol !== 'https:' || u.hostname.toLowerCase() !== 'ssc.gov.in') return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function normalizeCompactIsoDate(raw: unknown): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (compact) {
    const year = Number(compact[1]);
    const month = Number(compact[2]);
    const day = Number(compact[3]);
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (
      dt.getUTCFullYear() !== year ||
      dt.getUTCMonth() + 1 !== month ||
      dt.getUTCDate() !== day
    ) {
      return '';
    }
    return `${compact[1]}-${compact[2]}-${compact[3]}`;
  }
  return parseFlexibleNoticeDate(text) ?? '';
}

export interface ExtraApiLink {
  title: string;
  absUrl: string;
  listedDate?: string;
}

export async function fetchExtraApiLinks(portal: ExamPortal): Promise<ExtraApiLink[]> {
  const out: ExtraApiLink[] = [];
  if (portal.id === 'ibps') {
    const wpUrls = [
      'https://www.ibps.in/wp-json/wp/v2/posts?per_page=15',
      'https://www.ibps.in/wp-json/wp/v2/pages?per_page=15&orderby=modified&order=desc',
    ];
    for (const apiUrl of wpUrls) {
      const resp = await fetchWithTimeout(apiUrl, 8000);
      if (!resp) continue;
      try {
        const items = (await resp.json()) as Array<{ link?: string; title?: { rendered?: string } }>;
        if (!Array.isArray(items)) continue;
        for (const it of items) {
          const link = String(it.link ?? '').trim();
          const title = decodeBasicEntities(String(it.title?.rendered ?? '').replace(/<[^>]+>/g, ' '))
            .replace(/\s+/g, ' ')
            .trim();
          if (link && title && isOfficialUrl(link)) out.push({ title, absUrl: link });
        }
      } catch {
        continue;
      }
    }
  } else if (portal.id === 'ssc') {
    // Real SSC Angular API endpoints (verified live 2026-12-23).
    // Omit `contentType` for notice-boards; records requires contentType=results|answer-key|tentative-vacancy.
    const sscParams =
      'page=1&limit=20&key=createdAt&order=DESC&isPaginationRequired=false&isAttachment=true&language=english&attributes=id,headline,examId,contentType,startDate,endDate,language,createdAt';
    const sscUrls = [
      `https://ssc.gov.in/api/general-website/portal/notice-boards?${sscParams}`,
      `https://ssc.gov.in/api/general-website/portal/records?${sscParams}&contentType=results`,
      `https://ssc.gov.in/api/general-website/portal/records?${sscParams}&contentType=answer-key`,
      `https://ssc.gov.in/api/general-website/portal/records?${sscParams}&contentType=tentative-vacancy`,
    ];
    for (const apiUrl of sscUrls) {
      const resp = await fetchWithTimeout(apiUrl, 8000);
      if (!resp) continue;
      try {
        const body = (await resp.json()) as { data?: unknown } | unknown[];
        const arr = (Array.isArray(body) ? body : Array.isArray(body.data) ? body.data : []) as Array<Record<string, unknown>>;
        for (const it of arr.slice(0, 30)) {
          const title = decodeBasicEntities(String(it.headline ?? '').replace(/<[^>]+>/g, ' '))
            .replace(/\s+/g, ' ')
            .trim();
          if (!title) continue;
          const attachments = Array.isArray(it.attachments)
            ? (it.attachments as Array<Record<string, unknown>>)
            : [];
          for (const att of attachments) {
            const abs = sscApiAttachmentUrl(String(att.path ?? att.url ?? ''));
            if (abs && isOfficialUrl(abs)) out.push({ title, absUrl: abs });
          }
        }
      } catch {
        continue;
      }
    }
  } else if (portal.id === 'up_sssc') {
    // UPSSSC loads its real notice board via ASP.NET PageMethods JSON endpoints (POST {}).
    // Static HTML only contains navigation links; these APIs return the actual notices.
    const upssscMethods = ['GetNotice', 'GetAnnouncement', 'GetImportantResultDeclaration', 'GetLiveAdvertisements'];
    for (const method of upssscMethods) {
      const apiUrl = `https://upsssc.gov.in/Default.aspx/${method}`;
      const resp = await postJsonWithTimeout(apiUrl, 8000);
      if (!resp) continue;
      try {
        const body = (await resp.json()) as { d?: { status?: unknown; data?: unknown } };
        const d = body?.d;
        if (!d || d.status !== true || !Array.isArray(d.data)) continue;
        for (const raw of d.data.slice(0, 30)) {
          if (!raw || typeof raw !== 'object') continue;
          const it = raw as Record<string, unknown>;
          let rawTitle = '';
          if (method === 'GetLiveAdvertisements') {
            const name = String(it.exam_Name_Other ?? it.name ?? it.notice_Caption ?? '').trim();
            const advNo = String(it.advertisement_number ?? '').trim();
            const advDate = String(it.advertisement_Date ?? '').trim();
            const parts = [name];
            if (advNo) parts.push(`Advt No ${advNo}`);
            if (advDate) parts.push(`(${advDate})`);
            rawTitle = parts.filter(Boolean).join(' ');
          } else {
            rawTitle = String(it.notice_Caption ?? it.notice_Description ?? '').trim();
          }
          const title = decodeBasicEntities(rawTitle.replace(/<[^>]+>/g, ' '))
            .replace(/\s+/g, ' ')
            .trim();
          const href = String(it.href_URL ?? it.pathurl ?? '').trim();
          if (!title || !href) continue;
          let absUrl = '';
          try {
            const resolved = new URL(href, 'https://upsssc.gov.in/Default.aspx').toString();
            if (isOfficialUrl(resolved)) absUrl = resolved;
          } catch {
            absUrl = '';
          }
          if (!absUrl) continue;
          const listedDate = normalizeCompactIsoDate(
            it.entry_Date ?? it.advertisement_Date ?? it.display_FromDate,
          );
          const item: ExtraApiLink = { title, absUrl };
          if (listedDate) item.listedDate = listedDate;
          out.push(item);
        }
      } catch {
        continue;
      }
    }
  }
  return out;
}

/**
 * Shared Cloudflare D1 Deduplication & Health Sync endpoint for Layer-2 Hybrid GitHub Scanner.
 * Authenticated via Bearer ADMIN_API_TOKEN so Cloudflare & GitHub share 100% identical dedup state.
 */
export async function handleHybridSyncRequest(request: Request, env: ModelAEnv & { ADMIN_API_TOKEN?: string }): Promise<Response> {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const expected = (env.ADMIN_API_TOKEN ?? '').trim();
  const auth = (request.headers.get('Authorization') ?? '').trim();
  if (!expected || !constantTimeEquals(auth, `Bearer ${expected}`)) {
    return new Response('Unauthorized', { status: 401 });
  }
  const db = env.DB as LiveD1Database | undefined;
  if (!db || typeof db.prepare !== 'function') {
    return Response.json({ ok: false, error: 'DB_UNAVAILABLE' }, { status: 503 });
  }
  await ensureTable(db);
  await ensureAgentTables(db);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, error: 'INVALID_JSON' }, { status: 400 });
  }

  const action = String(body.action ?? '').trim();
  if (action === 'check_unseen') {
    const portalId = String(body.portal_id ?? '').trim();
    const org = String(body.org ?? '').trim();
    const items = Array.isArray(body.items) ? (body.items as Array<{ title: string; url: string }>) : [];
    const baselineKey = `baseline:${portalId}`;
    let isSeeded = await hasHash(db, baselineKey);
    const pageUrls = Array.isArray(body.page_urls) ? (body.page_urls as string[]) : [];
    for (const pu of pageUrls.slice(0, 10)) {
      if (pu && !(await hasHash(db, `baseline_url:${await sha256Hex(pu)}`))) {
        isSeeded = false;
      }
    }
    const unseen: Array<{ title: string; url: string; uHash: string; tHash: string }> = [];
    for (const it of items.slice(0, 80)) {
      if (!isOfficialUrl(it.url)) continue;
      const uHash = await sha256Hex(`${org}|${it.url}`);
      const tHash = await sha256Hex(`topic|${canonicalTopicKey(org, it.title)}`);
      if (!(await hasHash(db, uHash)) && !(await hasHash(db, tHash))) {
        unseen.push({ title: it.title, url: it.url, uHash, tHash });
      }
    }
    const gov = await evaluatePortalAuthorization(db as unknown as D1Database, portalId);
    const cooldownActive = await isPublishCooldownActive(db, new Date());
    return Response.json({
      ok: true,
      authorized: gov.authorized,
      authorization_status: gov.authorizationStatus,
      is_seeded: isSeeded,
      cooldown_active: cooldownActive,
      unseen: gov.authorized ? unseen : [],
    });
  }

  if (action === 'enqueue_candidates') {
    // Hybrid scanner handoff: every discovered notice enters the durable D1 queue
    // (same pacing/dispatch/skip lifecycle as the official monitor) instead of
    // publishing directly from GitHub Actions.
    const portalId = String(body.portal_id ?? '').trim();
    const org = String(body.org ?? '').trim();
    const items = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
    if (!portalId || !org) {
      return Response.json({ ok: false, error: 'INVALID_PORTAL' }, { status: 400 });
    }
    const gov = await evaluatePortalAuthorization(db as unknown as D1Database, portalId);
    const now = new Date();
    const minFreshIso = istDateIso(now, -1);
    const todayIsoNow = istDateIso(now, 0);
    let enqueued = 0;
    let held = 0;
    let duplicates = 0;
    let stale = 0;
    let noise = 0;
    let invalid = 0;
    let unofficial = 0;
    for (const raw of items.slice(0, 100)) {
      const title = String(raw.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 220);
      const rawUrl = String(raw.url ?? '').trim();
      if (!title || !rawUrl || rawUrl.length > 2048) {
        invalid += 1;
        continue;
      }
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        invalid += 1;
        continue;
      }
      if (
        (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
        parsed.username ||
        parsed.password
      ) {
        invalid += 1;
        continue;
      }
      if (!isOfficialUrl(rawUrl)) {
        unofficial += 1;
        continue;
      }
      const canonicalUrl = canonicalizeNoticeUrl(rawUrl);
      const uHash = await sha256Hex(`${org}|${canonicalUrl}`);
      const topicKey = canonicalTopicKey(org, title);
      const tHash = await sha256Hex(`topic|${topicKey}`);
      const listedRaw = String(raw.listed_date ?? '').trim();
      const listedDate = /^\d{4}-\d{2}-\d{2}$/.test(listedRaw) ? listedRaw : '';
      const websiteDateVerified = Boolean(
        listedDate && listedDate >= minFreshIso && listedDate <= todayIsoNow,
      );
      if (listedDate && !websiteDateVerified) {
        await saveHash(db, uHash, portalId, 'stale_old', title, canonicalUrl);
        stale += 1;
        continue;
      }
      if (!websiteDateVerified && isStalePreTodayNotice(title, canonicalUrl, '', now)) {
        await saveHash(db, uHash, portalId, 'stale_old', title, canonicalUrl);
        stale += 1;
        continue;
      }
      const cls = classifyStudentNotice(title, canonicalUrl);
      if (cls.noiseRejected) {
        await saveHash(db, uHash, portalId, 'noise', title, canonicalUrl);
        noise += 1;
        continue;
      }
      const dedup = evaluateNoticeDeduplication({
        title,
        urlSeen: await hasHash(db, uHash),
        topicSeen: await hasHash(db, tHash),
      });
      if (dedup.isDuplicate) {
        duplicates += 1;
        continue;
      }
      const initialStatus = gov.authorized ? 'PENDING' : 'HELD_UNAUTHORIZED';
      const inserted = await enqueuePendingNotice(db as unknown as D1Database, {
        id: `n_${uHash.slice(0, 24)}`,
        portalId,
        org,
        originalTitle: title,
        normalizedTitle: topicKey,
        originalUrl: rawUrl,
        canonicalUrl,
        urlHash: uHash,
        topicHash: tHash,
        listedDate: websiteDateVerified ? listedDate : (listedDate || null),
        observedAt: now.toISOString(),
        noticeCategory: cls.category,
        extractedMetadata: {
          isPdf: isPdfLikeUrl(canonicalUrl),
          dateSource: websiteDateVerified ? 'portal_listing' : 'fallback',
          dedupReason: dedup.reason,
          renderMode: gov.renderMode,
          discovery: 'hybrid_scanner',
        },
        classificationResult: cls.reason,
        authorizationStatus: gov.authorizationStatus,
        initialStatus,
      }).catch(() => false);
      if (inserted) {
        await saveHash(db, uHash, portalId, gov.authorized ? 'queued' : 'held', title, canonicalUrl);
        if (evaluateNoticeDeduplication({ title, urlSeen: false, topicSeen: false }).useTopicHash) {
          await saveHash(db, tHash, portalId, 'topic', title, canonicalUrl);
        }
        if (gov.authorized) enqueued += 1;
        else held += 1;
      } else {
        await saveHash(db, uHash, portalId, 'queued', title, canonicalUrl);
        duplicates += 1;
      }
    }
    await recordDeliveryMetric(
      db as unknown as D1Database,
      'hybrid_enqueue',
      portalId,
      null,
      gov.authorized ? 200 : 202,
      `enqueued=${enqueued} held=${held} dup=${duplicates} stale=${stale} noise=${noise} unofficial=${unofficial}`,
      now.toISOString(),
    ).catch(() => undefined);
    return Response.json({
      ok: true,
      portal_id: portalId,
      authorized: gov.authorized,
      authorization_status: gov.authorizationStatus,
      enqueued,
      held,
      duplicates,
      stale,
      noise,
      invalid,
      unofficial,
    });
  }

  if (action === 'mark_seen') {
    const portalId = String(body.portal_id ?? '').trim();
    const org = String(body.org ?? '').trim();
    const portalUrl = String(body.portal_url ?? '').trim();
    const status = Number(body.http_status ?? 200);
    const linksFound = Number(body.links_found ?? 0);
    const errorMsg = String(body.error ?? '');
    const setBaseline = body.set_baseline === true;
    const records = Array.isArray(body.records)
      ? (body.records as Array<{ title: string; url: string; kind?: string }>)
      : [];

    if (portalId && org && portalUrl) {
      const pRow = await db.prepare('SELECT tier FROM live_portals WHERE id = ? LIMIT 1').bind(portalId).first<{ tier?: number }>();
      const realTier = pRow?.tier === 1 || pRow?.tier === 3 ? pRow.tier : 2;
      await recordPortalHealth(db, { id: portalId, org, url: portalUrl, tier: realTier }, status, linksFound, errorMsg);
    }
    if (!setBaseline && records.some((r) => (r.kind || 'url') === 'url')) {
      await markGroupPublishTimestamp(db, new Date());
    }
    for (const r of records.slice(0, 120)) {
      const kind = r.kind || 'url';
      const uHash = await sha256Hex(`${org}|${r.url}`);
      const tHash = await sha256Hex(`topic|${canonicalTopicKey(org, r.title)}`);
      await saveHash(db, uHash, portalId, kind, r.title, r.url);
      if (kind !== 'skipped_ai') {
        await saveHash(db, tHash, portalId, kind === 'url' ? 'topic' : kind, r.title, r.url);
      }
    }
    if (setBaseline && portalId) {
      await saveHash(db, `baseline:${portalId}`, portalId, 'baseline', org, portalUrl);
      const pageUrls = Array.isArray(body.page_urls) ? (body.page_urls as string[]) : [];
      for (const pu of pageUrls.slice(0, 10)) {
        if (pu) {
          await saveHash(db, `baseline_url:${await sha256Hex(pu)}`, portalId, 'baseline_url', org, pu);
        }
      }
    }
    return Response.json({ ok: true, saved: records.length });
  }

  if (action === 'save_deadline') {
    const org = String(body.org ?? '').trim();
    const title = String(body.title ?? '').trim().slice(0, 220);
    const url = String(body.url ?? '').trim();
    const lastDate = String(body.last_date ?? '').trim();
    if (!org || !title || !url || !/^\d{4}-\d{2}-\d{2}$/.test(lastDate)) {
      return Response.json({ ok: false, error: 'INVALID_DEADLINE' }, { status: 400 });
    }
    const id = await sha256Hex(`deadline|${org}|${url}`);
    await db
      .prepare('INSERT OR IGNORE INTO exam_deadlines (id, org, title, url, last_date) VALUES (?, ?, ?, ?, ?)')
      .bind(id, org, title, url, lastDate)
      .run();
    return Response.json({ ok: true, id, last_date: lastDate });
  }

  if (action === 'mark_published') {
    const portalId = String(body.portal_id ?? body.org ?? '').trim().toLowerCase();
    const noticeId = String(body.notice_id ?? '').trim();
    const telegramMessageId = body.telegram_message_id ? String(body.telegram_message_id).trim() : null;
    const nowDt = new Date();
    if (noticeId) {
      // Actual workflow publish: anchor pacing to send time, compensated for workflow lead.
      await markWorkflowPublishTimestamp(db, nowDt);
      await markPendingNoticePublished(db as unknown as D1Database, noticeId, nowDt, telegramMessageId).catch(() => false);
    } else {
      await markGroupPublishTimestamp(db, nowDt);
    }
    await recordDeliveryMetric(
      db as unknown as D1Database,
      'telegram_published_callback',
      portalId || null,
      noticeId || null,
      200,
      telegramMessageId ? `msg_id=${telegramMessageId}` : 'confirmed',
      nowDt.toISOString(),
    );
    if (portalId) {
      await db
        .prepare('INSERT OR REPLACE INTO ai_model_state (state_key, value_json, expires_at) VALUES (?, ?, ?)')
        .bind('group:last_published_portal', JSON.stringify({ portal_id: portalId }), Math.floor(nowDt.getTime() / 1000) + 3600)
        .run();
    }
    return Response.json({ ok: true, portal_id: portalId, notice_id: noticeId || null });
  }

  if (action === 'mark_skipped') {
    const portalId = String(body.portal_id ?? body.org ?? '').trim().toLowerCase();
    const noticeId = String(body.notice_id ?? '').trim();
    const reason = String(body.reason ?? 'publisher_skipped').trim().slice(0, 200) || 'publisher_skipped';
    const nowDt = new Date();
    if (noticeId) {
      await markPendingNoticeSkipped(db as unknown as D1Database, noticeId, nowDt, reason).catch(() => false);
    }
    await recordDeliveryMetric(
      db as unknown as D1Database,
      'publisher_skipped',
      portalId || null,
      noticeId || null,
      200,
      reason,
      nowDt.toISOString(),
    );
    return Response.json({ ok: true, portal_id: portalId, notice_id: noticeId || null, reason });
  }

  return Response.json({ ok: false, error: 'UNKNOWN_ACTION' }, { status: 400 });
}

const OFFICIAL_FETCH_MAX_BYTES = 15 * 1024 * 1024;

/**
 * Authenticated official-only egress fetch for the publisher workflow.
 * GitHub Actions runners are geo/WAF-blocked by some official portals (e.g. upsssc.gov.in)
 * while the Cloudflare Worker can reach them. Fail-closed: Bearer ADMIN_API_TOKEN,
 * GET only, strict official-host allowlist, no credentials/custom ports,
 * redirects must stay on official hosts, bounded 15 MB response.
 */
export async function handleOfficialFetchRequest(
  request: Request,
  env: { ADMIN_API_TOKEN?: string },
): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
  }
  const expected = (env.ADMIN_API_TOKEN ?? '').trim();
  const auth = (request.headers.get('Authorization') ?? '').trim();
  if (!expected || !constantTimeEquals(auth, `Bearer ${expected}`)) {
    return new Response('Unauthorized', { status: 401 });
  }
  let target = '';
  try {
    target = String(new URL(request.url).searchParams.get('url') ?? '').trim();
  } catch {
    return Response.json({ ok: false, error: 'INVALID_REQUEST' }, { status: 400 });
  }
  if (!target || target.length > 2048 || !isOfficialUrl(target)) {
    return Response.json({ ok: false, error: 'URL_NOT_ALLOWED' }, { status: 400 });
  }
  let parsed: URL;
  try {
    parsed = new URL(target);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username ||
      parsed.password ||
      (parsed.port && parsed.port !== '80' && parsed.port !== '443')
    ) {
      return Response.json({ ok: false, error: 'URL_NOT_ALLOWED' }, { status: 400 });
    }
  } catch {
    return Response.json({ ok: false, error: 'URL_NOT_ALLOWED' }, { status: 400 });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const resp = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': UA,
        Accept: 'application/pdf,text/html,application/xhtml+xml,*/*;q=0.8',
        'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
      },
      signal: ctrl.signal,
    });
    const finalUrl = resp.url || parsed.toString();
    if (!resp.ok || !isOfficialUrl(finalUrl)) {
      return Response.json(
        { ok: false, error: 'UPSTREAM_REJECTED', upstream_status: resp.status },
        { status: 502 },
      );
    }
    const declaredLen = Number(resp.headers.get('content-length') ?? '0');
    if (Number.isFinite(declaredLen) && declaredLen > OFFICIAL_FETCH_MAX_BYTES) {
      return Response.json({ ok: false, error: 'TOO_LARGE' }, { status: 413 });
    }
    const buf = await resp.arrayBuffer();
    if (buf.byteLength > OFFICIAL_FETCH_MAX_BYTES) {
      return Response.json({ ok: false, error: 'TOO_LARGE' }, { status: 413 });
    }
    const headers = new Headers();
    const ct = resp.headers.get('content-type');
    if (ct) headers.set('Content-Type', ct);
    const lm = resp.headers.get('last-modified');
    if (lm) headers.set('Last-Modified', lm);
    headers.set('X-Final-URL', finalUrl);
    headers.set('Cache-Control', 'no-store');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(buf, { status: 200, headers });
  } catch {
    return Response.json({ ok: false, error: 'UPSTREAM_FETCH_FAILED' }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}

export async function getLiveObservabilityResponse(request: Request, env: ModelAEnv): Promise<Response> {
  const expected = (env.ADMIN_API_TOKEN ?? '').trim();
  const auth = (request.headers.get('Authorization') ?? '').trim();
  if (!expected || !constantTimeEquals(auth, `Bearer ${expected}`)) {
    return new Response('Unauthorized', { status: 401 });
  }
  const db = env.DB as D1Database | undefined;
  if (!db || typeof db.prepare !== 'function') {
    return Response.json({ ok: false, error: 'DB_UNAVAILABLE' }, { status: 503 });
  }
  const metrics = await getLiveObservabilityMetrics(db, new Date());
  return Response.json(metrics);
}

export async function getLiveMonitorStatus(env: ModelAEnv): Promise<Response> {
  const db = env.DB as LiveD1Database | undefined;
  if (!db || typeof db.prepare !== 'function') {
    return Response.json({ ok: false, error: 'DB_UNAVAILABLE' }, { status: 503 });
  }
  await ensureTable(db);
  const counts = await db
    .prepare("SELECT COUNT(*) AS total FROM live_seen_notices WHERE kind = 'url'")
    .first<{ total?: number }>();
  const health = await db
    .prepare(
      'SELECT portal_id, org, url, last_status, links_found, last_error, consecutive_failures, last_checked_at, last_ok_at FROM live_portal_health ORDER BY links_found DESC, portal_id ASC',
    )
    .all<Record<string, unknown>>();
  const enabledPortalRows = await db
    .prepare('SELECT id FROM live_portals WHERE enabled = 1')
    .all<{ id: string }>()
    .catch(() => ({ results: [] as Array<{ id: string }> }));
  const enabledIds = new Set((enabledPortalRows.results ?? []).map((r) => r.id));
  const enabledExpansionCount = Array.from(enabledIds).filter((id) => EXPANSION_SOURCE_BY_ID.has(id)).length;
  const expansionActive = enabledExpansionCount > 0;

  // Include enabled expansion sources when activated (migration 0032), while excluding disabled ones.
  const rows = (health.results ?? []).filter((r) => {
    const pid = String(r.portal_id ?? '');
    if (!EXPANSION_SOURCE_BY_ID.has(pid)) return true;
    return enabledIds.has(pid);
  });
  const healthy = rows.filter((r) => Number(r.consecutive_failures ?? 0) === 0 && Number(r.links_found ?? 0) > 0).length;
  const healthyExpansion = rows.filter(
    (r) =>
      EXPANSION_SOURCE_BY_ID.has(String(r.portal_id ?? '')) &&
      Number(r.consecutive_failures ?? 0) === 0 &&
      Number(r.links_found ?? 0) > 0,
  ).length;
  const totalConfigured = expansionActive
    ? Math.max(ALL_EXAM_PORTALS.length + enabledExpansionCount, enabledIds.size)
    : ALL_EXAM_PORTALS.length;

  let webhookLastEvent: Record<string, unknown> | null = null;
  try {
    const whRow = await db
      .prepare("SELECT value_json FROM ai_model_state WHERE state_key = 'webhook:last_event' LIMIT 1")
      .first<{ value_json?: string }>();
    if (whRow?.value_json) webhookLastEvent = JSON.parse(whRow.value_json) as Record<string, unknown>;
  } catch {
    webhookLastEvent = null;
  }
  return Response.json({
    ok: true,
    total_portals_configured: totalConfigured,
    portals_checked_so_far: rows.length,
    portals_healthy_with_links: healthy,
    tracked_notices: Number(counts?.total ?? 0),
    target_chat: (env.TELEGRAM_EXAM_CHAT_ID ?? '-1005639528588').trim(),
    webhook_last_event: webhookLastEvent,
    portals: rows,
    expansion: {
      registry_id: EXPANSION_REGISTRY_METADATA.expansion_id,
      status: expansionActive ? 'ACTIVE_VERIFIED_SUBSET' : EXPANSION_REGISTRY_METADATA.status,
      verified_on: EXPANSION_REGISTRY_METADATA.verified_on,
      source_count: EXPANSION_SOURCES.length,
      candidate_authority_count: EXPANSION_REGISTRY_METADATA.candidate_authority_count,
      supplementary_endpoint_count: EXPANSION_REGISTRY_METADATA.supplementary_endpoint_count,
      tier_counts: EXPANSION_REGISTRY_METADATA.tier_counts,
      operational_status: expansionActive ? 'ACTIVE' : 'DISABLED',
      collection_status: expansionActive ? 'ACTIVE_VERIFIED_NOTICE_BOARDS' : 'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW',
      display_status: expansionActive ? 'ACTIVE_POLLED' : 'DISABLED_NOT_POLLED',
      enabled_for_polling: enabledExpansionCount,
      healthy: healthyExpansion,
      policy: EXPANSION_MONITORING_POLICY,
    },
  });
}

async function hasHash(db: LiveD1Database, hash: string): Promise<boolean> {
  const row = await db.prepare('SELECT 1 AS ok FROM live_seen_notices WHERE hash = ? LIMIT 1').bind(hash).first();
  return row !== null;
}

async function saveHash(
  db: LiveD1Database,
  hash: string,
  portalId: string,
  kind: string,
  title: string,
  url: string,
): Promise<void> {
  await db
    .prepare(
      'INSERT OR IGNORE INTO live_seen_notices (hash, portal_id, kind, title, url) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(hash, portalId, kind, title.slice(0, 200), url.slice(0, 500))
    .run();
}

const MIN_AUTOMATED_PUBLISH_GAP_MS = PACING_CONFIG.DEFAULT_BASE_GAP_MS; // 3 min base + bounded jitter (3-5 min spacing)
const LAST_PUBLISH_KEY = 'system:last_group_publish_at';
const LAST_WORKFLOW_PUBLISH_KEY = 'system:last_workflow_publish_at';

/** Use the full minimum interval after a recorded delivery or dispatch.
 * Workflow runtime is variable, so an estimated lead cannot shorten the interval.
 */
export function publishCooldownThresholdMs(
  lastMs: number,
  baseGapMs: number = MIN_AUTOMATED_PUBLISH_GAP_MS,
  _workflowPublish = false,
): number {
  const base = Math.max(MIN_AUTOMATED_PUBLISH_GAP_MS, baseGapMs);
  const jitterMaxSec = Math.floor(PACING_CONFIG.DEFAULT_JITTER_MAX_MS / 1000);
  const jitterMs = (Math.floor(lastMs / 1000) % (jitterMaxSec + 1)) * 1000;
  return base + jitterMs;
}

async function isPublishCooldownActive(db: LiveD1Database, now: Date, baseGapMs: number = MIN_AUTOMATED_PUBLISH_GAP_MS): Promise<boolean> {
  try {
    const row = await db
      .prepare('SELECT title FROM live_seen_notices WHERE hash = ? LIMIT 1')
      .bind(LAST_PUBLISH_KEY)
      .first<{ title?: string }>();
    if (!row?.title) return false;
    const lastMs = Date.parse(row.title);
    if (Number.isNaN(lastMs)) return true;
    let workflowPublish = false;
    try {
      const marker = await db
        .prepare('SELECT title FROM live_seen_notices WHERE hash = ? LIMIT 1')
        .bind(LAST_WORKFLOW_PUBLISH_KEY)
        .first<{ title?: string }>();
      // Only treat as a workflow publish while the marker matches the active anchor;
      // a later dispatch overwrites last_group_publish_at and restores the full gap.
      workflowPublish = Boolean(marker?.title && marker.title === row.title);
    } catch {
      workflowPublish = false;
    }
    return now.getTime() - lastMs < publishCooldownThresholdMs(lastMs, baseGapMs, workflowPublish);
  } catch {
    // Do not dispatch when the previous delivery time cannot be read.
    return true;
  }
}

async function markGroupPublishTimestamp(db: LiveD1Database, now: Date): Promise<void> {
  try {
    await db
      .prepare(
        'INSERT OR REPLACE INTO live_seen_notices (hash, portal_id, kind, title, url) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(LAST_PUBLISH_KEY, 'system', 'rate_limit', now.toISOString(), '')
      .run();
  } catch {
    // Non-fatal
  }
}

async function markWorkflowPublishTimestamp(db: LiveD1Database, now: Date): Promise<void> {
  const nowIso = now.toISOString();
  await markGroupPublishTimestamp(db, now);
  try {
    await db
      .prepare(
        'INSERT OR REPLACE INTO live_seen_notices (hash, portal_id, kind, title, url) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(LAST_WORKFLOW_PUBLISH_KEY, 'system', 'rate_limit', nowIso, '')
      .run();
  } catch {
    // Non-fatal
  }
}

export function isPdfLikeUrl(url: string): boolean {
  const low = url.toLowerCase();
  return (
    low.includes('.pdf') ||
    low.includes('open_pdf') ||
    low.includes('viewpdf') ||
    low.includes('view_pdf') ||
    low.includes('downloadpdf') ||
    low.includes('getpdf') ||
    low.includes('showpdf')
  );
}

function isPdfBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

export async function runModelAScheduledTick(
  env: ModelAEnv,
  now: Date = new Date(),
): Promise<ModelATickResult> {
  activeRelayUrl = (env.INDIA_RELAY_URL ?? DEFAULT_INDIA_RELAY_URL).trim().replace(/\/+$/, '');
  activeRelayToken = (env.INDIA_RELAY_TOKEN ?? env.ADMIN_API_TOKEN ?? '').trim();
  if (
    env.LIVE_MODEL_A_ENABLED !== 'true' ||
    env.ENABLE_AUTOMATED_COLLECTION !== 'true' ||
    env.PUBLISH_PUBLIC_CHANNEL !== 'true'
  ) {
    return { executed: false, reason: 'model_a_disabled', checkedPortals: 0, seededPortals: 0, published: 0 };
  }
  const token = (env.TELEGRAM_EXAM_ALERT_BOT_TOKEN ?? '').trim();
  const chatId = (env.TELEGRAM_EXAM_CHAT_ID ?? '-1005639528588').trim();
  const db = env.DB as LiveD1Database | undefined;
  if (!token || !db || typeof db.prepare !== 'function') {
    return { executed: false, reason: 'missing_token_or_db', checkedPortals: 0, seededPortals: 0, published: 0 };
  }

  await ensureTable(db);
  await ensureDurableQueueTables(db as unknown as D1Database).catch(() => undefined);
  const runId = `run_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`;
  const startedAtIso = now.toISOString();
  const recoveredLeases = await recoverExpiredLeases(db as unknown as D1Database, now).catch(() => 0);
  let enqueued = 0;
  let heldUnauthorized = 0;
  let portalsSucceeded = 0;
  let portalsFailed = 0;
  let noticesDiscovered = 0;
  let noticesDispatched = 0;
  const dynamicPortals = await loadDynamicPortals(db);
  const portals = selectPortalsForMinute(now, dynamicPortals);
  let seededPortals = 0;
  let published = 0;

  const extractAutoSectionUrls = (baseUrl: string, htmlText: string): string[] => {
    const out: string[] = [];
    let baseHost = '';
    try {
      baseHost = new URL(baseUrl).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      return out;
    }
    const seen = new Set<string>([baseUrl]);
    const re = new RegExp(LINK_RE.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(htmlText)) !== null && out.length < 1) {
      const href = decodeBasicEntities(m[1] || m[2] || m[3] || '').trim();
      const title = decodeBasicEntities((m[4] || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      if (!href || !title || title.length > 60 || !SECTION_LINK_RE.test(title)) continue;
      try {
        const abs = new URL(href, baseUrl).toString();
        const host = new URL(abs).hostname.toLowerCase().replace(/^www\./, '');
        if (host !== baseHost || isPdfLikeUrl(abs) || seen.has(abs)) continue;
        seen.add(abs);
        out.push(abs);
      } catch {
        continue;
      }
    }
    return out;
  };

  const fetched = await Promise.all(
    portals.map(async (portal) => {
      const resp = await fetchWithTimeout(portal.url, 7500);
      const primaryStatus = resp ? resp.status : 0;
      const primaryHtml = resp ? await resp.text().catch(() => '') : '';
      const pages: Array<{ pageUrl: string; htmlText: string }> = [];
      if (primaryHtml) pages.push({ pageUrl: portal.url, htmlText: primaryHtml });

      const sectionUrls =
        portal.sections && portal.sections.length > 0
          ? await selectRotatedSections(db as unknown as D1Database, portal.id, [...portal.sections], 2, getIstClock(now).totalMinutes)
          : primaryHtml
            ? extractAutoSectionUrls(portal.url, primaryHtml)
            : [];

      if (sectionUrls.length > 0) {
        const secRes = await Promise.all(
          sectionUrls.map(async (secUrl) => {
            const visited = new Set<string>([canonicalizeNoticeUrl(secUrl)]);
            const r = await fetchWithTimeout(secUrl, 7000);
            const h = r ? await r.text().catch(() => '') : '';
            const collected: Array<{ pageUrl: string; status: number; htmlText: string }> = [
              { pageUrl: secUrl, status: r ? r.status : 0, htmlText: h },
            ];
            if (h) {
              const nextUrls = extractNextPageUrls(secUrl, h, visited, PACING_CONFIG.MAX_PAGES_PER_SECTION);
              for (const nextUrl of nextUrls.slice(0, PACING_CONFIG.MAX_PAGES_PER_SECTION - 1)) {
                visited.add(nextUrl);
                const nr = await fetchWithTimeout(nextUrl, 5500);
                const nh = nr ? await nr.text().catch(() => '') : '';
                if (nh) collected.push({ pageUrl: nextUrl, status: nr ? nr.status : 0, htmlText: nh });
              }
            }
            await recordSectionScanState(
              db as unknown as D1Database,
              portal.id,
              secUrl,
              h ? 'ok' : `http_${r ? r.status : 0}`,
              collected.length,
              collected.reduce((acc, p) => acc + (p.htmlText ? 1 : 0), 0),
              now.toISOString(),
              h ? null : 'empty_or_failed_fetch',
            );
            return collected;
          }),
        );
        for (const batch of secRes) {
          for (const s of batch) {
            if (s.htmlText) pages.push({ pageUrl: s.pageUrl, htmlText: s.htmlText });
          }
        }
      }
      const status = pages.length > 0 ? (primaryStatus || 200) : primaryStatus;
      return { portal, status, pages };
    }),
  );

  let lastPubPortal = '';
  try {
    const lpRow = await db
      .prepare("SELECT value_json FROM ai_model_state WHERE state_key = 'group:last_published_portal' LIMIT 1")
      .first<{ value_json?: string }>();
    if (lpRow?.value_json) {
      lastPubPortal = String((JSON.parse(lpRow.value_json) as { portal_id?: string }).portal_id ?? '').toLowerCase();
    }
  } catch {
    lastPubPortal = '';
  }
  const { totalMinutes: rotMin } = getIstClock(now);
  const rot = fetched.length > 0 ? rotMin % fetched.length : 0;
  const rotatedFetched = [...fetched.slice(rot), ...fetched.slice(0, rot)];
  const orderedFetched = lastPubPortal
    ? [
        ...rotatedFetched.filter((f) => f.portal.id.toLowerCase() !== lastPubPortal && f.portal.org.toLowerCase() !== lastPubPortal),
        ...rotatedFetched.filter((f) => f.portal.id.toLowerCase() === lastPubPortal || f.portal.org.toLowerCase() === lastPubPortal),
      ]
    : rotatedFetched;

  for (const { portal, status, pages } of orderedFetched) {
    if (pages.length === 0) {
      portalsFailed += 1;
      await recordPortalHealth(db, portal, status, 0, status === 0 ? 'timeout_or_blocked' : `http_${status}`);
      continue;
    }
    portalsSucceeded += 1;
    const baselineKey = `baseline:${portal.id}`;
    const isSeeded = await hasHash(db, baselineKey);

    const seenInPage = new Set<string>();
    const seenTopicsInPage = new Set<string>();
    const candidates: Array<{ title: string; absUrl: string; isPdf: boolean; topicKey: string; listedDate: string }> = [];
    const borderline: Array<{ title: string; absUrl: string; isPdf: boolean; topicKey: string; listedDate: string }> = [];

    const considerLink = (rawTitle: string, absUrl: string, listedDate = '') => {
      const title = rawTitle.replace(/\s+/g, ' ').trim();
      if (isGenericAnchor(title) || NOISE_RE.test(title) || NAV_GARBAGE_RE.test(title)) return;
      if (!isOfficialUrl(absUrl) || seenInPage.has(absUrl)) return;
      const isPdf = isPdfLikeUrl(absUrl);
      const topicKey = canonicalTopicKey(portal.org, title);
      if (seenTopicsInPage.has(topicKey)) return;
      seenInPage.add(absUrl);
      seenTopicsInPage.add(topicKey);
      const entry = { title: title.slice(0, 220), absUrl, isPdf, topicKey, listedDate };
      if (isPdf || EXAM_RE.test(title)) {
        candidates.push(entry);
      } else if (title.length >= 18) {
        borderline.push(entry);
      }
    };

    const unseededPageUrls = new Set<string>();
    const seedOnlyUrls = new Set<string>();
    for (const { pageUrl } of pages) {
      const pageBaseKey = `baseline_url:${await sha256Hex(pageUrl)}`;
      if (!(await hasHash(db, pageBaseKey))) {
        unseededPageUrls.add(pageUrl);
      }
    }

    for (const { pageUrl, htmlText } of pages) {
      const isPageUnseeded = unseededPageUrls.has(pageUrl);
      LINK_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = LINK_RE.exec(htmlText)) !== null) {
        const href = decodeBasicEntities(match[1] || match[2] || match[3] || '').trim();
        // Skip hash-only / javascript anchors and self-links (menu "Examination" href="#").
        if (!href || href.startsWith('#') || /^javascript:/i.test(href)) continue;
        const title = decodeBasicEntities((match[4] || '').replace(/<[^>]+>/g, ' '));
        const ctxStart = Math.max(0, match.index - 220);
        const ctxEnd = Math.min(htmlText.length, match.index + match[0].length + 220);
        const rowText = decodeBasicEntities(htmlText.slice(ctxStart, ctxEnd).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
        const rowDates = extractPastOrTodayDatesIso(rowText, istDateIso(now, 0));
        const listedDate = rowDates.length > 0 ? rowDates.sort().at(-1)! : '';
        try {
          const abs = new URL(href, pageUrl).toString();
          if (abs.split('#')[0] === pageUrl.split('#')[0]) continue;
          considerLink(title, abs, listedDate);
          if (isPageUnseeded) seedOnlyUrls.add(abs);
        } catch {
          continue;
        }
      }
    }

    // Native API/feed links for JS-heavy portals (IBPS WP API, SSC JSON API, UPSSSC PageMethods API) — prepend so never truncated by slice(0, 25)
    if (portal.id === 'ibps' || portal.id === 'ssc' || portal.id === 'up_sssc') {
      const beforeLen = candidates.length;
      const extra = await fetchExtraApiLinks(portal);
      for (const ex of extra) considerLink(ex.title, ex.absUrl, ex.listedDate ?? '');
      if (candidates.length > beforeLen) {
        const apiAdded = candidates.splice(beforeLen);
        candidates.unshift(...apiAdded);
      }
    }

    // AI Borderline Safety Gate: scan up to 40 borderline links to collect 12 UNSEEN ones (prevents index-0 starvation)
    if (isSeeded && borderline.length > 0) {
      const unseenBorderline: Array<{ title: string; absUrl: string; isPdf: boolean; topicKey: string; listedDate: string; uHash: string }> = [];
      for (const b of borderline.slice(0, 40)) {
        if (unseenBorderline.length >= 12) break;
        const uHash = await sha256Hex(`${portal.org}|${b.absUrl}`);
        if (!(await hasHash(db, uHash))) {
          unseenBorderline.push({ ...b, uHash });
        }
      }
      if (unseenBorderline.length > 0) {
        const chosen = await aiReviewBorderlineLinks(env, db, portal.org, unseenBorderline);
        for (let i = 0; i < unseenBorderline.length; i++) {
          const item = unseenBorderline[i];
          if (chosen.has(i)) {
            candidates.unshift({ title: item.title, absUrl: item.absUrl, isPdf: item.isPdf, topicKey: item.topicKey, listedDate: item.listedDate });
          } else {
            await saveHash(db, item.uHash, portal.id, 'skipped_ai', item.title, item.absUrl);
          }
        }
      }
    }

    noticesDiscovered += candidates.length;
    await recordPortalHealth(db, portal, status, candidates.length, '');

    if (!isSeeded || unseededPageUrls.size > 0) {
      for (const c of candidates) {
        if (!isSeeded || seedOnlyUrls.has(c.absUrl)) {
          // A newly added page can already contain today's notices. Keep those
          // eligible for the normal queue and seed only older/undated links.
          if (isFreshListedDate(c.listedDate, now)) {
            seedOnlyUrls.delete(c.absUrl);
            continue;
          }
          seedOnlyUrls.add(c.absUrl);
          const uHash = await sha256Hex(`${portal.org}|${canonicalizeNoticeUrl(c.absUrl)}`);
          const tHash = await sha256Hex(`topic|${c.topicKey}`);
          await saveHash(db, uHash, portal.id, 'url', c.title, c.absUrl);
          await saveHash(db, tHash, portal.id, 'topic', c.title, c.absUrl);
        }
      }
      for (const b of borderline.slice(0, 50)) {
        if (!isSeeded || seedOnlyUrls.has(b.absUrl)) {
          const uHash = await sha256Hex(`${portal.org}|${canonicalizeNoticeUrl(b.absUrl)}`);
          await saveHash(db, uHash, portal.id, 'seeded_borderline', b.title, b.absUrl);
        }
      }
      for (const pageUrl of unseededPageUrls) {
        const pageBaseKey = `baseline_url:${await sha256Hex(pageUrl)}`;
        await saveHash(db, pageBaseKey, portal.id, 'baseline_url', portal.org, pageUrl);
      }
      if (!isSeeded) {
        await saveHash(db, baselineKey, portal.id, 'baseline', portal.org, portal.url);
        seededPortals += 1;
      }
    }

    const portalGov = await evaluatePortalAuthorization(db as unknown as D1Database, portal.id);
    const minFreshIso = istDateIso(now, -1);
    const todayIsoNow = istDateIso(now, 0);
    const freshFirst = [...candidates].sort((a, b) => {
      const aFresh = a.listedDate && a.listedDate >= minFreshIso && a.listedDate <= todayIsoNow ? 0 : 1;
      const bFresh = b.listedDate && b.listedDate >= minFreshIso && b.listedDate <= todayIsoNow ? 0 : 1;
      return aFresh - bFresh;
    });
    let insertedThisScan = 0;
    for (const c of freshFirst) {
      if (insertedThisScan >= 100) break;
      if (seedOnlyUrls.has(c.absUrl)) continue;
      const canonicalUrl = canonicalizeNoticeUrl(c.absUrl);
      const uHash = await sha256Hex(`${portal.org}|${canonicalUrl}`);
      const tHash = await sha256Hex(`topic|${c.topicKey}`);
      const dedup = evaluateNoticeDeduplication({
        title: c.title,
        urlSeen: await hasHash(db, uHash),
        topicSeen: await hasHash(db, tHash),
      });
      if (dedup.isDuplicate) continue;
      const websiteDateVerified = Boolean(c.listedDate && c.listedDate >= minFreshIso && c.listedDate <= todayIsoNow);
      if (c.listedDate && !websiteDateVerified) {
        await saveHash(db, uHash, portal.id, 'stale_old', c.title, canonicalUrl);
        continue;
      }
      if (!websiteDateVerified && isStalePreTodayNotice(c.title, canonicalUrl, '', now)) {
        await saveHash(db, uHash, portal.id, 'stale_old', c.title, canonicalUrl);
        continue;
      }
      const cls = classifyStudentNotice(c.title, canonicalUrl);
      if (cls.noiseRejected) continue;
      const initialStatus = portalGov.authorized ? 'PENDING' : 'HELD_UNAUTHORIZED';
      const inserted = await enqueuePendingNotice(db as unknown as D1Database, {
        id: `n_${uHash.slice(0, 24)}`,
        portalId: portal.id,
        org: portal.org,
        originalTitle: c.title,
        normalizedTitle: c.topicKey,
        originalUrl: c.absUrl,
        canonicalUrl,
        urlHash: uHash,
        topicHash: tHash,
        listedDate: websiteDateVerified ? c.listedDate : (c.listedDate || null),
        observedAt: now.toISOString(),
        noticeCategory: cls.category,
        extractedMetadata: {
          isPdf: c.isPdf,
          dateSource: websiteDateVerified ? 'portal_listing' : 'fallback',
          dedupReason: dedup.reason,
          renderMode: portalGov.renderMode,
        },
        classificationResult: cls.reason,
        authorizationStatus: portalGov.authorizationStatus,
        initialStatus,
      });
      if (inserted) {
        insertedThisScan += 1;
        if (portalGov.authorized) enqueued += 1;
        else heldUnauthorized += 1;
      }
    }
  }

  // Independent Fair Round-Robin Dispatcher (F-01, F-04, F-15, F-20):
  // Processes durable pending notices decoupled from discovery & cooldown.
  const configuredGapMs = Number(env.MIN_PUBLISH_GAP_MS ?? 0) > 0
    ? Number(env.MIN_PUBLISH_GAP_MS)
    : MIN_AUTOMATED_PUBLISH_GAP_MS;
  const cooldownActive = await isPublishCooldownActive(db, now, configuredGapMs);
  // Discover overnight, but leave notices pending until the daytime delivery window.
  if (!cooldownActive && !isSleepHoursIst(now)) {
    const claimed = await claimNextFairPendingNotice(db as unknown as D1Database, now, lastPubPortal || null);
    if (claimed) {
      const item = claimed.notice;
      const meta = (() => {
        try { return JSON.parse(item.extracted_metadata ?? '{}') as { isPdf?: boolean; dateSource?: string }; }
        catch { return {}; }
      })();
      let pdfBytes: Uint8Array | null = null;
      let pageText = '';
      let targetUrl = item.canonical_url;

      if (meta.isPdf || isPdfLikeUrl(item.canonical_url)) {
        const resp = await fetchWithTimeout(item.canonical_url, 10_000);
        if (resp) {
          const buf = new Uint8Array(await resp.arrayBuffer());
          if (buf.byteLength <= MAX_PDF_BYTES && isPdfBytes(buf)) pdfBytes = buf;
        }
      } else {
        const resp = await fetchWithTimeout(item.canonical_url, 8000);
        if (resp) {
          const ctype = (resp.headers.get('content-type') ?? '').toLowerCase();
          if (ctype.includes('application/pdf')) {
            const buf = new Uint8Array(await resp.arrayBuffer());
            if (buf.byteLength <= MAX_PDF_BYTES && isPdfBytes(buf)) pdfBytes = buf;
          } else {
            const destHtml = await resp.text().catch(() => '');
            pageText = extractVisibleHtmlText(destHtml);
            const embPdf = findEmbeddedPdfUrl(destHtml, item.canonical_url);
            if (embPdf && !isStalePreTodayNotice('', embPdf, '', now)) {
              const pdfResp = await fetchWithTimeout(embPdf, 8000);
              if (pdfResp) {
                const buf = new Uint8Array(await pdfResp.arrayBuffer());
                if (buf.byteLength <= MAX_PDF_BYTES && isPdfBytes(buf)) {
                  pdfBytes = buf;
                  targetUrl = embPdf;
                }
              }
            }
          }
        }
      }

      let dispatchedOk = false;
      if (env.GH_PERSONAL_ACCESS_TOKEN) {
        const dispatched = await dispatchPdfFrontPageWorkflow(
          env.GH_PERSONAL_ACCESS_TOKEN,
          item.org,
          item.original_title,
          targetUrl,
          item.listed_date ?? '',
          item.id,
          item.observed_at,
        );
        if (dispatched) {
          dispatchedOk = true;
          noticesDispatched += 1;
          await extendPendingNoticeLease(db as unknown as D1Database, item.id, now, PACING_CONFIG.GITHUB_WORKFLOW_LEASE_TTL_MS).catch(() => false);
          await saveHash(db, item.url_hash, item.portal_id, 'url', item.original_title, targetUrl);
          if (evaluateNoticeDeduplication({ title: item.original_title, urlSeen: false, topicSeen: false }).useTopicHash) {
            await saveHash(db, item.topic_hash, item.portal_id, 'topic', item.original_title, targetUrl);
          }
          await markGroupPublishTimestamp(db, now); // In-flight cooldown lock prevents consecutive 1-min cron races (F-04)
          await db
            .prepare('INSERT OR REPLACE INTO ai_model_state (state_key, value_json, expires_at) VALUES (?, ?, ?)')
            .bind('group:last_published_portal', JSON.stringify({ portal_id: item.portal_id }), Math.floor(now.getTime() / 1000) + 3600)
            .run();
          await recordDeliveryMetric(db as unknown as D1Database, 'github_workflow_dispatched', item.portal_id, item.id, 204, targetUrl, now.toISOString());
          published += 1;
        } else {
          await recordDeliveryMetric(db as unknown as D1Database, 'github_dispatch_failed', item.portal_id, item.id, 502, 'fallback_to_direct', now.toISOString());
        }
      }

      if (!dispatchedOk) {
        const { label } = classifyTitle(item.original_title);
        const summary = await summarizeNotice(env, db, item.org, item.original_title, targetUrl, label, pageText, pdfBytes);
        if (summary.skip) {
          await saveHash(db, item.url_hash, item.portal_id, 'skipped', item.original_title, targetUrl);
          await markPendingNoticeRetryOrDeadLetter(db as unknown as D1Database, item.id, now, 'ai_skipped', true);
        } else {
          const caption = buildTelegramCaption(item.org, item.original_title, targetUrl, pdfBytes !== null, summary);
          const ok = pdfBytes
            ? await sendTelegramDocument(token, chatId, pdfBytes, buildBrandedPdfFilename(item.org, item.original_title), caption)
            : await sendTelegramMessage(token, chatId, caption);
          if (ok) {
            await saveHash(db, item.url_hash, item.portal_id, 'url', summary.headline, targetUrl);
            if (evaluateNoticeDeduplication({ title: item.original_title, urlSeen: false, topicSeen: false }).useTopicHash) {
              await saveHash(db, item.topic_hash, item.portal_id, 'topic', summary.headline, targetUrl);
            }
            await markPendingNoticePublished(db as unknown as D1Database, item.id, now, null);
            await markGroupPublishTimestamp(db, now);
            // F-15: Update group:last_published_portal on direct fallback too!
            await db
              .prepare('INSERT OR REPLACE INTO ai_model_state (state_key, value_json, expires_at) VALUES (?, ?, ?)')
              .bind('group:last_published_portal', JSON.stringify({ portal_id: item.portal_id }), Math.floor(now.getTime() / 1000) + 3600)
              .run();
            await recordDeliveryMetric(db as unknown as D1Database, 'telegram_direct_published', item.portal_id, item.id, 200, targetUrl, now.toISOString());
            published += 1;
          } else {
            await markPendingNoticeRetryOrDeadLetter(db as unknown as D1Database, item.id, now, 'telegram_direct_send_failed', false);
            await recordDeliveryMetric(db as unknown as D1Database, 'telegram_direct_failed', item.portal_id, item.id, 502, targetUrl, now.toISOString());
          }
        }
      }
    }
  }

  const ist = getIstClock(now);
  if (ist.minute % 30 === 0) {
    await runWatchdogCheck(env, db).catch(() => undefined);
    await maybeDispatchHybridScanner(env, db, now).catch(() => undefined);
  }
  if ((ist.hour === 8 && ist.minute === 30) || (ist.hour === 21 && ist.minute === 0)) {
    await runDailyRemindersAndDigest(env, db, token, chatId, now).catch(() => undefined);
  }

  await recordSchedulerRun(db as unknown as D1Database, {
    runId,
    startedAt: startedAtIso,
    completedAt: new Date().toISOString(),
    status: 'ok',
    portalsSelected: portals.length,
    portalsSucceeded,
    portalsFailed,
    noticesDiscovered,
    noticesEnqueued: enqueued,
    noticesDispatched,
    noticesPublished: published,
    noticesHeldUnauthorized: heldUnauthorized,
    lastError: null,
  });

  return {
    executed: true,
    reason: 'ok',
    checkedPortals: portals.length,
    seededPortals,
    published,
    enqueued,
    heldUnauthorized,
    recoveredLeases,
  };
}

function istDateIso(now: Date, offsetDays = 0): string {
  const d = new Date(now.getTime() + (330 + offsetDays * 1440) * 60_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function runDailyRemindersAndDigest(
  _env: ModelAEnv,
  db: LiveD1Database,
  token: string,
  chatId: string,
  now: Date,
): Promise<void> {
  const ist = getIstClock(now);
  const todayIso = istDateIso(now, 0);

  // 1. 08:30 AM IST — Last-Date Auto-Reminder (Today + 3 Days Remaining)
  if (ist.hour === 8 && ist.minute === 30) {
    const in3Days = istDateIso(now, 3);
    const dueToday = await db
      .prepare('SELECT id, org, title, url, last_date FROM exam_deadlines WHERE last_date = ? AND reminded_0d = 0 LIMIT 6')
      .bind(todayIso)
      .all<{ id: string; org: string; title: string; url: string; last_date: string }>();
    for (const row of dueToday.results ?? []) {
      const msg =
        `🚨 <b>आखिरी दिन रिमाइंडर (${escapeHtml(row.org)})</b>\n\n` +
        `👉 <b>${escapeHtml(row.title)}</b>\n` +
        `⏰ आवेदन की अंतिम तिथि: <b>आज (${row.last_date})</b>\n\n` +
        `🔗 <a href="${escapeHtml(row.url)}">आधिकारिक लिंक देखें</a>\n` +
        `<blockquote>https://t.me/examindiano1</blockquote>`;
      if (await sendTelegramMessage(token, chatId, msg)) {
        await db.prepare('UPDATE exam_deadlines SET reminded_0d = 1 WHERE id = ?').bind(row.id).run();
      }
    }

    const due3d = await db
      .prepare('SELECT id, org, title, url, last_date FROM exam_deadlines WHERE last_date = ? AND reminded_3d = 0 LIMIT 6')
      .bind(in3Days)
      .all<{ id: string; org: string; title: string; url: string; last_date: string }>();
    for (const row of due3d.results ?? []) {
      const msg =
        `⏰ <b>सिर्फ 3 दिन शेष (${escapeHtml(row.org)})</b>\n\n` +
        `🔹 <b>${escapeHtml(row.title)}</b>\n` +
        `📅 अंतिम तिथि: <b>${row.last_date}</b> (देरी न करें)\n\n` +
        `🔗 <a href="${escapeHtml(row.url)}">आधिकारिक लिंक देखें</a>\n` +
        `<blockquote>https://t.me/examindiano1</blockquote>`;
      if (await sendTelegramMessage(token, chatId, msg)) {
        await db.prepare('UPDATE exam_deadlines SET reminded_3d = 1 WHERE id = ?').bind(row.id).run();
      }
    }
  }

  // 2. 09:00 PM IST — Daily Exam Digest (strictly once per day)
  if (ist.hour === 21 && ist.minute === 0) {
    const digestKey = `digest:${todayIso}`;
    const exists = await db
      .prepare('SELECT 1 AS ok FROM ai_model_state WHERE state_key = ? LIMIT 1')
      .bind(digestKey)
      .first();
    if (exists) return;

    const sinceUtc = new Date(now.getTime() - 16 * 3600_000).toISOString();
    const rows = await db
      .prepare(
        `SELECT portal_id, title, url FROM live_seen_notices
         WHERE kind = 'url' AND seen_at >= ?
         ORDER BY seen_at DESC LIMIT 15`,
      )
      .bind(sinceUtc)
      .all<{ portal_id: string; title: string; url: string }>();
    const items = rows.results ?? [];
    if (items.length === 0) return;

    const bullets = items.map(
      (it) => `▪️ <a href="${escapeHtml(it.url)}">${escapeHtml(it.title.slice(0, 110))}</a>`,
    );
    const digestMsg =
      `📰 <b>आज के प्रमुख सरकारी परीक्षा अपडेट (${todayIso})</b>\n\n` +
      `${bullets.join('\n')}\n\n` +
      `<blockquote>https://t.me/examindiano1</blockquote>`;
    if (await sendTelegramMessage(token, chatId, digestMsg.slice(0, 3900))) {
      const exp = Math.floor(Date.now() / 1000) + 7 * 86400;
      await db
        .prepare('INSERT OR REPLACE INTO ai_model_state (state_key, value_json, expires_at) VALUES (?, ?, ?)')
        .bind(digestKey, JSON.stringify({ count: items.length }), exp)
        .run();
    }
  }
}


async function maybeDispatchHybridScanner(
  env: ModelAEnv,
  db: LiveD1Database,
  now: Date,
): Promise<boolean> {
  const ghToken = (env.GH_PERSONAL_ACCESS_TOKEN ?? '').trim();
  if (!ghToken) return false;
  const nowSec = Math.floor(now.getTime() / 1000);
  const stateKey = 'system:last_hybrid_dispatch_at';
  const prev = await db
    .prepare('SELECT expires_at FROM ai_model_state WHERE state_key = ? LIMIT 1')
    .bind(stateKey)
    .first<{ expires_at?: number }>();
  if (prev && Number(prev.expires_at ?? 0) > nowSec) return false;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const resp = await fetch(
      'https://api.github.com/repos/upsssc360-byte/exam-update-hub/actions/workflows/hybrid-blocked-scanner.yml/dispatches',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ghToken}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': UA,
        },
        body: JSON.stringify({
          ref: 'main',
          inputs: { force_run: 'false' },
        }),
        signal: ctrl.signal,
      },
    );
    clearTimeout(timer);
    if (resp.status === 204 || resp.ok) {
      await db
        .prepare('INSERT OR REPLACE INTO ai_model_state (state_key, value_json, expires_at) VALUES (?, ?, ?)')
        .bind(stateKey, JSON.stringify({ dispatched_at: now.toISOString() }), nowSec + 28 * 60)
        .run();
      return true;
    }
    return false;
  } catch {
    clearTimeout(timer);
    return false;
  }
}


/**
 * F-18: Real Cloudflare Queue consumer hook for Model A durable dispatch messages.
 * Acknowledges valid processed notices, retries transient failures, and leaves
 * source.poll messages strictly held by requireSourceCollectionReady().
 */
export async function processModelAQueueMessage(
  body: unknown,
  env: ModelAEnv,
  now: Date = new Date(),
): Promise<'ack' | 'retry' | 'dead_letter'> {
  if (!body || typeof body !== 'object') return 'dead_letter';
  const payload = body as { kind?: string; noticeId?: string };
  if (payload.kind !== 'model_a.dispatch' || !payload.noticeId) return 'retry';
  const db = env.DB as D1Database | undefined;
  if (!db) return 'retry';
  const row = await db
    .prepare('SELECT * FROM live_pending_notices WHERE id = ? LIMIT 1')
    .bind(payload.noticeId)
    .first<{ id: string; queue_status: string; authorization_status: string; org: string; original_title: string; canonical_url: string; listed_date: string | null; observed_at: string }>();
  if (!row) return 'ack';
  if (row.queue_status === 'PUBLISHED' || row.queue_status === 'REJECTED' || row.queue_status === 'DEAD_LETTER') {
    return 'ack';
  }
  if (row.authorization_status !== 'protected_approved' && row.authorization_status !== 'approved') {
    return 'dead_letter';
  }
  const nowIso = now.toISOString();
  const leaseToken = `qlease_${now.getTime()}_${Math.random().toString(36).slice(2, 10)}`;
  const leaseExpiresAt = new Date(now.getTime() + PACING_CONFIG.GITHUB_WORKFLOW_LEASE_TTL_MS).toISOString();
  const claimRes = await db
    .prepare(
      `UPDATE live_pending_notices
       SET queue_status = 'PROCESSING', lease_token = ?, lease_expires_at = ?, updated_at = ?
       WHERE id = ? AND queue_status IN ('PENDING', 'APPROVED', 'RETRY')`
    )
    .bind(leaseToken, leaseExpiresAt, nowIso, row.id)
    .run();
  if ((claimRes.meta?.changes ?? 0) === 0) {
    // Already claimed/in-flight or published by another consumer
    return 'ack';
  }
  if (env.GH_PERSONAL_ACCESS_TOKEN) {
    const ok = await dispatchPdfFrontPageWorkflow(
      env.GH_PERSONAL_ACCESS_TOKEN,
      row.org,
      row.original_title,
      row.canonical_url,
      row.listed_date ?? '',
      row.id,
      row.observed_at,
    );
    if (ok) {
      await markGroupPublishTimestamp(db as unknown as LiveD1Database, now);
      return 'ack';
    }
  }
  const outcome = await markPendingNoticeRetryOrDeadLetter(db, row.id, now, 'queue_dispatch_failed', false);
  return outcome === 'DEAD_LETTER' ? 'dead_letter' : 'retry';
}
