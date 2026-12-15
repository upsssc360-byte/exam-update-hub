/** Approval service for the default-off reviewer endpoint; no network delivery. */
import type { AtomicDatabase } from '../outbox/create';
import type { ReviewerVerifier } from './reviewer_identity';
import { PUBLIC_DESTINATION, matchesOfficialDomain, hasReviewedSection } from '../telegram/durable_journal';

export type ApprovalResult = {kind:'approved'; reviewId:string} | {kind:'unauthorized' | 'invalid' | 'not_eligible'};

/**
 * The caller must select the production verifier from trusted server configuration,
 * display exactly `reviewedText` to the human, and implement CSRF/origin protection.
 * Never supply a verifier or actor identity from a request. No network send occurs here.
 */
export async function approveReviewedText(input: {
  db: AtomicDatabase; updateId: string; expectedContentHash: string; expectedSourceUrl: string; reviewedText: string; assertion: string;
  verifyReviewer: ReviewerVerifier; now: Date;
}): Promise<ApprovalResult> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.updateId) || !/^[a-f0-9]{64}$/.test(input.expectedContentHash) ||
      typeof input.expectedSourceUrl !== 'string' || input.expectedSourceUrl.length < 1 || input.expectedSourceUrl.length > 2048 ||
      typeof input.reviewedText !== 'string' || !input.reviewedText.trim() || input.reviewedText.length > 4000) return {kind:'invalid'};
  const identity=await input.verifyReviewer(input.assertion,input.now);
  if (!identity || !/^cf-access:[A-Za-z0-9:_-]{1,110}$/.test(identity.actorId)) return {kind:'unauthorized'};
  const {db}=input; const time=input.now.toISOString(); const reviewId=crypto.randomUUID();
  const source=await db.prepare(`SELECT s.official_domain,s.sections_json,s.last_verified_at FROM source_profiles s
    JOIN exam_updates u ON u.source_id=s.id WHERE u.id=? AND s.enabled=1 AND s.verification_status='VERIFIED'
    AND s.official_domain IS NOT NULL AND s.last_verified_at IS NOT NULL`)
    .bind(input.updateId).first<{official_domain:string;sections_json:string;last_verified_at:string}>();
  if(!source || !matchesOfficialDomain(input.expectedSourceUrl,source.official_domain) ||
    !hasReviewedSection(source.sections_json,source.official_domain)) return {kind:'not_eligible'};
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input.reviewedText));
  const textHash=Array.from(new Uint8Array(bytes)).map(n=>n.toString(16).padStart(2,'0')).join('');
  const update=db.prepare(`UPDATE exam_updates SET verification_status='VERIFIED',approved_by=?,approved_at=?,updated_at=?
    WHERE id=? AND content_hash=? AND official_source_url=? AND verification_status='VERIFICATION_PENDING' AND json_array_length(conflict_flags_json)=0
      AND EXISTS(SELECT 1 FROM approvals WHERE resource_type='exam_update' AND resource_id=exam_updates.id AND approval_status='pending')
      AND NOT EXISTS(SELECT 1 FROM publication_reviews WHERE exam_update_id=exam_updates.id AND update_content_hash=exam_updates.content_hash)
      AND EXISTS(SELECT 1 FROM source_profiles s WHERE s.id=exam_updates.source_id AND s.enabled=1
        AND s.verification_status='VERIFIED' AND s.official_domain=? AND s.sections_json=? AND s.last_verified_at=?)`)
    .bind(identity.actorId,time,time,input.updateId,input.expectedContentHash,input.expectedSourceUrl,source.official_domain,source.sections_json,source.last_verified_at);
  const approval=db.prepare(`UPDATE approvals SET approval_status='approved',approved_by=?,reviewed_at=?
    WHERE resource_type='exam_update' AND resource_id=? AND approval_status='pending'
      AND EXISTS(SELECT 1 FROM exam_updates WHERE id=? AND verification_status='VERIFIED' AND approved_by=? AND approved_at=?)`)
    .bind(identity.actorId,time,input.updateId,input.updateId,identity.actorId,time);
  const review=db.prepare(`INSERT INTO publication_reviews
    (id,exam_update_id,update_content_hash,source_url,reviewer_id,reviewed_text,text_sha256,reviewed_at)
    SELECT ?,u.id,u.content_hash,u.official_source_url,?,?,?,? FROM exam_updates u
    WHERE u.id=? AND u.verification_status='VERIFIED' AND u.approved_by=? AND u.approved_at=?
      AND EXISTS(SELECT 1 FROM approvals a WHERE a.resource_type='exam_update' AND a.resource_id=u.id
        AND a.approval_status='approved' AND a.approved_by=? AND a.reviewed_at=?)
      AND NOT EXISTS(SELECT 1 FROM publication_reviews existing WHERE existing.exam_update_id=u.id AND existing.update_content_hash=u.content_hash)
    ON CONFLICT(exam_update_id,update_content_hash) DO NOTHING`)
    .bind(reviewId,identity.actorId,input.reviewedText,textHash,time,input.updateId,identity.actorId,time,identity.actorId,time);
  const intent=db.prepare(`INSERT INTO publication_journal(id,exam_update_id,review_id,destination,state,created_at,updated_at)
    SELECT ?,r.exam_update_id,r.id,?,'pending',?,? FROM publication_reviews r
    WHERE r.id=? AND r.exam_update_id=? AND r.revoked_at IS NULL`)
    .bind(crypto.randomUUID(),PUBLIC_DESTINATION,time,time,reviewId,input.updateId);
  const results=await db.batch([update,approval,review,intent]);
  // The review insert trigger also writes an audit row; changes can be > 1.
  if (results[0].meta.changes < 1 || results[1].meta.changes < 1 || results[2].meta.changes < 1 || results[3].meta.changes < 1) return {kind:'not_eligible'};
  return {kind:'approved',reviewId};
}
