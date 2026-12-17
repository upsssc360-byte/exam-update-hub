/**
 * Text-only delivery journal. The gated manual HTTP route is default-off; no Queue/cron path.
 * Caller must provide separately authenticated, content-specific human reviews.
 * No automatic retry: an ambiguous send needs human reconciliation.
 */
import type { AtomicDatabase } from '../outbox/create';
import { isOfficialDomainUrl } from '../sources/registry';

export const PUBLIC_DESTINATION = '@examupdatehub1';
const DAILY_ATTEMPT_CAP = 20;
const STALE_AFTER_MS = 120_000;
// Conservative local policy; each explicit re-review also expires after 24 hours.
// A runtime caller must supply a trusted server-side clock.
const MAX_REVIEW_AGE_MS = 24 * 60 * 60 * 1000;

interface ReviewCandidate {
  id: string; exam_update_id: string; reviewed_text: string; text_sha256: string;
  source_url: string; official_domain: string; sections_json: string; last_verified_at: string;
}
export interface TextSender {
  /** Caller must validate actual Telegram response and never put a token in errors. */
  sendText(destination: string, text: string): Promise<
    { kind: 'sent'; messageId: number } | { kind: 'rejected'; code: number } | { kind: 'unknown' }
  >;
}
export type DeliveryResult = 'not_claimed' | 'sent' | 'rejected' | 'unknown';

async function hashText(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash)).map(n => n.toString(16).padStart(2,'0')).join('');
}

export function matchesOfficialDomain(rawUrl: string, rawDomain: string): boolean {
  try {
    const url = new URL(rawUrl);
    const domain = rawDomain.toLowerCase().replace(/\.$/, '');
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    return isOfficialDomainUrl(rawUrl, rawDomain) && url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      /^[a-z0-9.-]+$/.test(domain) && domain.includes('.') && (host === domain || host.endsWith('.' + domain));
  } catch { return false; }
}

export function hasReviewedSection(raw: string, domain: string): boolean {
  try {
    const sections: unknown = JSON.parse(raw);
    if (!sections || typeof sections !== 'object' || Array.isArray(sections)) return false;
    return Object.values(sections).some(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
      const section = item as Record<string, unknown>;
      return section.status === 'VERIFIED' && typeof section.url === 'string' &&
        typeof section.evidence === 'string' && section.evidence.trim().length > 0 &&
        matchesOfficialDomain(section.url, domain);
    });
  } catch { return false; }
}

/** Create one intent per update and destination, not one per message hash. */
export async function enqueueReviewedPublication(db: AtomicDatabase, reviewId: string, now: Date): Promise<boolean> {
  const timestamp = now.toISOString();
  const result = await db.prepare(`INSERT INTO publication_journal
    (id,exam_update_id,review_id,destination,state,created_at,updated_at)
    SELECT ?,r.exam_update_id,r.id,?,'pending',?,? FROM publication_reviews r
    JOIN exam_updates u ON u.id=r.exam_update_id
    WHERE r.id=? AND r.revoked_at IS NULL AND u.verification_status='VERIFIED'
      AND u.content_hash=r.update_content_hash AND u.official_source_url=r.source_url AND u.approved_by=r.reviewer_id AND u.approved_at IS NOT NULL
      AND r.reviewed_at>=u.approved_at
      AND NOT EXISTS (SELECT 1 FROM publication_journal existing WHERE existing.exam_update_id=r.exam_update_id AND existing.destination=?)
      AND json_array_length(u.conflict_flags_json)=0
      AND EXISTS (SELECT 1 FROM approvals a WHERE a.resource_type='exam_update' AND a.resource_id=u.id
        AND a.approval_status='approved' AND a.approved_by=r.reviewer_id AND a.reviewed_at=u.approved_at)
    ON CONFLICT(exam_update_id,destination) DO NOTHING`)
    .bind(crypto.randomUUID(),PUBLIC_DESTINATION,timestamp,timestamp,reviewId,PUBLIC_DESTINATION).run();
  return result.meta.changes > 0;
}

