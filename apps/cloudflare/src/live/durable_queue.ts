/**
 * Canonical durable pending queue, fail-closed portal governance, classification,
 * Hindi/Devanagari date parsing, generic-title deduplication, section rotation,
 * pagination extraction, and live observability metrics for Model A.
 *
 * Implements F-01, F-02, F-04, F-05, F-06, F-07, F-08, F-09, F-12, F-14, F-15, F-20.
 */

export interface QueueD1Prepared {
  bind(...values: unknown[]): QueueD1Prepared;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface D1Database {
  prepare(query: string): QueueD1Prepared;
}
import { ALL_EXAM_PORTALS } from './portals';

export type QueueStatus =
  | 'DISCOVERED'
  | 'PENDING'
  | 'HELD_UNAUTHORIZED'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'PROCESSING'
  | 'PUBLISHED'
  | 'RETRY'
  | 'REJECTED'
  | 'EXPIRED'
  | 'DEAD_LETTER';

export type AuthorizationStatus = 'protected_approved' | 'approved' | 'unverified' | 'revoked';

export type RenderMode =
  | 'static_html'
  | 'official_api'
  | 'rss_xml'
  | 'json_endpoint'
  | 'js_spa'
  | 'dynamic_server'
  | 'redirect_pending'
  | 'blocked';

export const PACING_CONFIG = {
  /**
   * Safe default 3-5 minute randomized gap (180s base + 0..50s jitter).
   * The 1-minute cron tick quantizes dispatch to the next minute; keeping
   * base+jitter <= 240s bounds worst-case actual dispatch gap to <5 min
   * (<=230s + <60s tick wait = <290s).
   */
  DEFAULT_BASE_GAP_MS: 180_000,
  DEFAULT_JITTER_MAX_MS: 50_000,
  /**
   * Typical dispatch-to-Telegram lead time for GitHub workflow publishes.
   * After a real publish callback the follow-up dispatch cooldown is reduced
   * by this lead so the next actual send lands 3-5 min after the previous one.
   */
  WORKFLOW_DISPATCH_LEAD_MS: 90_000,
  /** Follow-up jitter after a workflow publish callback (0..30s). */
  WORKFLOW_FOLLOWUP_JITTER_MAX_MS: 30_000,
  /** Atomic in-flight dispatch lease TTL (120s) for fast direct send (F-04). */
  DISPATCH_LEASE_TTL_MS: 120_000,
  /** Extended workflow lease TTL (8 min) so active GitHub Actions runs never expire mid-flight. */
  GITHUB_WORKFLOW_LEASE_TTL_MS: 480_000,
  /** Maximum bounded retry attempts before DEAD_LETTER (F-01). */
  MAX_RETRIES: 5,
  /** Base exponential backoff delay in ms (30s * 2^attempt, capped at 30m). */
  RETRY_BASE_DELAY_MS: 30_000,
  RETRY_MAX_DELAY_MS: 1_800_000,
  /** Strict bounded pagination limit per section scan (F-12). */
  MAX_PAGES_PER_SECTION: 3,
} as const;

export const PROTECTED_PORTAL_IDS = new Set(ALL_EXAM_PORTALS.map((p) => p.id));

/**
 * F-02 & F-07: Properly inflected English + Unicode-aware Hindi relevance taxonomy.
 * Noise filtering is kept strictly separate from category classification.
 */
export const NOISE_FILTER_RE =
  /\b(?:tender|e-?tender|niq|nit\s+no|quotation|rfp|eoi|transfer\s+order|pension|retire(?:d|ment)|about\s+department|previous\s+exam\s+details|national\s+informatics\s+centre|vigilance|swatch\s+bharat|annual\s+report)\b|निविदा|टेंडर|राष्ट्रीय\s+सूचना\s+विज्ञान\s+केंद्र|प्रचलित\s+भर्ती|शीर्ष\s+सूचनाएं|स्थानांतरण\s+आदेश|^(?:answer\s*keys?|public\s+notices?|tenders?\s*\/?\s*notices?|interviews?|advertisements?|general\s+notices?|recruitment\s+gos?|no\s+notification|waiting\s+list|career\s+notices?|vacanc(?:y|ies)|admit\s+cards?|notification\s+english|check\s+eligibility|vacancy\s+position|tribunal\s+vacanc(?:y|ies)|welcome\s+to\s+the\s+new\s+website\.{0,3}|empanel{1,2}ed\s+hospitals?|one\s+time\s+registration(?:\s*\(?otr\)?)?)$/i;

export const STUDENT_RELEVANCE_RE =
  /\b(?:recruit(?:ment|ed|ing|s)?|vacanc(?:y|ies)|advt\.?|advertisement|admit\s*cards?|hall\s*tickets?|call\s*letters?|score\s*cards?|scorecards?|scores?|marks?|results?|merit(?:\s*list)?|cut-?offs?|answer\s*keys?|response\s*sheets?|objections?|exams?|examinations?|prelims?|mains?|interviews?|allotments?|allocations?|provisional|shortlist(?:ed|ing|s)?|document\s+verification|dv\s+schedule|\bdv\b|typing(?:\s*test)?|skill\s*tests?|\bpet\b|\bpst\b|medical(?:\s+exam(?:ination)?)?|appointments?|appointment\s+letters?|joining(?:\s+(?:letter|instructions?))?|posting\s+orders?|counsell?ing|panels?|waitlist(?:ed|s)?|waiting\s+lists?|selected|selection(?:\s+list)?|qualified|roll\s*no\.?|schedules?|calendars?|syllabus|corrigend(?:um|a)|addend(?:um|a)|postpon(?:e|ed|ement|ing)|reschedul(?:e|ed|ing)|cancel(?:led|ed|lation)|revised|crp|notifications?|notices?|apply\s+online|online\s+applications?|applications?|application\s+correction|correction\s+window|registrations?|eligibility|last\s+date\s+exten(?:ded|sion)|extension\s+of\s+last\s+date|city\s+intimation|exam\s+city|district\s+information\s+slip|scholarships?|fellowships?|internships?|admissions?|entrance(?:\s+exam(?:ination)?)?)\b|भर्ती|रिक्ति(?:यां|याँ)?|विज्ञापन|आवेदन(?:\s+संशोधन)?|प्रवेश\s*पत्र|परिणाम|संशोधित\s+परिणाम|स्कोरकार्ड|अंक|साक्षात्कार|उत्तर\s*कुंजी|परीक्षा(?:\s+(?:तिथि|कार्यक्रम|स्थगित|रद्द|शहर))?|स्थगित|रद्द|संशोधित(?:\s+सूचना)?|शुद्धिपत्र|सूचना|चयन(?:\s+सूचना|\s+सूची)?|प्रतीक्षा\s*सूची|शॉर्टलिस्ट|दस्तावेज(?:\s+सत्यापन)?|काउंसलिंग|कट\s*ऑफ|कटऑफ|छात्रवृत्ति|फेलोशिप|नियुक्ति(?:\s+(?:पत्र|आदेश))?|कार्यभार\s+ग्रहण|चयनित|वितरण|अभिलेख|जॉइनिंग(?:\s+लेटर)?|योगदान|पदस्थापन|कार्यस्थल\s+आवंटन|आवंटन|अंतिम\s+तिथि\s+बढ़ाई\s+गई/i;

export interface ClassificationOutcome {
  relevant: boolean;
  noiseRejected: boolean;
  category: string;
  reason: string;
}

const CATEGORY_RULES: Array<{ category: string; pattern: RegExp }> = [
  { category: 'admit_card', pattern: /\b(?:admit\s*cards?|hall\s*tickets?|call\s*letters?|city\s+intimation|exam\s+city|district\s+information\s+slip)\b|प्रवेश\s*पत्र|परीक्षा\s*शहर/i },
  { category: 'answer_key', pattern: /\b(?:answer\s*keys?|response\s*sheets?|objections?)\b|उत्तर\s*कुंजी/i },
  { category: 'result', pattern: /\b(?:results?|merit(?:\s*list)?|cut-?offs?|score\s*cards?|scorecards?|selection\s+list|waiting\s+lists?|waitlist(?:ed)?|shortlist(?:ed|ing)?|qualified|panels?)\b|परिणाम|चयन\s*सूची|प्रतीक्षा\s*सूची|कट\s*ऑफ|कटऑफ|शॉर्टलिस्ट/i },
  { category: 'appointment_joining', pattern: /\b(?:appointments?|appointment\s+letters?|joining(?:\s+(?:letter|instructions?))?|posting\s+orders?|allocations?|allotments?)\b|नियुक्ति|जॉइनिंग|कार्यभार\s+ग्रहण|पदस्थापन|आवंटन|योगदान/i },
  { category: 'dv_counselling', pattern: /\b(?:document\s+verification|\bdv\b|counsell?ing|medical(?:\s+exam(?:ination)?)?|interviews?|skill\s*tests?|typing(?:\s*test)?|\bpet\b|\bpst\b)\b|दस्तावेज\s*सत्यापन|काउंसलिंग|साक्षात्कार|अभिलेख/i },
  { category: 'exam_schedule', pattern: /\b(?:postpon(?:e|ed|ement)|reschedul(?:e|ed)|cancel(?:led|ed|lation)|exam(?:ination)?\s+(?:date|schedule|calendar)|schedules?|calendars?)\b|परीक्षा\s*(?:तिथि|कार्यक्रम|स्थगित|रद्द)|स्थगित|रद्द/i },
  { category: 'corrigendum_revision', pattern: /\b(?:corrigend(?:um|a)|addend(?:um|a)|revised|application\s+correction|correction\s+window|extension\s+of\s+last\s+date|last\s+date\s+exten(?:ded|sion))\b|शुद्धिपत्र|संशोधित|आवेदन\s*संशोधन|अंतिम\s+तिथि\s+बढ़ाई\s+गई/i },
  { category: 'scholarship_admission', pattern: /\b(?:scholarships?|fellowships?|internships?|admissions?|entrance(?:\s+exam(?:ination)?)?)\b|छात्रवृत्ति|फेलोशिप/i },
  { category: 'recruitment_vacancy', pattern: /\b(?:recruit(?:ment|ed|ing)?|vacanc(?:y|ies)|advt\.?|advertisement|apply\s+online|online\s+applications?|registrations?|eligibility|notifications?)\b|भर्ती|रिक्ति|विज्ञापन|आवेदन/i },
];

export function classifyStudentNotice(title: string, url = ''): ClassificationOutcome {
  const combined = `${title} ${url}`.trim();
  if (NOISE_FILTER_RE.test(title)) {
    return { relevant: false, noiseRejected: true, category: 'noise', reason: 'matched_noise_filter' };
  }
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(combined)) {
      return { relevant: true, noiseRejected: false, category: rule.category, reason: `matched_${rule.category}` };
    }
  }
  if (STUDENT_RELEVANCE_RE.test(combined)) {
    return { relevant: true, noiseRejected: false, category: 'general_notice', reason: 'matched_student_relevance' };
  }
  return { relevant: false, noiseRejected: false, category: 'unclassified', reason: 'no_student_signal' };
}

