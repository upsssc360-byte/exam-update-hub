import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { makeReviewerVerifier } from '../../apps/cloudflare/src/security/reviewer_identity';
import { handleAdminRequest, resetAdminRateLimitForTests } from '../../apps/cloudflare/src/admin/api';
import { approveReviewedText } from '../../apps/cloudflare/src/security/reviewer_approval';
import { inspectPublicationHealth, reconcilePublications, recordObservedMessage, cancelPendingPublication } from '../../apps/cloudflare/src/telegram/reconciliation';
import { proposeSuccessor, confirmSuccessor, cancelSuccessor, deliverSuccessor } from '../../apps/cloudflare/src/telegram/successor';
import { reconcileExpiredSourceRights } from '../../apps/cloudflare/src/sources/rights_reconciliation';
import { sendReviewedManually } from '../../apps/cloudflare/src/telegram/manual_sender';
import { proposeResolution, confirmResolution } from '../../apps/cloudflare/src/telegram/resolution';
import { rereviewPublication, revokeRereview } from '../../apps/cloudflare/src/security/publication_rereview';
import worker from '../../apps/cloudflare/src/index';
import { handleSafetyProbe } from '../../apps/cloudflare/src/monitoring/safety_probe';
import { createReviewedTextTransport } from '../../apps/cloudflare/src/telegram/reviewed_text_transport';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import { enqueueReviewedPublication, deliverReviewedPublication, markOneStalePublicationUnknown, matchesOfficialDomain } from '../../apps/cloudflare/src/telegram/durable_journal';

