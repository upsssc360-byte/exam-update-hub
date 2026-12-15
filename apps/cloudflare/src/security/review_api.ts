/** Same-origin, individually authenticated approval endpoint, off by default. */
import type { AtomicDatabase } from '../outbox/create';
import { createReviewerVerifier, type ReviewerAccessPolicy } from './reviewer_identity';
import { approveReviewedText } from './reviewer_approval';
import { recordObservedMessage, cancelPendingPublication } from '../telegram/reconciliation';

export interface ReviewApiConfig {
  REVIEW_APPROVAL_ENABLED?: string;
  REVIEW_ACCESS_ISSUER?: string;
  REVIEW_ACCESS_AUDIENCE?: string;
  REVIEW_ACCESS_SUBJECTS?: string;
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
  }catch{return Response.json({error:'REVIEW_STORAGE_FAILED'},{status:503});}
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
  } catch {return Response.json({error:'OBSERVATION_STORAGE_FAILED'},{status:503});}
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
  } catch{return Response.json({error:'CANCELLATION_STORAGE_FAILED'},{status:503});}
}
