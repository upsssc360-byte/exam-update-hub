/**
 * Append a human's positive observation of a Telegram message for an unknown
 * journal entry. This is an attestation, not independent provider verification.
 * Local foundation only: not exposed as a route and never schedules a resend.
 */
import type { AtomicDatabase } from '../outbox/create';
import type { ReviewerVerifier } from '../security/reviewer_identity';

export type ObservationResult = 'recorded' | 'already_recorded_or_not_unknown' | 'unauthorized' | 'invalid';
export async function recordObservedMessage(input: {
  db: AtomicDatabase; publicationId: string; messageId: number; assertion: string;
  verifyReviewer: ReviewerVerifier; now: Date;
}): Promise<ObservationResult> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.publicationId) || !Number.isSafeInteger(input.messageId) || input.messageId <= 0 ||
      String(input.messageId).length > 16) return 'invalid';
  const identity = await input.verifyReviewer(input.assertion, input.now);
  if (!identity || !/^cf-access:[A-Za-z0-9:_-]{1,110}$/.test(identity.actorId)) return 'unauthorized';
  const result = await input.db.prepare(`INSERT INTO publication_observations
    (id,publication_id,external_message_id,observer_id,observed_at)
    SELECT ?,id,?,?,? FROM publication_journal WHERE id=? AND state='unknown'
    ON CONFLICT DO NOTHING`)
    .bind(crypto.randomUUID(),String(input.messageId),identity.actorId,input.now.toISOString(),input.publicationId).run();
  // The audit trigger adds a row, so changes can exceed one.
  return result.meta.changes > 0 ? 'recorded' : 'already_recorded_or_not_unknown';
}
