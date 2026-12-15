/**
 * Bounded source polling: a single pre-reviewed static HTML section per job.
 * This module never downloads attachments, calls AI, approves, or sends messages.
 */
import { requireSourceCollectionReady } from './source_hold';
import type { AtomicDatabase } from '../outbox/create';
import { PermanentJobError, type ProcessingLease } from '../queue/consumer';
import { fetchSourcePage, type Fetcher } from './source_http';
import { isOfficialDomainUrl } from '../sources/registry';
export type { Fetcher } from './source_http';

const MAX_ITEMS = 20;
const KEYWORD = /exam|recruit|advertis|vacanc|admit|answer|result|notice|notification|schedule|calendar|परीक्षा|भर्ती|परिणाम|सूचना|प्रवेश/i;
interface ProfileRow { id:string; organization:string; official_domain:string; sections_json:string; last_verified_at:string }
interface ApprovedSection { url:string; expectedMarker:string }

function trustedUrl(value:string, domain:string):boolean {
  try {
    const url=new URL(value);const host=url.hostname.toLowerCase().replace(/\.$/,'');
    const base=domain.toLowerCase().replace(/\.$/,'');
    return isOfficialDomainUrl(value,domain) && url.protocol==='https:' && !url.username && !url.password && !url.port && !url.search && !url.hash &&
      /^[a-z0-9.-]+$/.test(base) && base.includes('.') && (host===base || host.endsWith('.'+base));
  } catch { return false; }
}
export function sectionFor(raw:string,key:string,domain:string):ApprovedSection|null {
  try {
    const sections=JSON.parse(raw) as Record<string,unknown>;
    if (!sections || typeof sections!=='object' || Array.isArray(sections)) return null;
    const value=sections[key];if (!value || typeof value!=='object' || Array.isArray(value)) return null;
    const v=value as Record<string,unknown>;
    if (v.status!=='VERIFIED' || v.extractionMethod!=='html' || v.crawlAllowed!==true ||
      typeof v.evidence!=='string' || !v.evidence.trim() || typeof v.expectedMarker!=='string' ||
      v.expectedMarker.length<3 || v.expectedMarker.length>160 || typeof v.url!=='string' || !trustedUrl(v.url,domain)) return null;
    return {url:v.url,expectedMarker:v.expectedMarker};
  } catch { return null; }
}
function categoryFor(title:string):string {
  const value=title.toLowerCase();
  if (/result|परिणाम/.test(value)) return 'result';
  if (/admit|hall ticket|प्रवेश पत्र/.test(value)) return 'admit_card';
  if (/answer key|उत्तर कुंजी/.test(value)) return 'answer_key';
  if (/corrigend|amendment|संशोधन/.test(value)) return 'corrigendum';
  if (/schedule|calendar|परीक्षा तिथि/.test(value)) return 'exam_schedule';
  if (/recruit|advertis|vacanc|भर्ती|विज्ञापन/.test(value)) return 'recruitment_announcement';
  return 'official_clarification';
}
async function sha256(value:string):Promise<string> {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash)).map(n=>n.toString(16).padStart(2,'0')).join('');
}
function extract(html:string,base:string,domain:string):{items:{title:string;url:string}[];truncated:boolean} {
  // Intentionally conservative: only plain-text anchor bodies; no selectors or regex from the source.
  const pattern=/<a\b[^>]{0,1000}\bhref\s*=\s*["']([^"']{1,2048})["'][^>]{0,1000}>\s*([^<]{22,250})\s*<\/a\s*>/gi;
  const items:{title:string;url:string}[]=[];const seen=new Set<string>();let match:RegExpExecArray|null;
  while((match=pattern.exec(html))!==null) {
    const title=match[2].replace(/\s+/g,' ').trim();
    if (!KEYWORD.test(title) || title.length<22 || /[\u0000-\u001f]/.test(title)) continue;
    let url:string;try {url=new URL(match[1],base).toString();}catch{continue;}
    if(!trustedUrl(url,domain) || seen.has(url+'|'+title)) continue;
    if(items.length>=MAX_ITEMS)return {items,truncated:true};
    seen.add(url+'|'+title);items.push({title,url});
  }
  return {items,truncated:false};
}
// Every source mutation must test the job's current token inside the same D1
// statement/transaction as the mutation, not with a preceding check alone.
const OWNED = `EXISTS(SELECT 1 FROM job_processing_leases l JOIN jobs j ON j.id=l.job_id
  WHERE l.job_id=? AND l.lease_token=? AND j.status='processing' AND j.job_type='source.poll')`;