/**
 * F-09: Hindi month names + Devanagari digit conversion + strict date validation.
 */
const DEVANAGARI_DIGITS = '०१२३४५६७८९';

export function normalizeDevanagariDigits(text: string): string {
  return text.replace(/[०-९]/g, (ch) => String(DEVANAGARI_DIGITS.indexOf(ch)));
}

const MONTH_NAME_MAP: Record<string, number> = {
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

function formatValidIsoDate(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() + 1 !== month || dt.getUTCDate() !== day) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseFlexibleNoticeDate(rawText: string): string | null {
  if (!rawText) return null;
  const text = normalizeDevanagariDigits(rawText).replace(/\s+/g, ' ').trim();

  // 1. YYYY-MM-DD or YYYY/MM/DD
  const iso = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) {
    const valid = formatValidIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (valid) return valid;
  }

  // 2. DD-MM-YYYY or DD/MM/YYYY or DD.MM.YYYY
  const dmy = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/);
  if (dmy) {
    const valid = formatValidIsoDate(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
    if (valid) return valid;
  }

  // 3. DD Month YYYY (English or Hindi)
  const monthAlternation = Object.keys(MONTH_NAME_MAP)
    .sort((a, b) => b.length - a.length)
    .join('|');
  const dMonY = text.match(new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?[\\s,.-]+(${monthAlternation})[\\s,.-]+(20\\d{2})`, 'i'));
  if (dMonY) {
    const mon = MONTH_NAME_MAP[dMonY[2].toLowerCase()] ?? MONTH_NAME_MAP[dMonY[2]];
    if (mon) {
      const valid = formatValidIsoDate(Number(dMonY[3]), mon, Number(dMonY[1]));
      if (valid) return valid;
    }
  }

  // 4. Month DD, YYYY
  const monDY = text.match(new RegExp(`(${monthAlternation})[\\s.-]+(\\d{1,2})(?:st|nd|rd|th)?[\\s,]+(20\\d{2})`, 'i'));
  if (monDY) {
    const mon = MONTH_NAME_MAP[monDY[1].toLowerCase()] ?? MONTH_NAME_MAP[monDY[1]];
    if (mon) {
      const valid = formatValidIsoDate(Number(monDY[3]), mon, Number(monDY[2]));
      if (valid) return valid;
    }
  }

  return null;
}

export function getIstDateIso(now: Date = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  return ist.toISOString().slice(0, 10);
}

/**
 * F-08: URL canonicalization (strips tracking query params) & generic-title detection.
 */
const TRACKING_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'fbclid', 'gclid', 'mc_cid', 'mc_eid', 'ref', 'source',
]);

export function canonicalizeNoticeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.hash = '';
    const rawSearch = parsed.search;
    if (!rawSearch || rawSearch === '?') return parsed.toString();
    const segments = rawSearch.slice(1).split('&').filter((seg) => seg.length > 0);
    const simpleKeyValue =
      segments.length > 0 &&
      segments.every((seg) => /^[A-Za-z0-9_.-]+=[A-Za-z0-9_.~-]*$/.test(seg));
    if (!simpleKeyValue) {
      // Preserve opaque/signed query strings (e.g. UPSSSC ViewPdf.aspx?<token>)
      // verbatim; URLSearchParams reserialization rewrites token characters.
      return parsed.toString();
    }
    const kept: Array<[string, string]> = [];
    parsed.searchParams.forEach((value, key) => {
      if (!TRACKING_PARAMS.has(key.toLowerCase())) {
        kept.push([key, value]);
      }
    });
    kept.sort(([a], [b]) => a.localeCompare(b));
    parsed.search = '';
    for (const [k, v] of kept) parsed.searchParams.append(k, v);
    return parsed.toString();
  } catch {
    return rawUrl.trim();
  }
}

const GENERIC_TITLE_RE =
  /^(?:important\s+notice|public\s+notice|press\s+(?:note|release)|notice|notification|corrigendum|addendum|revised\s+notice|official\s+notice|latest\s+update|announcement|circular|office\s+order|सूचना|महत्वपूर्ण\s+सूचना|विज्ञप्ति|शुद्धिपत्र|आवश्यक\s+सूचना)$/i;

const REVISION_SIGNAL_RE = /\b(?:corrigend(?:um|a)|addend(?:um|a)|revised|amended|modified|superseding)\b|संशोधित|शुद्धिपत्र/i;

export function isGenericOrRevisedTitle(title: string): boolean {
  const cleaned = title.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return true;
  if (GENERIC_TITLE_RE.test(cleaned)) return true;
  if (REVISION_SIGNAL_RE.test(cleaned)) return true;
  const words = cleaned.split(/\s+/).filter((w) => w.length >= 2);
  return words.length < 4;
}

export interface DedupDecision {
  isDuplicate: boolean;
  reason: string;
  useTopicHash: boolean;
}

export function evaluateNoticeDeduplication(params: {
  title: string;
  urlSeen: boolean;
  topicSeen: boolean;
}): DedupDecision {
  if (params.urlSeen) {
    return { isDuplicate: true, reason: 'duplicate_canonical_url', useTopicHash: false };
  }
  if (isGenericOrRevisedTitle(params.title)) {
    return { isDuplicate: false, reason: 'bypassed_topic_hash_generic_or_revised', useTopicHash: false };
  }
  if (params.topicSeen) {
    return { isDuplicate: true, reason: 'duplicate_topic_title', useTopicHash: true };
  }
  return { isDuplicate: false, reason: 'unique_notice', useTopicHash: true };
}

/**
 * F-12: Bounded pagination link extraction (Next / ?page=N / rel="next").
 */
export function extractNextPageUrls(pageUrl: string, html: string, visited: Set<string>, maxPages = PACING_CONFIG.MAX_PAGES_PER_SECTION): string[] {
  const out: string[] = [];
  if (visited.size >= maxPages) return out;
  const baseHost = (() => {
    try {
      return new URL(pageUrl).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();
  if (!baseHost) return out;

  const anchorRe = /<a\b([^>]*?)href=["']([^"'#]+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null && visited.size + out.length < maxPages) {
    const attrs = `${match[1]} ${match[3]}`;
    const href = match[2].trim();
    const label = match[4].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const isNextRel = /\brel=["'][^"']*next[^"']*["']/i.test(attrs);
    const isNextLabel = /^(?:next|next\s*page|older|»|›|>>|अगला|2|3)$/i.test(label);
    const isPageParam = /[?&](?:page|p|pageNo|paged)=[2-9]\b/i.test(href);
    if (!isNextRel && !isNextLabel && !isPageParam) continue;
    try {
      const abs = canonicalizeNoticeUrl(new URL(href, pageUrl).toString());
      const parsed = new URL(abs);
      if (parsed.hostname.toLowerCase() !== baseHost) continue;
      if (visited.has(abs) || out.includes(abs)) continue;
      out.push(abs);
    } catch {
      continue;
    }
  }
  return out;
}

/**
 * F-06: Deterministic persistent section rotation across Worker restarts.
 */
export async function selectRotatedSections(
  db: D1Database,
  portalId: string,
  sections: string[],
  maxPerTick = 2,
  minuteIndex = 0
): Promise<string[]> {
  if (sections.length <= maxPerTick) return [...sections];
  try {
    const res = await db
      .prepare('SELECT section_url, last_scanned_at FROM live_section_scan_state WHERE portal_id = ?')
      .bind(portalId)
      .all<{ section_url: string; last_scanned_at: string }>();
    const scannedMap = new Map<string, string>();
    for (const row of res.results ?? []) {
      scannedMap.set(row.section_url, row.last_scanned_at);
    }
    const ordered = [...sections].sort((a, b) => {
      const ta = scannedMap.get(a) ?? '';
      const tb = scannedMap.get(b) ?? '';
      if (ta !== tb) return ta.localeCompare(tb); // Never-scanned or oldest-scanned first
      return sections.indexOf(a) - sections.indexOf(b);
    });
    return ordered.slice(0, maxPerTick);
  } catch {
    // Fallback deterministic minute rotation if table not yet migrated
    const start = (minuteIndex * maxPerTick) % sections.length;
    const picked: string[] = [];
    for (let i = 0; i < maxPerTick; i++) {
      picked.push(sections[(start + i) % sections.length]);
    }
    return picked;
  }
}

export async function recordSectionScanState(
  db: D1Database,
  portalId: string,
  sectionUrl: string,
  status: string,
  pagesScanned: number,
  linksFound: number,
  nowIso: string,
  lastError: string | null = null
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO live_section_scan_state (portal_id, section_url, last_scanned_at, last_status, pages_scanned, links_found, last_error)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(portal_id, section_url) DO UPDATE SET
           last_scanned_at = excluded.last_scanned_at,
           last_status = excluded.last_status,
           pages_scanned = excluded.pages_scanned,
           links_found = excluded.links_found,
           last_error = excluded.last_error`
      )
      .bind(portalId, sectionUrl, nowIso, status, pagesScanned, linksFound, lastError)
      .run();
  } catch {
    // Non-fatal if migration 0034 has not been applied yet
  }
}

