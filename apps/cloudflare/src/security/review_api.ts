/** Same-origin, individually authenticated approval endpoint, off by default. */
import type { AtomicDatabase } from '../outbox/create';
import { createReviewerVerifier, type ReviewerAccessPolicy } from './reviewer_identity';
import { rereviewPublication, revokeRereview } from './publication_rereview';
import { sendReviewedManually } from '../telegram/manual_sender';
import { proposeSuccessor, confirmSuccessor, cancelSuccessor } from '../telegram/successor';
import { proposeResolution, confirmResolution } from '../telegram/resolution';
import { approveReviewedText } from './reviewer_approval';
import { recordObservedMessage, cancelPendingPublication } from '../telegram/reconciliation';

/** F-3 fix: duplicate insert-guard aborts are conflicts (409), not availability
 * failures (503). Only the exact RAISE(ABORT) texts from migrations 0008/0018/0019
 * are mapped; every other storage failure keeps failing closed as 503. */
const INSERT_GUARD_PATTERNS = [
  'publication_journal immutable conflict',
  'publication_reviews immutable conflict',
  'publication_observations immutable conflict',
  'publication_cancellations immutable conflict',
  'publication_resolution_proposals immutable conflict',
  'publication_resolution_confirmations immutable conflict',
  'publication_rereviews immutable conflict',
  'publication_rereview_revocations immutable conflict',
  'publication_successor_proposals immutable conflict',
  'publication_successors immutable conflict',
  'publication_successor_cancellations immutable conflict',
  'deliveries immutable conflict',
  'telegram_delivery_attempts immutable conflict',
  'publication journal insert must start pending',
  'invalid publication transition',
  'UNIQUE constraint failed',
];
function isInsertGuardConflict(err: unknown): boolean {
  const message = err instanceof Error ? err.message
    : String((err as { message?: string } | null)?.message ?? err ?? '');
  return INSERT_GUARD_PATTERNS.some((pattern) => message.includes(pattern));
}

export interface ReviewApiConfig {
  REVIEW_APPROVAL_ENABLED?: string;
  REVIEW_ACCESS_ISSUER?: string;
  REVIEW_ACCESS_AUDIENCE?: string;
  REVIEW_ACCESS_SUBJECTS?: string;
  PUBLICATION_SENDER_ENABLED?: string;
  PUBLICATION_SENDER_DEPLOYMENT_VERIFIED?: string;
  EXAM_HUB_ENV?: string;
  TELEGRAM_EXAM_CHAT_ID?: string;
  TELEGRAM_EXAM_ALERT_BOT_TOKEN?: string;
}
const LIMIT=20_000;
async function readBoundedJson(request:Request):Promise<unknown> {
  if(!request.body) throw new Error('INVALID_BODY');
  const reader=request.body.getReader(); const chunks:Uint8Array[]=[]; let size=0;
  try {
    for(;;){const item=await reader.read();if(item.done)break;size+=item.value.byteLength;
      if(size>LIMIT)throw new Error('BODY_TOO_LARGE');chunks.push(item.value);}
  } catch(error){await reader.cancel().catch(()=>{});throw error;} finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as unknown;
}
/** Caller has already checked the admin bearer token and database binding. */
export async function handleReviewApproval(request:Request,db:AtomicDatabase,config:ReviewApiConfig,updateId:string,now:Date):Promise<Response> {
  if(config.REVIEW_APPROVAL_ENABLED!=='true') return Response.json({error:'REVIEW_NOT_ENABLED'},{status:503});
  const origin=request.headers.get('Origin');
  if(!origin || origin!==new URL(request.url).origin) return Response.json({error:'REVIEW_ORIGIN_REJECTED'},{status:403});
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??'')) return Response.json({error:'INVALID_CONTENT_TYPE'},{status:415});
  const assertion=request.headers.get('cf-access-jwt-assertion')??'';
  if(!assertion || assertion.length>8192) return Response.json({error:'REVIEW_IDENTITY_REQUIRED'},{status:401});
  const policy:ReviewerAccessPolicy={issuer:config.REVIEW_ACCESS_ISSUER??'',audience:config.REVIEW_ACCESS_AUDIENCE??'',
    humanSubjects:(config.REVIEW_ACCESS_SUBJECTS??'').split(',').map(x=>x.trim()).filter(Boolean)};
  let verifyReviewer;try{verifyReviewer=createReviewerVerifier(policy);}catch{return Response.json({error:'REVIEW_ACCESS_NOT_CONFIGURED'},{status:503});}
  let body:unknown;try{body=await readBoundedJson(request);}catch{return Response.json({error:'INVALID_OR_OVERSIZED_BODY'},{status:400});}
  if(!body || typeof body!=='object' || Array.isArray(body))return Response.json({error:'INVALID_BODY'},{status:400});
  const data=body as Record<string,unknown>;
  if(Object.keys(data).sort().join(',')!=='expectedContentHash,expectedSourceUrl,reviewedText' ||
    typeof data.expectedContentHash!=='string' || typeof data.expectedSourceUrl!=='string' || typeof data.reviewedText!=='string')
    return Response.json({error:'INVALID_BODY'},{status:400});
  try {
    const result=await approveReviewedText({db,updateId,expectedContentHash:data.expectedContentHash,expectedSourceUrl:data.expectedSourceUrl,
      reviewedText:data.reviewedText,assertion,verifyReviewer,now});
    if(result.kind==='unauthorized')return Response.json({error:'REVIEW_UNAUTHORIZED'},{status:403});
    if(result.kind==='invalid')return Response.json({error:'INVALID_BODY'},{status:400});
    if(result.kind==='not_eligible')return Response.json({error:'REVIEW_NOT_ELIGIBLE'},{status:409});
    if(result.kind==='approved') return Response.json({ok:true,reviewId:result.reviewId,publication:'pending_not_sent'});
    return Response.json({error:'REVIEW_NOT_ELIGIBLE'},{status:409});
  }catch(err){return isInsertGuardConflict(err)?Response.json({error:'INSERT_GUARD_CONFLICT'},{status:409}):Response.json({error:'REVIEW_STORAGE_FAILED'},{status:503});}
}

