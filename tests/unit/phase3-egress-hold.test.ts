/** Offline tests of the actual unmocked deny gate; these do not prove IP pinning. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { consumeSourceQueue } from '../../apps/cloudflare/src/index';
import { handleAdminRequest, resetAdminRateLimitForTests } from '../../apps/cloudflare/src/admin/api';
import { fetchSourcePage } from '../../apps/cloudflare/src/collection/source_http';
import { pollReviewedSource } from '../../apps/cloudflare/src/collection/source_poll';
import { handleScheduledTick, runBoundedSchedulerCycle, executeOrchestratedPipelineCycle } from '../../apps/cloudflare/src/scheduler/orchestrator';
import { scheduleReviewedSourcePolls } from '../../apps/cloudflare/src/scheduler/reviewed_source_scheduler';
import { runMasterOrchestrationCycle } from '../../apps/cloudflare/src/agents/master_orchestrator';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';

const db={prepare(){throw Error('DATABASE_MUST_NOT_BE_TOUCHED');}} as unknown as AtomicDatabase;
const now=new Date('2026-12-01T00:00:00Z');
const queue={send:vi.fn(async()=>{throw Error('QUEUE_MUST_NOT_BE_TOUCHED');})};
afterEach(()=>{vi.unstubAllGlobals();resetAdminRateLimitForTests();queue.send.mockClear();});

describe('phase 3 deny boundary (unit and mock transport only)',()=>{
  it('refuses all URL forms before invoking a caller-supplied fetcher',async()=>{
    const mock=vi.fn(async()=>new Response('unexpected'));
    const urls=['https://agency.example/','https://127.0.0.1/','https://169.254.169.254/latest/meta-data/',
      'https://[::1]/','https://[::ffff:127.0.0.1]/','https://[fe80::1]/','https://[ff02::1]/',
      'https://192.168.1.1/','https://100.64.0.1/','https://0x7f000001/','not a url',''];
    for(const url of urls)await expect(fetchSourcePage(url,mock,1)).rejects.toThrow('SOURCE_COLLECTION_HARD_HOLD');
    expect(mock).not.toHaveBeenCalled();
  });
  it('blocks direct polling before DB access, including dry-run payloads',async()=>{
    const mock=vi.fn(async()=>new Response('unexpected'));
    await expect(pollReviewedSource(db,JSON.stringify({sourceId:'agency',targetId:'notices',dryRun:true}),now,{jobId:'fixture',token:'fixture'},mock)).rejects.toThrow('SOURCE_COLLECTION_HARD_HOLD');
    expect(mock).not.toHaveBeenCalled();
  });
  it('never invokes a supplied binding for concurrent internal and deployed queue calls, regardless of flags',async()=>{
    let ack=0,retry=0;const fetcher=vi.fn(async()=>new Response('unexpected'));
    const messages=Array.from({length:12},()=>({body:{},ack(){ack++;},retry(){retry++;}}));
    const env={DB:db,JOBS_QUEUE:queue,JOBS_DLQ:queue,SOURCE_EGRESS:{fetch:fetcher},SOURCE_POLL_CONSUMER_ENABLED:'true',SOURCE_POLL_DEPLOYMENT_VERIFIED:'true',SOURCE_POLL_LEASE_RECOVERY_ENABLED:'true'};
    await Promise.all([consumeSourceQueue({messages},env),worker.queue({messages},env)]);
    expect({ack,retry}).toEqual({ack:0,retry:24});expect(fetcher).not.toHaveBeenCalled();expect(queue.send).not.toHaveBeenCalled();
  });
  it('prevents direct source scheduler calls even with a fake queue and enabled parameters',async()=>{
    expect(await handleScheduledTick({db,queue,now,reviewedSourcePollingEnabled:true,consumerEnabled:true,deploymentVerified:true})).toMatchObject({executed:false,reason:'SOURCE_POLL_SAFETY_HOLD'});
    await expect(scheduleReviewedSourcePolls(db,queue,now)).rejects.toThrow('SOURCE_COLLECTION_HARD_HOLD');
    await expect(runBoundedSchedulerCycle({db,profiles:[],now})).rejects.toThrow('SOURCE_COLLECTION_HARD_HOLD');
    expect(queue.send).not.toHaveBeenCalled();
  });
  it('prevents fixture orchestration from inserting an enabled profile',async()=>{
    const input={profile:{enabled:true}};
    await expect(executeOrchestratedPipelineCycle({db,queue,input:input as never,now})).rejects.toThrow('SOURCE_COLLECTION_HARD_HOLD');
    await expect(runMasterOrchestrationCycle({db,queue,profile:input.profile,now} as never)).rejects.toThrow('SOURCE_COLLECTION_HARD_HOLD');
  });
  it('scheduled handler cannot dispatch source jobs even if every source flag is true',async()=>{
    const fetcher=vi.fn(async()=>new Response('unexpected'));vi.stubGlobal('fetch',fetcher);
    await expect(worker.scheduled({}, {DB:db,JOBS_QUEUE:queue,SOURCE_EGRESS:{fetch:fetcher},SOURCE_POLL_SCHEDULER_ENABLED:'true',SOURCE_POLL_CONSUMER_ENABLED:'true',SOURCE_POLL_DEPLOYMENT_VERIFIED:'true'})).rejects.toThrow('SOURCE_POLL_SAFETY_HOLD');
    expect(queue.send).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();
  });
  it('authenticated resume stays held without DB writes even with all source flags',async()=>{
    const fetcher=vi.fn(async()=>new Response('unexpected'));
    const req=new Request('https://local.invalid/api/admin/sources/agency/resume',{method:'POST',headers:{Authorization:'Bearer fixture-token-123'}});
    const response=await handleAdminRequest(req,{DB:db,ADMIN_API_TOKEN:'fixture-token-123',SOURCE_EGRESS:{fetch:fetcher},SOURCE_POLL_SCHEDULER_ENABLED:'true',SOURCE_POLL_CONSUMER_ENABLED:'true',SOURCE_POLL_DEPLOYMENT_VERIFIED:'true'},now);
    expect(response.status).toBe(503);expect(await response.json()).toEqual({error:'SOURCE_COLLECTION_HARD_HOLD'});expect(fetcher).not.toHaveBeenCalled();
  });
});