/**
 * F-05: Fail-closed portal authorization & render-mode check.
 */
export interface PortalGovernanceDecision {
  authorized: boolean;
  authorizationStatus: AuthorizationStatus;
  renderMode: RenderMode;
  requiresHybridJs: boolean;
  reason: string;
}

export async function evaluatePortalAuthorization(
  db: D1Database | undefined,
  portalId: string
): Promise<PortalGovernanceDecision> {
  if (PROTECTED_PORTAL_IDS.has(portalId)) {
    const isJsPortal = portalId === 'fci' || portalId === 'up_essc';
    return {
      authorized: true,
      authorizationStatus: 'protected_approved',
      renderMode: isJsPortal ? 'js_spa' : 'static_html',
      requiresHybridJs: isJsPortal,
      reason: 'protected_portal',
    };
  }
  if (!db) {
    return {
      authorized: false,
      authorizationStatus: 'unverified',
      renderMode: 'static_html',
      requiresHybridJs: false,
      reason: 'no_db_fail_closed',
    };
  }
  try {
    const row = await db
      .prepare('SELECT authorization_status, render_mode, requires_hybrid_js FROM live_portal_governance WHERE portal_id = ?')
      .bind(portalId)
      .first<{ authorization_status: AuthorizationStatus; render_mode: RenderMode; requires_hybrid_js: number }>();
    if (!row) {
      return {
        authorized: false,
        authorizationStatus: 'unverified',
        renderMode: 'static_html',
        requiresHybridJs: false,
        reason: 'absent_from_governance_register',
      };
    }
    const authorized = row.authorization_status === 'approved' || row.authorization_status === 'protected_approved';
    return {
      authorized,
      authorizationStatus: row.authorization_status,
      renderMode: row.render_mode,
      requiresHybridJs: Boolean(row.requires_hybrid_js),
      reason: authorized ? 'governance_approved' : `held_${row.authorization_status}`,
    };
  } catch {
    return {
      authorized: false,
      authorizationStatus: 'unverified',
      renderMode: 'static_html',
      requiresHybridJs: false,
      reason: 'governance_table_unavailable_fail_closed',
    };
  }
}

