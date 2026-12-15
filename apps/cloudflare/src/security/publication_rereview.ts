/** Fresh signed decisions on identical text, never a new publication intent. */
import type { AtomicDatabase } from '../outbox/create';
import type { ReviewerVerifier } from './reviewer_identity';
import { hasReviewedSection, matchesOfficialDomain } from '../telegram/durable_journal';
type Common={db:AtomicDatabase;publicationId:string;assertion:string;verifyReviewer:ReviewerVerifier;now:Date};
type Result='recorded'|'conflict'|'unauthorized'|'invalid';
const idValid=(s:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(s);
async function actor(input:Common) {const a=await input.verifyReviewer(input.assertion,input.now);return a && /^cf-access:[A-Za-z0-9:_-]{1,110}$/.test(a.actorId)?a.actorId:null;}
export async function rereviewPublication(input:Common & {contentHash:string;textHash:string;sourceUrl:string;reviewedText:string;evidenceRef:string}):Promise<Result> {
 if(!idValid(input.publicationId)||!/^[a-f0-9]{64}$/.test(input.contentHash)||!/^[a-f0-9]{64}$/.test(input.textHash)||
  typeof input.sourceUrl!=='string'||input.sourceUrl.length>2048||typeof input.reviewedText!=='string'||!input.reviewedText.trim()||input.reviewedText.length>4000||
  !/^[A-Za-z0-9._:-]{8,200}$/.test(input.evidenceRef))return 'invalid';
 const who=await actor(input);if(!who)return 'unauthorized';
 const source=await input.db.prepare(`SELECT s.official_domain,s.sections_json,s.last_verified_at FROM publication_journal j
  JOIN exam_updates u ON u.id=j.exam_update_id JOIN source_profiles s ON s.id=u.source_id
  WHERE j.id=? AND j.state='pending' AND s.enabled=1 AND s.verification_status='VERIFIED' AND s.last_verified_at IS NOT NULL`)
  .bind(input.publicationId).first<{official_domain:string;sections_json:string;last_verified_at:string}>();
 if(!source || !matchesOfficialDomain(input.sourceUrl,source.official_domain)||!hasReviewedSection(source.sections_json,source.official_domain))return 'conflict';
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input.reviewedText));
 if(Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,'0')).join('')!==input.textHash)return 'invalid';
 const time=input.now.toISOString(),cutoff=new Date(input.now.getTime()-86400000).toISOString();
 const res=await input.db.prepare(`INSERT INTO publication_rereviews(id,publication_id,review_id,update_content_hash,text_sha256,source_url,reviewer_id,evidence_ref,reviewed_at)
 SELECT ?,j.id,r.id,r.update_content_hash,r.text_sha256,r.source_url,?,?,? FROM publication_journal j
 JOIN publication_reviews r ON r.id=j.review_id JOIN exam_updates u ON u.id=j.exam_update_id JOIN source_profiles s ON s.id=u.source_id
 WHERE j.id=? AND j.state='pending' AND NOT EXISTS(SELECT 1 FROM publication_cancellations c WHERE c.publication_id=j.id)
 AND (r.revoked_at IS NOT NULL OR julianday(r.reviewed_at)<julianday(?))
 AND NOT EXISTS(SELECT 1 FROM publication_rereviews n WHERE n.publication_id=j.id AND julianday(n.reviewed_at)>=julianday(?)
   AND julianday(n.reviewed_at)<=julianday(?) AND NOT EXISTS(SELECT 1 FROM publication_rereview_revocations x WHERE x.rereview_id=n.id))
 AND r.update_content_hash=? AND r.text_sha256=? AND r.source_url=? AND r.reviewed_text=?
 AND u.content_hash=r.update_content_hash AND u.official_source_url=r.source_url AND u.verification_status='VERIFIED' AND json_array_length(u.conflict_flags_json)=0
 AND s.enabled=1 AND s.verification_status='VERIFIED' AND s.official_domain=? AND s.sections_json=? AND s.last_verified_at=?`)
 .bind(crypto.randomUUID(),who,input.evidenceRef,time,input.publicationId,cutoff,cutoff,time,input.contentHash,input.textHash,input.sourceUrl,input.reviewedText,
 source.official_domain,source.sections_json,source.last_verified_at).run();
 return res.meta.changes>0?'recorded':'conflict';
}
export async function revokeRereview(input:Common & {rereviewId:string;reason:string}):Promise<Result> {
 if(!idValid(input.publicationId)||!idValid(input.rereviewId)||!['incorrect_content','source_changed','other_safety_hold'].includes(input.reason))return 'invalid';
 const who=await actor(input);if(!who)return 'unauthorized';
 const res=await input.db.prepare(`INSERT INTO publication_rereview_revocations(rereview_id,actor_id,reason,revoked_at)
 SELECT r.id,?,?,? FROM publication_rereviews r JOIN publication_journal j ON j.id=r.publication_id
 WHERE r.id=? AND j.id=? AND j.state='pending'
 AND NOT EXISTS(SELECT 1 FROM publication_rereview_revocations x WHERE x.rereview_id=r.id) ON CONFLICT DO NOTHING`)
 .bind(who,input.reason,input.now.toISOString(),input.rereviewId,input.publicationId).run();
 return res.meta.changes>0?'recorded':'conflict';
}
