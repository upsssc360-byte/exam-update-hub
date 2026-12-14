/**
 * Atomic quota reservation foundation, not a license check or permission to send.
 * Publisher documents and verifier identity need independent confirmation; there
 * is no Worker endpoint or publisher integration. Reservations never auto-expire
 * or refund, including on failures, so unknown sends cannot bypass daily limits.
 */
import type { AtomicDatabase } from '../outbox/create';
import type { ReviewerVerifier } from '../security/reviewer_identity';
import { NEWSPAPER_DAILY_TARGETS, type NewspaperId } from './rights_gate';

type ReservationResult = {kind:'reserved';requestId:string;usageDay:string} | {kind:'invalid'|'unauthorized'|'blocked'};
function validDate(value:string):boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value;
}
function indiaDay(now:Date):string {
  const pieces=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const get=(type:string)=>pieces.find(p=>p.type===type)?.value??'';
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export async function reserveNewspaperPages(input:{
  db:AtomicDatabase; newspaperId:NewspaperId; editionDate:string; pages:readonly number[]; rightsId:string;
  assertion:string; verifyReviewer:ReviewerVerifier; now:Date;
}):Promise<ReservationResult> {
  if (!Object.hasOwn(NEWSPAPER_DAILY_TARGETS,input.newspaperId) || !validDate(input.editionDate) ||
      !Number.isFinite(input.now.getTime()) || !/^[A-Za-z0-9_-]{1,128}$/.test(input.rightsId) || !Array.isArray(input.pages)) return {kind:'invalid'};
  const cap=NEWSPAPER_DAILY_TARGETS[input.newspaperId].maxSelectedPages;
  if(input.pages.length<1 || input.pages.length>cap || new Set(input.pages).size!==input.pages.length ||
     input.pages.some(p=>!Number.isSafeInteger(p)||p<1||p>10000)) return {kind:'invalid'};
  const day=indiaDay(input.now);
  if(input.editionDate>day) return {kind:'invalid'};
  const identity=await input.verifyReviewer(input.assertion,input.now);
  if(!identity || !/^cf-access:[A-Za-z0-9:_-]{1,110}$/.test(identity.actorId)) return {kind:'unauthorized'};
  const pages=JSON.stringify(input.pages), requestId=crypto.randomUUID(), time=input.now.toISOString();
  // MATERIALIZED evaluates the all-or-nothing eligibility once for this statement.
  // SQLite/D1 serializes write statements; no network call occurs inside it.
  const result=await input.db.prepare(`WITH permitted AS MATERIALIZED (
    SELECT e.id FROM newspaper_rights_evidence e
    WHERE e.id=? AND e.newspaper_id=? AND e.explicit_redistribution_granted=1 AND e.personal_subscription_only=0
      AND e.territory='IN' AND e.intended_audience='@examupdatehub1' AND length(trim(e.publisher_entity))>0
      AND length(trim(e.evidence_document_ref))>0 AND e.verified_by GLOB 'cf-access:*' AND length(e.verified_by)>10
      AND julianday(e.verified_at)<=julianday(?) AND julianday(e.expires_at)>julianday(?)
      AND NOT EXISTS(SELECT 1 FROM json_each(?) p WHERE NOT EXISTS
        (SELECT 1 FROM json_each(e.allowed_pages_json) a WHERE a.type='integer' AND a.value=p.value))
      AND NOT EXISTS(SELECT 1 FROM newspaper_page_reservations r JOIN json_each(?) p ON r.page_number=p.value
        WHERE r.newspaper_id=? AND r.edition_date=?)
      AND (SELECT count(*) FROM newspaper_page_reservations r WHERE r.newspaper_id=? AND r.usage_day=?) + json_array_length(?) <= ?
    )
    INSERT INTO newspaper_page_reservations(id,request_id,newspaper_id,edition_date,usage_day,page_number,rights_id,actor_id,reserved_at)
    SELECT lower(hex(randomblob(16))),?,?,?,?,p.value,?,?,? FROM json_each(?) p CROSS JOIN permitted`)
    .bind(input.rightsId,input.newspaperId,time,time,pages,pages,input.newspaperId,input.editionDate,
      input.newspaperId,day,pages,cap,requestId,input.newspaperId,input.editionDate,day,input.rightsId,identity.actorId,time,pages).run();
  // An audit row is written per page, so changes may be greater than page count.
  return result.meta.changes>0 ? {kind:'reserved',requestId,usageDay:day} : {kind:'blocked'};
}
