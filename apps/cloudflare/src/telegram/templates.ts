/**
 * Agent 8 — Telegram Content Designer & Templates for EXAM UPDATE HUB (@examupdatehub1).
 * Brand: EXAM UPDATE HUB. Primarily Hindi with English institution & exam names retained.
 * Never invents vacancies, fees, or publication dates.
 */

import type { ExamUpdateCategory, ExamUpdateRecord } from '../models/exam_update';

export type TelegramTemplateKind =
  | 'new_recruitment'
  | 'admit_card'
  | 'result'
  | 'exam_schedule'
  | 'important_corrigendum'
  | 'exam_calendar';

export interface TemplateRenderInput {
  readonly record: ExamUpdateRecord;
  readonly hindiSummary?: string | null;
  readonly postName?: string | null;
  readonly totalVacancies?: number | null;
  readonly qualification?: string | null;
  readonly applicationStartDate?: string | null;
  readonly applicationFee?: string | null;
  readonly examDateOrShift?: string | null;
  readonly nextStageInfo?: string | null;
  readonly whatChanged?: string | null;
  readonly priorNoticeRef?: string | null;
  readonly applyOrActionUrl?: string | null;
}

export function escapeTelegramHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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
    case 'corrigendum':
    case 'deadline_extended':
    case 'eligibility_change':
    case 'official_clarification':
      return 'important_corrigendum';
    case 'exam_schedule':
    case 'exam_date':
    case 'exam_postponement':
      return 'exam_schedule';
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
  const org = escapeTelegramHtml(record.organization);
  const exam = escapeTelegramHtml(record.examName);
  const title = escapeTelegramHtml(record.title);
  const pubDate = escapeTelegramHtml(formatDateLabel(record.officialPublishedAt));
  const sourceUrl = escapeTelegramHtml(record.officialSourceUrl);
  const docUrl = record.documentUrl ? escapeTelegramHtml(record.documentUrl) : null;
  const actionUrl = input.applyOrActionUrl ? escapeTelegramHtml(input.applyOrActionUrl) : sourceUrl;

  const lines: string[] = [];

  if (kind === 'new_recruitment') {
    lines.push(`<b>EXAM UPDATE HUB | नई भर्ती सूचना</b>`);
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
    lines.push(`<b>EXAM UPDATE HUB | एडमिट कार्ड अपडेट</b>`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>सूचना:</b> ${title}`);
    if (input.examDateOrShift) lines.push(`<b>परीक्षा तिथि:</b> ${escapeTelegramHtml(input.examDateOrShift)}`);
    lines.push(`<b>एडमिट कार्ड स्थिति:</b> आधिकारिक पोर्टल पर उपलब्ध / जारी`);
  } else if (kind === 'result') {
    lines.push(`<b>EXAM UPDATE HUB | परीक्षा परिणाम अपडेट</b>`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>परिणाम सूचना:</b> ${title}`);
    if (input.nextStageInfo) lines.push(`<b>अगला चरण:</b> ${escapeTelegramHtml(input.nextStageInfo)}`);
  } else if (kind === 'exam_schedule') {
    lines.push(`<b>EXAM UPDATE HUB | परीक्षा कार्यक्रम</b>`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>कार्यक्रम विवरण:</b> ${title}`);
    if (input.examDateOrShift) lines.push(`<b>तिथि एवं पाली:</b> ${escapeTelegramHtml(input.examDateOrShift)}`);
  } else if (kind === 'important_corrigendum') {
    lines.push(`<b>EXAM UPDATE HUB | महत्वपूर्ण शुद्धिपत्र (Corrigendum)</b>`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>संशोधन सूचना:</b> ${title}`);
    if (input.priorNoticeRef) lines.push(`<b>मूल सूचना संदर्भ:</b> ${escapeTelegramHtml(input.priorNoticeRef)}`);
    if (input.whatChanged) lines.push(`<b>क्या बदलाव हुआ:</b> ${escapeTelegramHtml(input.whatChanged)}`);
  } else {
    lines.push(`<b>EXAM UPDATE HUB | परीक्षा कैलेंडर</b>`);
    lines.push(`<b>${org} — ${exam}</b>`);
    lines.push('');
    lines.push(`<b>कैलेंडर विवरण:</b> ${title}`);
    if (input.examDateOrShift) lines.push(`<b>मुख्य तिथियाँ:</b> ${escapeTelegramHtml(input.examDateOrShift)}`);
  }

  const suffixLines: string[] = [
    '',
    `<b>प्रकाशन तिथि:</b> ${pubDate}`,
    `<b>आधिकारिक स्रोत:</b> ${org}`,
    `<b>आधिकारिक लिंक:</b> <a href="${actionUrl}">यहाँ देखें</a>`,
  ];
  if (docUrl && docUrl !== actionUrl) {
    suffixLines.push(`<b>आधिकारिक PDF/नोटिस:</b> <a href="${docUrl}">दस्तावेज़ खोलें</a>`);
  }
  suffixLines.push('');
  suffixLines.push(`<i>नोट: किसी भी निर्णय से पहले आधिकारिक वेबसाइट पर विवरण अवश्य सत्यापित करें।</i>`);
  suffixLines.push(`@examupdatehub1`);

  const suffix = suffixLines.join('\n');
  const maxSummaryBudget = Math.max(120, 4096 - lines.join('\n').length - suffix.length - 30);

  if (input.hindiSummary) {
    const escapedSummary = escapeTelegramHtml(input.hindiSummary);
    const boundedSummary = escapedSummary.length > maxSummaryBudget
      ? `${escapedSummary.slice(0, maxSummaryBudget - 1)}…`
      : escapedSummary;
    lines.push('');
    lines.push(`<b>सारांश:</b> ${boundedSummary}`);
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
    lines.push(escapeTelegramHtml(input.hindiSummary.slice(0, 500)));
  }
  lines.push(`🔗 <a href="${actionUrl}">आधिकारिक लिंक देखें</a>${docUrl && docUrl !== actionUrl ? ` | <a href="${docUrl}">PDF</a>` : ''}`);
  lines.push('');
  lines.push('📢 <b>Join:</b> https://t.me/examupdatehub1 | @examupdatehub1');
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
    '📢 <b>Join Channel:</b> https://t.me/examupdatehub1 | @examupdatehub1',
  ];
  const full = lines.join('\n');
  return full.length <= 1024 ? full : `${full.slice(0, 1023)}…`;
}