/**
 * F-01 & F-04: Durable pending notice queue operations.
 */
export interface PendingNoticeInput {
  id: string;
  portalId: string;
  org: string;
  originalTitle: string;
  normalizedTitle: string;
  originalUrl: string;
  canonicalUrl: string;
  urlHash: string;
  topicHash: string;
  listedDate: string | null;
  observedAt: string;
  noticeCategory: string;
  extractedMetadata: Record<string, unknown>;
  classificationResult: string;
  authorizationStatus: AuthorizationStatus;
  initialStatus: QueueStatus;
}

export interface PendingNoticeRow {
  id: string;
  portal_id: string;
  org: string;
  original_title: string;
  normalized_title: string;
  original_url: string;
  canonical_url: string;
  url_hash: string;
  topic_hash: string;
  listed_date: string | null;
  observed_at: string;
  notice_category: string;
  extracted_metadata: string | null;
  classification_result: string;
  authorization_status: AuthorizationStatus;
  queue_status: QueueStatus;
  retry_count: number;
  max_retries: number;
  next_retry_at: string | null;
  lease_token: string | null;
  lease_expires_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  delivered_at: string | null;
  telegram_message_id: string | null;
}

export async function ensureDurableQueueTables(db: D1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS live_pending_notices (
        id TEXT PRIMARY KEY,
        portal_id TEXT NOT NULL,
        org TEXT NOT NULL,
        original_title TEXT NOT NULL,
        normalized_title TEXT NOT NULL,
        original_url TEXT NOT NULL,
        canonical_url TEXT NOT NULL,
        url_hash TEXT NOT NULL UNIQUE,
        topic_hash TEXT NOT NULL,
        listed_date TEXT,
        observed_at TEXT NOT NULL,
        notice_category TEXT NOT NULL DEFAULT 'general',
        extracted_metadata TEXT,
        classification_result TEXT NOT NULL DEFAULT 'eligible',
        authorization_status TEXT NOT NULL DEFAULT 'protected_approved',
        queue_status TEXT NOT NULL DEFAULT 'PENDING',
        retry_count INTEGER NOT NULL DEFAULT 0,
        max_retries INTEGER NOT NULL DEFAULT 5,
        next_retry_at TEXT,
        lease_token TEXT,
        lease_expires_at TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        delivered_at TEXT,
        telegram_message_id TEXT
      )`
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS live_section_scan_state (
        portal_id TEXT NOT NULL,
        section_url TEXT NOT NULL,
        last_scanned_at TEXT NOT NULL,
        last_status TEXT NOT NULL DEFAULT 'ok',
        pages_scanned INTEGER NOT NULL DEFAULT 1,
        links_found INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        PRIMARY KEY (portal_id, section_url)
      )`
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS live_delivery_metrics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        portal_id TEXT,
        notice_id TEXT,
        http_status INTEGER,
        attempt_count INTEGER NOT NULL DEFAULT 1,
        detail TEXT,
        created_at TEXT NOT NULL
      )`
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS live_scheduler_runs (
        run_id TEXT PRIMARY KEY,
        started_at TEXT NOT NULL,
        completed_at TEXT,
        status TEXT NOT NULL DEFAULT 'running',
        portals_selected INTEGER NOT NULL DEFAULT 0,
        portals_succeeded INTEGER NOT NULL DEFAULT 0,
        portals_failed INTEGER NOT NULL DEFAULT 0,
        notices_discovered INTEGER NOT NULL DEFAULT 0,
        notices_enqueued INTEGER NOT NULL DEFAULT 0,
        notices_dispatched INTEGER NOT NULL DEFAULT 0,
        notices_published INTEGER NOT NULL DEFAULT 0,
        notices_held_unauthorized INTEGER NOT NULL DEFAULT 0,
        last_error TEXT
      )`
    )
    .run();
}

