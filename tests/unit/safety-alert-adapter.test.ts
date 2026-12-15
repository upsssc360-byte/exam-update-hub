import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import worker from '../../apps/cloudflare/src/index';
import { emitSafetyAlert } from '../../apps/cloudflare/src/monitoring/alert_adapter';

let mf:Miniflare,db:AtomicDatabase;
const clock=new Date('2026-12-01T00:00:00.000Z');
const hook='https://hooks.slack.com/services/TESTTEAM/TESTCHAN/fixturekey123';
const base={enabled:true,deploymentVerified:true,webhook:hook,event:'scheduled_tick_failed' as const,now:clock};
describe('safety alert adapter (local D1 and mock HTTP only)',()=>{
  beforeEach(async()=>{
    mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("local")}}',d1Databases:['DB']}));
    db=await mf.getD1Database('DB') as unknown as AtomicDatabase;
    let current='',trigger=false;
    for(const line of readFileSync('apps/cloudflare/migrations/0013_safety_alert_attempts.sql','utf8').split('\n')){
      if(line.trim().startsWith('--'))continue;current+=line+'\n';
      if(/^\s*CREATE TRIGGER\b/i.test(current))trigger=true;
      if((!trigger && /;\s*$/.test(line)) || (trigger && /END;\s*$/.test(line))){if(current.trim())await db.prepare(current).run();current='';trigger=false;}
    }
  });
  afterEach(async()=>{vi.unstubAllGlobals();await mf.dispose();});
  it('is off by default and rejects arbitrary endpoints, credentials and redirects',async()=>{
    let calls=0;const mock:typeof fetch=async()=>{calls++;return new Response('ok');};
    expect(await emitSafetyAlert({...base,db,enabled:false,fetchImpl:mock})).toBe('disabled');
    for(const webhook of ['https://127.0.0.1/services/aaaa/bbbb/cccccccc','https://hooks.slack.com.evil.test/services/aaaa/bbbb/cccccccc',
      'https://u:p@hooks.slack.com/services/aaaa/bbbb/cccccccc','https://hooks.slack.com/services/aaaa/bbbb/cccccccc?x=y'])
      expect(await emitSafetyAlert({...base,db,webhook,fetchImpl:mock})).toBe('not_configured');
    expect(calls).toBe(0);
  });
  it('atomically deduplicates concurrent alerts and persists only sanitized status',async()=>{
    let calls=0;const mock:typeof fetch=async(_url,init)=>{calls++;expect(init?.redirect).toBe('manual');
      expect(JSON.parse(String(init?.body)).text).toContain('CRITICAL');return new Response('ok');};
    const results=await Promise.all([emitSafetyAlert({...base,db,fetchImpl:mock}),emitSafetyAlert({...base,db,fetchImpl:mock})]);
    expect(results.sort()).toEqual(['accepted','deduplicated']);expect(calls).toBe(1);
    const row=await db.prepare('SELECT * FROM safety_alert_attempts').first<Record<string,unknown>>();
    expect(row?.state).toBe('accepted');expect(row?.severity).toBe('critical');expect(JSON.stringify(row)).not.toContain('fixturekey123');
    await expect(db.prepare('DELETE FROM safety_alert_attempts').run()).rejects.toThrow();
  });
  it('integrates with the scheduled tick only when the alert gate is enabled',async()=>{
    const mock=vi.fn(async()=>new Response('ok'));vi.stubGlobal('fetch',mock);
    await worker.scheduled({}, {DB:db});expect(mock).not.toHaveBeenCalled();
    await worker.scheduled({}, {DB:db,SAFETY_ALERTS_ENABLED:'true',SAFETY_ALERTS_DEPLOYMENT_VERIFIED:'true',SAFETY_ALERT_WEBHOOK_URL:hook});
    expect(mock).toHaveBeenCalledOnce();const row=await db.prepare('SELECT event_type,severity,state FROM safety_alert_attempts').first();
    expect(row).toEqual({event_type:'scheduled_tick_heartbeat',severity:'routine',state:'accepted'});
  });
  it('does not follow an alert redirect or claim endpoint acknowledgement',async()=>{
    let calls=0;const mock:typeof fetch=async(_url,init)=>{calls++;expect(init?.redirect).toBe('manual');return new Response(null,{status:302,headers:{location:'https://127.0.0.1/internal'}});};
    expect(await emitSafetyAlert({...base,db,fetchImpl:mock})).toBe('unknown');
    expect(await emitSafetyAlert({...base,db,fetchImpl:mock})).toBe('deduplicated');expect(calls).toBe(1);
  });
  it('records timeout as unknown and suppresses automatic reattempt in the same window',async()=>{
    let calls=0;const mock:typeof fetch=async()=>{calls++;return new Promise<Response>(()=>{});};
    expect(await emitSafetyAlert({...base,db,fetchImpl:mock,timeoutMs:10})).toBe('unknown');
    expect(await emitSafetyAlert({...base,db,fetchImpl:mock,timeoutMs:10})).toBe('deduplicated');expect(calls).toBe(1);
  });
});