/** Records only an individually signed human observation; it never resends or resolves the journal. */
export async function handlePublicationObservation(request:Request,db:AtomicDatabase,config:ReviewApiConfig,publicationId:string,now:Date):Promise<Response> {
  if(config.REVIEW_APPROVAL_ENABLED!=='true') return Response.json({error:'REVIEW_NOT_ENABLED'},{status:503});
  const origin=request.headers.get('Origin');
  if(!origin || origin!==new URL(request.url).origin) return Response.json({error:'REVIEW_ORIGIN_REJECTED'},{status:403});
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??'')) return Response.json({error:'INVALID_CONTENT_TYPE'},{status:415});
  const assertion=request.headers.get('cf-access-jwt-assertion')??'';
  if(!assertion || assertion.length>8192) return Response.json({error:'REVIEW_IDENTITY_REQUIRED'},{status:401});
  const policy:ReviewerAccessPolicy={issuer:config.REVIEW_ACCESS_ISSUER??'',audience:config.REVIEW_ACCESS_AUDIENCE??'',
    humanSubjects:(config.REVIEW_ACCESS_SUBJECTS??'').split(',').map(x=>x.trim()).filter(Boolean)};
  let verifyReviewer;try{verifyReviewer=createReviewerVerifier(policy);}catch{return Response.json({error:'REVIEW_ACCESS_NOT_CONFIGURED'},{status:503});}
  let body:unknown;try{body=await readBoundedJson(request);}catch{return Response.json({error:'INVALID_OR_OVERSIZED_BODY'},{status:400});}
  if(!body || typeof body!=='object' || Array.isArray(body))return Response.json({error:'INVALID_BODY'},{status:400});
  const data=body as Record<string,unknown>;
  if(Object.keys(data).join(',')!=='messageId' || typeof data.messageId!=='number')return Response.json({error:'INVALID_BODY'},{status:400});
  try {
    const result=await recordObservedMessage({db,publicationId,messageId:data.messageId,assertion,verifyReviewer,now});
    if(result==='unauthorized')return Response.json({error:'REVIEW_UNAUTHORIZED'},{status:403});
    if(result==='invalid')return Response.json({error:'INVALID_BODY'},{status:400});
    if(result==='already_recorded_or_not_unknown')return Response.json({error:'OBSERVATION_CONFLICT'},{status:409});
    return Response.json({ok:true,observation:'human_attestation_not_verified',publication:'unknown_not_retried'});
  } catch (err) {return isInsertGuardConflict(err)?Response.json({error:'INSERT_GUARD_CONFLICT'},{status:409}):Response.json({error:'OBSERVATION_STORAGE_FAILED'},{status:503});}
}