let mf: Miniflare;
let db: AtomicDatabase;
const clock = new Date('2026-12-01T00:00:00.000Z');
const time = clock.toISOString();
const text = 'परीक्षा सूचना: आधिकारिक वेबसाइट देखें।';
const expectedContentHash='a'.repeat(64), expectedSourceUrl='https://agency.gov.in/notice';
async function hash(value:string) {
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(n=>n.toString(16).padStart(2,'0')).join('');
}
function statements(source:string):string[] {
  const list:string[]=[]; let current=''; let trigger=false;
  for (const line of source.split('\n')) {
    if (line.trim().startsWith('--')) continue;
    current+=line+'\n';
    if (/^\s*CREATE TRIGGER\b/i.test(current)) trigger=true;
    if ((!trigger && /;\s*$/.test(line)) || (trigger && /END;\s*$/.test(line))) {
      if (current.trim()) list.push(current.trim()); current=''; trigger=false;
    }
  }
  if (current.trim()) throw new Error('incomplete migration'); return list;
}
async function seed(n=1, url='https://agency.gov.in/notice') {
  const update=`update-${n}`, review=`review-${n}`;
  await db.prepare(`INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,official_source_url,
    first_detected_at,last_checked_at,verification_status,confidence_score,content_hash,deduplication_key,
    source_adapter_id,approved_by,approved_at,created_at,updated_at)
    VALUES(?,'agency','Agency','Exam','notice','Exam notice',?,?,?,'VERIFIED',1,?,?,'adapter','reviewer-1',?,?,?)`)
    .bind(update,url,time,time,`${n}`.padStart(64,'0'),`dedup-${n}`,time,time,time).run();
  await db.prepare(`INSERT INTO approvals(id,resource_type,resource_id,approval_status,approved_by,reviewed_at,created_at)
    VALUES(?,'exam_update',?,'approved','reviewer-1',?,?)`).bind(`a-${n}`,update,time,time).run();
  await db.prepare(`INSERT INTO publication_reviews(id,exam_update_id,update_content_hash,source_url,reviewer_id,reviewed_text,text_sha256,reviewed_at)
    VALUES(?,?,?,?,'reviewer-1',?,?,?)`).bind(review,update,`${n}`.padStart(64,'0'),url,text,await hash(text),time).run();
  return review;
}
async function seedPending() {
  await db.prepare(`INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,official_source_url,
    first_detected_at,last_checked_at,verification_status,confidence_score,content_hash,deduplication_key,
    source_adapter_id,created_at,updated_at)
    VALUES('pending','agency','Agency','Exam','notice','Exam notice','https://agency.gov.in/notice',
    ?,?,'VERIFICATION_PENDING',1,?,'pending-dedup','adapter',?,?)`).bind(time,time,'a'.repeat(64),time,time).run();
  await db.prepare(`INSERT INTO approvals(id,resource_type,resource_id,approval_status,created_at)
    VALUES('pending-approval','exam_update','pending','pending',?)`).bind(time).run();
}
async function verifiedToken() {
  const keys=await generateKeyPair('RS256',{extractable:true});
  const pub={...await exportJWK(keys.publicKey),alg:'RS256',kid:'reviewer-key',use:'sig'};
  const policy={issuer:'https://fixture.cloudflareaccess.com',audience:'a'.repeat(64),humanSubjects:['human-1']};
  const verifyReviewer=makeReviewerVerifier(policy,createLocalJWKSet({keys:[pub]}));
  const seconds=Math.floor(clock.getTime()/1000);
  const assertion=await new SignJWT({type:'app',email:'human@example.invalid'}).setProtectedHeader({alg:'RS256',kid:'reviewer-key'})
    .setSubject('human-1').setAudience(policy.audience).setIssuer(policy.issuer).setNotBefore(seconds-1).setIssuedAt(seconds-1).setExpirationTime(seconds+60).sign(keys.privateKey);
  return {verifyReviewer,assertion};
}
async function intent(review='review-1') {
  expect(await enqueueReviewedPublication(db,review,clock)).toBe(true);
  return (await db.prepare('SELECT id FROM publication_journal WHERE review_id=?').bind(review).first<{id:string}>())!.id;
}
async function row(id:string) {
  return await db.prepare('SELECT state,outcome_code,external_message_id FROM publication_journal WHERE id=?')
    .bind(id).first<{state:string;outcome_code:string|null;external_message_id:string|null}>();
}
const sender = {async sendText(){return {kind:'sent' as const,messageId:17};}};
describe('durable publication journal (local D1 and mock transport only)',()=>{
  beforeEach(async()=>{
    mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("local")}}',d1Databases:['DB']}));
    db=await mf.getD1Database('DB') as unknown as AtomicDatabase;
    for (const file of ['0001_initial_schema.sql','0002_job_indexes.sql','0003_approval_system.sql','0004_transactional_outbox.sql','0005_source_intelligence.sql','0006_orchestration_and_telegram.sql','0008_publication_journal.sql','0009_publication_observations.sql','0011_publication_cancellations.sql','0012_publication_resolutions.sql','0014_publication_rereviews.sql','0015_publication_successors.sql','0016_source_lifecycle_and_audit.sql','0018_publication_integrity.sql','0019_publication_journal_insert_state_guard.sql'])
      for (const statement of statements(readFileSync(`apps/cloudflare/migrations/${file}`,'utf8'))) await db.prepare(statement).run();
    await db.prepare(`INSERT INTO source_profiles(id,organization,jurisdiction,official_domain,verification_status,enabled,sections_json,last_verified_at,created_at,updated_at)
      VALUES('agency','Agency','central','agency.gov.in','VERIFIED',1,?,?,?,?)`).bind(
        JSON.stringify({notices:{status:'VERIFIED',url:'https://agency.gov.in/notice',evidence:'reviewed fixture'}}),time,time,time).run();
  });
  afterEach(async()=>{if(mf) await mf.dispose();});
  it('rejects replacement and conflicting upsert of an unknown journal in local D1',async()=>{
    const review=await seed();
    const id=await intent(review);
    const t=clock.toISOString();
    await db.prepare("UPDATE publication_journal SET state='sending',claim_token='fixture',claimed_at=?,claim_day='2026-12-01',updated_at=? WHERE id=?").bind(t,t,id).run();
    await db.prepare("UPDATE publication_journal SET state='unknown',outcome_code='AMBIGUOUS_SEND',updated_at=? WHERE id=?").bind(t,id).run();
    const before=await db.prepare('SELECT * FROM publication_journal WHERE id=?').bind(id).first();
    const auditsBefore=await db.prepare("SELECT count(*) AS n FROM audit_logs WHERE resource_type='publication' AND resource_id=?").bind(id).first();
    const sql=[
      "INSERT OR REPLACE INTO publication_journal SELECT * FROM publication_journal WHERE id=?",
      "REPLACE INTO publication_journal SELECT * FROM publication_journal WHERE id=?",
      "INSERT INTO publication_journal SELECT * FROM publication_journal WHERE id=? ON CONFLICT DO UPDATE SET state='pending'",
      "INSERT OR REPLACE INTO publication_journal(id,exam_update_id,review_id,destination,state,created_at,updated_at) SELECT 'other-id',exam_update_id,review_id,destination,'pending',created_at,updated_at FROM publication_journal WHERE id=?",
    ];
    for(const statement of sql){
      await expect(db.prepare(statement).bind(id).run()).rejects.toThrow();
      expect(await db.prepare('SELECT * FROM publication_journal WHERE id=?').bind(id).first()).toEqual(before);
      expect(await db.prepare("SELECT count(*) AS n FROM audit_logs WHERE resource_type='publication' AND resource_id=?").bind(id).first()).toEqual(auditsBefore);
    }
    expect((await db.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
  });
  it('records signed individual approval then sends through a mocked journal path',async()=>{
    await seedPending();const auth=await verifiedToken();
    const result=await approveReviewedText({db,updateId:'pending',expectedContentHash,expectedSourceUrl,reviewedText:text,...auth,now:clock});
    expect(result.kind).toBe('approved');if(result.kind!=='approved') throw Error('unexpected result');
    expect(await enqueueReviewedPublication(db,result.reviewId,clock)).toBe(false);
    const journal=await db.prepare('SELECT id FROM publication_journal WHERE review_id=?').bind(result.reviewId).first<{id:string}>();
    expect(await deliverReviewedPublication(db,journal!.id,sender,clock)).toBe('sent');
    const audit=await db.prepare("SELECT actor_id FROM audit_logs WHERE action='publication_review_approved'").first<{actor_id:string}>();
    expect(audit?.actor_id).toBe('cf-access:human-1');
  });
  it('takes signed approval to a journal and mock HTTP transport without a live request',async()=>{
    await seedPending();const auth=await verifiedToken();
    const review=await approveReviewedText({db,updateId:'pending',expectedContentHash,expectedSourceUrl,reviewedText:text,...auth,now:clock});
    if(review.kind!=='approved') throw Error('unexpected approval');
    const journal=await db.prepare('SELECT id FROM publication_journal WHERE review_id=?').bind(review.reviewId).first<{id:string}>();
    let calls=0;
    const fakeFetch:typeof fetch=async (_url,init)=>{
      calls++;expect(JSON.parse(String(init?.body)).text).toBe(text);
      return Response.json({ok:true,result:{message_id:100,chat:{type:'channel',username:'examupdatehub1'}}});
    };
    const sender=createReviewedTextTransport('123456:abcdefghijklmnopqrstuvwxyz012345',fakeFetch);
    expect(await deliverReviewedPublication(db,journal!.id,sender,clock)).toBe('sent');
    expect(await deliverReviewedPublication(db,journal!.id,sender,clock)).toBe('not_claimed');
    expect(calls).toBe(1);
  });
  it('rejects approval of a stale source preview and blocks later URL changes',async()=>{
    await seedPending();const auth=await verifiedToken();
    const args={db,updateId:'pending',expectedContentHash,expectedSourceUrl,reviewedText:text,...auth,now:clock};
    expect((await approveReviewedText({...args,expectedSourceUrl:'https://agency.gov.in/old'})).kind).toBe('not_eligible');
    expect((await approveReviewedText({...args,expectedContentHash:'b'.repeat(64)})).kind).toBe('not_eligible');
    const result=await approveReviewedText(args);if(result.kind!=='approved') throw Error('unexpected approval');
    expect(await enqueueReviewedPublication(db,result.reviewId,clock)).toBe(false);
    const journal=await db.prepare('SELECT id FROM publication_journal WHERE review_id=?').bind(result.reviewId).first<{id:string}>();
    await db.prepare("UPDATE exam_updates SET official_source_url='https://agency.gov.in/changed' WHERE id='pending'").run();
    expect(await deliverReviewedPublication(db,journal!.id,sender,clock)).toBe('not_claimed');
  });
  it('does not approve invalid or concurrent replayed assertions twice',async()=>{
    await seedPending();const auth=await verifiedToken();
    expect((await approveReviewedText({db,updateId:'pending',expectedContentHash,expectedSourceUrl,reviewedText:text,...auth,assertion:'invalid',now:clock})).kind).toBe('unauthorized');
    const args={db,updateId:'pending',expectedContentHash,expectedSourceUrl,reviewedText:text,...auth,now:clock};
    const outcomes=await Promise.all([approveReviewedText(args),approveReviewedText(args)]);
    expect(outcomes.map(x=>x.kind).sort()).toEqual(['approved','not_eligible']);
    const count=await db.prepare('SELECT count(*) AS n FROM publication_reviews').first<{n:number}>();expect(count?.n).toBe(1);
  });
  it('rolls back approval if review insertion fails',async()=>{
    await seedPending();const auth=await verifiedToken();
    await db.prepare("CREATE TRIGGER break_review BEFORE INSERT ON publication_reviews BEGIN SELECT RAISE(ABORT,'fixture'); END;").run();
    await expect(approveReviewedText({db,updateId:'pending',expectedContentHash,expectedSourceUrl,reviewedText:text,...auth,now:clock})).rejects.toThrow();
    const state=await db.prepare("SELECT verification_status,approved_by FROM exam_updates WHERE id='pending'").first();
    expect(state).toEqual({verification_status:'VERIFICATION_PENDING',approved_by:null});
    const pending=await db.prepare("SELECT approval_status FROM approvals WHERE id='pending-approval'").first();
    expect(pending).toEqual({approval_status:'pending'});
  });
  it('rolls back the approval and review if publication intent insertion fails',async()=>{
    await seedPending();const auth=await verifiedToken();
    await db.prepare("CREATE TRIGGER break_intent BEFORE INSERT ON publication_journal BEGIN SELECT RAISE(ABORT,'fixture'); END;").run();
    await expect(approveReviewedText({db,updateId:'pending',expectedContentHash,expectedSourceUrl,reviewedText:text,...auth,now:clock})).rejects.toThrow();
    const state=await db.prepare("SELECT verification_status,approved_by FROM exam_updates WHERE id='pending'").first();
    expect(state).toEqual({verification_status:'VERIFICATION_PENDING',approved_by:null});
    const count=await db.prepare('SELECT count(*) AS n FROM publication_reviews').first<{n:number}>();expect(count?.n).toBe(0);
  });
  it('claims once under concurrency and never resends the same update',async()=>{
    await seed(); const id=await intent(); let calls=0; let release!:()=>void; let entered!:()=>void;
    const started=new Promise<void>(r=>{entered=r;}); const waiting=new Promise<void>(r=>{release=r;});
    const transport={async sendText(destination:string,body:string){calls++; expect(destination).toBe('@examupdatehub1');expect(body).toBe(text);entered();await waiting;return {kind:'sent' as const,messageId:9};}};
    const first=deliverReviewedPublication(db,id,transport,clock); await started;
    expect(await deliverReviewedPublication(db,id,transport,clock)).toBe('not_claimed'); release(); expect(await first).toBe('sent');
    expect(await deliverReviewedPublication(db,id,transport,clock)).toBe('not_claimed'); expect(calls).toBe(1);
    expect(await row(id)).toEqual({state:'sent',outcome_code:'TELEGRAM_CONFIRMED',external_message_id:'9'});
    expect(await enqueueReviewedPublication(db,'review-1',clock)).toBe(false);
  });
  it('treats network timeout and malformed positive response as unknown, never retryable',async()=>{
    await seed();const id=await intent();
    expect(await deliverReviewedPublication(db,id,{async sendText(){throw Error('secret');}},clock)).toBe('unknown');
    expect(await deliverReviewedPublication(db,id,sender,clock)).toBe('not_claimed');
    expect(await row(id)).toEqual({state:'unknown',outcome_code:'AMBIGUOUS_SEND',external_message_id:null});
    await seed(2);const id2=await intent('review-2');
    expect(await deliverReviewedPublication(db,id2,{async sendText(){return {kind:'sent',messageId:0};}},clock)).toBe('unknown');
  });
  it('records individually authenticated observations of unknown outcomes without retry or false proof',async()=>{
    await seed(); const id=await intent(); const auth=await verifiedToken();
    const args={db,publicationId:id,messageId:44,...auth,now:clock};
    expect(await recordObservedMessage(args)).toBe('already_recorded_or_not_unknown');
    expect(await deliverReviewedPublication(db,id,{async sendText(){throw Error('timeout');}},clock)).toBe('unknown');
    expect(await recordObservedMessage({...args,assertion:'bad'})).toBe('unauthorized');
    expect(await recordObservedMessage({...args,messageId:0})).toBe('invalid');
    expect(await recordObservedMessage(args)).toBe('recorded');
    expect(await recordObservedMessage(args)).toBe('already_recorded_or_not_unknown');
    await seed(2); const second=await intent('review-2');
    await deliverReviewedPublication(db,second,{async sendText(){throw Error('timeout');}},clock);
    expect(await recordObservedMessage({...args,publicationId:second})).toBe('already_recorded_or_not_unknown');
    const observation=await db.prepare('SELECT external_message_id,observer_id FROM publication_observations WHERE publication_id=?').bind(id).first();
    expect(observation).toEqual({external_message_id:'44',observer_id:'cf-access:human-1'});
    expect((await row(id))?.state).toBe('unknown');
    expect(await deliverReviewedPublication(db,id,sender,clock)).toBe('not_claimed');
    await expect(db.prepare('DELETE FROM publication_observations WHERE publication_id=?').bind(id).run()).rejects.toThrow();
    await expect(db.prepare("UPDATE publication_observations SET observer_id='cf-access:other' WHERE publication_id=?").bind(id).run()).rejects.toThrow();
    const audit=await db.prepare("SELECT actor_id FROM audit_logs WHERE action='publication_observed' AND resource_id=?").bind(id).first<{actor_id:string}>();
    expect(audit?.actor_id).toBe('cf-access:human-1');
  });
  it('exposes the journal only to authenticated admins when review is enabled, without enabling a send',async()=>{
    resetAdminRateLimitForTests();await seed();const id=await intent();
    await deliverReviewedPublication(db,id,{async sendText(){throw Error('timeout');}},clock);
    const headers={Authorization:'Bearer fixture-admin-token'};
    const req=()=>new Request('https://staging.test/api/admin/publication-journal',{headers});
    const base={DB:db,ADMIN_API_TOKEN:'fixture-admin-token'};
    expect((await handleAdminRequest(req(),base,clock)).status).toBe(503);
    const response=await handleAdminRequest(req(),{...base,REVIEW_APPROVAL_ENABLED:'true'},clock);
    expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('no-store');
    const data=await response.json() as {publications:Array<{id:string;state:string;reviewed_text:string}>;truncated:boolean};
    expect(data.publications).toHaveLength(1);expect(data.publications[0]).toMatchObject({id,state:'unknown',reviewed_text:text});
    expect(data.truncated).toBe(false);expect((await row(id))?.state).toBe('unknown');
  });
  it('reports backlog, unknown and rejection without claiming delivery loss or resending',async()=>{
    await seed();await intent();
    expect(await inspectPublicationHealth(db,new Date(clock.getTime()+300_001))).toEqual({agedPending:true,staleSending:false,unknown:false,rejected:false});
    await seed(2);const second=await intent('review-2');
    await deliverReviewedPublication(db,second,{async sendText(){throw Error('timeout');}},clock);
    await seed(3);const third=await intent('review-3');
    await deliverReviewedPublication(db,third,{async sendText(){return {kind:'rejected',code:429};}},clock);
    expect(await inspectPublicationHealth(db,new Date(clock.getTime()+300_001))).toEqual({agedPending:true,staleSending:false,unknown:true,rejected:true});
  });
  it('marks stale in-flight publications unknown only behind explicit gates and never resends',async()=>{
    await seed();const id=await intent();
    await db.prepare("UPDATE publication_journal SET state='sending',claim_token='fixture-claim',claimed_at=?,claim_day='2026-12-01',updated_at=? WHERE id=?").bind(time,time,id).run();
    const later=new Date(clock.getTime()+120_001);
    expect((await reconcilePublications({db,now:later,enabled:false,deploymentVerified:true})).executed).toBe(false);
    await expect(reconcilePublications({db,now:later,enabled:true,deploymentVerified:false})).rejects.toThrow('PUBLICATION_RECONCILIATION_NOT_READY');
    expect((await row(id))?.state).toBe('sending');
    const result=await reconcilePublications({db,now:later,enabled:true,deploymentVerified:true});
    expect(result).toEqual({executed:true,markedUnknown:1,health:{agedPending:false,staleSending:false,unknown:true,rejected:false}});
    expect((await row(id))?.state).toBe('unknown');let sends=0;
    expect(await deliverReviewedPublication(db,id,{async sendText(){sends++;return {kind:'sent',messageId:3};}},later)).toBe('not_claimed');expect(sends).toBe(0);
    expect((await reconcilePublications({db,now:later,enabled:true,deploymentVerified:true})).markedUnknown).toBe(0);
  });
  it('bounds scheduled reconciliation to ten entries and leaves additional stale work visible',async()=>{
    for(let n=1;n<=11;n++){
      await seed(n);const id=await intent(`review-${n}`);
      await db.prepare("UPDATE publication_journal SET state='sending',claim_token=?,claimed_at=?,claim_day='2026-12-01',updated_at=? WHERE id=?")
        .bind(`fixture-${n}`,time,time,id).run();
    }
    const later=new Date(clock.getTime()+120_001);const input={db,now:later,enabled:true,deploymentVerified:true};
    const first=await reconcilePublications(input);expect(first.markedUnknown).toBe(10);expect(first.health?.staleSending).toBe(true);expect(first.health?.unknown).toBe(true);
    const second=await reconcilePublications(input);expect(second.markedUnknown).toBe(1);expect(second.health?.staleSending).toBe(false);
  });
  it('the Worker reports unresolved publications as a failed scheduled tick, not a green success',async()=>{
    await seed();const id=await intent();
    const old=new Date(Date.now()-180_000).toISOString();
    await db.prepare("UPDATE publication_journal SET state='sending',claim_token='fixture-claim',claimed_at=?,claim_day='2026-12-01',updated_at=? WHERE id=?").bind(old,old,id).run();
    await worker.scheduled({cron:'0 * * * *'},{DB:db});expect((await row(id))?.state).toBe('sending');
    await expect(worker.scheduled({cron:'0 * * * *'},{DB:db,PUBLICATION_RECONCILIATION_ENABLED:'true',PUBLICATION_RECONCILIATION_DEPLOYMENT_VERIFIED:'true'}))
      .rejects.toThrow('PUBLICATION_RECONCILIATION_REQUIRED');
    expect((await row(id))?.state).toBe('unknown');
  });
  it('reports incomplete scheduled configurations as failures rather than a green tick',async()=>{
    await expect(worker.scheduled({cron:'0 * * * *'},{PUBLICATION_RECONCILIATION_ENABLED:'true'})).rejects.toThrow('SCHEDULED_COMPONENT_FAILED');
    await expect(worker.scheduled({cron:'0 * * * *'},{DB:db,SOURCE_POLL_SCHEDULER_ENABLED:'true'})).rejects.toThrow('SOURCE_POLL_SAFETY_HOLD');
  });
  it('still runs publication reconciliation if source scheduling is blocked',async()=>{
    await seed();const id=await intent();const old=new Date(Date.now()-180_000).toISOString();
    await db.prepare("UPDATE publication_journal SET state='sending',claim_token='fixture-claim',claimed_at=?,claim_day='2026-12-01',updated_at=? WHERE id=?").bind(old,old,id).run();
    await expect(worker.scheduled({cron:'0 * * * *'}, {DB:db,SOURCE_POLL_SCHEDULER_ENABLED:'true',
      PUBLICATION_RECONCILIATION_ENABLED:'true',PUBLICATION_RECONCILIATION_DEPLOYMENT_VERIFIED:'true'})).rejects.toThrow('SOURCE_POLL_SAFETY_HOLD');
    expect((await row(id))?.state).toBe('unknown');
  });
  it('orders unresolved journal entries ahead of successfully sent entries',async()=>{
    resetAdminRateLimitForTests();
    await seed(1);const pending=await intent('review-1');
    await seed(2);const sending=await intent('review-2');
    await db.prepare("UPDATE publication_journal SET state='sending',claim_token='fixture',claimed_at=?,claim_day='2026-12-01',updated_at=? WHERE id=?").bind(time,time,sending).run();
    await seed(3);const rejected=await intent('review-3');await deliverReviewedPublication(db,rejected,{async sendText(){return {kind:'rejected',code:429};}},clock);
    await seed(4);const unknown=await intent('review-4');await deliverReviewedPublication(db,unknown,{async sendText(){throw Error('timeout');}},clock);
    await seed(5);await deliverReviewedPublication(db,await intent('review-5'),sender,clock);
    const response=await handleAdminRequest(new Request('https://staging.test/api/admin/publication-journal',
      {headers:{Authorization:'Bearer fixture-admin-token'}}),{DB:db,ADMIN_API_TOKEN:'fixture-admin-token',REVIEW_APPROVAL_ENABLED:'true'},clock);
    const data=await response.json() as {publications:Array<{state:string}>};
    expect(data.publications.map(item=>item.state)).toEqual(['unknown','sending','rejected','pending','sent']);
    expect((await row(pending))?.state).toBe('pending');
  });
  it('reports when observation results are truncated instead of silently hiding claims',async()=>{
    resetAdminRateLimitForTests();await seed();const id=await intent();
    await deliverReviewedPublication(db,id,{async sendText(){throw Error('timeout');}},clock);
    await db.prepare(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<201)
      INSERT INTO publication_observations(id,publication_id,external_message_id,observer_id,observed_at)
      SELECT 'obs-' || x,?,CAST(x AS TEXT),'cf-access:fixture',? FROM n`).bind(id,time).run();
    const response=await handleAdminRequest(new Request('https://staging.test/api/admin/publication-journal',
      {headers:{Authorization:'Bearer fixture-admin-token'}}),{DB:db,ADMIN_API_TOKEN:'fixture-admin-token',REVIEW_APPROVAL_ENABLED:'true'},clock);
    expect(response.status).toBe(200);
    const data=await response.json() as {observations:unknown[];observationsTruncated:boolean;health:{unknown:boolean}};
    expect(data.observations).toHaveLength(200);expect(data.observationsTruncated).toBe(true);expect(data.health.unknown).toBe(true);
  });
  it('keeps the read-only monitoring probe off by default and separately scoped',async()=>{
    const secret='a'.repeat(43), admin='b'.repeat(43);
    const base={DB:db,ADMIN_API_TOKEN:admin,SAFETY_PROBE_TOKEN:secret,SAFETY_PROBE_PERIMETER_VERIFIED:'true'};
    const probe=(token:string,method='GET')=>new Request('https://staging.test/api/monitor/safety',
      {method,headers:{Authorization:`Bearer ${token}`}});
    expect((await worker.fetch(probe(secret),base)).status).toBe(404);
    expect((await worker.fetch(probe(secret),{...base,SAFETY_PROBE_ENABLED:'true',SAFETY_PROBE_PERIMETER_VERIFIED:'false'})).status).toBe(503);
    expect((await worker.fetch(probe(secret),{...base,SAFETY_PROBE_ENABLED:'true',SAFETY_PROBE_TOKEN:admin})).status).toBe(503);
    expect((await worker.fetch(probe(admin),{...base,SAFETY_PROBE_ENABLED:'true'})).status).toBe(401);
    expect((await worker.fetch(probe(secret,'POST'),{...base,SAFETY_PROBE_ENABLED:'true'})).status).toBe(405);
    resetAdminRateLimitForTests();
    expect((await worker.fetch(new Request('https://staging.test/api/admin/overview',{headers:{Authorization:`Bearer ${secret}`}}),base)).status).toBe(401);
    const response=await handleSafetyProbe(probe(secret),{...base,SAFETY_PROBE_ENABLED:'true'},clock);
    expect(response.status).toBe(503);expect(response.headers.get('cache-control')).toBe('no-store');
    const body=await response.json() as {status:string;source:{enabled:boolean};publication:{enabled:boolean}};
    expect(body.status).toBe('attention_or_hold');expect(body.source.enabled).toBe(false);expect(body.publication.enabled).toBe(false);
  });
  it('reports only point-in-time status and fails closed on stale or unknown publication',async()=>{
    const secret='a'.repeat(43);const request=new Request('https://staging.test/api/monitor/safety',
      {headers:{Authorization:`Bearer ${secret}`}});
    const env={DB:db,ADMIN_API_TOKEN:'b'.repeat(43),SAFETY_PROBE_ENABLED:'true',SAFETY_PROBE_TOKEN:secret,SAFETY_PROBE_PERIMETER_VERIFIED:'true',
      SOURCE_POLL_SCHEDULER_ENABLED:'true',SOURCE_POLL_CONSUMER_ENABLED:'true',SOURCE_POLL_DEPLOYMENT_VERIFIED:'true',
      JOBS_QUEUE:{async send(){}},JOBS_DLQ:{async send(){}},PUBLICATION_RECONCILIATION_ENABLED:'true',
      PUBLICATION_RECONCILIATION_DEPLOYMENT_VERIFIED:'true'};
    const healthy=await handleSafetyProbe(request,env,clock);expect(healthy.status).toBe(503); // hard egress hold cannot be green
    expect((await healthy.json() as {scope:string}).scope).toBe('point_in_time_not_a_heartbeat_or_delivery_verification');
    const misconfigured=await handleSafetyProbe(request,{...env,JOBS_DLQ:undefined},clock);expect(misconfigured.status).toBe(503);
    await db.prepare(`INSERT INTO jobs(id,job_type,status,payload_json,idempotency_key,created_at,updated_at)
      VALUES('failed-job','source.poll','dead_letter','{}','fixture-key',?,?)`).bind(time,time).run();
    const failure=await handleSafetyProbe(request,env,clock);expect(failure.status).toBe(503);
    expect((await failure.json() as {source:{jobIssue:boolean}}).source.jobIssue).toBe(true);
    await seed();const id=await intent();
    await deliverReviewedPublication(db,id,{async sendText(){throw Error('secret error should not leak');}},clock);
    const bad=await handleSafetyProbe(request,env,clock);const body=await bad.text();
    expect(bad.status).toBe(503);expect(body).toContain('"unknown":true');expect(body).not.toContain(id);
    expect(body).not.toContain('secret error');expect((await row(id))?.state).toBe('unknown');
    const unavailable=await handleSafetyProbe(request,{...env,DB:{...db,prepare(){throw Error('sensitive database error');}}},clock);
    expect(unavailable.status).toBe(503);expect(await unavailable.text()).not.toContain('sensitive');
  });
  it('survives database failure after send without sending again',async()=>{
    await seed();const id=await intent();let calls=0;
    await db.prepare(`CREATE TRIGGER injected_failure BEFORE UPDATE OF state ON publication_journal
      WHEN NEW.state='sent' BEGIN SELECT RAISE(ABORT,'fixture failure'); END;`).run();
    const once={async sendText(){calls++;return {kind:'sent' as const,messageId:10};}};
    await expect(deliverReviewedPublication(db,id,once,clock)).rejects.toThrow();
    expect((await row(id))?.state).toBe('sending');
    expect(await markOneStalePublicationUnknown(db,new Date(clock.getTime()+120_001))).toBe(true);
    expect(await deliverReviewedPublication(db,id,once,clock)).toBe('not_claimed');expect(calls).toBe(1);
    const log=await db.prepare("SELECT count(*) AS n FROM audit_logs WHERE resource_id=? AND action='publication_unknown'").bind(id).first<{n:number}>();
    expect(log?.n).toBe(1);
  });
  it('does not allow deletion of the journal or the reviewed text',async()=>{
    await seed();const id=await intent();
    await expect(db.prepare('DELETE FROM publication_journal WHERE id=?').bind(id).run()).rejects.toThrow();
    await expect(db.prepare("DELETE FROM publication_reviews WHERE id='review-1'").run()).rejects.toThrow();
    expect(await row(id)).not.toBeNull();
  });
  it('records definitive 429 as rejected, but does not retry it automatically',async()=>{
    await seed();const id=await intent();
    expect(await deliverReviewedPublication(db,id,{async sendText(){return {kind:'rejected',code:429};}},clock)).toBe('rejected');
    expect((await row(id))?.outcome_code).toBe('TELEGRAM_429');
    expect(await deliverReviewedPublication(db,id,sender,clock)).toBe('not_claimed');
  });
  it('marks a stale in-flight send unknown; a late sender cannot overwrite it',async()=>{
    await seed();const id=await intent();let release!:()=>void;let entered!:()=>void;
    const started=new Promise<void>(r=>{entered=r;});const wait=new Promise<void>(r=>{release=r;});
    const work=deliverReviewedPublication(db,id,{async sendText(){entered();await wait;return {kind:'sent',messageId:7};}},clock);
    await started;expect(await markOneStalePublicationUnknown(db,new Date(clock.getTime()+120_000))).toBe(true);
    release();expect(await work).toBe('unknown');expect((await row(id))?.state).toBe('unknown');
    expect(await deliverReviewedPublication(db,id,sender,clock)).toBe('not_claimed');
  });
  it('rechecks revocation, conflict, changed content and source disable before sending',async()=>{
    await seed();const id=await intent();await db.prepare('UPDATE publication_reviews SET revoked_at=? WHERE id=?').bind(time,'review-1').run();
    expect(await deliverReviewedPublication(db,id,sender,clock)).toBe('not_claimed');
    await seed(2);const id2=await intent('review-2');
    await db.prepare("UPDATE exam_updates SET conflict_flags_json='[\"conflict\"]' WHERE id='update-2'").run();
    expect(await deliverReviewedPublication(db,id2,sender,clock)).toBe('not_claimed');
    await seed(3);const id3=await intent('review-3');await db.prepare("UPDATE exam_updates SET content_hash=? WHERE id='update-3'").bind('f'.repeat(64)).run();
    expect(await deliverReviewedPublication(db,id3,sender,clock)).toBe('not_claimed');
    await seed(4);const id4=await intent('review-4');await db.prepare("UPDATE source_profiles SET enabled=0 WHERE id='agency'").run();
    expect(await deliverReviewedPublication(db,id4,sender,clock)).toBe('not_claimed');
  });
  it('does not send on expired or future-dated reviews and preserves the pending record',async()=>{
    await seed();const id=await intent();let calls=0;
    const never={async sendText(){calls++;return {kind:'sent' as const,messageId:71};}};
    expect(await deliverReviewedPublication(db,id,never,new Date(clock.getTime()+24*60*60*1000+1000))).toBe('not_claimed');
    expect(await deliverReviewedPublication(db,id,never,new Date(clock.getTime()-1000))).toBe('not_claimed');
    expect(calls).toBe(0);expect((await row(id))?.state).toBe('pending');
    expect(await deliverReviewedPublication(db,id,never,new Date(clock.getTime()+24*60*60*1000))).toBe('sent');
    expect(calls).toBe(1);
  });
  it('does not treat loopback or literal IP addresses as reviewed official domains',()=>{
    for(const host of ['127.0.0.1','10.0.0.1','169.254.169.254','localhost'])
      expect(matchesOfficialDomain(`https://${host}/notice`,host)).toBe(false);
    expect(matchesOfficialDomain('https://agency.gov.in/notice','agency.gov.in')).toBe(true);
  });
  it('rejects a deceptive official domain and a shared unauthenticated identity',async()=>{
    await seed(1,'https://agency.gov.in.attacker.invalid/notice');const id=await intent();
    expect(await deliverReviewedPublication(db,id,sender,clock)).toBe('not_claimed');
    await expect(db.prepare("UPDATE publication_reviews SET reviewer_id='shared-admin' WHERE id='review-1'").run()).rejects.toThrow();
  });
  it('does not trust a source without a reviewed section, even if marked verified',async()=>{
    await seed();const id=await intent();
    await db.prepare("UPDATE source_profiles SET sections_json='{}' WHERE id='agency'").run();
    expect(await deliverReviewedPublication(db,id,sender,clock)).toBe('not_claimed');
  });
  it('atomically enforces the cap against concurrent claims',async()=>{
    for(let n=1;n<=19;n++){await seed(n);expect(await deliverReviewedPublication(db,await intent(`review-${n}`),sender,clock)).toBe('sent');}
    await seed(20);await seed(21);const first=await intent('review-20'),second=await intent('review-21');
    const results=await Promise.all([deliverReviewedPublication(db,first,sender,clock),deliverReviewedPublication(db,second,sender,clock)]);
    expect(results.sort()).toEqual(['not_claimed','sent']);
  });
  it('enforces a conservative global cap of 20 attempts per UTC day',async()=>{
    for(let n=1;n<=21;n++){await seed(n);const id=await intent(`review-${n}`);
      expect(await deliverReviewedPublication(db,id,sender,clock)).toBe(n<=20?'sent':'not_claimed');}
  });
});

