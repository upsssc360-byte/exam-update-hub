/**
 * Common normalized Exam Update Data Model for EXAM UPDATE HUB.
 * Covers all 24 government-exam notification categories, priority levels,
 * court/legal update distinctions (pending case vs court order), and strict
 * separation between official publication date, detection date, and last modified date.
 */

export type ExamUpdateCategory =
  | 'recruitment_announcement'
  | 'new_recruitment'
  | 'advertisement'
  | 'new_vacancy'
  | 'application_opening'
  | 'application_started'
  | 'application_deadline'
  | 'deadline_extended'
  | 'application_correction_window'
  | 'correction_window'
  | 'eligibility_change'
  | 'syllabus_change'
  | 'corrigendum'
  | 'exam_date'
  | 'exam_schedule'
  | 'exam_postponement'
  | 'exam_cancellation'
  | 'exam_city_slip'
  | 'admit_card'
  | 'answer_key'
  | 'objection_window'
  | 'result'
  | 'cut_off'
  | 'merit_list'
  | 'document_verification'
  | 'interview'
  | 'selection_list'
  | 'final_selection'
  | 'court_case'
  | 'court_order'
  | 'official_clarification'
  | 'other_important_update';

export type UpdatePriority = 'critical' | 'high' | 'normal' | 'informational';

export type CourtCaseStage = 'pending_case' | 'court_order' | 'judgment';

export interface CourtLegalUpdateMetadata {
  readonly courtName: string;
  readonly caseNumber: string | null;
  readonly caseStage: CourtCaseStage;
  readonly orderDate: string | null;
  readonly relevantExam: string;
  readonly officialSourceUrl: string;
  readonly documentUrl: string | null;
  readonly factualSummary: string;
  readonly verificationStatus: ExamUpdateLifecycleState;
}

export type ExamUpdateLifecycleState =
  | 'DISCOVERED'
  | 'FETCHED'
  | 'PARSED'
  | 'VERIFICATION_PENDING'
  | 'VERIFIED'
  | 'PUBLISHED'
  | 'SUPERSEDED'
  | 'REJECTED'
  | 'DEGRADED';

export interface ConfidenceEvidence {
  readonly score: number; // 0.0 - 1.0
  readonly basis: 'official_html' | 'official_pdf' | 'official_rss' | 'official_api' | 'x_confirmed_by_site';
  readonly evidenceNotes: string;
}

export interface AuditMetadata {
  readonly createdBy: string;
  readonly approvedBy: string | null;
  readonly approvedAt: string | null;
  readonly conflictFlags: readonly string[];
  readonly version: number;
  readonly supersedesId: string | null;
  readonly supersededById: string | null;
}

export interface ExamUpdateRecord {
  readonly id: string;
  readonly sourceId: string;
  readonly organization: string;
  readonly examName: string;
  readonly category: ExamUpdateCategory;
  readonly title: string;
  readonly officialSourceUrl: string;
  readonly officialPublishedAt: string | null;
  readonly firstDetectedAt: string;
  readonly lastCheckedAt: string;
  readonly lastModifiedAt: string | null;
  readonly applicationDeadline: string | null;
  readonly documentUrl: string | null;
  readonly verificationStatus: ExamUpdateLifecycleState;
  readonly confidence: ConfidenceEvidence;
  readonly contentHash: string;
  readonly deduplicationKey: string;
  readonly sourceAdapterId: string;
  readonly auditMetadata: AuditMetadata;
}

export const CRITICAL_UPDATE_CATEGORIES: ReadonlySet<ExamUpdateCategory> = new Set([
  'recruitment_announcement',
  'new_recruitment',
  'advertisement',
  'new_vacancy',
  'application_started',
  'application_deadline',
  'deadline_extended',
  'eligibility_change',
  'syllabus_change',
  'corrigendum',
  'exam_date',
  'exam_schedule',
  'exam_postponement',
  'exam_cancellation',
  'admit_card',
  'answer_key',
  'result',
  'merit_list',
  'document_verification',
  'interview',
  'selection_list',
  'final_selection',
  'court_order',
]);

