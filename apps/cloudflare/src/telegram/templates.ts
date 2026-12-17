/**
 * Agent 8 — Telegram Content Designer & Templates for EXAM UPDATE HUB (@examupdatehub1).
 * Brand: EXAM UPDATE HUB. Bilingual Hindi + English support with English institution & exam names.
 * Supports all 11 notification templates, priority badges, and pending-case vs court-order labels.
 * Never invents vacancies, fees, case numbers, or publication dates.
 */

import {
  classifyUpdatePriority,
  type CourtCaseStage,
  type ExamUpdateCategory,
  type ExamUpdateRecord,
  type UpdatePriority,
} from '../models/exam_update';

export type TelegramTemplateKind =
  | 'new_recruitment'
  | 'admit_card'
  | 'result'
  | 'exam_schedule'
  | 'exam_postponed'
  | 'answer_key'
  | 'last_date_reminder'
  | 'court_order_update'
  | 'important_corrigendum'
  | 'urgent_official_update'
  | 'exam_calendar';

export interface TemplateRenderInput {
  readonly record: ExamUpdateRecord;
  readonly hindiSummary?: string | null;
  readonly englishSummary?: string | null;
  readonly priority?: UpdatePriority;
  readonly postName?: string | null;
  readonly totalVacancies?: number | null;
  readonly qualification?: string | null;
  readonly applicationStartDate?: string | null;
  readonly applicationFee?: string | null;
  readonly examDateOrShift?: string | null;
  readonly nextStageInfo?: string | null;
  readonly whatChanged?: string | null;
  readonly priorNoticeRef?: string | null;
  readonly courtName?: string | null;
  readonly caseNumber?: string | null;
  readonly courtStage?: CourtCaseStage | null;
  readonly applyOrActionUrl?: string | null;
}

export const CHANNEL_JOIN_FOOTER_HTML = '📢 <b>Join Now:</b> @examupdatehub1 | https://t.me/examupdatehub1';

export function buildExamHashtags(record: ExamUpdateRecord): string {
  const orgTag = record.organization.replace(/[^A-Za-z0-9]/g, '');
  const catTag = record.category
    .split('_')
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
  const tags = [orgTag ? `#${orgTag}` : '', catTag ? `#${catTag}` : '', '#ExamUpdateHub'].filter(Boolean);
  return Array.from(new Set(tags)).join(' ');
}

export function escapeTelegramHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function formatPriorityBadge(priority: UpdatePriority): string {
  switch (priority) {
    case 'critical':
      return '🔴 CRITICAL';
    case 'high':
      return '🟠 HIGH';
    case 'normal':
      return '🔵 NORMAL';
    case 'informational':
      return '⚪ INFO';
  }
}

export function mapCategoryToTemplateKind(category: ExamUpdateCategory): TelegramTemplateKind {
  switch (category) {
    case 'admit_card':
    case 'exam_city_slip':
      return 'admit_card';
    case 'result':
    case 'merit_list':
    case 'cut_off':
    case 'selection_list':
    case 'final_selection':
    case 'document_verification':
      return 'result';
    case 'answer_key':
    case 'objection_window':
      return 'answer_key';
    case 'application_deadline':
      return 'last_date_reminder';
    case 'exam_postponement':
    case 'exam_cancellation':
      return 'exam_postponed';
    case 'court_case':
    case 'court_order':
      return 'court_order_update';
    case 'corrigendum':
    case 'deadline_extended':
    case 'eligibility_change':
    case 'syllabus_change':
    case 'official_clarification':
      return 'important_corrigendum';
    case 'exam_schedule':
    case 'exam_date':
      return 'exam_schedule';
    case 'other_important_update':
      return 'urgent_official_update';
    default:
      return 'new_recruitment';
  }
}

function formatDateLabel(isoOrNull: string | null): string {
  if (!isoOrNull) return 'आधिकारिक तिथि अलग से निर्दिष्ट नहीं (सूचना देखें)';
  return isoOrNull.slice(0, 10);
}