/** Irreversible stop of pending only. Cannot cancel a claimed or ambiguous send. */
export async function handlePublicationCancellation(request:Request,db:AtomicDatabase,config:ReviewApiConfig,publicationId:string,now:Date):Promise<Response> {
  if(config.REVIEW_APPROVAL_ENABLED!=='true')return Response.json({error:'REVIEW_NOT_ENABLED'},{status:503});
  const origin=request.headers.get('Origin');
  if(!origin || origin!==new URL(request.url).origin)return Response.json({error:'REVIEW_ORIGIN_REJECTED'},{status:403});
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??''))return Response.json({error:'INVALID_CONTENT_TYPE'},{status:415});
  const assertion=request.headers.get('cf-access-jwt-assertion')??'';
  if(!assertion || assertion.length>8192)return Response.json({error:'REVIEW_IDENTITY_REQUIRED'},{status:401});
  const policy:ReviewerAccessPolicy={issuer:config.REVIEW_ACCESS_ISSUER??'',audience:config.REVIEW_ACCESS_AUDIENCE??'',
    humanSubjects:(config.REVIEW_ACCESS_SUBJECTS??'').split(',').map(x=>x.trim()).filter(Boolean)};
  let verifyReviewer;try{verifyReviewer=createReviewerVerifier(policy);}catch{return Response.json({error:'REVIEW_ACCESS_NOT_CONFIGURED'},{status:503});}
  let body:unknown;try{body=await readBoundedJson(request);}catch{return Response.json({error:'INVALID_OR_OVERSIZED_BODY'},{status:400});}
  if(!body || typeof body!=='object' || Array.isArray(body))return Response.json({error:'INVALID_BODY'},{status:400});
  const data=body as Record<string,unknown>;
  if(Object.keys(data).join(',')!=='reason' || typeof data.reason!=='string')return Response.json({error:'INVALID_BODY'},{status:400});
  try {
    const result=await cancelPendingPublication({db,publicationId,reason:data.reason,assertion,verifyReviewer,now});
    if(result==='unauthorized')return Response.json({error:'REVIEW_UNAUTHORIZED'},{status:403});
    if(result==='invalid')return Response.json({error:'INVALID_BODY'},{status:400});
    if(result==='not_pending_or_already_cancelled')return Response.json({error:'CANCELLATION_CONFLICT'},{status:409});
    return Response.json({ok:true,publication:'cancelled_permanently_no_resend'});
  } catch(err){return isInsertGuardConflict(err)?Response.json({error:'INSERT_GUARD_CONFLICT'},{status:409}):Response.json({error:'CANCELLATION_STORAGE_FAILED'},{status:503});}
}

