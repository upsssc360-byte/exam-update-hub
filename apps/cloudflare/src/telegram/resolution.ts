/** Two-person human attestations for unknown sends, never a retry authorization. */
import type { AtomicDatabase } from '../outbox/create';
import type { ReviewerVerifier } from '../security/reviewer_identity';

type Auth = {db:AtomicDatabase;publicationId:string;assertion:string;verifyReviewer:ReviewerVerifier;now:Date};
type Result = 'recorded'|'conflict'|'unauthorized'|'invalid';
const idValid=(id:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(id);
async function actor(input:Auth):Promise<string|null> {
  const identity=await input.verifyReviewer(input.assertion,input.now);
  return identity && /^cf-access:[A-Za-z0-9:_-]{1,110}$/.test(identity.actorId)?identity.actorId:null;
}
export async function proposeResolution(input:Auth & {finding:string;reason:string;evidenceRef:string;messageId:string|null}):Promise<Result> {
  if(!idValid(input.publicationId) || !['delivered','not_delivered','uncertain'].includes(input.finding) ||
    !['provider_evidence','operator_investigation','insufficient_evidence'].includes(input.reason) ||
    !/^[A-Za-z0-9._:-]{8,200}$/.test(input.evidenceRef) ||
    (input.finding==='delivered' ? typeof input.messageId!=='string' || !/^[1-9][0-9]{0,15}$/.test(input.messageId) : input.messageId!==null))return 'invalid';
  const who=await actor(input);if(!who)return 'unauthorized';
  const result=await input.db.prepare(`INSERT INTO publication_resolution_proposals(id,publication_id,finding,reason,evidence_ref,external_message_id,proposer_id,proposed_at)
    SELECT ?,j.id,?,?,?,?,?,? FROM publication_journal j WHERE j.id=? AND j.state='unknown'
    AND NOT EXISTS(SELECT 1 FROM publication_resolution_confirmations c WHERE c.publication_id=j.id)`)
    .bind(crypto.randomUUID(),input.finding,input.reason,input.evidenceRef,input.messageId,who,input.now.toISOString(),input.publicationId).run();
  return result.meta.changes>0?'recorded':'conflict';
}
export async function confirmResolution(input:Auth & {proposalId:string}):Promise<Result> {
  if(!idValid(input.publicationId)||!idValid(input.proposalId))return 'invalid';
  const who=await actor(input);if(!who)return 'unauthorized';
  const result=await input.db.prepare(`INSERT INTO publication_resolution_confirmations(publication_id,proposal_id,confirmer_id,confirmed_at)
    SELECT p.publication_id,p.id,?,? FROM publication_resolution_proposals p JOIN publication_journal j ON j.id=p.publication_id
    WHERE p.id=? AND p.publication_id=? AND j.state='unknown' AND p.finding IN ('delivered','not_delivered')
    AND p.proposer_id<>? AND p.proposed_at<=?
    AND NOT EXISTS(SELECT 1 FROM publication_resolution_confirmations c WHERE c.publication_id=p.publication_id OR c.proposal_id=p.id) ON CONFLICT DO NOTHING`)
    .bind(who,input.now.toISOString(),input.proposalId,input.publicationId,who,input.now.toISOString()).run();
  return result.meta.changes>0?'recorded':'conflict';
}
