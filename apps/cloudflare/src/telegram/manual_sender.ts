/** Default-off manual public sender. No schedule, queue integration, or retry. */
import type { AtomicDatabase } from '../outbox/create';
import type { ReviewerVerifier } from '../security/reviewer_identity';
import { PUBLIC_DESTINATION, deliverReviewedPublication, type DeliveryResult } from './durable_journal';
import { deliverSuccessor } from './successor';
import { createReviewedTextTransport } from './reviewed_text_transport';

export async function sendReviewedManually(input:{db:AtomicDatabase;publicationId:string;assertion:string;verifyReviewer:ReviewerVerifier;now:Date;
  enabled:boolean;deploymentVerified:boolean;environment:string;destination:string;token:string;fetchImpl?:typeof fetch}):
  Promise<DeliveryResult|'not_configured'|'unauthorized'|'invalid'> {
  if(!input.enabled || !input.deploymentVerified || input.environment!=='production' || input.destination!==PUBLIC_DESTINATION)return 'not_configured';
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(input.publicationId))return 'invalid';
  const identity=await input.verifyReviewer(input.assertion,input.now);
  if(!identity || !/^cf-access:[A-Za-z0-9:_-]{1,110}$/.test(identity.actorId))return 'unauthorized';
  let sender;try{sender=createReviewedTextTransport(input.token,input.fetchImpl);}catch{return 'not_configured';}
  // This records a request, not a claim that a message was sent. No token or body is stored.
  await input.db.prepare(`INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
    SELECT ?,'admin',?,'publication_manual_send_requested','publication',id,'success','{}',? FROM publication_journal WHERE id=?`)
    .bind(crypto.randomUUID(),identity.actorId,input.now.toISOString(),input.publicationId).run();
  await input.db.prepare(`INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
    SELECT ?,'admin',?,'publication_manual_send_requested','publication',id,'success','{}',? FROM publication_successors WHERE id=?`)
    .bind(crypto.randomUUID(),identity.actorId,input.now.toISOString(),input.publicationId).run();
  const original=await deliverReviewedPublication(input.db,input.publicationId,sender,input.now);
  if(original!=='not_claimed')return original;
  return deliverSuccessor(input.db,input.publicationId,sender,input.now);
}
