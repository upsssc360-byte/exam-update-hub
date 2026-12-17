/**
 * Tiered Website Polling Schedule, IST Quiet Hours (23:00–05:00), and Non-Exam Notice Filter.
 *
 * - Tier 1 (high_priority): checked every 10 minutes
 * - Tier 2 (standard): checked every 40 minutes
 * - Tier 3 (low_frequency): checked every 60–80 minutes (default 75 minutes)
 * - Quiet hours: 23:00 to 05:00 IST (UTC+05:30) — polling sleeps to conserve quota and avoid night noise
 * - Morning wake-up sweep: 05:00–05:15 IST checks all tiers to catch any overnight notices
 */

export type PollingTier = 'tier1_fast_10m' | 'tier2_medium_40m' | 'tier3_slow_80m';

export interface PollingScheduleConfig {
  readonly quietStartHourIst: number; // inclusive, default 23 (11:00 PM IST)
  readonly quietEndHourIst: number;   // exclusive, default 5 (05:00 AM IST)
  readonly wakeUpSweepMinutes: number; // default 15 min after wake-up
}

export const DEFAULT_POLLING_SCHEDULE_CONFIG: PollingScheduleConfig = {
  quietStartHourIst: 23,
  quietEndHourIst: 5,
  wakeUpSweepMinutes: 15,
};

export const TIER_INTERVAL_MINUTES: Record<PollingTier, number> = {
  tier1_fast_10m: 10,
  tier2_medium_40m: 40,
  tier3_slow_80m: 80,
};

export const TIER1_FAST_SOURCE_IDS: ReadonlySet<string> = new Set([
  'upsssc',
  'uppsc',
  'ssc',
  'upsc',
  'rrb',
  'rrc',
  'ibps',
  'sbi',
  'nta',
  'upprpb',
  'up_police',
  'ctet',
  'uptet',
  'updeled',
  'rbi',
  'nabard',
  'fci',
]);

export const TIER2_MEDIUM_SOURCE_IDS: ReadonlySet<string> = new Set([
  'bpsc',
  'mppsc',
  'rpsc',
  'hssc',
  'ukpsc',
  'dsssb',
  'jpsc',
  'cgpsc',
  'mpsc',
  'gpsc',
  'wbpsc',
  'tnpsc',
  'kpsc',
  'appsc',
  'tspsc',
  'kerala_psc',
  'opsc',
  'ppsc',
  'hppsc',
  'indian_army',
  'indian_navy',
  'indian_air_force',
  'supreme_court',
  'allahabad_hc',
  'patna_hc',
  'delhi_hc',
  'cat_tribunal',
]);

export function resolveSourcePollingTier(sourceId: string): PollingTier {
  const normalized = sourceId.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
  if (TIER1_FAST_SOURCE_IDS.has(normalized)) return 'tier1_fast_10m';
  if (TIER2_MEDIUM_SOURCE_IDS.has(normalized)) return 'tier2_medium_40m';
  return 'tier3_slow_80m';
}

export function getIstClockParts(utcDate: Date): { hour: number; minute: number } {
  const istMs = utcDate.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  return { hour: ist.getUTCHours(), minute: ist.getUTCMinutes() };
}

/**
 * Returns true if the given UTC timestamp falls inside the IST night sleep window (23:00–05:00 IST).
 */
export function isWithinQuietHoursIst(
  utcDate: Date,
  config: PollingScheduleConfig = DEFAULT_POLLING_SCHEDULE_CONFIG
): boolean {
  const { hour } = getIstClockParts(utcDate);
  if (config.quietStartHourIst > config.quietEndHourIst) {
    return hour >= config.quietStartHourIst || hour < config.quietEndHourIst;
  }
  return hour >= config.quietStartHourIst && hour < config.quietEndHourIst;
}

/**
 * Returns true during the morning wake-up sweep window (05:00–05:15 IST) right after quiet hours end.
 */
export function isMorningWakeUpSweepIst(
  utcDate: Date,
  config: PollingScheduleConfig = DEFAULT_POLLING_SCHEDULE_CONFIG
): boolean {
  const { hour, minute } = getIstClockParts(utcDate);
  return hour === config.quietEndHourIst && minute < config.wakeUpSweepMinutes;
}

