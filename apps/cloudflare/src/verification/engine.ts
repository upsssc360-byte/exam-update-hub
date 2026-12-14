/**
 * Verification, cross-page/HTML+PDF deduplication, and corrigendum version-history engine.
 * Never silently replaces earlier official notices; flags conflicts for manual review.
 */

import {
  CRITICAL_UPDATE_CATEGORIES,
  type ExamUpdateLifecycleState,
  type ExamUpdateRecord,
  normalizeTextForKey,
} from '../models/exam_update';

const ALLOWED_TRANSITIONS: Readonly<Record<ExamUpdateLifecycleState, readonly ExamUpdateLifecycleState[]>> = {
  DISCOVERED: ['FETCHED', 'REJECTED', 'DEGRADED'],
  FETCHED: ['PARSED', 'REJECTED', 'DEGRADED'],
  PARSED: ['VERIFICATION_PENDING', 'REJECTED', 'DEGRADED'],
  VERIFICATION_PENDING: ['VERIFIED', 'REJECTED', 'DEGRADED'],
  VERIFIED: ['PUBLISHED', 'SUPERSEDED', 'REJECTED'],
  PUBLISHED: ['SUPERSEDED'],
  SUPERSEDED: [],
  REJECTED: [],
  DEGRADED: ['VERIFICATION_PENDING', 'REJECTED'],
};

export class VerificationPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VerificationPolicyError';
  }
}

export function transitionLifecycleState(
  record: ExamUpdateRecord,
  nextState: ExamUpdateLifecycleState,
  options: { actorId: string; timestamp: string; humanApproved?: boolean; conflictReason?: string }
): ExamUpdateRecord {
  const allowed = ALLOWED_TRANSITIONS[record.verificationStatus];
  if (!allowed.includes(nextState)) {
    throw new VerificationPolicyError(`Illegal lifecycle transition: ${record.verificationStatus} -> ${nextState}`);
  }
  if (nextState === 'PUBLISHED') {
    if (record.verificationStatus !== 'VERIFIED') {
      throw new VerificationPolicyError('Cannot publish an unverified exam update');
    }
    if (CRITICAL_UPDATE_CATEGORIES.has(record.category) && !record.auditMetadata.approvedBy && !options.humanApproved) {
      throw new VerificationPolicyError(`Critical category ${record.category} requires human approval before publishing`);
    }
    if (record.auditMetadata.conflictFlags.length > 0) {
      throw new VerificationPolicyError('Conflicting notice cannot be published without conflict resolution');
    }
  }
  const approvedBy = (nextState === 'VERIFIED' || nextState === 'PUBLISHED') && options.humanApproved
    ? options.actorId : record.auditMetadata.approvedBy;
  const approvedAt = (nextState === 'VERIFIED' || nextState === 'PUBLISHED') && options.humanApproved
    ? options.timestamp : record.auditMetadata.approvedAt;
  const conflictFlags = options.conflictReason
    ? [...record.auditMetadata.conflictFlags, options.conflictReason]
    : record.auditMetadata.conflictFlags;

  return {
    ...record,
    verificationStatus: nextState,
    lastCheckedAt: options.timestamp,
    auditMetadata: {
      ...record.auditMetadata,
      approvedBy,
      approvedAt,
      conflictFlags,
    },
  };
}

export interface DeduplicationOutcome {
  readonly action: 'new' | 'duplicate_merged' | 'conflict_review';
  readonly primary: ExamUpdateRecord;
  readonly matchedExistingId: string | null;
  readonly reason: string;
}

function sameDocumentTarget(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    return ua.hostname.toLowerCase() === ub.hostname.toLowerCase() && ua.pathname === ub.pathname;
  } catch {
    return a === b;
  }
}

/**
 * Deduplicates notices across multiple pages and HTML+PDF representations.
 * If the same notice appears with conflicting deadlines/dates, marks for manual review.
 */