export function classifyUpdatePriority(category: ExamUpdateCategory): UpdatePriority {
  switch (category) {
    case 'exam_postponement':
    case 'exam_cancellation':
    case 'court_order':
    case 'admit_card':
    case 'result':
    case 'application_deadline':
      return 'critical';
    case 'new_vacancy':
    case 'new_recruitment':
    case 'recruitment_announcement':
    case 'advertisement':
    case 'exam_date':
    case 'exam_schedule':
    case 'answer_key':
    case 'objection_window':
    case 'corrigendum':
    case 'eligibility_change':
    case 'syllabus_change':
    case 'merit_list':
    case 'selection_list':
    case 'final_selection':
    case 'document_verification':
    case 'interview':
      return 'high';
    case 'application_opening':
    case 'application_started':
    case 'deadline_extended':
    case 'application_correction_window':
    case 'correction_window':
    case 'exam_city_slip':
    case 'cut_off':
    case 'court_case':
      return 'normal';
    default:
      return 'informational';
  }
}

export function validateCourtLegalUpdate(meta: CourtLegalUpdateMetadata): CourtLegalUpdateMetadata {
  if (!meta.courtName.trim() || !meta.relevantExam.trim() || !meta.factualSummary.trim()) {
    throw new ExamUpdateModelError('Court update requires courtName, relevantExam, and factualSummary');
  }
  if (!meta.officialSourceUrl.startsWith('https://')) {
    throw new ExamUpdateModelError('Court update requires an official https:// source URL');
  }
  if (meta.caseStage !== 'pending_case' && meta.orderDate !== null && !/^\d{4}-\d{2}-\d{2}/.test(meta.orderDate)) {
    throw new ExamUpdateModelError('Court orderDate must be YYYY-MM-DD or null when unavailable');
  }
  return meta;
}

const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

export class ExamUpdateModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExamUpdateModelError';
  }
}

export function normalizeTextForKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

/** Deterministic SHA-256 hex digest using Web Crypto API (Workers + Node 22 compatible). */
export async function computeContentHash(parts: {
  sourceId: string;
  title: string;
  officialSourceUrl: string;
  documentUrl: string | null;
  officialPublishedAt: string | null;
  rawBody?: string;
}): Promise<string> {
  const canonical = JSON.stringify([
    parts.sourceId.trim().toLowerCase(),
    parts.title.trim().replace(/\s+/g, ' '),
    parts.officialSourceUrl.trim(),
    parts.documentUrl?.trim() ?? null,
    parts.officialPublishedAt ?? null,
    parts.rawBody?.trim().replace(/\s+/g, ' ') ?? '',
  ]);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function buildDeduplicationKey(params: {
  sourceId: string;
  category: ExamUpdateCategory;
  title: string;
  documentUrl: string | null;
  officialPublishedAt: string | null;
}): string {
  const docPart = params.documentUrl
    ? normalizeTextForKey(new URL(params.documentUrl).pathname)
    : normalizeTextForKey(params.title);
  const datePart = params.officialPublishedAt ? params.officialPublishedAt.slice(0, 10) : 'undated';
  return `${params.sourceId}:${params.category}:${datePart}:${docPart}`;
}

export function validateExamUpdateRecord(record: ExamUpdateRecord): ExamUpdateRecord {
  if (!record.id.trim() || !record.sourceId.trim() || !record.organization.trim() || !record.title.trim()) {
    throw new ExamUpdateModelError('Required identity/title fields must be non-empty');
  }
  if (!ISO_UTC_RE.test(record.firstDetectedAt) || !ISO_UTC_RE.test(record.lastCheckedAt)) {
    throw new ExamUpdateModelError('Detection and check timestamps must be UTC ISO-8601');
  }
  if (record.officialPublishedAt !== null && !ISO_UTC_RE.test(record.officialPublishedAt)) {
    throw new ExamUpdateModelError('officialPublishedAt must be null or UTC ISO-8601');
  }
  if (record.lastModifiedAt !== null && !ISO_UTC_RE.test(record.lastModifiedAt)) {
    throw new ExamUpdateModelError('lastModifiedAt must be null or UTC ISO-8601');
  }
  if (record.confidence.score < 0 || record.confidence.score > 1) {
    throw new ExamUpdateModelError('Confidence score must be between 0 and 1');
  }
  if (!/^[a-f0-9]{64}$/.test(record.contentHash)) {
    throw new ExamUpdateModelError('contentHash must be a 64-char SHA-256 hex digest');
  }
  return record;
}