export interface SourceDueDecision {
  readonly shouldPoll: boolean;
  readonly tier: PollingTier;
  readonly intervalMinutes: number;
  readonly reason: 'quiet_hours_sleep' | 'morning_wakeup_sweep' | 'interval_elapsed' | 'not_due_yet';
}

export function evaluateSourcePollDue(params: {
  readonly sourceId: string;
  readonly nowUtc: Date;
  readonly lastCheckedAtUtc?: Date | null;
  readonly config?: PollingScheduleConfig;
}): SourceDueDecision {
  const config = params.config ?? DEFAULT_POLLING_SCHEDULE_CONFIG;
  const tier = resolveSourcePollingTier(params.sourceId);
  const intervalMinutes = TIER_INTERVAL_MINUTES[tier];

  if (isWithinQuietHoursIst(params.nowUtc, config)) {
    return { shouldPoll: false, tier, intervalMinutes, reason: 'quiet_hours_sleep' };
  }

  if (isMorningWakeUpSweepIst(params.nowUtc, config)) {
    return { shouldPoll: true, tier, intervalMinutes, reason: 'morning_wakeup_sweep' };
  }

  if (!params.lastCheckedAtUtc) {
    return { shouldPoll: true, tier, intervalMinutes, reason: 'interval_elapsed' };
  }

  const elapsedMinutes = (params.nowUtc.getTime() - params.lastCheckedAtUtc.getTime()) / 60_000;
  if (elapsedMinutes >= intervalMinutes) {
    return { shouldPoll: true, tier, intervalMinutes, reason: 'interval_elapsed' };
  }

  return { shouldPoll: false, tier, intervalMinutes, reason: 'not_due_yet' };
}

const NON_EXAM_NOISE_PATTERNS: readonly RegExp[] = [
  /\b(?:e-?tender|tender\s+notice|niq|nit\s+no|quotation|bid\s+document|rfp|procurement|auction|empanelment\s+of\s+agency)\b/i,
  /\b(?:transfer\s+order|posting\s+order|relieving\s+order|earned\s+leave|medical\s+reimbursement|pension\s+order|gpf|seniority\s+list\s+of\s+officers)\b/i,
  /\b(?:condolence|office\s+memorandum\s+regarding\s+holiday|vehicle\s+hiring|canteen|stationery\s+supply)\b/i,
  /(?:निविदा|टेंडर|स्थानांतरण\s+आदेश|अवकाश\s+आदेश|पेंशन\s+आदेश)/,
];

const EXAM_SIGNAL_PATTERNS: readonly RegExp[] = [
  /\b(?:recruitment|vacancy|vacancies|advertisement|advt|admit\s+card|hall\s+ticket|call\s+letter|result|merit\s+list|cut-?off|answer\s+key|objection|exam(?:ination)?\s+(?:date|schedule|calendar|postponed|city)|syllabus|document\s+verification|dv\s+schedule|interview\s+schedule|skill\s+test|typing\s+test|physical\s+test|pet|pst|corrigendum|court\s+order|writ\s+petition|counsel+ing|allotment|score\s*card)\b/i,
  /(?:भर्ती|विज्ञापन|प्रवेश\s+पत्र|परिणाम|रिजल्ट|उत्तर\s+कुंजी|परीक्षा\s+तिथि|परीक्षा\s+कार्यक्रम|पाठ्यक्रम|कटऑफ|मेधा\s+सूची|अभिलेख\s+परीक्षण|शुद्धिपत्र|न्यायालय\s+आदेश)/,
];

/**
 * Filters out non-exam administrative noise (tenders, quotations, officer transfers)
 * while preserving genuine competitive exam notices.
 */
export function isExamRelevantNotice(title: string, bodySnippet = ''): boolean {
  const combined = `${title}\n${bodySnippet}`.trim();
  if (!combined) return false;
  const hasExamSignal = EXAM_SIGNAL_PATTERNS.some(re => re.test(combined));
  if (hasExamSignal) return true;
  const isNoise = NON_EXAM_NOISE_PATTERNS.some(re => re.test(combined));
  return !isNoise;
}