/** Signed human attestations require a second distinct signer for terminal findings. */
export async function handleResolution(request:Request,db:AtomicDatabase,config:ReviewApiConfig,publicationId:string,mode:'propose'|'confirm',now:Date):Promise<Response> {
  if(config.REVIEW_APPROVAL_ENABLED!=='true')return Response.json({error:'REVIEW_NOT_ENABLED'},{status:503});
  const origin=request.headers.get('Origin');
  if(!origin || origin!==new URL(request.url).origin)return Response.json({error:'REVIEW_ORIGIN_REJECTED'},{status:403});
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??''))return Response.json({error:'INVALID_CONTENT_TYPE'},{status:415});
  const assertion=request.headers.get('cf-access-jwt-assertion')??'';
  if(!assertion || assertion.length>8192)return Response.json({error:'REVIEW_IDENTITY_REQUIRED'},{status:401});
  const policy:ReviewerAccessPolicy={issuer:config.REVIEW_ACCESS_ISSUER??'',audience:config.REVIEW_ACCESS_AUDIENCE??'',
    humanSubjects:(config.REVIEW_ACCESS_SUBJECTS??'').split(',').map(x=>x.trim()).filter(Boolean)};
  let verifyReviewer;try{verifyReviewer=createReviewerVerifier(policy);}catch{return Response.json({error:'REVIEW_ACCESS_NOT_CONFIGURED'},{status:503});}
  let body:unknown;try{body=await readBoundedJson(request);}catch{return Response.json({error:'INVALID_OR_OVERSIZED_BODY'},{status:400});}
  if(!body || typeof body!=='object' || Array.isArray(body))return Response.json({error:'INVALID_BODY'},{status:400});
  const data=body as Record<string,unknown>;const common={db,publicationId,assertion,verifyReviewer,now};
  try {
    let result;
    if(mode==='propose' && Object.keys(data).sort().join(',')==='evidenceRef,finding,messageId,reason' &&
      typeof data.evidenceRef==='string' && typeof data.finding==='string' && typeof data.reason==='string' &&
      (typeof data.messageId==='string' || data.messageId===null)) {
      result=await proposeResolution({...common,evidenceRef:data.evidenceRef,finding:data.finding,reason:data.reason,messageId:data.messageId});
    }else if(mode==='confirm' && Object.keys(data).join(',')==='proposalId' && typeof data.proposalId==='string') {
      result=await confirmResolution({...common,proposalId:data.proposalId});
    }else return Response.json({error:'INVALID_BODY'},{status:400});
    if(result==='unauthorized')return Response.json({error:'REVIEW_UNAUTHORIZED'},{status:403});
    if(result==='invalid')return Response.json({error:'INVALID_BODY'},{status:400});
    if(result==='conflict')return Response.json({error:'RESOLUTION_CONFLICT'},{status:409});
    return Response.json({ok:true,resolution:'human_attestation_not_provider_proof',publication:'unknown_not_retried'});
  }catch(err){return isInsertGuardConflict(err)?Response.json({error:'INSERT_GUARD_CONFLICT'},{status:409}):Response.json({error:'RESOLUTION_STORAGE_FAILED'},{status:503});}
}

/** Explicitly gated public send; no queue, cron or automatic retry. */
export async function handleManualPublicationSend(request:Request,db:AtomicDatabase,config:ReviewApiConfig,publicationId:string,now:Date):Promise<Response> {
  if(config.REVIEW_APPROVAL_ENABLED!=='true' || config.PUBLICATION_SENDER_ENABLED!=='true' ||
    config.PUBLICATION_SENDER_DEPLOYMENT_VERIFIED!=='true' || config.EXAM_HUB_ENV!=='production')
    return Response.json({error:'PUBLICATION_SENDER_NOT_ENABLED'},{status:503});
  const origin=request.headers.get('Origin');
  if(!origin || origin!==new URL(request.url).origin)return Response.json({error:'REVIEW_ORIGIN_REJECTED'},{status:403});
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??''))return Response.json({error:'INVALID_CONTENT_TYPE'},{status:415});
  const assertion=request.headers.get('cf-access-jwt-assertion')??'';
  if(!assertion || assertion.length>8192)return Response.json({error:'REVIEW_IDENTITY_REQUIRED'},{status:401});
  let verifyReviewer;try{verifyReviewer=createReviewerVerifier({issuer:config.REVIEW_ACCESS_ISSUER??'',audience:config.REVIEW_ACCESS_AUDIENCE??'',
    humanSubjects:(config.REVIEW_ACCESS_SUBJECTS??'').split(',').map(x=>x.trim()).filter(Boolean)});}catch{return Response.json({error:'REVIEW_ACCESS_NOT_CONFIGURED'},{status:503});}
  let body:unknown;try{body=await readBoundedJson(request);}catch{return Response.json({error:'INVALID_OR_OVERSIZED_BODY'},{status:400});}
  if(!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).join(',')!=='confirm' ||
    (body as Record<string,unknown>).confirm!=='send_reviewed_text_to_public_channel')return Response.json({error:'EXPLICIT_CONFIRMATION_REQUIRED'},{status:400});
  try {
    const result=await sendReviewedManually({db,publicationId,assertion,verifyReviewer,now,enabled:true,deploymentVerified:true,
      environment:config.EXAM_HUB_ENV??'',destination:config.TELEGRAM_EXAM_CHAT_ID??'',token:config.TELEGRAM_EXAM_ALERT_BOT_TOKEN??''});
    if(result==='unauthorized')return Response.json({error:'REVIEW_UNAUTHORIZED'},{status:403});
    if(result==='invalid')return Response.json({error:'INVALID_PUBLICATION'},{status:400});
    if(result==='not_configured')return Response.json({error:'PUBLICATION_SENDER_NOT_CONFIGURED'},{status:503});
    if(result==='not_claimed')return Response.json({error:'PUBLICATION_NOT_CLAIMED'},{status:409});
    return Response.json({result,retry:'forbidden'},{headers:{'cache-control':'no-store'}});
  }catch(err){return isInsertGuardConflict(err)?Response.json({error:'PUBLICATION_SEND_CONFLICT_CHECK_JOURNAL_DO_NOT_RETRY'},{status:409}):Response.json({error:'PUBLICATION_SEND_FAILED_CHECK_JOURNAL_DO_NOT_RETRY'},{status:503});}
}

