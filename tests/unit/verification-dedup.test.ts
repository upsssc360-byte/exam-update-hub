import { describe, expect, it } from 'vitest';
import {
  buildDeduplicationKey,
  computeContentHash,
  validateExamUpdateRecord,
  type ExamUpdateRecord,
} from '../../apps/cloudflare/src/models/exam_update';
import {
  applyCorrigendumRevision,
  evaluateDeduplication,
  transitionLifecycleState,
} from '../../apps/cloudflare/src/verification/engine';

async function makeRecord(overrides: Partial<ExamUpdateRecord> = {}): Promise<ExamUpdateRecord> {
  const title = overrides.title ?? 'UPSSSC Lekhpal Recruitment 2026';
  const officialSourceUrl = overrides.officialSourceUrl ?? 'https://upsssc.gov.in/AllNotifications.aspx';
  const documentUrl = overrides.documentUrl === undefined ? 'https://upsssc.gov.in/Advt_01_2026.pdf' : overrides.documentUrl;
  const officialPublishedAt = overrides.officialPublishedAt === undefined ? null : overrides.officialPublishedAt;
  const category = overrides.category ?? 'recruitment_announcement';
  const contentHash = overrides.contentHash ?? await computeContentHash({
    sourceId: overrides.sourceId ?? 'upsssc',
    title,
    officialSourceUrl,
    documentUrl,
    officialPublishedAt,
  });

  return validateExamUpdateRecord({
    id: overrides.id ?? 'upd-1',
    sourceId: overrides.sourceId ?? 'upsssc',
    organization: overrides.organization ?? 'UPSSSC',
    examName: overrides.examName ?? 'Lekhpal',
    category,
    title,
    officialSourceUrl,
    officialPublishedAt,
    firstDetectedAt: overrides.firstDetectedAt ?? '2026-12-02T04:00:00.000Z',
    lastCheckedAt: overrides.lastCheckedAt ?? '2026-12-02T04:00:00.000Z',
    lastModifiedAt: overrides.lastModifiedAt ?? null,
    applicationDeadline: overrides.applicationDeadline ?? '2026-12-30T18:29:59.000Z',
    documentUrl,
    verificationStatus: overrides.verificationStatus ?? 'VERIFICATION_PENDING',
    confidence: overrides.confidence ?? { score: 0.9, basis: 'official_html', evidenceNotes: 'Fixture HTML' },
    contentHash,
    deduplicationKey: overrides.deduplicationKey ?? buildDeduplicationKey({
      sourceId: overrides.sourceId ?? 'upsssc',
      category,
      title,
      documentUrl,
      officialPublishedAt,
    }),
    sourceAdapterId: 'upsssc-html',
    auditMetadata: overrides.auditMetadata ?? {
      createdBy: 'system',
      approvedBy: null,
      approvedAt: null,
      conflictFlags: [],
      version: 1,
      supersedesId: null,
      supersededById: null,
    },
  });
}

describe('Phase 2B Exam Update model, deduplication, verification & corrigenda', () => {
  it('keeps officialPublishedAt distinct from firstDetectedAt (null when unknown)', async () => {
    const rec = await makeRecord({ officialPublishedAt: null });
    expect(rec.officialPublishedAt).toBeNull();
    expect(rec.firstDetectedAt).toBe('2026-12-02T04:00:00.000Z');
  });

  it('prevents unverified or unapproved critical updates from jumping to PUBLISHED', async () => {
    const pending = await makeRecord({ verificationStatus: 'VERIFICATION_PENDING' });
    expect(() => transitionLifecycleState(pending, 'PUBLISHED', {
      actorId: 'admin-1', timestamp: '2026-12-02T05:00:00.000Z', humanApproved: true,
    })).toThrow();

    const verifiedWithoutApproval = transitionLifecycleState(pending, 'VERIFIED', {
      actorId: 'verifier', timestamp: '2026-12-02T05:00:00.000Z', humanApproved: false,
    });
    expect(() => transitionLifecycleState(verifiedWithoutApproval, 'PUBLISHED', {
      actorId: 'bot', timestamp: '2026-12-02T05:05:00.000Z', humanApproved: false,
    })).toThrow();

    const published = transitionLifecycleState(verifiedWithoutApproval, 'PUBLISHED', {
      actorId: 'reviewer-1', timestamp: '2026-12-02T05:10:00.000Z', humanApproved: true,
    });
    expect(published.verificationStatus).toBe('PUBLISHED');
    expect(published.auditMetadata.approvedBy).toBe('reviewer-1');
  });

  it('deduplicates identical notices across HTML page and PDF document', async () => {
    const htmlOnly = await makeRecord({ id: 'upd-html', documentUrl: null, officialPublishedAt: '2026-12-01T00:00:00.000Z' });
    const withPdf = await makeRecord({
      id: 'upd-pdf',
      officialSourceUrl: 'https://upsssc.gov.in/NoticeBoard.aspx',
      documentUrl: 'https://upsssc.gov.in/Advt_01_2026.pdf',
      officialPublishedAt: '2026-12-01T00:00:00.000Z',
    });
    const outcome = evaluateDeduplication(withPdf, [htmlOnly]);
    expect(outcome.action).toBe('duplicate_merged');
    expect(outcome.primary.documentUrl).toBe('https://upsssc.gov.in/Advt_01_2026.pdf');
  });

  it('flags conflicting deadlines across pages for manual review', async () => {
    const first = await makeRecord({ id: 'upd-1', applicationDeadline: '2026-12-25T18:29:59.000Z' });
    const conflicting = await makeRecord({
      id: 'upd-2',
      officialSourceUrl: 'https://upsssc.gov.in/LatestNews.aspx',
      applicationDeadline: '2026-12-31T18:29:59.000Z',
    });
    const outcome = evaluateDeduplication(conflicting, [first]);
    expect(outcome.action).toBe('conflict_review');
    expect(outcome.primary.verificationStatus).toBe('VERIFICATION_PENDING');
    expect(outcome.primary.auditMetadata.conflictFlags).toContain('DEADLINE_MISMATCH_DETECTED');
  });

  it('preserves version history on corrigendum without deleting or overwriting earlier document', async () => {
    const original = await makeRecord({ id: 'upd-orig', verificationStatus: 'PUBLISHED' });
    const corrigendum = await makeRecord({
      id: 'upd-corr',
      category: 'corrigendum',
      title: 'Corrigendum: UPSSSC Lekhpal Recruitment 2026',
      documentUrl: 'https://upsssc.gov.in/Corrigendum_01_2026.pdf',
      officialPublishedAt: '2026-12-02T00:00:00.000Z',
    });

    const pair = applyCorrigendumRevision(original, corrigendum, '2026-12-02T06:00:00.000Z');
    expect(pair.supersededPrior.id).toBe('upd-orig');
    expect(pair.supersededPrior.verificationStatus).toBe('SUPERSEDED');
    expect(pair.supersededPrior.auditMetadata.supersededById).toBe('upd-corr');
    expect(pair.newRevision.auditMetadata.version).toBe(2);
    expect(pair.newRevision.auditMetadata.supersedesId).toBe('upd-orig');
    expect(pair.newRevision.verificationStatus).toBe('VERIFICATION_PENDING');
  });
});