/** Claim at most once and conservatively reserve one UTC-day attempt before sending. */
export async function deliverReviewedPublication(db: AtomicDatabase, intentId: string, sender: TextSender, now: Date): Promise<DeliveryResult> {
  const timestamp=now.toISOString();
  const reviewCutoff=new Date(now.getTime()-MAX_REVIEW_AGE_MS).toISOString();
  const candidate = await db.prepare(`SELECT r.id,r.exam_update_id,r.reviewed_text,r.text_sha256,
    u.official_source_url AS source_url,s.official_domain,s.sections_json,s.last_verified_at FROM publication_journal j
    JOIN publication_reviews r ON r.id=j.review_id AND r.exam_update_id=j.exam_update_id
    JOIN exam_updates u ON u.id=j.exam_update_id JOIN source_profiles s ON s.id=u.source_id
    WHERE j.id=? AND j.state='pending' AND j.destination=?
    AND NOT EXISTS(SELECT 1 FROM publication_cancellations c WHERE c.publication_id=j.id)
    AND ((r.revoked_at IS NULL AND julianday(r.reviewed_at)>=julianday(?) AND julianday(r.reviewed_at)<=julianday(?))
      OR EXISTS(SELECT 1 FROM publication_rereviews n WHERE n.publication_id=j.id AND n.review_id=r.id
        AND n.update_content_hash=r.update_content_hash AND n.text_sha256=r.text_sha256 AND n.source_url=r.source_url
        AND julianday(n.reviewed_at)>=julianday(?) AND julianday(n.reviewed_at)<=julianday(?)
        AND NOT EXISTS(SELECT 1 FROM publication_rereview_revocations x WHERE x.rereview_id=n.id)))
    AND u.verification_status='VERIFIED' AND u.content_hash=r.update_content_hash AND u.official_source_url=r.source_url
    AND u.approved_by=r.reviewer_id AND u.approved_at IS NOT NULL AND r.reviewed_at>=u.approved_at AND json_array_length(u.conflict_flags_json)=0
    AND s.enabled=1 AND s.verification_status='VERIFIED' AND s.official_domain IS NOT NULL AND s.last_verified_at IS NOT NULL
    AND EXISTS (SELECT 1 FROM approvals a WHERE a.resource_type='exam_update' AND a.resource_id=u.id
      AND a.approval_status='approved' AND a.approved_by=r.reviewer_id AND a.reviewed_at=u.approved_at)`)
    .bind(intentId,PUBLIC_DESTINATION,reviewCutoff,timestamp,reviewCutoff,timestamp).first<ReviewCandidate>();
  if (!candidate || !matchesOfficialDomain(candidate.source_url,candidate.official_domain) ||
      !hasReviewedSection(candidate.sections_json,candidate.official_domain) ||
      await hashText(candidate.reviewed_text) !== candidate.text_sha256) return 'not_claimed';
  const token=crypto.randomUUID(); const day=timestamp.slice(0,10);
  const claimed = await db.prepare(`UPDATE publication_journal SET state='sending',claim_token=?,claimed_at=?,claim_day=?,updated_at=?
    WHERE id=? AND state='pending' AND destination=?
    AND NOT EXISTS(SELECT 1 FROM publication_cancellations c WHERE c.publication_id=publication_journal.id)
    AND ((SELECT count(*) FROM publication_journal WHERE destination=? AND claim_day=?)+(SELECT count(*) FROM publication_successors WHERE claim_day=?)) < ?
    AND EXISTS (SELECT 1 FROM publication_reviews r JOIN exam_updates u ON u.id=r.exam_update_id
      JOIN source_profiles s ON s.id=u.source_id
      WHERE r.id=publication_journal.review_id AND r.exam_update_id=publication_journal.exam_update_id
      AND ((r.revoked_at IS NULL AND julianday(r.reviewed_at)>=julianday(?) AND julianday(r.reviewed_at)<=julianday(?))
        OR EXISTS(SELECT 1 FROM publication_rereviews n WHERE n.publication_id=publication_journal.id AND n.review_id=r.id
          AND n.update_content_hash=r.update_content_hash AND n.text_sha256=r.text_sha256 AND n.source_url=r.source_url
          AND julianday(n.reviewed_at)>=julianday(?) AND julianday(n.reviewed_at)<=julianday(?)
          AND NOT EXISTS(SELECT 1 FROM publication_rereview_revocations x WHERE x.rereview_id=n.id)))
      AND r.reviewed_text=? AND r.text_sha256=? AND u.official_source_url=?
      AND s.official_domain=? AND s.sections_json=? AND s.last_verified_at=? AND s.enabled=1 AND s.verification_status='VERIFIED'
      AND u.verification_status='VERIFIED' AND u.content_hash=r.update_content_hash AND u.official_source_url=r.source_url
      AND u.approved_by=r.reviewer_id AND u.approved_at IS NOT NULL AND r.reviewed_at>=u.approved_at AND json_array_length(u.conflict_flags_json)=0
      AND EXISTS(SELECT 1 FROM approvals a WHERE a.resource_type='exam_update' AND a.resource_id=u.id
        AND a.approval_status='approved' AND a.approved_by=r.reviewer_id AND a.reviewed_at=u.approved_at))`)
    .bind(token,timestamp,day,timestamp,intentId,PUBLIC_DESTINATION,PUBLIC_DESTINATION,day,day,DAILY_ATTEMPT_CAP,
      reviewCutoff,timestamp,reviewCutoff,timestamp,candidate.reviewed_text,candidate.text_sha256,candidate.source_url,candidate.official_domain,candidate.sections_json,candidate.last_verified_at).run();
  if (claimed.meta.changes < 1) return 'not_claimed';
  let state: 'sent' | 'rejected' | 'unknown' = 'unknown';
  let messageId: string | null = null; let outcomeCode = 'AMBIGUOUS_SEND';
  try {
    const result = await sender.sendText(PUBLIC_DESTINATION,candidate.reviewed_text);
    if (result.kind === 'sent' && Number.isSafeInteger(result.messageId) && result.messageId > 0) {
      state='sent'; messageId=String(result.messageId); outcomeCode='TELEGRAM_CONFIRMED';
    } else if (result.kind === 'rejected' && Number.isInteger(result.code) && result.code >= 400 && result.code < 500 && result.code !== 408) {
      state='rejected'; outcomeCode=`TELEGRAM_${result.code}`;
    }
  } catch { /* A timeout or thrown transport error is ambiguous. Never persist it. */ }
  const saved=await db.prepare(`UPDATE publication_journal SET state=?,external_message_id=?,outcome_code=?,updated_at=?
    WHERE id=? AND state='sending' AND claim_token=?`)
    .bind(state,messageId,outcomeCode,new Date().toISOString(),intentId,token).run();
  return saved.meta.changes > 0 ? state : 'unknown';
}

/** A stale in-flight send is ambiguous, NOT eligible for automatic re-send. */
export async function markOneStalePublicationUnknown(db: AtomicDatabase, now: Date): Promise<boolean> {
  const cutoff=new Date(now.getTime()-STALE_AFTER_MS).toISOString(); const time=now.toISOString();
  const result=await db.prepare(`UPDATE publication_journal SET state='unknown',outcome_code='STALE_IN_FLIGHT',updated_at=?
    WHERE id=(SELECT id FROM publication_journal WHERE state='sending' AND claimed_at<=? ORDER BY claimed_at,id LIMIT 1)
    AND state='sending' AND claimed_at<=?`).bind(time,cutoff,cutoff).run();
  if(result.meta.changes>0)return true;
  const successor=await db.prepare(`UPDATE publication_successors SET state='unknown',outcome_code='STALE_IN_FLIGHT',updated_at=?
    WHERE id=(SELECT id FROM publication_successors WHERE state='sending' AND claimed_at<=? ORDER BY claimed_at,id LIMIT 1)
    AND state='sending' AND claimed_at<=?`).bind(time,cutoff,cutoff).run();
  return successor.meta.changes>0;
}
