import { describe, expect, it } from 'vitest';
import {
  classifyUpdatePriority,
  validateCourtLegalUpdate,
  type ExamUpdateCategory,
  type ExamUpdateRecord,
} from '../../apps/cloudflare/src/models/exam_update';
import {
  mapCategoryToTemplateKind,
  renderTelegramPostHtml,
} from '../../apps/cloudflare/src/telegram/templates';

function makeRecord(category: ExamUpdateCategory): ExamUpdateRecord {
  return {
    id: `upd-${category}`,
    sourceId: 'uppsc',
    organization: 'Uttar Pradesh Public Service Commission',
    examName: 'UPPSC PCS 2026',
    category,
    title: `Synthetic Official Notice for ${category}`,
    officialSourceUrl: 'https://uppsc.up.nic.in/',
    officialPublishedAt: '2026-12-17T06:00:00Z',
    firstDetectedAt: '2026-12-17T06:05:00Z',
    lastCheckedAt: '2026-12-17T06:05:00Z',
    lastModifiedAt: null,
    applicationDeadline: '2026-12-31T18:00:00Z',
    documentUrl: 'https://uppsc.up.nic.in/Open_PDF_DB.aspx',
    verificationStatus: 'VERIFIED',
    confidence: { score: 0.98, basis: 'official_pdf', evidenceNotes: 'Synthetic unit test' },
    contentHash: 'a'.repeat(64),
    deduplicationKey: `uppsc:${category}:2026-12-17:test`,
    sourceAdapterId: 'html-adapter',
    auditMetadata: {
      createdBy: 'test',
      approvedBy: 'reviewer',
      approvedAt: '2026-12-17T06:10:00Z',
      conflictFlags: [],
      version: 1,
      supersedesId: null,
      supersededById: null,
    },
  };
}

describe('Telegram templates v2, 24+ categories, priorities, and court stage distinction', () => {
  it('maps new categories to dedicated templates and priorities', () => {
    expect(mapCategoryToTemplateKind('exam_postponement')).toBe('exam_postponed');
    expect(mapCategoryToTemplateKind('exam_cancellation')).toBe('exam_postponed');
    expect(mapCategoryToTemplateKind('answer_key')).toBe('answer_key');
    expect(mapCategoryToTemplateKind('application_deadline')).toBe('last_date_reminder');
    expect(mapCategoryToTemplateKind('court_case')).toBe('court_order_update');
    expect(mapCategoryToTemplateKind('court_order')).toBe('court_order_update');
    expect(mapCategoryToTemplateKind('other_important_update')).toBe('urgent_official_update');

    expect(classifyUpdatePriority('exam_cancellation')).toBe('critical');
    expect(classifyUpdatePriority('court_order')).toBe('critical');
    expect(classifyUpdatePriority('answer_key')).toBe('high');
    expect(classifyUpdatePriority('court_case')).toBe('normal');
    expect(classifyUpdatePriority('other_important_update')).toBe('informational');
  });

  it('clearly distinguishes pending court cases from signed court orders in Telegram output', () => {
    const pendingHtml = renderTelegramPostHtml({
      record: makeRecord('court_case'),
      courtName: 'Allahabad High Court',
      caseNumber: 'WRIT-A No. 1234/2026',
      courtStage: 'pending_case',
      hindiSummary: 'यह मामला अभी न्यायालय में विचाराधीन है।',
      englishSummary: 'This matter is currently pending before the High Court.',
    });
    expect(pendingHtml).toContain('Pending Case');
    expect(pendingHtml).toContain('Allahabad High Court');
    expect(pendingHtml).toContain('WRIT-A No. 1234/2026');
    expect(pendingHtml.length).toBeLessThanOrEqual(4096);

    const orderHtml = renderTelegramPostHtml({
      record: makeRecord('court_order'),
      courtName: 'Supreme Court of India',
      caseNumber: 'SLP(C) No. 999/2026',
      courtStage: 'court_order',
    });
    expect(orderHtml).toContain('Court Order');
    expect(orderHtml).toContain('🔴 CRITICAL');
  });

  it('validates CourtLegalUpdateMetadata strictly', () => {
    expect(() =>
      validateCourtLegalUpdate({
        courtName: 'Supreme Court of India',
        caseNumber: 'SLP 1/2026',
        caseStage: 'court_order',
        orderDate: '2026-12-17',
        relevantExam: 'UPSC CSE',
        officialSourceUrl: 'https://www.sci.gov.in/',
        documentUrl: null,
        factualSummary: 'Order uploaded on official portal.',
        verificationStatus: 'VERIFIED',
      })
    ).not.toThrow();

    expect(() =>
      validateCourtLegalUpdate({
        courtName: 'Supreme Court of India',
        caseNumber: null,
        caseStage: 'pending_case',
        orderDate: null,
        relevantExam: 'UPSC CSE',
        officialSourceUrl: 'http://unofficial.example.com',
        documentUrl: null,
        factualSummary: 'Invalid non-https url',
        verificationStatus: 'VERIFIED',
      })
    ).toThrow();
  });
});