class LostSourceLease extends Error {}
async function assertOwned(db:AtomicDatabase,lease:ProcessingLease):Promise<void> {
  const row=await db.prepare(`SELECT ${OWNED} AS owned`).bind(lease.jobId,lease.token).first<{owned:number}>();
  if(row?.owned!==1)throw new LostSourceLease();
}
async function snapshot(db:AtomicDatabase,lease:ProcessingLease,profile:ProfileRow,section:string,now:string,status:'ok'|'degraded'|'failed',reason:string|null,count:number,http:number|null) {
  const result=await db.prepare(`INSERT INTO source_snapshots(id,source_id,section_key,checked_at,http_status,extraction_status,degraded_reason,snapshot_hash,items_discovered)
    SELECT ?,?,?,?,?,?,?,NULL,? WHERE ${OWNED}`).bind(crypto.randomUUID(),profile.id,section,now,http,status,reason,count,lease.jobId,lease.token).run();
  if(result.meta.changes===0)throw new LostSourceLease();
}

/** Disable only the unchanged reviewed configuration; do not undo a concurrent re-review. */
async function degrade(db:AtomicDatabase,lease:ProcessingLease,profile:ProfileRow,section:string,now:string,reason:string,http:number|null,count=0):Promise<void> {
  const record=db.prepare(`INSERT INTO source_snapshots(id,source_id,section_key,checked_at,http_status,extraction_status,degraded_reason,snapshot_hash,items_discovered)
    SELECT ?,?,?,?,?,'degraded',?,NULL,? WHERE ${OWNED}`).bind(crypto.randomUUID(),profile.id,section,now,http,reason,count,lease.jobId,lease.token);
  const disable=db.prepare(`UPDATE source_profiles SET enabled=0,verification_status='DEGRADED',degraded_reason=?,updated_at=?
    WHERE id=? AND enabled=1 AND verification_status='VERIFIED' AND official_domain=? AND sections_json=? AND last_verified_at=? AND ${OWNED}`)
    .bind(reason,now,profile.id,profile.official_domain,profile.sections_json,profile.last_verified_at,lease.jobId,lease.token);
  const result=await db.batch([record,disable]);
  if(result[0].meta.changes===0)throw new LostSourceLease();
}

