/** One-time successor of an immutably cancelled, never-claimed intent. */
import type { AtomicDatabase } from '../outbox/create';
import type { ReviewerVerifier } from '../security/reviewer_identity';
import { PUBLIC_DESTINATION, hasReviewedSection, matchesOfficialDomain, type DeliveryResult, type TextSender } from './durable_journal';
type Common={db:AtomicDatabase;assertion:string;verifyReviewer:ReviewerVerifier;now:Date};
type Result='recorded'|'conflict'|'unauthorized'|'invalid';
const idValid=(s:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(s);
const hashValid=(s:string)=>/^[a-f0-9]{64}$/.test(s);
async function actor(i:Common){const v=await i.verifyReviewer(i.assertion,i.now);return v && /^cf-access:[A-Za-z0-9:_-]{1,110}$/.test(v.actorId)?v.actorId:null;}
async function sha(text:string){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return Array.from(new Uint8Array(b)).map(n=>n.toString(16).padStart(2,'0')).join('');}
interface Source {official_domain:string;sections_json:string;last_verified_at:string}
export async function proposeSuccessor(i:Common & {parentId:string;contentHash:string;textHash:string;sourceUrl:string;reviewedText:string;evidenceRef:string}):Promise<Result>{
 if(!idValid(i.parentId)||!hashValid(i.contentHash)||!hashValid(i.textHash)||typeof i.sourceUrl!=='string'||i.sourceUrl.length>2048||
  typeof i.reviewedText!=='string'||!i.reviewedText.trim()||i.reviewedText.length>4000||!/^[A-Za-z0-9._:-]{8,200}$/.test(i.evidenceRef))return 'invalid';
 const who=await actor(i);if(!who)return 'unauthorized';
 if(await sha(i.reviewedText)!==i.textHash)return 'invalid';
 const source=await i.db.prepare(`SELECT s.official_domain,s.sections_json,s.last_verified_at FROM publication_journal j
 JOIN exam_updates u ON u.id=j.exam_update_id JOIN source_profiles s ON s.id=u.source_id
 WHERE j.id=? AND s.enabled=1 AND s.verification_status='VERIFIED' AND s.last_verified_at IS NOT NULL`).bind(i.parentId).first<Source>();
 if(!source || !matchesOfficialDomain(i.sourceUrl,source.official_domain)||!hasReviewedSection(source.sections_json,source.official_domain))return 'conflict';
 const res=await i.db.prepare(`INSERT INTO publication_successor_proposals(id,parent_id,review_id,content_hash,text_sha256,source_url,destination,reviewer_id,evidence_ref,reason,reviewed_at)
 SELECT ?,j.id,r.id,r.update_content_hash,r.text_sha256,r.source_url,j.destination,?,?,'cancelled_before_claim',? FROM publication_journal j
 JOIN publication_cancellations c ON c.publication_id=j.id JOIN publication_reviews r ON r.id=j.review_id
 JOIN exam_updates u ON u.id=j.exam_update_id JOIN source_profiles s ON s.id=u.source_id
 WHERE j.id=? AND j.state='pending' AND j.claim_token IS NULL AND c.cancelled_at<=? AND j.destination=?
 AND NOT EXISTS(SELECT 1 FROM publication_successors n WHERE n.parent_id=j.id)
 AND r.revoked_at IS NULL AND r.update_content_hash=? AND r.text_sha256=? AND r.source_url=? AND r.reviewed_text=?
 AND u.content_hash=r.update_content_hash AND u.official_source_url=r.source_url AND u.verification_status='VERIFIED' AND json_array_length(u.conflict_flags_json)=0
 AND u.approved_by=r.reviewer_id AND u.approved_at IS NOT NULL AND r.reviewed_at>=u.approved_at
 AND EXISTS(SELECT 1 FROM approvals a WHERE a.resource_type='exam_update' AND a.resource_id=u.id AND a.approval_status='approved' AND a.approved_by=r.reviewer_id AND a.reviewed_at=u.approved_at)
 AND s.enabled=1 AND s.verification_status='VERIFIED' AND s.official_domain=? AND s.sections_json=? AND s.last_verified_at=?`)
 .bind(crypto.randomUUID(),who,i.evidenceRef,i.now.toISOString(),i.parentId,i.now.toISOString(),PUBLIC_DESTINATION,
 i.contentHash,i.textHash,i.sourceUrl,i.reviewedText,source.official_domain,source.sections_json,source.last_verified_at).run();
 return res.meta.changes>0?'recorded':'conflict';
}
export async function confirmSuccessor(i:Common & {parentId:string;proposalId:string}):Promise<Result>{
 if(!idValid(i.parentId)||!idValid(i.proposalId))return 'invalid';const who=await actor(i);if(!who)return 'unauthorized';
 const t=i.now.toISOString(),cutoff=new Date(i.now.getTime()-86400000).toISOString();
 const res=await i.db.prepare(`INSERT INTO publication_successors(id,parent_id,proposal_id,confirmer_id,state,created_at,updated_at)
 SELECT ?,p.parent_id,p.id,?,'pending',?,? FROM publication_successor_proposals p JOIN publication_journal j ON j.id=p.parent_id
 JOIN publication_cancellations c ON c.publication_id=j.id JOIN publication_reviews r ON r.id=p.review_id
 JOIN exam_updates u ON u.id=j.exam_update_id JOIN source_profiles s ON s.id=u.source_id
 WHERE p.id=? AND j.id=? AND j.state='pending' AND j.claim_token IS NULL AND p.reviewer_id<>?
 AND julianday(p.reviewed_at)>=julianday(?) AND julianday(p.reviewed_at)<=julianday(?)
 AND r.revoked_at IS NULL AND u.verification_status='VERIFIED' AND u.content_hash=p.content_hash AND u.official_source_url=p.source_url AND json_array_length(u.conflict_flags_json)=0
 AND u.approved_by=r.reviewer_id AND u.approved_at IS NOT NULL AND r.reviewed_at>=u.approved_at
 AND EXISTS(SELECT 1 FROM approvals a WHERE a.resource_type='exam_update' AND a.resource_id=u.id AND a.approval_status='approved' AND a.approved_by=r.reviewer_id AND a.reviewed_at=u.approved_at)
 AND s.enabled=1 AND s.verification_status='VERIFIED' AND s.last_verified_at IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM publication_successors existing WHERE existing.parent_id=p.parent_id OR existing.proposal_id=p.id) ON CONFLICT DO NOTHING`)
 .bind(crypto.randomUUID(),who,t,t,i.proposalId,i.parentId,who,cutoff,t).run();return res.meta.changes>0?'recorded':'conflict';
}
export async function cancelSuccessor(i:Common & {successorId:string;reason:string}):Promise<Result>{
 if(!idValid(i.successorId)||!['incorrect_content','source_changed','other_safety_hold'].includes(i.reason))return 'invalid';
 const who=await actor(i);if(!who)return 'unauthorized';
 const res=await i.db.prepare(`INSERT INTO publication_successor_cancellations(successor_id,actor_id,reason,cancelled_at)
 SELECT n.id,?,?,? FROM publication_successors n WHERE n.id=? AND n.state='pending'
 AND NOT EXISTS(SELECT 1 FROM publication_successor_cancellations c WHERE c.successor_id=n.id) ON CONFLICT DO NOTHING`)
 .bind(who,i.reason,i.now.toISOString(),i.successorId).run();return res.meta.changes>0?'recorded':'conflict';
}
interface Candidate extends Source {reviewed_text:string;text_sha256:string;source_url:string}
/** Atomic claim and no retry. Called only after the same gated manual sender authentication. */
export async function deliverSuccessor(db:AtomicDatabase,id:string,sender:TextSender,now:Date):Promise<DeliveryResult>{
 const time=now.toISOString(),cutoff=new Date(now.getTime()-86400000).toISOString(),day=time.slice(0,10);
 const candidate=await db.prepare(`SELECT r.reviewed_text,p.text_sha256,p.source_url,s.official_domain,s.sections_json,s.last_verified_at
 FROM publication_successors n JOIN publication_successor_proposals p ON p.id=n.proposal_id
 JOIN publication_journal j ON j.id=n.parent_id JOIN publication_cancellations c ON c.publication_id=j.id
 JOIN publication_reviews r ON r.id=p.review_id JOIN exam_updates u ON u.id=j.exam_update_id JOIN source_profiles s ON s.id=u.source_id
 WHERE n.id=? AND n.state='pending' AND j.state='pending' AND j.claim_token IS NULL AND j.destination=?
 AND NOT EXISTS(SELECT 1 FROM publication_successor_cancellations x WHERE x.successor_id=n.id)
 AND julianday(p.reviewed_at)>=julianday(?) AND julianday(p.reviewed_at)<=julianday(?)
 AND r.revoked_at IS NULL AND u.verification_status='VERIFIED' AND u.content_hash=p.content_hash AND u.official_source_url=p.source_url AND json_array_length(u.conflict_flags_json)=0
 AND u.approved_by=r.reviewer_id AND u.approved_at IS NOT NULL AND r.reviewed_at>=u.approved_at
 AND EXISTS(SELECT 1 FROM approvals a WHERE a.resource_type='exam_update' AND a.resource_id=u.id AND a.approval_status='approved' AND a.approved_by=r.reviewer_id AND a.reviewed_at=u.approved_at)
 AND s.enabled=1 AND s.verification_status='VERIFIED' AND s.last_verified_at IS NOT NULL`)
 .bind(id,PUBLIC_DESTINATION,cutoff,time).first<Candidate>();
 if(!candidate || !matchesOfficialDomain(candidate.source_url,candidate.official_domain)||!hasReviewedSection(candidate.sections_json,candidate.official_domain)||await sha(candidate.reviewed_text)!==candidate.text_sha256)return 'not_claimed';
 const token=crypto.randomUUID();
 const res=await db.prepare(`UPDATE publication_successors SET state='sending',claim_token=?,claimed_at=?,claim_day=?,updated_at=?
 WHERE id=? AND state='pending' AND NOT EXISTS(SELECT 1 FROM publication_successor_cancellations x WHERE x.successor_id=publication_successors.id)
 AND ((SELECT count(*) FROM publication_journal WHERE destination=? AND claim_day=?)+(SELECT count(*) FROM publication_successors WHERE claim_day=?))<20
 AND EXISTS(SELECT 1 FROM publication_successor_proposals p JOIN publication_journal j ON j.id=p.parent_id
 JOIN publication_cancellations c ON c.publication_id=j.id JOIN publication_reviews r ON r.id=p.review_id
 JOIN exam_updates u ON u.id=j.exam_update_id JOIN source_profiles s ON s.id=u.source_id
 WHERE p.id=publication_successors.proposal_id AND j.id=publication_successors.parent_id AND j.state='pending' AND j.claim_token IS NULL AND j.destination=?
 AND julianday(p.reviewed_at)>=julianday(?) AND julianday(p.reviewed_at)<=julianday(?)
 AND r.revoked_at IS NULL AND r.reviewed_text=? AND p.text_sha256=? AND p.source_url=? AND r.revoked_at IS NULL AND u.verification_status='VERIFIED' AND u.content_hash=p.content_hash
 AND u.official_source_url=p.source_url AND json_array_length(u.conflict_flags_json)=0
 AND u.approved_by=r.reviewer_id AND u.approved_at IS NOT NULL AND r.reviewed_at>=u.approved_at
 AND EXISTS(SELECT 1 FROM approvals a WHERE a.resource_type='exam_update' AND a.resource_id=u.id AND a.approval_status='approved' AND a.approved_by=r.reviewer_id AND a.reviewed_at=u.approved_at)
 AND s.enabled=1 AND s.verification_status='VERIFIED'
 AND s.official_domain=? AND s.sections_json=? AND s.last_verified_at=?)`)
 .bind(token,time,day,time,id,PUBLIC_DESTINATION,day,day,PUBLIC_DESTINATION,cutoff,time,candidate.reviewed_text,candidate.text_sha256,
 candidate.source_url,candidate.official_domain,candidate.sections_json,candidate.last_verified_at).run();
 if(res.meta.changes<1)return 'not_claimed';
 let state:'sent'|'rejected'|'unknown'='unknown',messageId:string|null=null,code='AMBIGUOUS_SEND';
 try{const out=await sender.sendText(PUBLIC_DESTINATION,candidate.reviewed_text);
  if(out.kind==='sent'&&Number.isSafeInteger(out.messageId)&&out.messageId>0){state='sent';messageId=String(out.messageId);code='TELEGRAM_CONFIRMED';}
  else if(out.kind==='rejected'&&Number.isInteger(out.code)&&out.code>=400&&out.code<500&&out.code!==408){state='rejected';code=`TELEGRAM_${out.code}`;}
 }catch{/* never retry an ambiguous send */}
 const saved=await db.prepare(`UPDATE publication_successors SET state=?,external_message_id=?,outcome_code=?,updated_at=? WHERE id=? AND state='sending' AND claim_token=?`)
 .bind(state,messageId,code,new Date().toISOString(),id,token).run();return saved.meta.changes>0?state:'unknown';
}