describe('publication cancellation (local D1 only)',()=>{
  // Reuse the same isolated D1 setup and fixtures as journal tests below.
  beforeEach(async()=>{
    mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("local")}}',d1Databases:['DB']}));
    db=await mf.getD1Database('DB') as unknown as AtomicDatabase;
    for(const file of ['0001_initial_schema.sql','0002_job_indexes.sql','0003_approval_system.sql','0004_transactional_outbox.sql','0005_source_intelligence.sql','0006_orchestration_and_telegram.sql','0008_publication_journal.sql','0009_publication_observations.sql','0011_publication_cancellations.sql','0012_publication_resolutions.sql','0014_publication_rereviews.sql','0015_publication_successors.sql','0016_source_lifecycle_and_audit.sql','0018_publication_integrity.sql','0019_publication_journal_insert_state_guard.sql'])
      for(const sql of statements(readFileSync(`apps/cloudflare/migrations/${file}`,'utf8')))await db.prepare(sql).run();
    await db.prepare(`INSERT INTO source_profiles(id,organization,jurisdiction,official_domain,verification_status,enabled,sections_json,last_verified_at,created_at,updated_at)
      VALUES('agency','Agency','central','agency.gov.in','VERIFIED',1,?,?,?,?)`).bind(JSON.stringify({notices:{status:'VERIFIED',url:'https://agency.gov.in/notice',evidence:'fixture'}}),time,time,time).run();
  });
  afterEach(async()=>{if(mf)await mf.dispose();});
  it('requires a signed individual and preserves an irreversible stop with an audit',async()=>{
    await seed();const id=await intent();const auth=await verifiedToken();
    const input={db,publicationId:id,reason:'expired_review',...auth,now:clock};
    expect(await cancelPendingPublication({...input,assertion:'invalid'})).toBe('unauthorized');
    expect(await cancelPendingPublication({...input,reason:'arbitrary text'})).toBe('invalid');
    expect(await cancelPendingPublication(input)).toBe('cancelled');
    expect(await cancelPendingPublication(input)).toBe('not_pending_or_already_cancelled');
    expect(await deliverReviewedPublication(db,id,sender,clock)).toBe('not_claimed');
    expect((await inspectPublicationHealth(db,new Date(clock.getTime()+600000))).agedPending).toBe(false);
    expect((await row(id))?.state).toBe('pending');
    const a=await db.prepare("SELECT actor_id,metadata_json FROM audit_logs WHERE action='publication_cancelled'").first<{actor_id:string;metadata_json:string}>();
    expect(a?.actor_id).toBe('cf-access:human-1');expect(JSON.parse(a!.metadata_json).reason).toBe('expired_review');
    await expect(db.prepare('DELETE FROM publication_cancellations WHERE publication_id=?').bind(id).run()).rejects.toThrow();
    await expect(db.prepare("UPDATE publication_journal SET state='sending',claim_token='x',claimed_at=?,claim_day='2026-12-01',updated_at=? WHERE id=?").bind(time,time,id).run()).rejects.toThrow();
  });
  it('gates the cancellation route on admin, opt-in, origin and individual identity',async()=>{
    resetAdminRateLimitForTests();await seed();const id=await intent();
    const base={DB:db,ADMIN_API_TOKEN:'fixture-admin-token'};
    const url=`https://staging.test/api/admin/publications/${id}/cancel`;
    const req=(headers:Record<string,string>)=>new Request(url,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify({reason:'expired_review'})});
    expect((await handleAdminRequest(req({}),base,clock)).status).toBe(401);
    const auth={Authorization:'Bearer fixture-admin-token',Origin:'https://staging.test'};
    expect((await handleAdminRequest(req(auth),base,clock)).status).toBe(503);
    expect((await handleAdminRequest(req({...auth,Origin:'https://evil.test'}),{...base,REVIEW_APPROVAL_ENABLED:'true'},clock)).status).toBe(403);
    expect((await handleAdminRequest(req(auth),{...base,REVIEW_APPROVAL_ENABLED:'true'},clock)).status).toBe(401);
    expect((await row(id))?.state).toBe('pending');
  });
  it('records uncertain findings and requires a different signer for terminal findings without retry',async()=>{
    await seed();const id=await intent();let calls=0;
    await deliverReviewedPublication(db,id,{async sendText(){calls++;return {kind:'unknown' as const};}},clock);
    const auth=(who:string)=>({assertion:'fixture',verifyReviewer:async()=>({actorId:`cf-access:${who}`})});
    const base={db,publicationId:id,...auth('human-1'),now:clock};
    expect(await proposeResolution({...base,assertion:'invalid',verifyReviewer:async()=>null,finding:'uncertain',reason:'insufficient_evidence',evidenceRef:'CASE-1000',messageId:null})).toBe('unauthorized');
    expect(await proposeResolution({...base,finding:'uncertain',reason:'insufficient_evidence',evidenceRef:'CASE-1000',messageId:null})).toBe('recorded');
    expect(await proposeResolution({...base,finding:'delivered',reason:'provider_evidence',evidenceRef:'CASE-1001',messageId:null})).toBe('invalid');
    expect(await proposeResolution({...base,finding:'delivered',reason:'provider_evidence',evidenceRef:'CASE-1001',messageId:'15'})).toBe('recorded');
    const p=await db.prepare("SELECT id FROM publication_resolution_proposals WHERE finding='delivered'").first<{id:string}>();
    expect(await confirmResolution({...base,proposalId:p!.id})).toBe('conflict');
    expect(await confirmResolution({...base,...auth('human-2'),proposalId:p!.id})).toBe('recorded');
    expect(await confirmResolution({...base,...auth('human-3'),proposalId:p!.id})).toBe('conflict');
    expect(await deliverReviewedPublication(db,id,sender,clock)).toBe('not_claimed');expect(calls).toBe(1);
    expect((await row(id))?.state).toBe('unknown');
    await expect(db.prepare('DELETE FROM publication_resolution_confirmations WHERE publication_id=?').bind(id).run()).rejects.toThrow();
    await expect(db.prepare('UPDATE publication_resolution_proposals SET finding=? WHERE id=?').bind('not_delivered',p!.id).run()).rejects.toThrow();
    const res=await handleAdminRequest(new Request('https://staging.test/api/admin/publication-journal',{headers:{Authorization:'Bearer fixture-admin-token'}}),{DB:db,ADMIN_API_TOKEN:'fixture-admin-token',REVIEW_APPROVAL_ENABLED:'true'},clock);
    const data=await res.json() as {resolutions:Array<{id:string;confirmer_id:string}>};
    expect(data.resolutions.find(r=>r.id===p!.id)?.confirmer_id).toBe('cf-access:human-2');
    const history=await handleAdminRequest(new Request(`https://staging.test/api/admin/publications/${id}/history`,{headers:{Authorization:'Bearer fixture-admin-token'}}),{DB:db,ADMIN_API_TOKEN:'fixture-admin-token',REVIEW_APPROVAL_ENABLED:'true'},clock);
    const historyBody=await history.json() as {detail:{destination:string;text_sha256:string;claim_token?:string};proposals:unknown[];audit:unknown[];nextOffset:number|null};
    expect(history.status).toBe(200);expect(historyBody.detail.destination).toBe('@examupdatehub1');
    expect(historyBody.detail.text_sha256).toBe(await hash(text));expect(historyBody.detail.claim_token).toBeUndefined();
    expect(historyBody.proposals).toHaveLength(2);expect(historyBody.audit.length).toBeGreaterThan(2);expect(historyBody.nextOffset).toBeNull();
    const badHistory=await handleAdminRequest(new Request(`https://staging.test/api/admin/publications/${id}/history?offset=1`,{headers:{Authorization:'Bearer fixture-admin-token'}}),{DB:db,ADMIN_API_TOKEN:'fixture-admin-token',REVIEW_APPROVAL_ENABLED:'true'},clock);
    expect(badHistory.status).toBe(400);
  });
  it('serializes conflicting not-delivered and delivered confirmations and keeps all attempts immutable',async()=>{
    await seed();const id=await intent();await deliverReviewedPublication(db,id,{async sendText(){return {kind:'unknown' as const};}},clock);
    const common={db,publicationId:id,assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:human-1'}),now:clock};
    expect(await proposeResolution({...common,finding:'not_delivered',reason:'operator_investigation',evidenceRef:'CASE-2000',messageId:null})).toBe('recorded');
    expect(await proposeResolution({...common,finding:'delivered',reason:'provider_evidence',evidenceRef:'CASE-2001',messageId:'16'})).toBe('recorded');
    const rows=await db.prepare('SELECT id FROM publication_resolution_proposals WHERE publication_id=? ORDER BY id').bind(id).all<{id:string}>();
    const verifier=async()=>({actorId:'cf-access:human-2'});
    const results=await Promise.all(rows.results.map(p=>confirmResolution({...common,verifyReviewer:verifier,proposalId:p.id})));
    expect(results.sort()).toEqual(['conflict','recorded']);
    expect(await proposeResolution({...common,finding:'uncertain',reason:'insufficient_evidence',evidenceRef:'CASE-2002',messageId:null})).toBe('conflict');
    expect(await deliverReviewedPublication(db,id,sender,clock)).toBe('not_claimed');
  });
  it('gates manual sending and drives the real adapter only through mocked HTTP exactly once',async()=>{
    await seed();const id=await intent();let calls=0;
    const mock:typeof fetch=async (_url,init)=>{calls++;expect(JSON.parse(String(init?.body)).text).toBe(text);
      return Response.json({ok:true,result:{message_id:91,chat:{type:'channel',username:'examupdatehub1'}}});};
    const base={db,publicationId:id,assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:human-1'}),now:clock,
      enabled:true,deploymentVerified:true,environment:'production',destination:'@examupdatehub1',token:'123456:abcdefghijklmnopqrstuvwxyz012345',fetchImpl:mock};
    expect(await sendReviewedManually({...base,enabled:false})).toBe('not_configured');
    expect(await sendReviewedManually({...base,environment:'staging'})).toBe('not_configured');
    expect(await sendReviewedManually({...base,destination:'@other'})).toBe('not_configured');
    expect(await sendReviewedManually({...base,verifyReviewer:async()=>null})).toBe('unauthorized');expect(calls).toBe(0);
    expect(await sendReviewedManually(base)).toBe('sent');expect(calls).toBe(1);
    expect(await sendReviewedManually(base)).toBe('not_claimed');expect(calls).toBe(1);
    const audit=await db.prepare("SELECT actor_id FROM audit_logs WHERE action='publication_manual_send_requested' LIMIT 1").first<{actor_id:string}>();
    expect(audit?.actor_id).toBe('cf-access:human-1');
    resetAdminRateLimitForTests();
    const req=new Request(`https://staging.test/api/admin/publications/${id}/send`,{method:'POST',headers:{Authorization:'Bearer fixture-admin-token',Origin:'https://staging.test','content-type':'application/json'},body:'{}'});
    expect((await handleAdminRequest(req,{DB:db,ADMIN_API_TOKEN:'fixture-admin-token'},clock)).status).toBe(503);
  });
  it('manual sender records mocked 429 or timeout without retrying or recreating an intent',async()=>{
    const verifier=async()=>({actorId:'cf-access:human-1'});
    const base={db,assertion:'fixture',verifyReviewer:verifier,now:clock,enabled:true,deploymentVerified:true,environment:'production',
      destination:'@examupdatehub1',token:'123456:abcdefghijklmnopqrstuvwxyz012345'};
    await seed();const first=await intent();let calls=0;
    const reject:typeof fetch=async()=>{calls++;return Response.json({ok:false,error_code:429},{status:429});};
    expect(await sendReviewedManually({...base,publicationId:first,fetchImpl:reject})).toBe('rejected');
    expect(await sendReviewedManually({...base,publicationId:first,fetchImpl:reject})).toBe('not_claimed');expect(calls).toBe(1);
    await seed(2);const second=await intent('review-2');
    const timeout:typeof fetch=async()=>{calls++;throw Error('timeout');};
    expect(await sendReviewedManually({...base,publicationId:second,fetchImpl:timeout})).toBe('unknown');
    expect(await sendReviewedManually({...base,publicationId:second,fetchImpl:timeout})).toBe('not_claimed');expect(calls).toBe(2);
  });
  it('re-reviews expired exact text once, preserves history, and enables only the original pending intent',async()=>{
    await seed();const id=await intent();const old={db,publicationId:id,assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:human-2'}),
      contentHash:'1'.padStart(64,'0'),textHash:await hash(text),sourceUrl:'https://agency.gov.in/notice',reviewedText:text,evidenceRef:'CASE-3000'};
    expect(await rereviewPublication({...old,now:clock})).toBe('conflict');
    const later=new Date(clock.getTime()+25*3600000);
    expect(await deliverReviewedPublication(db,id,sender,later)).toBe('not_claimed');
    expect(await rereviewPublication({...old,now:later,verifyReviewer:async()=>null})).toBe('unauthorized');
    expect(await rereviewPublication({...old,now:later,reviewedText:text+'x'})).toBe('invalid');
    expect(await rereviewPublication({...old,now:later,contentHash:'b'.repeat(64)})).toBe('conflict');
    const race=await Promise.all([rereviewPublication({...old,now:later}),rereviewPublication({...old,now:later})]);
    expect(race.sort()).toEqual(['conflict','recorded']);
    const r=await db.prepare('SELECT id,reviewer_id FROM publication_rereviews WHERE publication_id=?').bind(id).first<{id:string;reviewer_id:string}>();
    expect(r?.reviewer_id).toBe('cf-access:human-2');
    const history=await handleAdminRequest(new Request(`https://staging.test/api/admin/publications/${id}/history`,{headers:{Authorization:'Bearer fixture-admin-token'}}),
      {DB:db,ADMIN_API_TOKEN:'fixture-admin-token',REVIEW_APPROVAL_ENABLED:'true'},later);
    expect(history.status).toBe(200);const snapshot=await history.json() as {rereviews:Array<{id:string;reviewer_id:string}>};
    expect(snapshot.rereviews).toMatchObject([{id:r!.id,reviewer_id:'cf-access:human-2'}]);
    expect(await deliverReviewedPublication(db,id,sender,later)).toBe('sent');
    expect(await enqueueReviewedPublication(db,'review-1',later)).toBe(false);
    await expect(db.prepare('DELETE FROM publication_rereviews WHERE id=?').bind(r!.id).run()).rejects.toThrow();
    expect(await revokeRereview({...old,now:later,rereviewId:r!.id,reason:'other_safety_hold'})).toBe('conflict');
  });
  it('requires a new decision after revocation and never reactivates a cancelled or expired intent',async()=>{
    await seed();const id=await intent();await db.prepare('UPDATE publication_reviews SET revoked_at=? WHERE id=?').bind(time,'review-1').run();
    const t=new Date(clock.getTime()+3600000);
    const args={db,publicationId:id,assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:human-2'}),now:t,
      contentHash:'1'.padStart(64,'0'),textHash:await hash(text),sourceUrl:'https://agency.gov.in/notice',reviewedText:text,evidenceRef:'CASE-4000'};
    expect(await deliverReviewedPublication(db,id,sender,t)).toBe('not_claimed');
    expect(await rereviewPublication(args)).toBe('recorded');
    const r=await db.prepare('SELECT id FROM publication_rereviews WHERE publication_id=?').bind(id).first<{id:string}>();
    expect(await revokeRereview({...args,rereviewId:r!.id,reason:'source_changed'})).toBe('recorded');
    expect(await revokeRereview({...args,rereviewId:r!.id,reason:'source_changed'})).toBe('conflict');
    expect(await deliverReviewedPublication(db,id,sender,t)).toBe('not_claimed');
    expect(await rereviewPublication(args)).toBe('recorded');
    const after=new Date(t.getTime()+25*3600000);
    expect(await deliverReviewedPublication(db,id,sender,after)).toBe('not_claimed');
    expect(await cancelPendingPublication({db,publicationId:id,reason:'source_changed',assertion:'fixture',verifyReviewer:args.verifyReviewer,now:after})).toBe('cancelled');
    expect(await deliverReviewedPublication(db,id,sender,after)).toBe('not_claimed');
    expect(await rereviewPublication({...args,now:after})).toBe('conflict');
    const count=await db.prepare('SELECT count(*) AS n FROM publication_rereviews WHERE publication_id=?').bind(id).first<{n:number}>();expect(count?.n).toBe(2);
  });
  it('creates at most one separately authorized successor of an unclaimed cancelled intent',async()=>{
    await seed();const parentId=await intent();
    const auth={assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:reviewer-2'})};
    const base={db,parentId,...auth,now:clock,contentHash:'1'.padStart(64,'0'),textHash:await hash(text),
      sourceUrl:'https://agency.gov.in/notice',reviewedText:text,evidenceRef:'CASE-5000'};
    expect(await proposeSuccessor(base)).toBe('conflict');
    expect(await cancelPendingPublication({db,publicationId:parentId,reason:'incorrect_content',...auth,now:clock})).toBe('cancelled');
    expect(await proposeSuccessor({...base,reviewedText:text+'x'})).toBe('invalid');
    expect(await proposeSuccessor({...base,contentHash:'b'.repeat(64)})).toBe('conflict');
    expect(await proposeSuccessor({...base,verifyReviewer:async()=>null})).toBe('unauthorized');
    expect(await proposeSuccessor(base)).toBe('recorded');
    const p=await db.prepare('SELECT id FROM publication_successor_proposals WHERE parent_id=?').bind(parentId).first<{id:string}>();
    expect(await confirmSuccessor({...auth,db,parentId,proposalId:p!.id,now:clock})).toBe('conflict');
    const independent=async()=>({actorId:'cf-access:approver-3'});
    const args={db,parentId,proposalId:p!.id,assertion:'fixture',verifyReviewer:independent,now:clock};
    const confirmations=await Promise.all([confirmSuccessor(args),confirmSuccessor(args)]);
    expect(confirmations.sort()).toEqual(['conflict','recorded']);
    const child=await db.prepare('SELECT id,state FROM publication_successors WHERE parent_id=?').bind(parentId).first<{id:string;state:string}>();
    expect(child?.state).toBe('pending');expect((await row(parentId))?.state).toBe('pending');
    expect(await proposeSuccessor(base)).toBe('conflict');
    let sends=0;const mockSender={async sendText(){sends++;return {kind:'sent' as const,messageId:99};}};
    const results=await Promise.all([deliverSuccessor(db,child!.id,mockSender,clock),deliverSuccessor(db,child!.id,mockSender,clock)]);
    expect(results.sort()).toEqual(['not_claimed','sent']);expect(sends).toBe(1);
    expect(await deliverReviewedPublication(db,parentId,mockSender,clock)).toBe('not_claimed');
    await expect(db.prepare('DELETE FROM publication_successors WHERE id=?').bind(child!.id).run()).rejects.toThrow();
  });
  it('never recreates an unknown send even with a two-person non-delivery attestation',async()=>{
    await seed();const parentId=await intent();await deliverReviewedPublication(db,parentId,{async sendText(){return {kind:'unknown' as const};}},clock);
    const auth={assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:reviewer-2'})};
    const resolution={db,publicationId:parentId,...auth,now:clock};
    expect(await proposeResolution({...resolution,finding:'not_delivered',reason:'operator_investigation',evidenceRef:'CASE-6001',messageId:null})).toBe('recorded');
    const proposal=await db.prepare('SELECT id FROM publication_resolution_proposals WHERE publication_id=?').bind(parentId).first<{id:string}>();
    expect(await confirmResolution({...resolution,proposalId:proposal!.id,verifyReviewer:async()=>({actorId:'cf-access:approver-3'})})).toBe('recorded');
    const result=await proposeSuccessor({db,parentId,...auth,now:clock,contentHash:'1'.padStart(64,'0'),textHash:await hash(text),
      sourceUrl:'https://agency.gov.in/notice',reviewedText:text,evidenceRef:'CASE-6000'});
    expect(result).toBe('conflict');expect(await db.prepare('SELECT count(*) AS n FROM publication_successors').first()).toEqual({n:0});
  });
  it('blocks successor authorization and delivery when the underlying exact review is revoked',async()=>{
    await seed();const parentId=await intent();const auth={assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:reviewer-2'})};
    await cancelPendingPublication({db,publicationId:parentId,reason:'source_changed',...auth,now:clock});
    const base={db,parentId,...auth,now:clock,contentHash:'1'.padStart(64,'0'),textHash:await hash(text),sourceUrl:'https://agency.gov.in/notice',reviewedText:text,evidenceRef:'CASE-7100'};
    expect(await proposeSuccessor(base)).toBe('recorded');
    const p=await db.prepare('SELECT id FROM publication_successor_proposals WHERE parent_id=?').bind(parentId).first<{id:string}>();
    const confirm={db,parentId,proposalId:p!.id,assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:approver-3'}),now:clock};
    expect(await confirmSuccessor(confirm)).toBe('recorded');
    const child=await db.prepare('SELECT id FROM publication_successors WHERE parent_id=?').bind(parentId).first<{id:string}>();
    await db.prepare('UPDATE publication_reviews SET revoked_at=? WHERE id=?').bind(time,'review-1').run();
    expect(await proposeSuccessor(base)).toBe('conflict');
    expect(await confirmSuccessor(confirm)).toBe('conflict');
    let calls=0;expect(await deliverSuccessor(db,child!.id,{async sendText(){calls++;return {kind:'sent' as const,messageId:100};}},clock)).toBe('not_claimed');
    expect(calls).toBe(0);
  });
  it('rejects confirmation if a review is revoked after proposal, including direct SQL insertion',async()=>{
    await seed();const parentId=await intent();const auth={assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:reviewer-2'})};
    await cancelPendingPublication({db,publicationId:parentId,reason:'source_changed',...auth,now:clock});
    expect(await proposeSuccessor({db,parentId,...auth,now:clock,contentHash:'1'.padStart(64,'0'),textHash:await hash(text),sourceUrl:'https://agency.gov.in/notice',reviewedText:text,evidenceRef:'CASE-7150'})).toBe('recorded');
    const p=await db.prepare('SELECT id FROM publication_successor_proposals WHERE parent_id=?').bind(parentId).first<{id:string}>();
    await db.prepare('UPDATE publication_reviews SET revoked_at=? WHERE id=?').bind(time,'review-1').run();
    expect(await confirmSuccessor({db,parentId,proposalId:p!.id,assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:approver-3'}),now:clock})).toBe('conflict');
    await expect(db.prepare(`INSERT INTO publication_successors(id,parent_id,proposal_id,confirmer_id,state,created_at,updated_at) VALUES('injected',?,?,'cf-access:approver-3','pending',?,?)`).bind(parentId,p!.id,time,time).run()).rejects.toThrow();
  });
  it('rejects successor HTTP requests without an enabled same-origin signed review context',async()=>{
    const url='https://staging.test/api/admin/publications/example/successor/confirm';
    const token='fixture-admin-token';const env={DB:db,ADMIN_API_TOKEN:token};
    const post=(headers:Record<string,string>)=>new Request(url,{method:'POST',headers:{Authorization:`Bearer ${token}`,'content-type':'application/json',...headers},body:JSON.stringify({proposalId:'p'})});
    expect((await handleAdminRequest(post({Origin:'https://staging.test'}),env,clock)).status).toBe(503);
    expect((await handleAdminRequest(post({Origin:'https://evil.invalid'}),{...env,REVIEW_APPROVAL_ENABLED:'true'},clock)).status).toBe(403);
    expect((await handleAdminRequest(post({Origin:'https://staging.test'}),{...env,REVIEW_APPROVAL_ENABLED:'true'},clock)).status).toBe(401);
  });
  it('cannot resume a source via admin API despite verified status or deployment flags',async()=>{
    await db.prepare("UPDATE source_profiles SET enabled=0 WHERE id='agency'").run();
    const response=await handleAdminRequest(new Request('https://staging.test/api/admin/sources/agency/resume',{method:'POST',headers:{Authorization:'Bearer fixture-admin-token'}}),
      {DB:db,ADMIN_API_TOKEN:'fixture-admin-token',SOURCE_POLL_DEPLOYMENT_VERIFIED:'true',SOURCE_POLL_CONSUMER_ENABLED:'true'},clock);
    expect(response.status).toBe(503);expect(await response.json()).toEqual({error:'SOURCE_COLLECTION_HARD_HOLD'});
    expect(await db.prepare("SELECT enabled FROM source_profiles WHERE id='agency'").first()).toEqual({enabled:0});
  });
  it('invalidates pending approval before publication when a source version changes',async()=>{
    await seed();const id=await intent();
    await db.prepare(`INSERT INTO source_version_events(id,source_id,update_id,event_type,previous_hash,observed_hash,evidence_ref,actor_id,observed_at) VALUES('event-1','agency','update-1','modified',?,?, 'CASE-1111','cf-access:reviewer',?)`).bind('a'.repeat(64),'b'.repeat(64),time).run();
    let calls=0;expect(await deliverReviewedPublication(db,id,{async sendText(){calls++;return {kind:'sent' as const,messageId:22};}},clock)).toBe('not_claimed');
    expect(calls).toBe(0);expect((await row(id))?.state).toBe('pending');
    expect(await db.prepare("SELECT verification_status FROM exam_updates WHERE id='update-1'").first()).toEqual({verification_status:'DEGRADED'});
  });
  it('serializes withdrawal against a claim; never treats a later withdrawal as proof a send stopped',async()=>{
    await seed();const id=await intent();let calls=0;
    const [_,result]=await Promise.all([
      db.prepare(`INSERT INTO source_version_events(id,source_id,update_id,event_type,evidence_ref,actor_id,observed_at) VALUES('event-2','agency','update-1','withdrawn','CASE-2222','cf-access:reviewer',?)`).bind(time).run(),
      deliverReviewedPublication(db,id,{async sendText(){calls++;return {kind:'sent' as const,messageId:22};}},clock),
    ]);
    expect((result==='not_claimed' && calls===0)||(result==='sent' && calls===1)).toBe(true);
    expect(await deliverReviewedPublication(db,id,sender,clock)).toBe('not_claimed');
  });
  it('shares the twenty-attempt daily cap atomically between original and successor claims',async()=>{
    await seed(1);const parentId=await intent();const auth={assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:reviewer-2'})};
    await cancelPendingPublication({db,publicationId:parentId,reason:'source_changed',...auth,now:clock});
    expect(await proposeSuccessor({db,parentId,...auth,now:clock,contentHash:'1'.padStart(64,'0'),textHash:await hash(text),sourceUrl:'https://agency.gov.in/notice',reviewedText:text,evidenceRef:'CASE-7200'})).toBe('recorded');
    const p=await db.prepare('SELECT id FROM publication_successor_proposals WHERE parent_id=?').bind(parentId).first<{id:string}>();
    expect(await confirmSuccessor({db,parentId,proposalId:p!.id,assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:approver-3'}),now:clock})).toBe('recorded');
    const child=await db.prepare('SELECT id FROM publication_successors WHERE parent_id=?').bind(parentId).first<{id:string}>();
    for(let n=2;n<=20;n++){await seed(n);const original=await intent(`review-${n}`);expect(await deliverReviewedPublication(db,original,sender,clock)).toBe('sent');}
    await seed(21);const last=await intent('review-21');let calls=0;
    const mock={async sendText(){calls++;return {kind:'sent' as const,messageId:99};}};
    const results=await Promise.all([deliverSuccessor(db,child!.id,mock,clock),deliverReviewedPublication(db,last,mock,clock)]);
    expect(results.sort()).toEqual(['not_claimed','sent']);expect(calls).toBe(1);
  });
  it('allows irreversible cancellation of a pending successor, fencing concurrent claim and no retry',async()=>{
    await seed();const parentId=await intent();const auth={assertion:'fixture',verifyReviewer:async()=>({actorId:'cf-access:reviewer-2'})};
    await cancelPendingPublication({db,publicationId:parentId,reason:'source_changed',...auth,now:clock});
    expect(await proposeSuccessor({db,parentId,...auth,now:clock,contentHash:'1'.padStart(64,'0'),textHash:await hash(text),sourceUrl:'https://agency.gov.in/notice',reviewedText:text,evidenceRef:'CASE-7000'})).toBe('recorded');
    const p=await db.prepare('SELECT id FROM publication_successor_proposals WHERE parent_id=?').bind(parentId).first<{id:string}>();
    const independent=async()=>({actorId:'cf-access:approver-3'});
    expect(await confirmSuccessor({db,parentId,proposalId:p!.id,assertion:'fixture',verifyReviewer:independent,now:clock})).toBe('recorded');
    const child=await db.prepare('SELECT id FROM publication_successors WHERE parent_id=?').bind(parentId).first<{id:string}>();let calls=0;
    const [cancel,delivery]=await Promise.all([cancelSuccessor({db,successorId:child!.id,reason:'source_changed',...auth,now:clock}),deliverSuccessor(db,child!.id,{async sendText(){calls++;return {kind:'unknown' as const};}},clock)]);
    expect((cancel==='recorded' && delivery==='not_claimed' && calls===0)||(cancel==='conflict' && delivery==='unknown' && calls===1)).toBe(true);
    expect(await deliverSuccessor(db,child!.id,sender,clock)).toBe('not_claimed');
  });
  it('serializes cancellation against claim; never cancels a sent or ambiguous attempt',async()=>{
    await seed();const id=await intent();const auth=await verifiedToken();let calls=0;
    const slowSender={async sendText(){calls++;return {kind:'unknown' as const};}};
    const [cancel,delivery]=await Promise.all([cancelPendingPublication({db,publicationId:id,reason:'incorrect_content',...auth,now:clock}),deliverReviewedPublication(db,id,slowSender,clock)]);
    expect((cancel==='cancelled' && delivery==='not_claimed' && calls===0) ||
      (cancel==='not_pending_or_already_cancelled' && delivery==='unknown' && calls===1)).toBe(true);
    if(delivery==='unknown')expect(await cancelPendingPublication({db,publicationId:id,reason:'incorrect_content',...auth,now:clock})).toBe('not_pending_or_already_cancelled');
  });
});

describe('source authority fences in local D1 (mock sender only)',()=>{
  const at=new Date('2098-12-01T00:00:00.000Z');const stamp=at.toISOString();
  beforeEach(async()=>{
    mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("local")}}',d1Databases:['DB']}));
    db=await mf.getD1Database('DB') as unknown as AtomicDatabase;
    for(const file of ['0001_initial_schema.sql','0002_job_indexes.sql','0003_approval_system.sql','0004_transactional_outbox.sql','0005_source_intelligence.sql','0006_orchestration_and_telegram.sql','0008_publication_journal.sql','0009_publication_observations.sql','0011_publication_cancellations.sql','0012_publication_resolutions.sql','0014_publication_rereviews.sql','0015_publication_successors.sql','0016_source_lifecycle_and_audit.sql','0017_source_authority_fences.sql','0018_publication_integrity.sql','0019_publication_journal_insert_state_guard.sql'])
      for(const sql of statements(readFileSync(`apps/cloudflare/migrations/${file}`,'utf8')))await db.prepare(sql).run();
    await db.prepare(`INSERT INTO source_profiles(id,organization,jurisdiction,official_domain,verification_status,enabled,sections_json,last_verified_at,created_at,updated_at)
      VALUES('agency','Agency','central','agency.gov.in','VERIFIED',1,?,?,?,?)`).bind(JSON.stringify({notices:{status:'VERIFIED',url:'https://agency.gov.in/notice',evidence:'fixture'}}),stamp,stamp,stamp).run();
    await db.prepare(`INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,content_hash,deduplication_key,source_adapter_id,created_at,updated_at)
      VALUES('u','agency','Agency','Exam','notice','Title','https://agency.gov.in/notice',?,?,'VERIFICATION_PENDING',1,?,'dedup','adapter',?,?)`).bind(stamp,stamp,'a'.repeat(64),stamp,stamp).run();
    await db.prepare(`INSERT INTO source_rights_evidence VALUES('e','agency','agency.gov.in','OWNER-REF','TERMS-REF','CRAWL-REF','allowed','allowed','allowed','allowed','cf-access:owner',?,'2098-12-01T01:00:00.000Z')`).bind(stamp).run();
    await db.prepare("INSERT INTO source_fetch_permissions VALUES('e','allowed','cf-access:owner',?)").bind(stamp).run();
    await db.prepare("INSERT INTO source_version_events VALUES('v','agency','u','baseline',NULL,?,'CASE-1234','cf-access:owner',?)").bind('b'.repeat(64),stamp).run();
    await db.prepare("UPDATE exam_updates SET verification_status='VERIFIED',approved_by='cf-access:reviewer',approved_at=? WHERE id='u'").bind(stamp).run();
    await db.prepare("INSERT INTO approvals VALUES('a','exam_update','u','approved','cf-access:reviewer',?,?)").bind(stamp,stamp).run();
    await db.prepare("INSERT INTO publication_reviews VALUES('r','u',?,'https://agency.gov.in/notice','cf-access:reviewer',?,?,?,NULL)").bind('a'.repeat(64),text,await hash(text),stamp).run();
    await db.prepare("INSERT INTO publication_journal(id,exam_update_id,review_id,destination,state,created_at,updated_at) VALUES('j','u','r','@examupdatehub1','pending',?,?)").bind(stamp,stamp).run();
  });
  afterEach(async()=>{if(mf)await mf.dispose();});
  it('blocks an expired authority inside the actual journal claim without invoking the mock sender',async()=>{
    let calls=0;const fake={async sendText(){calls++;return {kind:'sent' as const,messageId:22};}};
    await expect(deliverReviewedPublication(db,'j',fake,new Date('2098-12-01T01:00:00.000Z'))).rejects.toThrow();
    expect(calls).toBe(0);expect((await row('j'))?.state).toBe('pending');
  });
  it('expires rights through a safety-only sweep and records an immutable audit',async()=>{
    const expired=new Date('2098-12-01T01:00:00.000Z');
    expect(await reconcileExpiredSourceRights({db,enabled:false,now:expired})).toBe(0);
    expect(await reconcileExpiredSourceRights({db,enabled:true,now:expired})).toBeGreaterThan(0);
    expect(await db.prepare("SELECT enabled,verification_status FROM source_profiles WHERE id='agency'").first()).toEqual({enabled:0,verification_status:'DEGRADED'});
    expect(await db.prepare("SELECT verification_status FROM exam_updates WHERE id='u'").first()).toEqual({verification_status:'DEGRADED'});
    expect(await db.prepare("SELECT actor_id FROM audit_logs WHERE action='source_rights_expired'").first()).toEqual({actor_id:'rights_reconciler'});
    expect(await reconcileExpiredSourceRights({db,enabled:true,now:expired})).toBe(0);
  });
  it('allows the existing journal to claim once when its fixture authority is current',async()=>{
    let calls=0;const fake={async sendText(){calls++;return {kind:'sent' as const,messageId:22};}};
    const results=await Promise.all([deliverReviewedPublication(db,'j',fake,at),deliverReviewedPublication(db,'j',fake,at)]);
    expect(results.sort()).toEqual(['not_claimed','sent']);expect(calls).toBe(1);
  });
  it('phase8: direct INSERT state forgery is rejected by migration 0019 while the legitimate pending intent stays valid',async()=>{
    const stamp=new Date('2098-12-01T01:00:00.000Z').toISOString();
    await expect(db.prepare(`INSERT INTO publication_journal(id,exam_update_id,review_id,destination,state,claim_token,claimed_at,claim_day,external_message_id,outcome_code,created_at,updated_at)
      VALUES('forged','u','r','@examupdatehub1','sent','forged-token',?,?,'2098-12-01','9','TELEGRAM_CONFIRMED',?,?)`)
      .bind(stamp,stamp,stamp,stamp).run()).rejects.toThrow();
    expect(await db.prepare("SELECT state FROM publication_journal WHERE id='forged'").first()).toBeNull();
    await expect(db.prepare(`INSERT INTO publication_journal(id,exam_update_id,review_id,destination,state,outcome_code,created_at,updated_at)
      VALUES('forged2','u','r','@examupdatehub1','pending','FORGED_OUTCOME',?,?)`)
      .bind(stamp,stamp).run()).rejects.toThrow();
    expect(await db.prepare("SELECT state FROM publication_journal WHERE id='forged2'").first()).toBeNull();
    expect(await db.prepare('SELECT count(*) AS n FROM publication_journal').first()).toEqual({n:1});
    expect((await row('j'))?.state).toBe('pending');
    expect((await row('j'))?.claim_token ?? null).toBeNull();
  });
});