/** At-least-once safe data ingest: stable content hash and atomic notice+pending approval. */
export async function pollReviewedSource(db:AtomicDatabase,payloadJson:string,now:Date,lease:ProcessingLease,fetcher:Fetcher):Promise<void> {
  requireSourceCollectionReady(); // before DB, parsing, or any caller-supplied fetcher
  await assertOwned(db,lease);
  let payload:unknown;try{payload=JSON.parse(payloadJson);}catch{throw new PermanentJobError();}
  if (!payload || typeof payload!=='object' || Array.isArray(payload)) throw new PermanentJobError();
  const p=payload as Record<string,unknown>;
  if(Object.keys(p).some(k=>!['sourceId','targetId','dryRun'].includes(k)) ||
    typeof p.sourceId!=='string' || !/^[a-z][a-z0-9_]{1,63}$/.test(p.sourceId) ||
    typeof p.targetId!=='string' || !/^[a-z_]{2,64}$/.test(p.targetId) || p.dryRun!==true) throw new PermanentJobError();
  const sourceId=p.sourceId,sectionKey=p.targetId,time=now.toISOString();
  const profile=await db.prepare(`SELECT id,organization,official_domain,sections_json,last_verified_at FROM source_profiles
    WHERE id=? AND enabled=1 AND verification_status='VERIFIED' AND official_domain IS NOT NULL AND last_verified_at IS NOT NULL`)
    .bind(sourceId).first<ProfileRow>();
  if(!profile) throw new PermanentJobError();
  const section=sectionFor(profile.sections_json,sectionKey,profile.official_domain);
  if(!section){await snapshot(db,lease,profile,sectionKey,time,'failed','SECTION_NOT_REVIEWED',0,null);throw new PermanentJobError();}
  const fetched=await fetchSourcePage(section.url,fetcher);
  if(fetched.kind==='network_failure') { await snapshot(db,lease,profile,sectionKey,time,'failed','NETWORK_ERROR',0,null);throw new Error('SOURCE_NETWORK_ERROR'); }
  if(fetched.kind==='body_failure') { await snapshot(db,lease,profile,sectionKey,time,'failed','BODY_READ_FAILED',0,200);throw new Error('BODY_READ_FAILED'); }
  const {response,html}=fetched;
  if(response.status!==200) {
    const status=response.status;
    if(response.body) void response.body.cancel().catch(()=>{});
    if(status>=300&&status<500&&status!==408) {
      // Rate limiting and access/redirect changes require manual re-review; do
      // not ignore Retry-After by automatically probing on the next schedule.
      await degrade(db,lease,profile,sectionKey,time,status>=300&&status<400?'REDIRECT_BLOCKED':`HTTP_${status}`,status);
      throw new PermanentJobError();
    }
    await snapshot(db,lease,profile,sectionKey,time,'failed',`HTTP_${status}`,0,status);
    throw new Error('SOURCE_HTTP_FAILURE');
  }
  if(html===null) {
    if(response.body) void response.body.cancel().catch(()=>{});
    await degrade(db,lease,profile,sectionKey,time,'NON_HTML_RESPONSE',200);throw new PermanentJobError();
  }
  if(!html.includes(section.expectedMarker)) {
    await degrade(db,lease,profile,sectionKey,time,'STRUCTURE_MARKER_MISSING',200);throw new PermanentJobError();
  }
  const parsed=extract(html,section.url,profile.official_domain);
  for(const candidate of parsed.items) {
    const hash=await sha256(`${sourceId}\n${candidate.title}\n${candidate.url}`);
    const id=crypto.randomUUID(),approvalId=crypto.randomUUID();
    const write=db.prepare(`INSERT INTO exam_updates
      (id,source_id,organization,exam_name,category,title,official_source_url,document_url,first_detected_at,last_checked_at,
       verification_status,confidence_score,content_hash,deduplication_key,source_adapter_id,created_at,updated_at)
      SELECT ?,s.id,s.organization,?,?,?,?,?, ?,?,'VERIFICATION_PENDING',0,?,?,?, ?,?
      FROM source_profiles s WHERE s.id=? AND s.enabled=1 AND s.verification_status='VERIFIED'
        AND s.official_domain=? AND s.sections_json=? AND s.last_verified_at=? AND ${OWNED}
      ON CONFLICT(content_hash) DO NOTHING`)
      .bind(id,candidate.title.slice(0,200),categoryFor(candidate.title),candidate.title,candidate.url,candidate.url.toLowerCase().endsWith('.pdf') ? candidate.url : null,time,time,hash,
        `${sourceId}:${hash}`,`${sourceId}:html`,time,time,sourceId,profile.official_domain,profile.sections_json,profile.last_verified_at,lease.jobId,lease.token);
    const approval=db.prepare(`INSERT INTO approvals(id,resource_type,resource_id,approval_status,created_at)
      SELECT ?,'exam_update',id,'pending',? FROM exam_updates WHERE id=? AND ${OWNED}`).bind(approvalId,time,id,lease.jobId,lease.token);
    await db.batch([write,approval]);
  }
  const stillCurrent=await db.prepare(`SELECT id FROM source_profiles WHERE id=? AND enabled=1 AND verification_status='VERIFIED'
    AND official_domain=? AND sections_json=? AND last_verified_at=?`).bind(sourceId,profile.official_domain,profile.sections_json,profile.last_verified_at).first<{id:string}>();
  if (!stillCurrent) {await snapshot(db,lease,profile,sectionKey,time,'degraded','SOURCE_CHANGED_DURING_FETCH',parsed.items.length,200);throw new PermanentJobError();}
  if (parsed.truncated) {
    // Paging is not implemented. Re-polling the same first 20 can silently miss
    // all later entries; preserve the first batch but pause for human re-review.
    await degrade(db,lease,profile,sectionKey,time,'ITEM_LIMIT_REACHED',200,parsed.items.length);
    throw new PermanentJobError();
  }
  await snapshot(db,lease,profile,sectionKey,time,'ok',null,parsed.items.length,200);
  // Snapshot counts discovered items, not only new inserts; duplicates are expected.
}
