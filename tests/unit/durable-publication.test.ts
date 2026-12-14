import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { makeReviewerVerifier } from '../../apps/cloudflare/src/security/reviewer_identity';
import { handleAdminRequest, resetAdminRateLimitForTests } from '../../apps/cloudflare/src/admin/api';
import { approveReviewedText } from '../../apps/cloudflare/src/security/reviewer_approval';
import { recordObservedMessage } from '../../apps/cloudflare/src/telegram/reconciliation';
import { createReviewedTextTransport } from '../../apps/cloudflare/src/telegram/reviewed_text_transport';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import { enqueueReviewedPublication, deliverReviewedPublication, markOneStalePublicationUnknown } from '../../apps/cloudflare/src/telegram/durable_journal';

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
    for (const file of ['0001_initial_schema.sql','0002_job_indexes.sql','0003_approval_system.sql','0004_transactional_outbox.sql','0005_source_intelligence.sql','0008_publication_journal.sql','0009_publication_observations.sql'])
      for (const statement of statements(readFileSync(`apps/cloudflare/migrations/${file}`,'utf8'))) await db.prepare(statement).run();
    await db.prepare(`INSERT INTO source_profiles(id,organization,jurisdiction,official_domain,verification_status,enabled,sections_json,last_verified_at,created_at,updated_at)
      VALUES('agency','Agency','central','agency.gov.in','VERIFIED',1,?,?,?,?)`).bind(
        JSON.stringify({notices:{status:'VERIFIED',url:'https://agency.gov.in/notice',evidence:'reviewed fixture'}}),time,time,time).run();
  });
  afterEach(async()=>{if(mf) await mf.dispose();});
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
