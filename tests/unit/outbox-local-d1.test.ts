import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { createJobWithOutbox, type AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import { dispatchOne, recoverOneExpired } from '../../apps/cloudflare/src/outbox/dispatcher';
import { consumeNoop, PermanentJobError } from '../../apps/cloudflare/src/queue/consumer';
import { inspectReconciliation } from '../../apps/cloudflare/src/outbox/reconcile';
import type { QueueMessage } from '../../apps/cloudflare/src/queue/message';
import type { DbStatement } from '../../apps/cloudflare/src/repositories/jobs';

let mf: Miniflare;
let db: AtomicDatabase;
let clock: Date;
const request = {jobType:'foundation.noop',payload:{},idempotencyKey:'safe-key'};
const now = () => clock;
const sql = (s: string) => db.prepare(s);
// Parse our fixed, repository-controlled migrations; SQL triggers end in END;.
function statements(source: string): string[] {
  const list: string[] = []; let current = ''; let trigger = false;
  for (const line of source.split('\n')) {
    if (line.trim().startsWith('--')) continue;
    current += line + '\n';
    if (/^\s*CREATE TRIGGER\b/i.test(current)) trigger = true;
    if ((!trigger && /;\s*$/.test(line)) || (trigger && /END;\s*$/.test(line))) {
      if (current.trim()) list.push(current.trim()); current = ''; trigger = false;
    }
  }
  if (current.trim()) throw new Error('incomplete migration'); return list;
}
async function count(table: 'jobs' | 'outbox_events' | 'audit_logs') {
  return Number((await sql(`SELECT COUNT(*) AS n FROM ${table}`).first<{n:number}>())?.n);
}
async function setup() {
  mf = new Miniflare(convertV4MiniflareOptions({modules:true,
    script:'export default { fetch(){ return new Response("local") } }',d1Databases:['DB']}));
  db = await mf.getD1Database('DB') as unknown as AtomicDatabase;
  for (const file of ['0001_initial_schema.sql','0002_job_indexes.sql','0003_approval_system.sql','0004_transactional_outbox.sql']) {
    const content = readFileSync(`apps/cloudflare/migrations/${file}`,'utf8');
    for (const statement of statements(content)) await sql(statement).run();
  }
  clock = new Date('2026-12-01T00:00:00.000Z');
}
async function prepareEvent() {
  const result = await createJobWithOutbox(db,request,clock);
  return result.job;
}
async function readEvent() {
  return await sql('SELECT * FROM outbox_events LIMIT 1').first<{id:string;status:string;attempts:number;available_at:string;lease_owner:string}>();
}
describe('outbox reliability: local D1 emulator; Queue is a test double', () => {
  beforeEach(setup, 10000);
  afterEach(async () => { if (mf) await mf.dispose(); });
  it('atomically creates one job and event, with audit; duplicate is idempotent', async () => {
    expect((await createJobWithOutbox(db,request,clock)).kind).toBe('created');
    expect((await createJobWithOutbox(db,request,clock)).kind).toBe('duplicate');
    expect(await count('jobs')).toBe(1); expect(await count('outbox_events')).toBe(1); expect(await count('audit_logs')).toBe(2);
    await expect(createJobWithOutbox(db,{...request,priority:2},clock)).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    expect(await count('outbox_events')).toBe(1);
  });
  it('rolls back the job and audit if outbox insertion fails in D1 batch', async () => {
    await sql("CREATE TRIGGER inject_failure BEFORE INSERT ON outbox_events BEGIN SELECT RAISE(ABORT, 'synthetic'); END;").run();
    await expect(createJobWithOutbox(db,request,clock)).rejects.toThrow();
    expect(await count('jobs')).toBe(0); expect(await count('outbox_events')).toBe(0); expect(await count('audit_logs')).toBe(0);
  });
  it('rejects invalid input before writing or sending anything', async () => {
    await expect(createJobWithOutbox(db,{...request,payload:{unsafe:'secret'}},clock)).rejects.toThrow();
    expect(await count('jobs')).toBe(0); expect(await count('outbox_events')).toBe(0);
  });
  it('claims once under concurrent dispatch and marks success', async () => {
    await prepareEvent(); const messages: QueueMessage[]=[];
    const q={ async send(m:QueueMessage){ messages.push(m); }};
    const results=await Promise.all([dispatchOne(db,q,now),dispatchOne(db,q,now)]);
    expect(results.sort()).toEqual(['empty','sent']); expect(messages).toHaveLength(1);
    expect((await readEvent())?.status).toBe('dispatched'); expect(await dispatchOne(db,q,now)).toBe('empty');
  });
  it('persists a bounded retry and dead-letters after three send failures', async () => {
    await prepareEvent(); const q={async send(){throw new Error('secret-not-to-store');}};
    expect(await dispatchOne(db,q,now)).toBe('retry'); let e=await readEvent(); expect(e?.attempts).toBe(1);
    clock=new Date(e!.available_at); expect(await dispatchOne(db,q,now)).toBe('retry'); e=await readEvent();
    clock=new Date(e!.available_at); expect(await dispatchOne(db,q,now)).toBe('dead_letter');
    expect((await readEvent())?.attempts).toBe(3); expect(await dispatchOne(db,q,now)).toBe('empty');
    const leaked=await sql("SELECT count(*) AS n FROM outbox_events WHERE last_error_message IS NOT NULL").first<{n:number}>(); expect(leaked?.n).toBe(0);
  });
  it('recovers crash after send and duplicate delivery does not execute twice', async () => {
    await prepareEvent(); const messages:QueueMessage[]=[]; const q={async send(m:QueueMessage){messages.push(m);}};
    await expect(dispatchOne(db,q,now,async()=>{throw new Error('simulated crash');})).rejects.toThrow('simulated crash');
    expect((await readEvent())?.status).toBe('leased'); clock=new Date(clock.getTime()+61_000);
    expect(await recoverOneExpired(db,now)).toBe(true); expect(await dispatchOne(db,q,now)).toBe('sent');
    expect(messages).toHaveLength(2); let calls=0; const handler={async run(){calls++;}};
    expect(await consumeNoop(db,messages[0],clock,{'foundation.noop':handler})).toBe('ack');
    expect(await consumeNoop(db,messages[1],clock,{'foundation.noop':handler})).toBe('ack'); expect(calls).toBe(1);
  });
  it('rejects malformed and unknown-version messages without logging raw data', async () => {
    expect(await consumeNoop(db,{password:'hidden'},clock)).toBe('ack');
    expect(await consumeNoop(db,'{invalid json',clock)).toBe('ack');
    expect(await consumeNoop(db,{schemaVersion:999},clock)).toBe('ack');
    const leak=await sql("SELECT count(*) AS n FROM audit_logs WHERE metadata_json LIKE '%hidden%'").first<{n:number}>(); expect(leak?.n).toBe(0);
  });
  it('marks permanent handler failure dead-letter and transient failure pending', async () => {
    await prepareEvent(); const messages:QueueMessage[]=[]; await dispatchOne(db,{async send(m){messages.push(m);}},now);
    expect(await consumeNoop(db,messages[0],clock,{'foundation.noop':{async run(){throw new Error('private');}}})).toBe('retry');
    expect((await sql('SELECT status FROM jobs').first<{status:string}>())?.status).toBe('pending');
    expect(await consumeNoop(db,messages[0],clock,{'foundation.noop':{async run(){throw new PermanentJobError();}}})).toBe('ack');
    expect((await sql('SELECT status FROM jobs').first<{status:string}>())?.status).toBe('dead_letter');
  });
  it('rolls back when the job insert fails, without creating an outbox event', async () => {
    await sql("CREATE TRIGGER inject_job_failure BEFORE INSERT ON jobs BEGIN SELECT RAISE(ABORT, 'synthetic'); END;").run();
    await expect(createJobWithOutbox(db,request,clock)).rejects.toThrow();
    expect(await count('jobs')).toBe(0); expect(await count('outbox_events')).toBe(0);
  });
  it('rejects a second logical event for the same job', async () => {
    const job=await prepareEvent();
    const insert=db.prepare(`INSERT INTO outbox_events(id,job_id,event_type,payload_json,correlation_id,status,attempts,max_attempts,available_at,created_at,updated_at)
      VALUES(?,?,'job.ready','{}',?,'pending',0,3,?,?,?)`).bind(crypto.randomUUID(),job.id,crypto.randomUUID(),clock.toISOString(),clock.toISOString(),clock.toISOString());
    await expect(insert.run()).rejects.toThrow(); expect(await count('outbox_events')).toBe(1);
  });
  it('recovers an expired claim before send; stale sender cannot mark it dispatched', async () => {
    await prepareEvent(); let release!:()=>void; let reached!:()=>void;
    const waiting=new Promise<void>(r=>{release=r;}); const entered=new Promise<void>(r=>{reached=r;});
    const inFlight=dispatchOne(db,{async send(){reached(); await waiting;}},now);
    await entered; expect((await readEvent())?.status).toBe('leased');
    clock=new Date(clock.getTime()+61_000); expect(await recoverOneExpired(db,now)).toBe(true);
    release(); expect(await inFlight).toBe('lease_lost');
    expect((await readEvent())?.status).toBe('pending');
    expect(await dispatchOne(db,{async send(){}},now)).toBe('sent');
  });
  it('concurrent duplicate deliveries claim at most one noop handler', async () => {
    await prepareEvent(); const messages:QueueMessage[]=[];
    await dispatchOne(db,{async send(m){messages.push(m);}},now);
    let release!:()=>void; let reached!:()=>void; const waiting=new Promise<void>(r=>{release=r;});
    const entered=new Promise<void>(r=>{reached=r;}); let calls=0;
    const handlers={'foundation.noop':{async run(){calls++; reached(); await waiting;}}};
    const first=consumeNoop(db,messages[0],clock,handlers); await entered;
    expect(await consumeNoop(db,messages[0],clock,handlers)).toBe('retry');
    release(); expect(await first).toBe('ack'); expect(await consumeNoop(db,messages[0],clock,handlers)).toBe('ack');
    expect(calls).toBe(1);
  });
  it('detects a job missing its expected outbox event', async () => {
    const job=await prepareEvent(); await sql('DELETE FROM outbox_events').run();
    clock=new Date(clock.getTime()+301_000); let issues=await inspectReconciliation(db,clock);
    expect(issues.some(x=>x.code==='MISSING_OUTBOX'&&x.resourceId===job.id&&x.action==='manual')).toBe(true);
    expect((await sql("SELECT count(*) AS n FROM audit_logs WHERE action='reconciliation_detected'").first<{n:number}>())?.n).toBeGreaterThan(0);
  });
  it('detects expired lease and performs only the audited lease repair', async () => {
    await prepareEvent(); const q={async send(){}};
    await expect(dispatchOne(db,q,now,async()=>{throw new Error('crash');})).rejects.toThrow();
    clock=new Date(clock.getTime()+301_000); const issues=await inspectReconciliation(db,clock);
    expect(issues.some(x=>x.code==='EXPIRED_LEASE'&&x.action==='recover_lease')).toBe(true);
    expect(await recoverOneExpired(db,now)).toBe(true);
    expect((await sql("SELECT count(*) AS n FROM audit_logs WHERE action='outbox_event_recovered'").first<{n:number}>())?.n).toBe(1);
  });
  it('reports a stuck processing job for manual review', async () => {
    const job=await prepareEvent();
    await db.prepare("UPDATE jobs SET status='processing',started_at=?,updated_at=? WHERE id=?").bind(clock.toISOString(),clock.toISOString(),job.id).run();
    clock=new Date(clock.getTime()+301_000); const issues=await inspectReconciliation(db,clock);
    expect(issues.some(x=>x.code==='STUCK_PROCESSING'&&x.action==='manual')).toBe(true);
  });
  it('safely rejects an unknown version, extra field, invalid ID and missing job', async () => {
    await prepareEvent(); const messages:QueueMessage[]=[]; await dispatchOne(db,{async send(m){messages.push(m);}},now);
    for (const m of [{...messages[0],schemaVersion:2}, {...messages[0],unexpected:'x'},
      {...messages[0],jobId:"' OR 1=1 --"}, {...messages[0],jobId:crypto.randomUUID()}]) {
      expect(await consumeNoop(db,m,clock)).toBe('ack');
    }
    expect((await sql("SELECT count(*) AS n FROM jobs WHERE status='completed'").first<{n:number}>())?.n).toBe(0);
  });
  it('bounds consumer processing attempts', async () => {
    await prepareEvent();const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},now);
    const handlers={'foundation.noop':{async run(){throw new Error('sensitive');}}};
    expect(await consumeNoop(db,messages[0],clock,handlers)).toBe('retry');
    expect(await consumeNoop(db,messages[0],clock,handlers)).toBe('retry');
    expect(await consumeNoop(db,messages[0],clock,handlers)).toBe('ack');
    const row=await sql('SELECT status,attempts,error_message FROM jobs').first<{status:string;attempts:number;error_message:string|null}>();
    expect(row).toEqual({status:'dead_letter',attempts:3,error_message:null});
  });

  it('reports overdue and exhausted events without deleting or silently repairing them', async () => {
    await prepareEvent(); clock=new Date(clock.getTime()+301_000);
    let issues=await inspectReconciliation(db,clock);
    expect(issues.some(x=>x.code==='PENDING_OVERDUE' && x.action==='manual')).toBe(true);
    const q={async send(){throw new Error('fail');}};
    expect(await dispatchOne(db,q,now)).toBe('retry'); clock=new Date((await readEvent())!.available_at);
    expect(await dispatchOne(db,q,now)).toBe('retry'); clock=new Date((await readEvent())!.available_at);
    expect(await dispatchOne(db,q,now)).toBe('dead_letter');
    issues=await inspectReconciliation(db,clock);
    expect(issues.some(x=>x.code==='EXHAUSTED_OUTBOX' && x.action==='manual')).toBe(true);
    expect(await count('outbox_events')).toBe(1);
  });
  it('detects dispatched jobs that remain pending beyond the review threshold', async () => {
    await prepareEvent(); await dispatchOne(db,{async send(){}},now);
    clock=new Date(clock.getTime()+301_000);
    const issues=await inspectReconciliation(db,clock);
    expect(issues.some(x=>x.code==='DISPATCHED_PENDING_JOB' && x.action==='manual')).toBe(true);
  });
  it('reports rejected oversized message and never logs its content', async () => {
    await prepareEvent(); const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},now);
    const bad={...messages[0],jobId:'S'.repeat(10000)};
    expect(await consumeNoop(db,bad,clock)).toBe('ack');
    const result=await sql("SELECT count(*) AS n FROM audit_logs WHERE metadata_json LIKE '%SSSSSS%'").first<{n:number}>();
    expect(result?.n).toBe(0);
  });
  it('expires an exhausted lease into dead-letter state with an audited repair', async () => {
    await prepareEvent(); const queue={async send(){}};
    for (let i=0;i<3;i++) {
      await expect(dispatchOne(db,queue,now,async()=>{throw new Error('simulated');})).rejects.toThrow();
      clock=new Date(clock.getTime()+61_000); expect(await recoverOneExpired(db,now)).toBe(true);
    }
    expect((await readEvent())?.status).toBe('dead_letter');
    expect((await sql("SELECT count(*) AS n FROM audit_logs WHERE action='reconciliation_repaired'").first<{n:number}>())?.n).toBe(3);
  });

  it('keeps an event pending before claim and dispatches it when called', async () => {
    await prepareEvent(); expect((await readEvent())?.status).toBe('pending');
    const sent:QueueMessage[]=[];expect(await dispatchOne(db,{async send(m){sent.push(m);}},now)).toBe('sent');
    expect(sent).toHaveLength(1);expect((await readEvent())?.status).toBe('dispatched');
  });
  it('concurrent identical requests leave one job and one event', async () => {
    const results=await Promise.all([createJobWithOutbox(db,request,clock),createJobWithOutbox(db,request,clock)]);
    expect(results.map(x=>x.kind).sort()).toEqual(['created','duplicate']);
    expect(results[0].job.id).toBe(results[1].job.id);expect(await count('jobs')).toBe(1);expect(await count('outbox_events')).toBe(1);
  });

  it('detects a consumer left processing and does not run a duplicate handler', async () => {
    const job=await prepareEvent();const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},now);
    let release!:()=>void;let entered!:()=>void;
    const wait=new Promise<void>(r=>{release=r;});const started=new Promise<void>(r=>{entered=r;});let calls=0;
    const handlers={'foundation.noop':{async run(){calls++;entered();await wait;}}};
    const first=consumeNoop(db,messages[0],clock,handlers);await started;
    clock=new Date(clock.getTime()+301_000);
    expect((await inspectReconciliation(db,clock)).some(x=>x.code==='STUCK_PROCESSING'&&x.resourceId===job.id)).toBe(true);
    expect(await consumeNoop(db,messages[0],clock,handlers)).toBe('retry');expect(calls).toBe(1);
    release();expect(await first).toBe('ack');
  });

  it('uses the claimed attempt count when an earlier job lookup is stale', async () => {
    await createJobWithOutbox(db,{...request,maxAttempts:2},clock);
    const messages:QueueMessage[]=[];await dispatchOne(db,{async send(m){messages.push(m);}},now);
    let release!:()=>void;let read!:()=>void;const waiting=new Promise<void>(r=>{release=r;});
    const readDone=new Promise<void>(r=>{read=r;});
    const delayed:AtomicDatabase={
      batch(stmts){return db.batch(stmts);},
      prepare(query){
        let statement=db.prepare(query);
        if (!query.includes('SELECT j.* FROM jobs j JOIN outbox_events')) return statement;
        const wrapper:DbStatement={bind(...args){statement=statement.bind(...args);return wrapper;},
          async first<T>(){const row=await statement.first<T>();read();await waiting;return row;},
          run(){return statement.run();}};
        return wrapper;
      },
    };
    const handlers={'foundation.noop':{async run(){throw new Error('failure');}}};
    const second=consumeNoop(delayed,messages[0],clock,handlers);await readDone;
    expect(await consumeNoop(db,messages[0],clock,handlers)).toBe('retry');
    release();expect(await second).toBe('ack');
    expect(await sql('SELECT status,attempts FROM jobs').first()).toEqual({status:'dead_letter',attempts:2});
  });

});