export async function enqueuePendingNotice(db: D1Database, input: PendingNoticeInput): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO live_pending_notices (
        id, portal_id, org, original_title, normalized_title,
        original_url, canonical_url, url_hash, topic_hash,
        listed_date, observed_at, notice_category, extracted_metadata,
        classification_result, authorization_status, queue_status,
        retry_count, max_retries, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    )
    .bind(
      input.id,
      input.portalId,
      input.org,
      input.originalTitle,
      input.normalizedTitle,
      input.originalUrl,
      input.canonicalUrl,
      input.urlHash,
      input.topicHash,
      input.listedDate,
      input.observedAt,
      input.noticeCategory,
      JSON.stringify(input.extractedMetadata),
      input.classificationResult,
      input.authorizationStatus,
      input.initialStatus,
      PACING_CONFIG.MAX_RETRIES,
      input.observedAt,
      input.observedAt
    )
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function extendPendingNoticeLease(
  db: D1Database,
  noticeId: string,
  now: Date,
  leaseTtlMs = PACING_CONFIG.GITHUB_WORKFLOW_LEASE_TTL_MS
): Promise<boolean> {
  const nowIso = now.toISOString();
  const nextExpiry = new Date(now.getTime() + leaseTtlMs).toISOString();
  const res = await db
    .prepare(
      `UPDATE live_pending_notices
       SET lease_expires_at = ?, updated_at = ?
       WHERE id = ? AND queue_status = 'PROCESSING'`
    )
    .bind(nextExpiry, nowIso, noticeId)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function recoverExpiredLeases(db: D1Database, now: Date): Promise<number> {
  const nowIso = now.toISOString();
  const stuck = await db
    .prepare(
      `SELECT id, portal_id, retry_count, max_retries FROM live_pending_notices
       WHERE queue_status = 'PROCESSING' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?
       LIMIT 25`
    )
    .bind(nowIso)
    .all<{ id: string; portal_id: string; retry_count: number; max_retries: number }>();

  let recovered = 0;
  for (const row of stuck.results ?? []) {
    const nextRetryCount = row.retry_count + 1;
    const isDead = nextRetryCount >= row.max_retries;
    const backoffMs = Math.min(
      PACING_CONFIG.RETRY_MAX_DELAY_MS,
      PACING_CONFIG.RETRY_BASE_DELAY_MS * Math.pow(2, row.retry_count)
    );
    const nextRetryAt = isDead ? null : new Date(now.getTime() + backoffMs).toISOString();
    const res = await db
      .prepare(
        `UPDATE live_pending_notices
         SET queue_status = ?, retry_count = ?, next_retry_at = ?,
             lease_token = NULL, lease_expires_at = NULL,
             last_error = 'lease_expired_recovered', updated_at = ?
         WHERE id = ? AND queue_status = 'PROCESSING'`
      )
      .bind(isDead ? 'DEAD_LETTER' : 'RETRY', nextRetryCount, nextRetryAt, nowIso, row.id)
      .run();
    if ((res.meta?.changes ?? 0) > 0) {
      recovered += 1;
      await recordDeliveryMetric(
        db,
        isDead ? 'lease_expired_dead_letter' : 'lease_expired_recovered',
        row.portal_id,
        row.id,
        null,
        `retry_count=${nextRetryCount}`,
        nowIso,
      );
    }
  }
  return recovered;
}

export async function claimNextFairPendingNotice(
  db: D1Database,
  now: Date,
  lastPublishedPortalId: string | null,
  leaseTtlMs = PACING_CONFIG.DISPATCH_LEASE_TTL_MS
): Promise<{ notice: PendingNoticeRow; leaseToken: string } | null> {
  const nowIso = now.toISOString();
  // True multi-portal fair round-robin: order portals by least-recently-published/dispatched first
  // so 100 notices across 10+ portals rotate across ALL portals without A/B ping-pong starvation.
  const candidates = await db
    .prepare(
      `SELECT p.* FROM live_pending_notices p
       WHERE p.queue_status IN ('PENDING', 'APPROVED', 'RETRY')
         AND p.authorization_status IN ('protected_approved', 'approved')
         AND (p.next_retry_at IS NULL OR p.next_retry_at <= ?)
       ORDER BY
         COALESCE(
           (SELECT MAX(COALESCE(p2.delivered_at, p2.updated_at))
            FROM live_pending_notices p2
            WHERE p2.portal_id = p.portal_id
              AND p2.queue_status IN ('PUBLISHED', 'PROCESSING')),
           ''
         ) ASC,
         CASE WHEN p.portal_id = ? THEN 1 ELSE 0 END ASC,
         p.created_at ASC
       LIMIT 20`
    )
    .bind(nowIso, lastPublishedPortalId ?? '')
    .all<PendingNoticeRow>();

  for (const row of candidates.results ?? []) {
    if (NOISE_FILTER_RE.test(row.original_title ?? '')) {
      // Terminal UI/navigation-label garbage queued before stricter noise filters:
      // reject in place so it can never consume a paced Telegram publish slot.
      const rejected = await db
        .prepare(
          `UPDATE live_pending_notices
           SET queue_status = 'REJECTED', next_retry_at = NULL,
               lease_token = NULL, lease_expires_at = NULL,
               last_error = 'noise_filter_rejected', updated_at = ?
           WHERE id = ? AND queue_status IN ('PENDING', 'APPROVED', 'RETRY')`
        )
        .bind(nowIso, row.id)
        .run();
      if ((rejected.meta?.changes ?? 0) > 0) {
        await recordDeliveryMetric(
          db,
          'queue_noise_rejected',
          row.portal_id,
          row.id,
          200,
          (row.original_title ?? '').slice(0, 120),
          nowIso,
        ).catch(() => undefined);
      }
      continue;
    }
    const leaseToken = `lease_${now.getTime()}_${Math.random().toString(36).slice(2, 10)}`;
    const leaseExpiresAt = new Date(now.getTime() + leaseTtlMs).toISOString();
    const claim = await db
      .prepare(
        `UPDATE live_pending_notices
         SET queue_status = 'PROCESSING', lease_token = ?, lease_expires_at = ?, updated_at = ?
         WHERE id = ? AND queue_status IN ('PENDING', 'APPROVED', 'RETRY')`
      )
      .bind(leaseToken, leaseExpiresAt, nowIso, row.id)
      .run();
    if ((claim.meta?.changes ?? 0) > 0) {
      return {
        notice: { ...row, queue_status: 'PROCESSING', lease_token: leaseToken, lease_expires_at: leaseExpiresAt },
        leaseToken,
      };
    }
  }
  return null;
}

export async function markPendingNoticePublished(
  db: D1Database,
  noticeId: string,
  now: Date,
  telegramMessageId: string | null = null
): Promise<boolean> {
  const nowIso = now.toISOString();
  const res = await db
    .prepare(
      `UPDATE live_pending_notices
       SET queue_status = 'PUBLISHED', delivered_at = COALESCE(delivered_at, ?),
           telegram_message_id = COALESCE(?, telegram_message_id),
           lease_token = NULL, lease_expires_at = NULL, last_error = NULL, updated_at = ?
       WHERE id = ? AND queue_status IN ('PROCESSING', 'PENDING', 'RETRY', 'APPROVED')`
    )
    .bind(nowIso, telegramMessageId, nowIso, noticeId)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

/**
 * Terminal skip callback from the publisher workflow (stale/noise/duplicate gates).
 * Moves the claimed notice to REJECTED so it never lingers in PROCESSING until the
 * dispatch lease expires and burns retries into DEAD_LETTER.
 */
export async function markPendingNoticeSkipped(
  db: D1Database,
  noticeId: string,
  now: Date,
  reason: string
): Promise<boolean> {
  const nowIso = now.toISOString();
  const res = await db
    .prepare(
      `UPDATE live_pending_notices
       SET queue_status = 'REJECTED', next_retry_at = NULL,
           lease_token = NULL, lease_expires_at = NULL,
           last_error = ?, updated_at = ?
       WHERE id = ? AND queue_status IN ('PROCESSING', 'PENDING', 'RETRY', 'APPROVED')`
    )
    .bind(reason.slice(0, 200), nowIso, noticeId)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function markPendingNoticeRetryOrDeadLetter(
  db: D1Database,
  noticeId: string,
  now: Date,
  errorDetail: string,
  permanent = false,
  retryAfterSeconds?: number
): Promise<'RETRY' | 'DEAD_LETTER'> {
  const nowIso = now.toISOString();
  const row = await db
    .prepare('SELECT retry_count, max_retries FROM live_pending_notices WHERE id = ?')
    .bind(noticeId)
    .first<{ retry_count: number; max_retries: number }>();

  const nextRetryCount = (row?.retry_count ?? 0) + 1;
  const maxRetries = row?.max_retries ?? PACING_CONFIG.MAX_RETRIES;
  const dead = permanent || nextRetryCount >= maxRetries;
  const jitterMs = Math.floor(Math.random() * 15_000);
  const delayMs = retryAfterSeconds
    ? Math.max(retryAfterSeconds * 1000, 5_000) + jitterMs
    : Math.min(PACING_CONFIG.RETRY_MAX_DELAY_MS, PACING_CONFIG.RETRY_BASE_DELAY_MS * Math.pow(2, nextRetryCount - 1)) + jitterMs;
  const nextRetryAt = dead ? null : new Date(now.getTime() + delayMs).toISOString();

  await db
    .prepare(
      `UPDATE live_pending_notices
       SET queue_status = ?, retry_count = ?, next_retry_at = ?,
           lease_token = NULL, lease_expires_at = NULL,
           last_error = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(dead ? 'DEAD_LETTER' : 'RETRY', nextRetryCount, nextRetryAt, errorDetail.slice(0, 500), nowIso, noticeId)
    .run();

  return dead ? 'DEAD_LETTER' : 'RETRY';
}

export interface SchedulerRunSummary {
  runId: string;
  startedAt: string;
  completedAt: string;
  status: string;
  portalsSelected: number;
  portalsSucceeded: number;
  portalsFailed: number;
  noticesDiscovered: number;
  noticesEnqueued: number;
  noticesDispatched: number;
  noticesPublished: number;
  noticesHeldUnauthorized: number;
  lastError?: string | null;
}

export async function recordSchedulerRun(db: D1Database, run: SchedulerRunSummary): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT OR REPLACE INTO live_scheduler_runs (
          run_id, started_at, completed_at, status,
          portals_selected, portals_succeeded, portals_failed,
          notices_discovered, notices_enqueued, notices_dispatched,
          notices_published, notices_held_unauthorized, last_error
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        run.runId,
        run.startedAt,
        run.completedAt,
        run.status,
        run.portalsSelected,
        run.portalsSucceeded,
        run.portalsFailed,
        run.noticesDiscovered,
        run.noticesEnqueued,
        run.noticesDispatched,
        run.noticesPublished,
        run.noticesHeldUnauthorized,
        run.lastError ?? null,
      )
      .run();
  } catch {
    // Non-fatal if migration 0034 has not been applied yet
  }
}

export async function recordDeliveryMetric(
  db: D1Database,
  eventType: string,
  portalId: string | null,
  noticeId: string | null,
  httpStatus: number | null,
  detail: string | null,
  nowIso: string
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO live_delivery_metrics (event_type, portal_id, notice_id, http_status, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(eventType, portalId, noticeId, httpStatus, detail ? detail.slice(0, 500) : null, nowIso)
      .run();
  } catch {
    // Non-fatal if metrics table not yet migrated
  }
}

/**
 * F-14: Truthful source-backed observability payload for Admin Dashboard & /api/live/observability.
 */
export async function getLiveObservabilityMetrics(db: D1Database | undefined, now: Date = new Date()): Promise<Record<string, unknown>> {
  if (!db) {
    return { ok: false, data_source_status: 'db_not_configured' };
  }
  const todayIst = getIstDateIso(now);

  const safeFirst = async <T>(sql: string, ...binds: unknown[]): Promise<T | null> => {
    try {
      return await db.prepare(sql).bind(...binds).first<T>();
    } catch {
      return null;
    }
  };
  const safeAll = async <T>(sql: string, ...binds: unknown[]): Promise<T[] | null> => {
    try {
      const r = await db.prepare(sql).bind(...binds).all<T>();
      return r.results ?? [];
    } catch {
      return null;
    }
  };

  const portalsConfigured = await safeFirst<{ c: number }>('SELECT COUNT(*) as c FROM live_portals');
  const portalsEnabled = await safeFirst<{ c: number }>('SELECT COUNT(*) as c FROM live_portals WHERE enabled = 1');
  const governanceCounts = await safeAll<{ authorization_status: string; c: number }>(
    'SELECT authorization_status, COUNT(*) as c FROM live_portal_governance GROUP BY authorization_status'
  );
  const healthRows = await safeAll<{
    portal_id: string;
    last_checked_at: string | null;
    last_ok_at: string | null;
    last_status: number | string | null;
    last_error: string | null;
    consecutive_failures: number;
    links_found: number;
  }>('SELECT portal_id, last_checked_at, last_ok_at, last_status, last_error, consecutive_failures, links_found FROM live_portal_health ORDER BY portal_id ASC');

  const queueCounts = await safeAll<{ queue_status: string; c: number }>(
    'SELECT queue_status, COUNT(*) as c FROM live_pending_notices GROUP BY queue_status'
  );
  const oldestPending = await safeFirst<{ created_at: string }>(
    "SELECT created_at FROM live_pending_notices WHERE queue_status IN ('PENDING','RETRY','APPROVED','PROCESSING') ORDER BY created_at ASC LIMIT 1"
  );
  const discoveredToday = await safeFirst<{ c: number }>(
    'SELECT COUNT(*) as c FROM live_pending_notices WHERE substr(observed_at, 1, 10) = ?',
    todayIst
  );
  const deliveryEvents = await safeAll<{ event_type: string; c: number }>(
    'SELECT event_type, COUNT(*) as c FROM live_delivery_metrics GROUP BY event_type'
  );
  const recentRuns = await safeAll<Record<string, unknown>>(
    'SELECT * FROM live_scheduler_runs ORDER BY started_at DESC LIMIT 10'
  );

  const scannedToday = healthRows
    ? healthRows.filter((r) => (r.last_checked_at ?? '').startsWith(todayIst)).length
    : null;
  const succeededToday = healthRows
    ? healthRows.filter((r) => (r.last_ok_at ?? '').startsWith(todayIst) && r.consecutive_failures === 0).length
    : null;
  // live_portal_health.last_status stores the numeric HTTP status (INTEGER), not 'ok'.
  // Treat a portal as failing only when consecutive_failures > 0 or the actual HTTP
  // status is an explicit non-2xx/3xx failure. A 200 row with 0 failures is healthy.
  const failedPortals = healthRows
    ? healthRows.filter((r) => {
        if (Number(r.consecutive_failures ?? 0) > 0) return true;
        const status = Number(r.last_status ?? 0);
        return Number.isFinite(status) && status > 0 && (status < 200 || status >= 400);
      })
    : null;

  const queueByStatus: Record<string, number> | null = queueCounts
    ? Object.fromEntries(queueCounts.map((r) => [r.queue_status, r.c]))
    : null;
  const govByStatus: Record<string, number> | null = governanceCounts
    ? Object.fromEntries(governanceCounts.map((r) => [r.authorization_status, r.c]))
    : null;
  const metricsByEvent: Record<string, number> | null = deliveryEvents
    ? Object.fromEntries(deliveryEvents.map((r) => [r.event_type, r.c]))
    : null;

  const oldestPendingAgeSeconds = oldestPending?.created_at
    ? Math.max(0, Math.floor((now.getTime() - Date.parse(oldestPending.created_at)) / 1000))
    : null;

  return {
    ok: true,
    measured_at: now.toISOString(),
    today_ist: todayIst,
    portals: {
      total_configured: portalsConfigured?.c ?? 'unavailable',
      total_enabled: portalsEnabled?.c ?? 'unavailable',
      governance_by_status: govByStatus ?? 'not_migrated',
      scanned_today: scannedToday ?? 'unavailable',
      succeeded_today: succeededToday ?? 'unavailable',
      failed_count: failedPortals ? failedPortals.length : 'unavailable',
      failed_portals: failedPortals ?? 'unavailable',
    },
    notices: {
      discovered_today: discoveredToday?.c ?? 'not_migrated',
      queue_by_status: queueByStatus ?? 'not_migrated',
      oldest_pending_age_seconds: oldestPendingAgeSeconds,
    },
    telegram_delivery: {
      events_by_type: metricsByEvent ?? 'not_migrated',
    },
    scheduler: {
      recent_runs: recentRuns ?? 'not_migrated',
    },
  };
}