export function renderTelegramPostHtml(
  input: TemplateRenderInput,
  explicitKind?: TelegramTemplateKind
): string {
  const { record } = input;
  const kind = explicitKind ?? mapCategoryToTemplateKind(record.category);
  const priority = input.priority ?? classifyUpdatePriority(record.category);
  const badge = formatPriorityBadge(priority);
  const org = escapeTelegramHtml(record.organization);
  const exam = escapeTelegramHtml(record.examName);
  const title = escapeTelegramHtml(record.title);
  const pubDate = escapeTelegramHtml(formatDateLabel(record.officialPublishedAt));
  const sourceUrl = escapeTelegramHtml(record.officialSourceUrl);
  const docUrl = record.documentUrl ? escapeTelegramHtml(record.documentUrl) : null;
  const actionUrl = input.applyOrActionUrl ? escapeTelegramHtml(input.applyOrActionUrl) : sourceUrl;

  const lines: string[] = [];

  if (kind === 'new_recruitment') {
    lines.push(`🔥 <b>EXAM UPDATE HUB | नई भर्ती सूचना</b> [${badge}]`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>सूचना:</b> ${title}`);
    if (input.postName) lines.push(`<b>पद:</b> ${escapeTelegramHtml(input.postName)}`);
    if (typeof input.totalVacancies === 'number') {
      lines.push(`<b>कुल पद (सत्यापित):</b> ${input.totalVacancies}`);
    }
    if (input.qualification) lines.push(`<b>योग्यता:</b> ${escapeTelegramHtml(input.qualification)}`);
    if (input.applicationStartDate || record.applicationDeadline) {
      lines.push(
        `<b>आवेदन तिथियाँ:</b> ${escapeTelegramHtml(input.applicationStartDate?.slice(0, 10) ?? 'सूचना देखें')} से ${escapeTelegramHtml(record.applicationDeadline?.slice(0, 10) ?? 'सूचना देखें')}`
      );
    }
    if (input.applicationFee) lines.push(`<b>आवेदन शुल्क (सत्यापित):</b> ${escapeTelegramHtml(input.applicationFee)}`);
  } else if (kind === 'admit_card') {
    lines.push(`🎫 <b>EXAM UPDATE HUB | एडमिट कार्ड अपडेट</b> [${badge}]`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>सूचना:</b> ${title}`);
    if (input.examDateOrShift) lines.push(`<b>परीक्षा तिथि:</b> ${escapeTelegramHtml(input.examDateOrShift)}`);
    lines.push(`<b>एडमिट कार्ड स्थिति:</b> आधिकारिक पोर्टल पर उपलब्ध / जारी`);
  } else if (kind === 'result') {
    lines.push(`🏆 <b>EXAM UPDATE HUB | परीक्षा परिणाम अपडेट</b> [${badge}]`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>परिणाम सूचना:</b> ${title}`);
    if (input.nextStageInfo) lines.push(`<b>अगला चरण:</b> ${escapeTelegramHtml(input.nextStageInfo)}`);
  } else if (kind === 'answer_key') {
    lines.push(`📝 <b>EXAM UPDATE HUB | उत्तर कुंजी (Answer Key) अपडेट</b> [${badge}]`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>सूचना:</b> ${title}`);
    if (record.applicationDeadline) {
      lines.push(`<b>आपत्ति अंतिम तिथि:</b> ${escapeTelegramHtml(record.applicationDeadline.slice(0, 10))}`);
    }
  } else if (kind === 'last_date_reminder') {
    lines.push(`⏰ <b>EXAM UPDATE HUB | अंतिम तिथि अनुस्मारक (Last Date Reminder)</b> [${badge}]`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>सूचना:</b> ${title}`);
    lines.push(`<b>अंतिम तिथि:</b> ${escapeTelegramHtml(formatDateLabel(record.applicationDeadline))}`);
  } else if (kind === 'exam_postponed') {
    const label = record.category === 'exam_cancellation' ? 'परीक्षा निरस्तीकरण (Cancelled)' : 'परीक्षा स्थगन (Postponed)';
    lines.push(`📅 <b>EXAM UPDATE HUB | ${label}</b> [${badge}]`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>आधिकारिक सूचना:</b> ${title}`);
    if (input.examDateOrShift) lines.push(`<b>संशोधित/पूर्व तिथि:</b> ${escapeTelegramHtml(input.examDateOrShift)}`);
  } else if (kind === 'court_order_update') {
    const stageLabel =
      input.courtStage === 'pending_case' || record.category === 'court_case'
        ? 'लंबित न्यायालय मामला (Pending Case — अंतिम आदेश नहीं)'
        : 'आधिकारिक न्यायालय आदेश (Court Order)';
    lines.push(`⚖️ <b>EXAM UPDATE HUB | न्यायालय अपडेट — ${stageLabel}</b> [${badge}]`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    if (input.courtName) lines.push(`<b>न्यायालय:</b> ${escapeTelegramHtml(input.courtName)}`);
    if (input.caseNumber) lines.push(`<b>वाद संख्या (Case No.):</b> ${escapeTelegramHtml(input.caseNumber)}`);
    lines.push(`<b>तथ्यात्मक विवरण:</b> ${title}`);
  } else if (kind === 'exam_schedule') {
    lines.push(`<b>EXAM UPDATE HUB | परीक्षा कार्यक्रम</b> [${badge}]`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>कार्यक्रम विवरण:</b> ${title}`);
    if (input.examDateOrShift) lines.push(`<b>तिथि एवं पाली:</b> ${escapeTelegramHtml(input.examDateOrShift)}`);
  } else if (kind === 'important_corrigendum') {
    lines.push(`<b>EXAM UPDATE HUB | महत्वपूर्ण शुद्धिपत्र (Corrigendum)</b> [${badge}]`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>संशोधन सूचना:</b> ${title}`);
    if (input.priorNoticeRef) lines.push(`<b>मूल सूचना संदर्भ:</b> ${escapeTelegramHtml(input.priorNoticeRef)}`);
    if (input.whatChanged) lines.push(`<b>क्या बदलाव हुआ:</b> ${escapeTelegramHtml(input.whatChanged)}`);
  } else if (kind === 'urgent_official_update') {
    lines.push(`<b>EXAM UPDATE HUB | आवश्यक आधिकारिक अपडेट</b> [${badge}]`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>सूचना:</b> ${title}`);
  } else {
    lines.push(`<b>EXAM UPDATE HUB | परीक्षा कैलेंडर</b> [${badge}]`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>कैलेंडर विवरण:</b> ${title}`);
    if (input.examDateOrShift) lines.push(`<b>मुख्य तिथियाँ:</b> ${escapeTelegramHtml(input.examDateOrShift)}`);
  }

  const suffixLines: string[] = [
    '',
    `📅 <b>प्रकाशन तिथि:</b> <i>${pubDate}</i>`,
    `🏛️ <b>आधिकारिक स्रोत:</b> <i>${org}</i>`,
    `<b>आधिकारिक लिंक:</b> <a href="${actionUrl}">यहाँ देखें</a>`,
  ];
  if (docUrl && docUrl !== actionUrl) {
    suffixLines.push(`<b>आधिकारिक PDF/नोटिस:</b> <a href="${docUrl}">दस्तावेज़ खोलें</a>`);
  }
  suffixLines.push('');
  suffixLines.push(`⚠️ <i>नोट: किसी भी निर्णय से पहले आधिकारिक वेबसाइट पर विवरण अवश्य सत्यापित करें।</i>`);
  suffixLines.push(buildExamHashtags(record));
  suffixLines.push(CHANNEL_JOIN_FOOTER_HTML);

  const suffix = suffixLines.join('\n');
  const maxSummaryBudget = Math.max(120, 4096 - lines.join('\n').length - suffix.length - 40);

  if (input.hindiSummary) {
    const escapedSummary = escapeTelegramHtml(input.hindiSummary);
    const boundedSummary = escapedSummary.length > maxSummaryBudget
      ? `${escapedSummary.slice(0, maxSummaryBudget - 1)}…`
      : escapedSummary;
    lines.push('');
    lines.push(`📌 <b>सारांश (Hindi):</b> <i>${boundedSummary}</i>`);
  }
  if (input.englishSummary) {
    const remaining = Math.max(80, 4096 - lines.join('\n').length - suffix.length - 30);
    const escapedEn = escapeTelegramHtml(input.englishSummary);
    const boundedEn = escapedEn.length > remaining ? `${escapedEn.slice(0, remaining - 1)}…` : escapedEn;
    lines.push(`📝 <b>Summary (English):</b> <i>${boundedEn}</i>`);
  }

  const full = `${lines.join('\n')}\n${suffix}`;
  return full.length <= 4096 ? full : `${full.slice(0, 4095)}…`;
}

/**
 * Concise single-notice caption matching the channel style:
 * headline + verified deadline/source link + shareable @examupdatehub1 tag.
 */
export function renderConciseChannelNoticeHtml(input: TemplateRenderInput): string {
  const { record } = input;
  const org = escapeTelegramHtml(record.organization);
  const title = escapeTelegramHtml(record.title);
  const actionUrl = escapeTelegramHtml(input.applyOrActionUrl ?? record.officialSourceUrl);
  const docUrl = record.documentUrl ? escapeTelegramHtml(record.documentUrl) : null;

  const lines: string[] = [
    `🌀 <b>${org}: ${title}</b> ✔️`,
    '',
  ];
  if (typeof input.totalVacancies === 'number') {
    lines.push(`📌 <b>कुल पद:</b> ${input.totalVacancies}`);
  }
  if (record.applicationDeadline) {
    lines.push(`📅 <b>अंतिम तिथि:</b> ${escapeTelegramHtml(record.applicationDeadline.slice(0, 10))}`);
  }
  if (input.hindiSummary) {
    lines.push(`<i>${escapeTelegramHtml(input.hindiSummary.slice(0, 500))}</i>`);
  }
  lines.push(`🔗 <a href="${actionUrl}">आधिकारिक लिंक देखें</a>${docUrl && docUrl !== actionUrl ? ` | <a href="${docUrl}">PDF</a>` : ''}`);
  lines.push('');
  lines.push(buildExamHashtags(record));
  lines.push(CHANNEL_JOIN_FOOTER_HTML);
  const full = lines.join('\n');
  return full.length <= 1024 ? full : `${full.slice(0, 1023)}…`;
}

/**
 * Album caption for the daily 10-card Mode B student morning news digest.
 */
export function renderMorningDigestCaptionHtml(params: {
  readonly dateStr: string;
  readonly hindiCount: number;
  readonly englishCount: number;
  readonly topics: readonly string[];
}): string {
  const safeTopics = params.topics.slice(0, 6).map(t => `• ${escapeTelegramHtml(t)}`).join('\n');
  const lines = [
    `🗞️ <b>EXAM UPDATE HUB — मॉर्निंग स्टूडेंट न्यूज़ डाइजेस्ट (${escapeTelegramHtml(params.dateStr)})</b>`,
    `📚 <b>${params.hindiCount} हिंदी + ${params.englishCount} English Student Exam Cards</b> (Front, Economy, Sports &amp; Schemes)`,
    '',
    safeTopics,
    '',
    CHANNEL_JOIN_FOOTER_HTML,
  ];
  const full = lines.join('\n');
  return full.length <= 1024 ? full : `${full.slice(0, 1023)}…`;
}
