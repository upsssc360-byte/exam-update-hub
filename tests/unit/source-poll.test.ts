// Behavioral fixtures only: the real immutable hold is tested separately in phase3-egress-hold.test.ts.
vi.mock('../../apps/cloudflare/src/collection/source_hold',()=>({requireSourceCollectionReady:()=>{}}));
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import { pollReviewedSource, sectionFor } from '../../apps/cloudflare/src/collection/source_poll';
import { consumeQueueJob, PermanentJobError } from '../../apps/cloudflare/src/queue/consumer';
import { enqueueSourceIntelligenceJob } from '../../apps/cloudflare/src/outbox/source_jobs';
import { dispatchOne } from '../../apps/cloudflare/src/outbox/dispatcher';
import type { QueueMessage } from '../../apps/cloudflare/src/queue/message';
import worker, { consumeSourceQueue } from '../../apps/cloudflare/src/index';
import { handleScheduledTick } from '../../apps/cloudflare/src/scheduler/orchestrator';
import { createJobWithOutbox } from '../../apps/cloudflare/src/outbox/create';
import { approveReviewedText } from '../../apps/cloudflare/src/security/reviewer_approval';
import { deliverReviewedPublication } from '../../apps/cloudflare/src/telegram/durable_journal';
let mf:Miniflare;let db:AtomicDatabase;
const time='2026-12-01T00:00:00.000Z';const now=new Date(time);
const valid={sourceId:'agency',targetId:'latest_notices',dryRun:true};
const section={status:'VERIFIED',url:'https://agency.gov.in/notices',evidence:'fixture review',extractionMethod:'html',crawlAllowed:true,expectedMarker:'Notice Board'};
const html='<html><h1>Notice Board</h1><a href="/exam-2026.pdf">Recruitment examination notification for 2026</a><a href="https://evil.invalid/x">Recruitment exam notification from another site</a><a href="/foo?token=private">Recruitment examination notification another</a></html>';
function statements(source:string):string[]{let cur='',trigger=false;const result:string[]=[];for(const line of source.split('\n')){if(line.trim().startsWith('--'))continue;cur+=line+'\n';if(/^\s*CREATE TRIGGER\b/i.test(cur))trigger=true;if((!trigger&&/;\s*$/.test(line))||(trigger&&/END;\s*$/.test(line))){if(cur.trim())result.push(cur.trim());cur='';trigger=false;}}if(cur.trim())throw Error('bad migration');return result;}
async function count(table:string){return (await db.prepare(`SELECT count(*) AS n FROM ${table}`).first<{n:number}>())!.n;}
const okay=async()=>new Response(html,{status:200,headers:{'content-type':'text/html; charset=utf-8'}});
async function fixturePoll(database:AtomicDatabase,payload:string,at:Date,fetcher:Parameters<typeof pollReviewedSource>[4]):Promise<void> {
  const job=await enqueueSourceIntelligenceJob(database,{jobType:'source.poll',payload:valid,idempotencyKey:crypto.randomUUID()},at);
  await database.prepare("UPDATE jobs SET status='processing' WHERE id=?").bind(job.job.id).run();
  const token=crypto.randomUUID();
  await database.prepare('INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at) VALUES(?,?,?,?)')
    .bind(job.job.id,token,new Date(at.getTime()+60_000).toISOString(),at.toISOString()).run();
  await pollReviewedSource(database,payload,at,{jobId:job.job.id,token},fetcher);
}