export function evaluateDeduplication(
  incoming: ExamUpdateRecord,
  existing: readonly ExamUpdateRecord[]
): DeduplicationOutcome {
  const byHash = existing.find(e => e.contentHash === incoming.contentHash);
  if (byHash) {
    return { action: 'duplicate_merged', primary: byHash, matchedExistingId: byHash.id, reason: 'EXACT_CONTENT_HASH_MATCH' };
  }

  const byKeyOrDoc = existing.find(e =>
    e.sourceId === incoming.sourceId &&
    (e.deduplicationKey === incoming.deduplicationKey ||
      sameDocumentTarget(e.documentUrl, incoming.documentUrl) ||
      (normalizeTextForKey(e.title) === normalizeTextForKey(incoming.title) &&
       e.officialPublishedAt === incoming.officialPublishedAt))
  );

  if (!byKeyOrDoc) {
    return { action: 'new', primary: incoming, matchedExistingId: null, reason: 'NO_PRIOR_MATCH' };
  }

  // Detect conflicting critical fields across HTML/PDF or multiple pages
  if (
    byKeyOrDoc.applicationDeadline &&
    incoming.applicationDeadline &&
    byKeyOrDoc.applicationDeadline !== incoming.applicationDeadline
  ) {
    const flagged: ExamUpdateRecord = {
      ...byKeyOrDoc,
      verificationStatus: 'VERIFICATION_PENDING',
      lastCheckedAt: incoming.lastCheckedAt,
      auditMetadata: {
        ...byKeyOrDoc.auditMetadata,
        approvedBy: null,
        approvedAt: null,
        conflictFlags: [...byKeyOrDoc.auditMetadata.conflictFlags, 'DEADLINE_MISMATCH_DETECTED'],
      },
    };
    return { action: 'conflict_review', primary: flagged, matchedExistingId: byKeyOrDoc.id, reason: 'CONFLICTING_DEADLINE' };
  }

  // Merge PDF documentUrl if existing HTML notice lacked the official PDF link
  const merged: ExamUpdateRecord = {
    ...byKeyOrDoc,
    documentUrl: byKeyOrDoc.documentUrl ?? incoming.documentUrl,
    lastCheckedAt: incoming.lastCheckedAt,
    confidence: incoming.documentUrl && !byKeyOrDoc.documentUrl && incoming.confidence.score > byKeyOrDoc.confidence.score
      ? incoming.confidence : byKeyOrDoc.confidence,
  };
  return { action: 'duplicate_merged', primary: merged, matchedExistingId: byKeyOrDoc.id, reason: 'CROSS_FORMAT_OR_PAGE_DEDUP' };
}

export interface RevisionPair {
  readonly supersededPrior: ExamUpdateRecord;
  readonly newRevision: ExamUpdateRecord;
}

/**
 * Records a corrigendum or official revision without mutating or deleting history.
 * Marks the earlier notice SUPERSEDED and links both directions.
 */
export function applyCorrigendumRevision(
  prior: ExamUpdateRecord,
  corrigendum: ExamUpdateRecord,
  timestamp: string
): RevisionPair {
  if (prior.sourceId !== corrigendum.sourceId) {
    throw new VerificationPolicyError('Corrigendum must belong to the same official sourceId');
  }
  const supersededPrior: ExamUpdateRecord = {
    ...prior,
    verificationStatus: 'SUPERSEDED',
    lastCheckedAt: timestamp,
    lastModifiedAt: timestamp,
    auditMetadata: {
      ...prior.auditMetadata,
      supersededById: corrigendum.id,
    },
  };
  const newRevision: ExamUpdateRecord = {
    ...corrigendum,
    verificationStatus: 'VERIFICATION_PENDING',
    auditMetadata: {
      ...corrigendum.auditMetadata,
      version: prior.auditMetadata.version + 1,
      supersedesId: prior.id,
      approvedBy: null,
      approvedAt: null,
    },
  };
  return { supersededPrior, newRevision };
}