/** A fresh exact-text decision or its revocation; no new intent or retry. */
export async function handleRereview(request:Request,db:AtomicDatabase,config:ReviewApiConfig,publicationId:string,mode:'review'|'revoke',now:Date):Promise<Response> {
 if(config.REVIEW_APPROVAL_ENABLED!=='true')return Response.json({error:'REVIEW_NOT_ENABLED'},{status:503});
 const origin=request.headers.get('Origin');if(!origin || origin!==new URL(request.url).origin)return Response.json({error:'REVIEW_ORIGIN_REJECTED'},{status:403});
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??''))return Response.json({error:'INVALID_CONTENT_TYPE'},{status:415});
 const assertion=request.headers.get('cf-access-jwt-assertion')??'';if(!assertion || assertion.length>8192)return Response.json({error:'REVIEW_IDENTITY_REQUIRED'},{status:401});
 let verifyReviewer;try{verifyReviewer=createReviewerVerifier({issuer:config.REVIEW_ACCESS_ISSUER??'',audience:config.REVIEW_ACCESS_AUDIENCE??'',
 humanSubjects:(config.REVIEW_ACCESS_SUBJECTS??'').split(',').map(x=>x.trim()).filter(Boolean)});}catch{return Response.json({error:'REVIEW_ACCESS_NOT_CONFIGURED'},{status:503});}
 let body:unknown;try{body=await readBoundedJson(request);}catch{return Response.json({error:'INVALID_OR_OVERSIZED_BODY'},{status:400});}
 if(!body || typeof body!=='object' || Array.isArray(body))return Response.json({error:'INVALID_BODY'},{status:400});
 const data=body as Record<string,unknown>,common={db,publicationId,assertion,verifyReviewer,now};
 try {let result;
 if(mode==='review' && Object.keys(data).sort().join(',')==='contentHash,evidenceRef,reviewedText,sourceUrl,textHash' &&
   typeof data.contentHash==='string' && typeof data.evidenceRef==='string' && typeof data.reviewedText==='string' &&
   typeof data.sourceUrl==='string' && typeof data.textHash==='string')
   result=await rereviewPublication({...common,contentHash:data.contentHash,evidenceRef:data.evidenceRef,reviewedText:data.reviewedText,sourceUrl:data.sourceUrl,textHash:data.textHash});
 else if(mode==='revoke' && Object.keys(data).sort().join(',')==='reason,rereviewId' && typeof data.reason==='string' && typeof data.rereviewId==='string')
   result=await revokeRereview({...common,reason:data.reason,rereviewId:data.rereviewId});
 else return Response.json({error:'INVALID_BODY'},{status:400});
 if(result==='unauthorized')return Response.json({error:'REVIEW_UNAUTHORIZED'},{status:403});
 if(result==='invalid')return Response.json({error:'INVALID_BODY'},{status:400});
 if(result==='conflict')return Response.json({error:'REREVIEW_CONFLICT'},{status:409});
 return Response.json({ok:true,decision:mode==='review'?'fresh_review_recorded':'review_revoked',publication:'pending_not_sent'});
 }catch(err){return isInsertGuardConflict(err)?Response.json({error:'INSERT_GUARD_CONFLICT'},{status:409}):Response.json({error:'REREVIEW_STORAGE_FAILED'},{status:503});}
}