describe('source.poll local D1 and mock HTTP transport',()=>{
  beforeEach(async()=>{
    mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("local")}}',d1Databases:['DB']}));
    db=await mf.getD1Database('DB') as unknown as AtomicDatabase;
    for(const file of ['0001_initial_schema.sql','0002_job_indexes.sql','0003_approval_system.sql','0004_transactional_outbox.sql','0005_source_intelligence.sql','0006_orchestration_and_telegram.sql'])
      for(const s of statements(readFileSync(`apps/cloudflare/migrations/${file}`,'utf8')))await db.prepare(s).run();
    await db.prepare(`INSERT INTO source_profiles(id,organization,jurisdiction,official_domain,sections_json,verification_status,last_verified_at,enabled,created_at,updated_at)
      VALUES('agency','Agency','central','agency.gov.in',?,'VERIFIED',?,1,?,?)`).bind(JSON.stringify({latest_notices:section}),time,time,time).run();
  });
  afterEach(async()=>{vi.unstubAllGlobals();if(mf)await mf.dispose();});
  it('rejects loopback and numeric IP source configurations before any source request',async()=>{
    for(const host of ['127.0.0.1','10.1.2.3','169.254.169.254','localhost']) {
      const bad={...section,url:`https://${host}/notices`};
      expect(sectionFor(JSON.stringify({latest_notices:bad}),'latest_notices',host)).toBeNull();
    }
    await db.prepare("UPDATE source_profiles SET official_domain=?,sections_json=? WHERE id='agency'")
      .bind('127.0.0.1',JSON.stringify({latest_notices:{...section,url:'https://127.0.0.1/notices'}})).run();
    let calls=0;
    await expect(fixturePoll(db,JSON.stringify(valid),now,async()=>{calls++;return okay();})).rejects.toThrow();
    expect(calls).toBe(0);expect(await count('exam_updates')).toBe(0);
  });
  it('schedules reviewed sections once per hour and does not dispatch unrelated jobs',async()=>{
    await createJobWithOutbox(db,{jobType:'foundation.noop',payload:{},idempotencyKey:'unrelated'},now);
    const messages:QueueMessage[]=[];const queue={async send(m:QueueMessage){messages.push(m);}};
    const gate={db,queue,now,reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true};
    const first=await handleScheduledTick(gate);expect(first.executed).toBe(true);expect(first.dispatched).toBe(1);
    const second=await handleScheduledTick(gate);expect(second.dispatched).toBe(0);expect(messages).toHaveLength(1);
    const job=await db.prepare('SELECT job_type FROM jobs WHERE id=?').bind(messages[0].jobId).first();expect(job).toEqual({job_type:'source.poll'});
    const pending=await db.prepare("SELECT count(*) AS n FROM outbox_events e JOIN jobs j ON e.job_id=j.id WHERE j.job_type='foundation.noop' AND e.status='pending'").first<{n:number}>();expect(pending?.n).toBe(1);
  });
  it('never performs a direct origin fetch when the trusted egress binding is absent',async()=>{
    const messages:QueueMessage[]=[];const queue={async send(m:QueueMessage){messages.push(m);}};
    await handleScheduledTick({db,queue,now,reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true});
    let fetches=0,acks=0,retries=0;vi.stubGlobal('fetch',async()=>{fetches++;return okay();});
    await consumeSourceQueue({messages:[{body:messages[0],ack(){acks++;},retry(){retries++;}}]},
      {DB:db,SOURCE_POLL_CONSUMER_ENABLED:'true',SOURCE_POLL_DEPLOYMENT_VERIFIED:'true'});
    expect({fetches,acks,retries}).toEqual({fetches:0,acks:0,retries:1});
    expect(await db.prepare('SELECT status FROM jobs WHERE id=?').bind(messages[0].jobId).first()).toEqual({status:'pending'});
  });
  it('keeps the deployed Worker queue hard-disabled even if every flag and an egress binding are set',async()=>{
    let fetches=0,acks=0,retries=0;
    await worker.queue({messages:[{body:{},ack(){acks++;},retry(){retries++;}}]},
      {DB:db,SOURCE_EGRESS:{async fetch(){fetches++;return okay();}},SOURCE_POLL_CONSUMER_ENABLED:'true',SOURCE_POLL_DEPLOYMENT_VERIFIED:'true'});
    expect({fetches,acks,retries}).toEqual({fetches:0,acks:0,retries:1});
  });
  it('runs the internal mock queue primitive into pending human review',async()=>{
    const messages:QueueMessage[]=[];const queue={async send(m:QueueMessage){messages.push(m);}};
    const tick=await handleScheduledTick({db,queue,now,reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true});
    expect(tick).toMatchObject({executed:true,dispatched:1});expect(messages).toHaveLength(1);
    let fetches=0,acks=0,retries=0;
    vi.stubGlobal('fetch',async()=>{fetches++;return okay();});
    await consumeSourceQueue({messages:[{body:messages[0],ack(){acks++;},retry(){retries++;}}]},
      {DB:db,SOURCE_EGRESS:{fetch:(req:Request)=>fetch(req)},SOURCE_POLL_CONSUMER_ENABLED:'true',JOBS_DLQ:{async send(){throw Error('unexpected DLQ');}}});
    expect({fetches,acks,retries}).toEqual({fetches:1,acks:1,retries:0});
    expect(await db.prepare('SELECT status FROM jobs WHERE id=?').bind(messages[0].jobId).first()).toEqual({status:'completed'});
    expect(await db.prepare('SELECT verification_status,approved_by FROM exam_updates').first())
      .toEqual({verification_status:'VERIFICATION_PENDING',approved_by:null});
    expect(await db.prepare('SELECT approval_status FROM approvals').first()).toEqual({approval_status:'pending'});
    expect(await count('deliveries')).toBe(0);
  });
  it('links scheduled discovery, authenticated-review fixture and journal delivery without duplicate sends',async()=>{
    for(const file of ['0008_publication_journal.sql','0011_publication_cancellations.sql','0014_publication_rereviews.sql','0015_publication_successors.sql'])
      for(const sql of statements(readFileSync(`apps/cloudflare/migrations/${file}`,'utf8')))await db.prepare(sql).run();
    const messages:QueueMessage[]=[];const queue={async send(m:QueueMessage){messages.push(m);}};
    expect((await handleScheduledTick({db,queue,now,reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true})).executed).toBe(true);
    vi.stubGlobal('fetch',async()=>okay());let acks=0;
    await consumeSourceQueue({messages:[{body:messages[0],ack(){acks++;},retry(){throw Error('unexpected retry');}}]},
      {DB:db,SOURCE_EGRESS:{fetch:(req:Request)=>fetch(req)},SOURCE_POLL_CONSUMER_ENABLED:'true',JOBS_DLQ:{async send(){throw Error('unexpected DLQ');}}});
    expect(acks).toBe(1);
    const update=await db.prepare('SELECT id,content_hash,official_source_url FROM exam_updates').first<{id:string;content_hash:string;official_source_url:string}>();
    expect(update).not.toBeNull();const reviewed='सत्यापित भर्ती सूचना: आधिकारिक वेबसाइट पर विवरण देखें।';
    const review=await approveReviewedText({db,updateId:update!.id,expectedContentHash:update!.content_hash,expectedSourceUrl:update!.official_source_url,
      reviewedText:reviewed,assertion:'local-fixture',verifyReviewer:async()=>({actorId:'cf-access:fixture-reviewer'}),now:new Date()});
    expect(review.kind).toBe('approved');
    const publication=await db.prepare('SELECT id,state FROM publication_journal').first<{id:string;state:string}>();
    expect(publication?.state).toBe('pending');let sends=0;
    const sender={async sendText(destination:string,text:string){sends++;expect(destination).toBe('@examupdatehub1');expect(text).toBe(reviewed);return {kind:'sent' as const,messageId:77};}};
    expect(await deliverReviewedPublication(db,publication!.id,sender,new Date())).toBe('sent');
    expect(await deliverReviewedPublication(db,publication!.id,sender,new Date())).toBe('not_claimed');expect(sends).toBe(1);
    expect(await db.prepare('SELECT state,external_message_id FROM publication_journal').first()).toEqual({state:'sent',external_message_id:'77'});
  });
  it('records no reviewed sources as a failed tick instead of a green success',async()=>{
    await db.prepare("UPDATE source_profiles SET enabled=0 WHERE id='agency'").run();
    const result=await handleScheduledTick({db,queue:{async send(){}},now,reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true});
    expect(result).toMatchObject({executed:false,reason:'NO_REVIEWED_SOURCES',issues:1});
    expect(await db.prepare('SELECT status FROM scheduler_runs').first()).toEqual({status:'failed'});
  });
  it('fails a tick and audits when an earlier source job is dead-lettered',async()=>{
    const old=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{sourceId:'agency',targetId:'latest_notices'},idempotencyKey:'old-dead'},now);
    await db.prepare("UPDATE jobs SET status='processing' WHERE id=?").bind(old.job.id).run();
    await db.prepare("UPDATE jobs SET status='dead_letter' WHERE id=?").bind(old.job.id).run();
    const result=await handleScheduledTick({db,queue:{async send(){}},now,reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true});
    expect(result).toMatchObject({executed:false,reason:'SOURCE_POLL_UNRESOLVED_FAILURES',issues:1});
    expect(await db.prepare('SELECT status FROM scheduler_runs').first()).toEqual({status:'failed'});
    const log=await db.prepare("SELECT result,metadata_json FROM audit_logs WHERE action='scheduler_degraded'").first<{result:string;metadata_json:string}>();
    expect(log?.result).toBe('failed');expect(JSON.parse(log!.metadata_json)).toEqual({reason:'SOURCE_POLL_UNRESOLVED_FAILURES',jobIssue:true,outboxIssue:false});
    expect((await db.prepare('SELECT status FROM jobs WHERE id=?').bind(old.job.id).first<{status:string}>())?.status).toBe('dead_letter');
    expect(await count('jobs')).toBe(1); // No new poll is queued while a terminal failure is unresolved.
  });
  it('reports a long-dispatched source job without treating unrelated jobs as source failures',async()=>{
    const old=new Date(now.getTime()-600_000);
    const source=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{sourceId:'agency',targetId:'latest_notices'},idempotencyKey:'old-dispatched'},old);
    await dispatchOne(db,{async send(){}},()=>old,undefined,'source.poll');
    const result=await handleScheduledTick({db,queue:{async send(){}},now,reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true});
    expect(result).toMatchObject({executed:false,reason:'SOURCE_POLL_UNRESOLVED_FAILURES',issues:1});
    expect((await db.prepare('SELECT status FROM jobs WHERE id=?').bind(source.job.id).first<{status:string}>())?.status).toBe('pending');
    const log=await db.prepare("SELECT metadata_json FROM audit_logs WHERE action='scheduler_degraded'").first<{metadata_json:string}>();
    expect(JSON.parse(log!.metadata_json)).toEqual({reason:'SOURCE_POLL_UNRESOLVED_FAILURES',jobIssue:false,outboxIssue:true});
  });
  it('detects a dead-lettered source outbox event without mutating it',async()=>{
    const old=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{sourceId:'agency',targetId:'latest_notices'},idempotencyKey:'old-outbox-dead'},now);
    await db.prepare("UPDATE outbox_events SET status='dead_letter' WHERE job_id=?").bind(old.job.id).run();
    const result=await handleScheduledTick({db,queue:{async send(){}},now,reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true});
    expect(result).toMatchObject({executed:false,reason:'SOURCE_POLL_UNRESOLVED_FAILURES',issues:1});
    expect((await db.prepare('SELECT status FROM outbox_events WHERE job_id=?').bind(old.job.id).first<{status:string}>())?.status).toBe('dead_letter');
    expect(await count('jobs')).toBe(1);
  });
  it('detects a stale processing source job without a lease',async()=>{
    const old=new Date(now.getTime()-600_000);
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{sourceId:'agency',targetId:'latest_notices'},idempotencyKey:'stuck-processing'},old);
    await db.prepare("UPDATE jobs SET status='processing',started_at=? WHERE id=?").bind(old.toISOString(),job.job.id).run();
    await db.prepare("UPDATE outbox_events SET status='dead_letter' WHERE job_id=?").bind(job.job.id).run();
    const result=await handleScheduledTick({db,queue:{async send(){}},now,reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true});
    expect(result).toMatchObject({executed:false,reason:'SOURCE_POLL_UNRESOLVED_FAILURES',issues:2});
    expect((await db.prepare('SELECT status FROM jobs WHERE id=?').bind(job.job.id).first<{status:string}>())?.status).toBe('processing');
  });
  it('still recovers an expired dispatch lease instead of treating it as a terminal blocker',async()=>{
    await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:valid,idempotencyKey:'recoverable-outbox'},now);
    await db.prepare("UPDATE outbox_events SET status='leased',lease_owner='old',lease_expires_at=? WHERE status='pending'")
      .bind(new Date(now.getTime()+60_000).toISOString()).run();
    const later=new Date(now.getTime()+61_000);const messages:QueueMessage[]=[];
    const result=await handleScheduledTick({db,queue:{async send(m){messages.push(m);}},now:later,
      reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true});
    expect(result.executed).toBe(true);expect(result.recovered).toBe(1);expect(messages.length).toBeGreaterThan(0);
  });
  it('does not report unrelated dead-lettered jobs as source failures',async()=>{
    const unrelated=await createJobWithOutbox(db,{jobType:'foundation.noop',payload:{},idempotencyKey:'unrelated-dead'},now);
    await db.prepare("UPDATE jobs SET status='processing' WHERE id=?").bind(unrelated.job.id).run();
    await db.prepare("UPDATE jobs SET status='dead_letter' WHERE id=?").bind(unrelated.job.id).run();
    const result=await handleScheduledTick({db,queue:{async send(){}},now,reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true});
    expect(result).toMatchObject({executed:true,reason:'SOURCE_POLL_TICK_COMPLETE',issues:0});
  });
  it('does not schedule while any runtime safety gate is missing',async()=>{
    const result=await handleScheduledTick({db,queue:{async send(){}},now,reviewedSourcePollingEnabled:true,consumerEnabled:true});
    expect(result).toMatchObject({executed:false,reason:'SOURCE_POLL_SAFETY_HOLD'});expect(await count('jobs')).toBe(0);
  });
  it('consumes the actual Worker Queue event once and acknowledges duplicates',async()=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{sourceId:'agency',targetId:'latest_notices'},idempotencyKey:'poll-queue-test'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    let sends=0;vi.stubGlobal('fetch',async()=>{sends++;return okay();});let acks=0,retries=0;
    const message={body:messages[0],ack(){acks++;},retry(){retries++;}};
    await consumeSourceQueue({messages:[message]},{DB:db,SOURCE_EGRESS:{fetch:(req:Request)=>fetch(req)},SOURCE_POLL_CONSUMER_ENABLED:'true'});
    await consumeSourceQueue({messages:[message]},{DB:db,SOURCE_EGRESS:{fetch:(req:Request)=>fetch(req)},SOURCE_POLL_CONSUMER_ENABLED:'true'});
    expect({acks,retries,sends}).toEqual({acks:2,retries:0,sends:1});
    const state=await db.prepare('SELECT status FROM jobs WHERE id=?').bind(job.job.id).first();expect(state).toEqual({status:'completed'});
    expect(await count('approvals')).toBe(1);
  });
  it('fails closed if consumer is not explicitly enabled',async()=>{
    let retries=0,acks=0;const msg={body:{},ack(){acks++;},retry(){retries++;}};
    await consumeSourceQueue({messages:[msg]},{DB:db});expect({acks,retries}).toEqual({acks:0,retries:1});
  });
  it('records repeated transient failures then dead-letters the job in D1',async()=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{sourceId:'agency',targetId:'latest_notices'},idempotencyKey:'poll-fail'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    vi.stubGlobal('fetch',async()=>new Response(null,{status:503}));let acks=0,retries=0;const deadLetters:unknown[]=[];
    const message={body:messages[0],ack(){acks++;},retry(){retries++;}};
    const env={DB:db,SOURCE_EGRESS:{fetch:(req:Request)=>fetch(req)},SOURCE_POLL_CONSUMER_ENABLED:'true',JOBS_DLQ:{async send(x:unknown){deadLetters.push(x);}}};
    for(let n=0;n<3;n++)await consumeSourceQueue({messages:[message]},env);
    expect({acks,retries}).toEqual({acks:1,retries:2});
    expect(deadLetters).toEqual([{schemaVersion:1,kind:'job.dead_letter',jobId:job.job.id,eventId:messages[0].eventId}]);
    expect(await db.prepare('SELECT status,attempts,error_code FROM jobs WHERE id=?').bind(job.job.id).first())
      .toEqual({status:'dead_letter',attempts:3,error_code:'HANDLER_RETRIES_EXHAUSTED'});
    expect(await count('source_snapshots')).toBe(3);
  });
  it('retries rather than losing a D1 dead letter when the DLQ binding is missing',async()=>{
    await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{sourceId:'agency',targetId:'latest_notices'},idempotencyKey:'poll-missing-dlq',maxAttempts:1},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    vi.stubGlobal('fetch',async()=>new Response(null,{status:503}));let acks=0,retries=0;
    const message={body:messages[0],ack(){acks++;},retry(){retries++;}};
    await consumeSourceQueue({messages:[message]},{DB:db,SOURCE_EGRESS:{fetch:(req:Request)=>fetch(req)},SOURCE_POLL_CONSUMER_ENABLED:'true'});
    await consumeSourceQueue({messages:[message]},{DB:db,SOURCE_EGRESS:{fetch:(req:Request)=>fetch(req)},SOURCE_POLL_CONSUMER_ENABLED:'true'});
    expect({acks,retries}).toEqual({acks:0,retries:2});
  });
  it('retries failed DLQ forwarding without polling the source again',async()=>{
    await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{sourceId:'agency',targetId:'latest_notices'},idempotencyKey:'poll-dlq-retry',maxAttempts:1},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    let fetches=0;vi.stubGlobal('fetch',async()=>{fetches++;return new Response(null,{status:503});});let acks=0,retries=0,dlqCalls=0;
    const message={body:messages[0],ack(){acks++;},retry(){retries++;}};
    const env={DB:db,SOURCE_EGRESS:{fetch:(req:Request)=>fetch(req)},SOURCE_POLL_CONSUMER_ENABLED:'true',JOBS_DLQ:{async send(){if(++dlqCalls===1)throw Error('unavailable');}}};
    await consumeSourceQueue({messages:[message]},env);await consumeSourceQueue({messages:[message]},env);
    expect({acks,retries,fetches,dlqCalls}).toEqual({acks:1,retries:1,fetches:1,dlqCalls:2});
  });
  it('does not recover an expired processing lease or change the existing job',async()=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{sourceId:'agency',targetId:'latest_notices'},idempotencyKey:'poll-expired'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    await db.prepare("INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at) VALUES(?,?,?,?)")
      .bind(job.job.id,'expired-token',new Date(now.getTime()+60_000).toISOString(),time).run();
    await db.prepare("UPDATE jobs SET status='processing',attempts=1,started_at=?,updated_at=? WHERE id=?").bind(time,time,job.job.id).run();
    const later=new Date(now.getTime()+61_000);let executions=0;
    const result=await consumeQueueJob(db,messages[0],later,{'source.poll':{async run(){executions++;}}});
    expect(result).toBe('retry');expect(executions).toBe(0);
    expect(await db.prepare('SELECT status,attempts FROM jobs WHERE id=?').bind(job.job.id).first()).toEqual({status:'processing',attempts:1});
    expect(await db.prepare('SELECT lease_token FROM job_processing_leases WHERE job_id=?').bind(job.job.id).first()).toEqual({lease_token:'expired-token'});
    expect(await count('exam_updates')).toBe(0);
  });
  it('recovers an expired source lease only with explicit opt-in and records an audit',async()=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:valid,idempotencyKey:'recover-on'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    await db.prepare('INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at) VALUES(?,?,?,?)')
      .bind(job.job.id,'old-token',new Date(now.getTime()+60_000).toISOString(),time).run();
    await db.prepare("UPDATE jobs SET status='processing',attempts=1,started_at=?,updated_at=? WHERE id=?").bind(time,time,job.job.id).run();
    const later=new Date(now.getTime()+61_000);let runs=0;
    const handlers={'source.poll':{async run(payload:string,lease:import('../../apps/cloudflare/src/queue/consumer').ProcessingLease){
      runs++;await pollReviewedSource(db,payload,later,lease,okay);
    }}};
    expect(await consumeQueueJob(db,messages[0],later,handlers,{allowSourceLeaseRecovery:true})).toBe('ack');
    expect(runs).toBe(1);expect(await count('exam_updates')).toBe(1);
    expect(await db.prepare('SELECT status,attempts FROM jobs WHERE id=?').bind(job.job.id).first()).toEqual({status:'completed',attempts:2});
    expect(await db.prepare("SELECT count(*) AS n FROM audit_logs WHERE action='source_lease_recovered' AND resource_id=?").bind(job.job.id).first()).toEqual({n:1});
  });
  it('does not recover an unexpired lease even when recovery is enabled',async()=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:valid,idempotencyKey:'recover-not-expired'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    await db.prepare('INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at) VALUES(?,?,?,?)')
      .bind(job.job.id,'old-token',new Date(now.getTime()+60_000).toISOString(),time).run();
    await db.prepare("UPDATE jobs SET status='processing',attempts=1 WHERE id=?").bind(job.job.id).run();
    let runs=0;const handlers={'source.poll':{async run(){runs++;}}};
    expect(await consumeQueueJob(db,messages[0],new Date(now.getTime()+59_000),handlers,{allowSourceLeaseRecovery:true})).toBe('retry');
    expect(runs).toBe(0);expect(await db.prepare('SELECT lease_token FROM job_processing_leases WHERE job_id=?').bind(job.job.id).first()).toEqual({lease_token:'old-token'});
    expect(await db.prepare("SELECT count(*) AS n FROM audit_logs WHERE action='source_lease_recovered'").first()).toEqual({n:0});
  });
  it('dead-letters an expired source lease when its attempt budget is exhausted',async()=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:valid,idempotencyKey:'recover-exhausted',maxAttempts:1},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    await db.prepare('INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at) VALUES(?,?,?,?)')
      .bind(job.job.id,'old-token',new Date(now.getTime()+60_000).toISOString(),time).run();
    await db.prepare("UPDATE jobs SET status='processing',attempts=1 WHERE id=?").bind(job.job.id).run();
    let runs=0;const handlers={'source.poll':{async run(){runs++;}}};
    expect(await consumeQueueJob(db,messages[0],new Date(now.getTime()+61_000),handlers,{allowSourceLeaseRecovery:true})).toBe('dead_letter');
    expect(runs).toBe(0);expect(await db.prepare('SELECT status,attempts,error_code FROM jobs WHERE id=?').bind(job.job.id).first())
      .toEqual({status:'dead_letter',attempts:1,error_code:'PROCESSING_LEASE_EXPIRED'});
    expect(await db.prepare('SELECT job_id FROM job_processing_leases WHERE job_id=?').bind(job.job.id).first()).toBeNull();
  });
  it('fences a surviving old handler after an opted-in recovery',async()=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:valid,idempotencyKey:'recover-survivor'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    let release!:()=>void,started!:()=>void;const blocked=new Promise<void>(resolve=>{release=resolve;});
    const running=new Promise<void>(resolve=>{started=resolve;});let runs=0;
    const handlers={'source.poll':{async run(payload:string,lease:import('../../apps/cloudflare/src/queue/consumer').ProcessingLease){
      const call=++runs;
      await pollReviewedSource(db,payload,now,lease,async()=>{if(call===1){started();await blocked;return new Response(null,{status:429});}return okay();});
    }}};
    const old=consumeQueueJob(db,messages[0],now,handlers);await running;
    expect(await consumeQueueJob(db,messages[0],new Date(now.getTime()+61_000),handlers,{allowSourceLeaseRecovery:true})).toBe('ack');
    release();expect(await old).toBe('retry');expect(runs).toBe(2);
    expect(await count('exam_updates')).toBe(1);expect(await count('approvals')).toBe(1);expect(await count('source_snapshots')).toBe(1);
    expect(await db.prepare("SELECT enabled,verification_status FROM source_profiles WHERE id='agency'").first()).toEqual({enabled:1,verification_status:'VERIFIED'});
    expect(await db.prepare('SELECT status,attempts FROM jobs WHERE id=?').bind(job.job.id).first()).toEqual({status:'completed',attempts:2});
  });
  it('allows only one claimant when two recovery attempts race',async()=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:valid,idempotencyKey:'recover-race'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    await db.prepare('INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at) VALUES(?,?,?,?)')
      .bind(job.job.id,'old-token',new Date(now.getTime()+60_000).toISOString(),time).run();
    await db.prepare("UPDATE jobs SET status='processing',attempts=1 WHERE id=?").bind(job.job.id).run();
    let release!:()=>void,started!:()=>void;const blocked=new Promise<void>(resolve=>{release=resolve;});
    const running=new Promise<void>(resolve=>{started=resolve;});let runs=0;
    const handlers={'source.poll':{async run(){runs++;started();await blocked;}}};const later=new Date(now.getTime()+61_000);
    const a=consumeQueueJob(db,messages[0],later,handlers,{allowSourceLeaseRecovery:true});
    const b=consumeQueueJob(db,messages[0],later,handlers,{allowSourceLeaseRecovery:true});
    expect(await Promise.race([a,b])).toBe('retry');await running;expect(runs).toBe(1);
    release();expect((await Promise.all([a,b])).sort()).toEqual(['ack','retry']);
    expect(await db.prepare("SELECT count(*) AS n FROM audit_logs WHERE action='source_lease_recovered' AND resource_id=?").bind(job.job.id).first()).toEqual({n:1});
  });
  it('does not recover expired leases of unrelated job types',async()=>{
    const job=await createJobWithOutbox(db,{jobType:'foundation.noop',payload:{},idempotencyKey:'unrelated-expired'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    await db.prepare('INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at) VALUES(?,?,?,?)')
      .bind(job.job.id,'other-token',new Date(now.getTime()+60_000).toISOString(),time).run();
    await db.prepare("UPDATE jobs SET status='processing',attempts=1 WHERE id=?").bind(job.job.id).run();
    let runs=0;
    expect(await consumeQueueJob(db,messages[0],new Date(now.getTime()+61_000),{'foundation.noop':{async run(){runs++;}}},{allowSourceLeaseRecovery:true})).toBe('retry');
    expect(runs).toBe(0);expect(await db.prepare('SELECT status,attempts FROM jobs WHERE id=?').bind(job.job.id).first()).toEqual({status:'processing',attempts:1});
    expect(await db.prepare('SELECT lease_token FROM job_processing_leases WHERE job_id=?').bind(job.job.id).first()).toEqual({lease_token:'other-token'});
  });
  it('rolls back every recovery mutation if lease deletion fails',async()=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:valid,idempotencyKey:'recover-rollback'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    await db.prepare('INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at) VALUES(?,?,?,?)')
      .bind(job.job.id,'old-token',new Date(now.getTime()+60_000).toISOString(),time).run();
    await db.prepare("UPDATE jobs SET status='processing',attempts=1 WHERE id=?").bind(job.job.id).run();
    await db.prepare("CREATE TRIGGER prevent_lease_delete BEFORE DELETE ON job_processing_leases BEGIN SELECT RAISE(ABORT, 'test rollback'); END").run();
    await expect(consumeQueueJob(db,messages[0],new Date(now.getTime()+61_000),{'source.poll':{async run(){}}},{allowSourceLeaseRecovery:true})).rejects.toThrow();
    expect(await db.prepare('SELECT status,attempts,error_code FROM jobs WHERE id=?').bind(job.job.id).first()).toEqual({status:'processing',attempts:1,error_code:null});
    expect(await db.prepare('SELECT lease_token FROM job_processing_leases WHERE job_id=?').bind(job.job.id).first()).toEqual({lease_token:'old-token'});
    expect(await db.prepare("SELECT count(*) AS n FROM audit_logs WHERE action='source_lease_recovered'").first()).toEqual({n:0});
  });
  it('requires all Worker recovery gates and a DLQ producer binding',async()=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:valid,idempotencyKey:'recover-worker-gates'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    await db.prepare('INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at) VALUES(?,?,?,?)')
      .bind(job.job.id,'old-token','2020-01-01T00:00:00.000Z','2020-01-01T00:00:00.000Z').run();
    await db.prepare("UPDATE jobs SET status='processing',attempts=1 WHERE id=?").bind(job.job.id).run();
    let acks=0,retries=0,fetches=0;vi.stubGlobal('fetch',async()=>{fetches++;return okay();});
    const message={body:messages[0],ack(){acks++;},retry(){retries++;}};
    const dlq={async send(){}};
    for(const gates of [
      {SOURCE_POLL_DEPLOYMENT_VERIFIED:'true',JOBS_DLQ:dlq},
      {SOURCE_POLL_LEASE_RECOVERY_ENABLED:'true',JOBS_DLQ:dlq},
      {SOURCE_POLL_LEASE_RECOVERY_ENABLED:'true',SOURCE_POLL_DEPLOYMENT_VERIFIED:'true'},
    ])await consumeSourceQueue({messages:[message]},{DB:db,SOURCE_EGRESS:{fetch:(req:Request)=>fetch(req)},SOURCE_POLL_CONSUMER_ENABLED:'true',...gates});
    expect({acks,retries,fetches}).toEqual({acks:0,retries:3,fetches:0});
    await consumeSourceQueue({messages:[message]},{DB:db,SOURCE_EGRESS:{fetch:(req:Request)=>fetch(req)},SOURCE_POLL_CONSUMER_ENABLED:'true',SOURCE_POLL_LEASE_RECOVERY_ENABLED:'true',SOURCE_POLL_DEPLOYMENT_VERIFIED:'true',JOBS_DLQ:dlq});
    expect({acks,retries,fetches}).toEqual({acks:1,retries:3,fetches:1});
    expect(await db.prepare('SELECT status,attempts FROM jobs WHERE id=?').bind(job.job.id).first()).toEqual({status:'completed',attempts:2});
  });
  it('does not start an overlapping handler when the first survives lease expiry',async()=>{
    await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{...valid},idempotencyKey:'poll-overlap'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    let release!:()=>void,started!:()=>void;
    const running=new Promise<void>(resolve=>{started=resolve;});
    const blocked=new Promise<void>(resolve=>{release=resolve;});
    let executions=0;
    const handlers={'source.poll':{async run(payload:string,lease:import('../../apps/cloudflare/src/queue/consumer').ProcessingLease){executions++;started();await blocked;await pollReviewedSource(db,payload,now,lease,okay);}}};
    const first=consumeQueueJob(db,messages[0],now,handlers);
    await running;
    const second=await consumeQueueJob(db,messages[0],new Date(now.getTime()+61_000),handlers);
    expect(second).toBe('retry');expect(executions).toBe(1);
    // A distinct later job for the same source must not run either.
    const later=new Date(now.getTime()+3_600_000);
    await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{...valid},idempotencyKey:'poll-next-hour'},later);
    await dispatchOne(db,{async send(m){messages.push(m);}},()=>later);
    expect(await consumeQueueJob(db,messages[1],later,handlers)).toBe('retry');expect(executions).toBe(1);
    release();expect(await first).toBe('ack');
    expect(await consumeQueueJob(db,messages[1],later,handlers)).toBe('ack');expect(executions).toBe(2);
    expect(await count('exam_updates')).toBe(1);expect(await count('approvals')).toBe(1);
  });
  it('serializes simultaneous claims of distinct source jobs',async()=>{
    const messages:QueueMessage[]=[];
    for(const key of ['parallel-a','parallel-b'])
      await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:{...valid},idempotencyKey:key},now);
    await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    let release!:()=>void,started!:()=>void;const blocked=new Promise<void>(resolve=>{release=resolve;});
    const running=new Promise<void>(resolve=>{started=resolve;});
    let executions=0;
    const handlers={'source.poll':{async run(){executions++;started();await blocked;}}};
    const one=consumeQueueJob(db,messages[0],now,handlers);
    const two=consumeQueueJob(db,messages[1],now,handlers);
    const early=await Promise.race([one,two]);await running;
    expect(early).toBe('retry');expect(executions).toBe(1);
    release();expect((await Promise.all([one,two])).sort()).toEqual(['ack','retry']);
    expect(executions).toBe(1);
  });
  it.each([
    ['successful page',()=>okay()],
    ['HTTP 429',async()=>new Response(null,{status:429})],
    ['structure drift',async()=>new Response('wrong',{headers:{'content-type':'text/html'}})],
    ['network error',async()=>{throw new Error('offline');}],
  ])('fences source writes if ownership changes during fetch: %s',async(_name,response)=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:valid,idempotencyKey:'fence-fetch'},now);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},()=>now);
    const handlers={'source.poll':{async run(payload:string,lease:import('../../apps/cloudflare/src/queue/consumer').ProcessingLease){
      await pollReviewedSource(db,payload,now,lease,async()=>{
        await db.prepare('UPDATE job_processing_leases SET lease_token=? WHERE job_id=?').bind('new-owner',job.job.id).run();
        return response();
      });
    }}};
    expect(await consumeQueueJob(db,messages[0],now,handlers)).toBe('retry');
    expect(await count('exam_updates')).toBe(0);expect(await count('approvals')).toBe(0);expect(await count('source_snapshots')).toBe(0);
    expect(await db.prepare("SELECT enabled,verification_status FROM source_profiles WHERE id='agency'").first()).toEqual({enabled:1,verification_status:'VERIFIED'});
    expect(await db.prepare('SELECT status,attempts FROM jobs WHERE id=?').bind(job.job.id).first()).toEqual({status:'processing',attempts:1});
    expect(await db.prepare('SELECT lease_token FROM job_processing_leases WHERE job_id=?').bind(job.job.id).first()).toEqual({lease_token:'new-owner'});
  });
  it('fences each notice batch independently when the token changes mid-ingest',async()=>{
    const job=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',payload:valid,idempotencyKey:'fence-batch'},now);
    await db.prepare("UPDATE jobs SET status='processing' WHERE id=?").bind(job.job.id).run();
    await db.prepare('INSERT INTO job_processing_leases(job_id,lease_token,lease_expires_at,created_at) VALUES(?,?,?,?)')
      .bind(job.job.id,'old-owner',new Date(now.getTime()+60_000).toISOString(),time).run();
    let batches=0;
    const guardedDb:AtomicDatabase={prepare:db.prepare.bind(db),async batch(statements){
      const result=await db.batch(statements);
      if(++batches===1)await db.prepare('UPDATE job_processing_leases SET lease_token=? WHERE job_id=?').bind('new-owner',job.job.id).run();
      return result;
    }};
    const two='<h1>Notice Board</h1>'+['first','second'].map(x=>`<a href="/${x}.pdf">Recruitment examination notification ${x} for 2026</a>`).join('');
    await expect(pollReviewedSource(guardedDb,JSON.stringify(valid),now,{jobId:job.job.id,token:'old-owner'},async()=>new Response(two,{headers:{'content-type':'text/html'}}))).rejects.toThrow();
    expect(await count('exam_updates')).toBe(1);expect(await count('approvals')).toBe(1);expect(await count('source_snapshots')).toBe(0);
    expect(await db.prepare('SELECT lease_token FROM job_processing_leases WHERE job_id=?').bind(job.job.id).first()).toEqual({lease_token:'new-owner'});
  });
  it('stores only official links pending approval and deduplicates retries',async()=>{
    let requests=0;const fetcher=async(req:Request)=>{requests++;expect(req.url).toBe(section.url);expect(req.redirect).toBe('manual');return okay();};
    await fixturePoll(db,JSON.stringify(valid),now,fetcher);await fixturePoll(db,JSON.stringify(valid),now,fetcher);
    expect(requests).toBe(2);expect(await count('exam_updates')).toBe(1);expect(await count('approvals')).toBe(1);
    expect(await db.prepare('SELECT verification_status,approved_by,official_source_url FROM exam_updates').first())
      .toEqual({verification_status:'VERIFICATION_PENDING',approved_by:null,official_source_url:'https://agency.gov.in/exam-2026.pdf'});
    expect((await db.prepare('SELECT approval_status FROM approvals').first<{approval_status:string}>())?.approval_status).toBe('pending');
  });
  it('does not mislabel a result notice as recruitment',async()=>{
    const resultHtml='<h1>Notice Board</h1><a href="/result.pdf">Examination result for all candidates 2026</a>';
    await fixturePoll(db,JSON.stringify(valid),now,async()=>new Response(resultHtml,{headers:{'content-type':'text/html'}}));
    expect(await db.prepare('SELECT category FROM exam_updates').first()).toEqual({category:'result'});
  });
  it('rejects missing explicit crawl permission before any fetch',async()=>{
    await db.prepare('UPDATE source_profiles SET sections_json=? WHERE id=?').bind(JSON.stringify({latest_notices:{...section,crawlAllowed:false}}),'agency').run();
    let calls=0;await expect(fixturePoll(db,JSON.stringify(valid),now,async()=>{calls++;return okay();})).rejects.toBeInstanceOf(PermanentJobError);
    expect(calls).toBe(0);expect(await count('exam_updates')).toBe(0);
  });
  it('blocks redirects and marks failures without following',async()=>{
    let calls=0;await expect(fixturePoll(db,JSON.stringify(valid),now,async()=>{calls++;return new Response(null,{status:302,headers:{location:'https://evil.invalid/'}});})).rejects.toBeInstanceOf(PermanentJobError);
    expect(calls).toBe(1);expect(await db.prepare('SELECT degraded_reason FROM source_snapshots').first()).toEqual({degraded_reason:'REDIRECT_BLOCKED'});
  });
  it('does not ingest source structure drift or provider 429 as success',async()=>{
    await expect(fixturePoll(db,JSON.stringify(valid),now,async()=>new Response('',{status:429,headers:{'Retry-After':'3600'}}))).rejects.toBeInstanceOf(PermanentJobError);
    expect(await db.prepare("SELECT enabled,verification_status,degraded_reason FROM source_profiles WHERE id='agency'").first())
      .toEqual({enabled:0,verification_status:'DEGRADED',degraded_reason:'HTTP_429'});
    let calls=0;await expect(fixturePoll(db,JSON.stringify(valid),now,async()=>{calls++;return okay();})).rejects.toBeInstanceOf(PermanentJobError);
    expect(calls).toBe(0);expect(await count('exam_updates')).toBe(0);expect(await count('source_snapshots')).toBe(1);
  });
  it('does not overwrite a new source review when an old request gets rate-limited',async()=>{
    await expect(fixturePoll(db,JSON.stringify(valid),now,async()=>{
      await db.prepare('UPDATE source_profiles SET sections_json=? WHERE id=?')
        .bind(JSON.stringify({latest_notices:{...section,evidence:'new independent review'}}),'agency').run();
      return new Response(null,{status:429});
    })).rejects.toBeInstanceOf(PermanentJobError);
    expect(await db.prepare("SELECT enabled,verification_status FROM source_profiles WHERE id='agency'").first())
      .toEqual({enabled:1,verification_status:'VERIFIED'});
  });
  it('disables a source whose approved structure has drifted',async()=>{
    await expect(fixturePoll(db,JSON.stringify(valid),now,async()=>new Response('unexpected',{headers:{'content-type':'text/html'}}))).rejects.toBeInstanceOf(PermanentJobError);
    expect(await db.prepare("SELECT enabled,verification_status,degraded_reason FROM source_profiles WHERE id='agency'").first())
      .toEqual({enabled:0,verification_status:'DEGRADED',degraded_reason:'STRUCTURE_MARKER_MISSING'});
  });
  it('pauses a truncated source rather than silently losing results after the first twenty',async()=>{
    const body='<h1>Notice Board</h1>'+Array.from({length:21},(_,i)=>`<a href="/notice-${i}.pdf">Recruitment examination notification number ${i} for 2026</a>`).join('');
    await expect(fixturePoll(db,JSON.stringify(valid),now,async()=>new Response(body,{headers:{'content-type':'text/html'}}))).rejects.toBeInstanceOf(PermanentJobError);
    expect(await count('exam_updates')).toBe(20);expect(await count('approvals')).toBe(20);
    expect(await db.prepare("SELECT enabled,verification_status,degraded_reason FROM source_profiles WHERE id='agency'").first())
      .toEqual({enabled:0,verification_status:'DEGRADED',degraded_reason:'ITEM_LIMIT_REACHED'});
    expect(await db.prepare('SELECT extraction_status,degraded_reason,items_discovered FROM source_snapshots').first())
      .toEqual({extraction_status:'degraded',degraded_reason:'ITEM_LIMIT_REACHED',items_discovered:20});
    let calls=0;await expect(fixturePoll(db,JSON.stringify(valid),now,async()=>{calls++;return okay();})).rejects.toBeInstanceOf(PermanentJobError);
    expect(calls).toBe(0);
  });
  it('rejects oversized content and degrades when source settings change during fetch',async()=>{
    await expect(fixturePoll(db,JSON.stringify(valid),now,async()=>new Response('x'.repeat(524289),{headers:{'content-type':'text/html'}}))).rejects.toThrow('BODY_READ_FAILED');
    await expect(fixturePoll(db,JSON.stringify(valid),now,async()=>{await db.prepare("UPDATE source_profiles SET enabled=0 WHERE id='agency'").run();return okay();})).rejects.toBeInstanceOf(PermanentJobError);
    expect(await count('exam_updates')).toBe(0);const snapshot=await db.prepare('SELECT degraded_reason FROM source_snapshots ORDER BY rowid DESC LIMIT 1').first();expect(snapshot).toEqual({degraded_reason:'SOURCE_CHANGED_DURING_FETCH'});
  });
  it('does not run unexpected payload or live mode',async()=>{
    for(const payload of [{...valid,dryRun:false},{...valid,targetId:'../../bad'},{...valid,extra:true}])
      await expect(fixturePoll(db,JSON.stringify(payload),now,okay)).rejects.toBeInstanceOf(PermanentJobError);
    expect(await count('source_snapshots')).toBe(0);
  });
});
