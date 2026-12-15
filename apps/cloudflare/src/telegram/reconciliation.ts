/**
 * Append a human's positive observation of a Telegram message for an unknown
 * journal entry. This is an attestation, not independent provider verification.
 * Exposed only behind the default-off signed admin route; never schedules a resend.
 */
import type { AtomicDatabase } from '../outbox/create';
import type { ReviewerVerifier } from '../security/reviewer_identity';
import { markOneStalePublicationUnknown } from './durable_journal';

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
    AND NOT EXISTS (SELECT 1 FROM publication_observations WHERE external_message_id=?)
    ON CONFLICT DO NOTHING`)
    .bind(crypto.randomUUID(),String(input.messageId),identity.actorId,input.now.toISOString(),input.publicationId,String(input.messageId)).run();
  // The audit trigger adds a row, so changes can exceed one.
  return result.meta.changes > 0 ? 'recorded' : 'already_recorded_or_not_unknown';
}

/** Read-only existence indicators. An aged pending intent indicates a backlog,
 * not proof of message loss; unknown/rejected require operator investigation. */
export interface PublicationHealth {
  agedPending: boolean; staleSending: boolean; unknown: boolean; rejected: boolean;
}
export async function inspectPublicationHealth(db:AtomicDatabase,now:Date):Promise<PublicationHealth> {
  const pendingCutoff=new Date(now.getTime()-300_000).toISOString();
  const sendingCutoff=new Date(now.getTime()-120_000).toISOString();
  const row=await db.prepare(`SELECT
    (EXISTS(SELECT 1 FROM publication_journal WHERE state='pending' AND created_at<=? AND NOT EXISTS(SELECT 1 FROM publication_cancellations c WHERE c.publication_id=publication_journal.id) LIMIT 1)
      OR EXISTS(SELECT 1 FROM publication_successors WHERE state='pending' AND created_at<=? AND NOT EXISTS(SELECT 1 FROM publication_successor_cancellations c WHERE c.successor_id=publication_successors.id))) AS aged_pending,
    (EXISTS(SELECT 1 FROM publication_journal WHERE state='sending' AND claimed_at<=? LIMIT 1) OR EXISTS(SELECT 1 FROM publication_successors WHERE state='sending' AND claimed_at<=?)) AS stale_sending,
    (EXISTS(SELECT 1 FROM publication_journal WHERE state='unknown' LIMIT 1) OR EXISTS(SELECT 1 FROM publication_successors WHERE state='unknown')) AS unknown,
    (EXISTS(SELECT 1 FROM publication_journal WHERE state='rejected' LIMIT 1) OR EXISTS(SELECT 1 FROM publication_successors WHERE state='rejected')) AS rejected`)
    .bind(pendingCutoff,pendingCutoff,sendingCutoff,sendingCutoff).first<{aged_pending:number;stale_sending:number;unknown:number;rejected:number}>();
  if(!row)throw new Error('PUBLICATION_HEALTH_QUERY_FAILED');
  return {agedPending:row.aged_pending===1,staleSending:row.stale_sending===1,unknown:row.unknown===1,rejected:row.rejected===1};
}

/** Bounded, opt-in local reconciliation. It never sends or retries any message. */
export async function reconcilePublications(input:{db?:AtomicDatabase;now:Date;enabled:boolean;deploymentVerified:boolean}):
  Promise<{executed:boolean;markedUnknown:number;health:PublicationHealth|null}> {
  if(!input.enabled)return {executed:false,markedUnknown:0,health:null};
  if(!input.db || !input.deploymentVerified)throw new Error('PUBLICATION_RECONCILIATION_NOT_READY');
  let markedUnknown=0;
  for(let n=0;n<10;n++) {
    if(!await markOneStalePublicationUnknown(input.db,input.now))break;
    markedUnknown++;
  }
  return {executed:true,markedUnknown,health:await inspectPublicationHealth(input.db,input.now)};
}

/** Irreversibly stop a pending intent. Never reopens an update or resolves a send. */
export async function cancelPendingPublication(input:{db:AtomicDatabase;publicationId:string;reason:string;assertion:string;verifyReviewer:ReviewerVerifier;now:Date}):
  Promise<'cancelled'|'not_pending_or_already_cancelled'|'unauthorized'|'invalid'> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.publicationId) ||
      !['expired_review','incorrect_content','source_changed','other_safety_hold'].includes(input.reason)) return 'invalid';
  const identity=await input.verifyReviewer(input.assertion,input.now);
  if(!identity || !/^cf-access:[A-Za-z0-9:_-]{1,110}$/.test(identity.actorId))return 'unauthorized';
  const result=await input.db.prepare(`INSERT INTO publication_cancellations(publication_id,actor_id,reason,cancelled_at)
    SELECT j.id,?,?,? FROM publication_journal j WHERE j.id=? AND j.state='pending'
    AND NOT EXISTS(SELECT 1 FROM publication_cancellations c WHERE c.publication_id=j.id) ON CONFLICT DO NOTHING`)
    .bind(identity.actorId,input.reason,input.now.toISOString(),input.publicationId).run();
  return result.meta.changes>0?'cancelled':'not_pending_or_already_cancelled';
}