/** Fresh review plus independent authorization for one cancelled-before-claim successor. */
export async function handleSuccessor(request:Request,db:AtomicDatabase,config:ReviewApiConfig,id:string,mode:'propose'|'confirm'|'cancel',now:Date):Promise<Response> {
 if(config.REVIEW_APPROVAL_ENABLED!=='true')return Response.json({error:'REVIEW_NOT_ENABLED'},{status:503});
 const origin=request.headers.get('Origin');if(!origin||origin!==new URL(request.url).origin)return Response.json({error:'REVIEW_ORIGIN_REJECTED'},{status:403});
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??''))return Response.json({error:'INVALID_CONTENT_TYPE'},{status:415});
 const assertion=request.headers.get('cf-access-jwt-assertion')??'';if(!assertion||assertion.length>8192)return Response.json({error:'REVIEW_IDENTITY_REQUIRED'},{status:401});
 let verifyReviewer;try{verifyReviewer=createReviewerVerifier({issuer:config.REVIEW_ACCESS_ISSUER??'',audience:config.REVIEW_ACCESS_AUDIENCE??'',
 humanSubjects:(config.REVIEW_ACCESS_SUBJECTS??'').split(',').map(x=>x.trim()).filter(Boolean)});}catch{return Response.json({error:'REVIEW_ACCESS_NOT_CONFIGURED'},{status:503});}
 let body:unknown;try{body=await readBoundedJson(request);}catch{return Response.json({error:'INVALID_OR_OVERSIZED_BODY'},{status:400});}
 if(!body||typeof body!=='object'||Array.isArray(body))return Response.json({error:'INVALID_BODY'},{status:400});
 const data=body as Record<string,unknown>,common={db,assertion,verifyReviewer,now};
 try{let result;
 if(mode==='propose'&&Object.keys(data).sort().join(',')==='contentHash,evidenceRef,reviewedText,sourceUrl,textHash' &&
 typeof data.contentHash==='string'&&typeof data.evidenceRef==='string'&&typeof data.reviewedText==='string'&&typeof data.sourceUrl==='string'&&typeof data.textHash==='string')
 result=await proposeSuccessor({...common,parentId:id,contentHash:data.contentHash,evidenceRef:data.evidenceRef,reviewedText:data.reviewedText,sourceUrl:data.sourceUrl,textHash:data.textHash});
 else if(mode==='confirm'&&Object.keys(data).join(',')==='proposalId'&&typeof data.proposalId==='string')result=await confirmSuccessor({...common,parentId:id,proposalId:data.proposalId});
 else if(mode==='cancel'&&Object.keys(data).join(',')==='reason'&&typeof data.reason==='string')result=await cancelSuccessor({...common,successorId:id,reason:data.reason});
 else return Response.json({error:'INVALID_BODY'},{status:400});
 if(result==='unauthorized')return Response.json({error:'REVIEW_UNAUTHORIZED'},{status:403});
 if(result==='invalid')return Response.json({error:'INVALID_BODY'},{status:400});
 if(result==='conflict')return Response.json({error:'SUCCESSOR_NOT_ELIGIBLE_OR_CONFLICT'},{status:409});
 return Response.json({ok:true,result:mode,publication:'no_message_sent'});
 }catch(err){return isInsertGuardConflict(err)?Response.json({error:'INSERT_GUARD_CONFLICT'},{status:409}):Response.json({error:'SUCCESSOR_STORAGE_FAILED'},{status:503});}
}
