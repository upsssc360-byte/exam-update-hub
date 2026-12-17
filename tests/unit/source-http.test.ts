// Behavioral fixtures only: the real immutable hold is tested separately in phase3-egress-hold.test.ts.
vi.mock('../../apps/cloudflare/src/collection/source_hold',()=>({requireSourceCollectionReady:()=>{}}));
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSourcePage } from '../../apps/cloudflare/src/collection/source_http';
afterEach(()=>vi.useRealTimers());
describe('source fetch total deadline',()=>{
  it('times out when headers never arrive, aborts, and does not retry',async()=>{
    vi.useFakeTimers();let signal:AbortSignal|undefined;let calls=0;
    const work=fetchSourcePage('https://agency.gov.in/',async req=>{calls++;signal=req.signal;return new Promise<Response>(()=>{});},100);
    await vi.advanceTimersByTimeAsync(100);expect(await work).toEqual({kind:'network_failure'});expect(signal?.aborted).toBe(true);expect(calls).toBe(1);
  });
  it('times out when headers arrive but body does not complete',async()=>{
    vi.useFakeTimers();let cancellations=0;const body=new ReadableStream<Uint8Array>({pull(){return new Promise<void>(()=>{});},cancel(){cancellations++;}});
    const work=fetchSourcePage('https://agency.gov.in/',async()=>new Response(body,{headers:{'content-type':'text/html'}}),100);
    await vi.advanceTimersByTimeAsync(100);expect(await work).toEqual({kind:'body_failure'});expect(cancellations).toBe(1);
  });
  it('cancels a response that arrives after a timed-out fetch ignored abort',async()=>{
    vi.useFakeTimers();let finish!:(r:Response)=>void;let cancellations=0;
    const work=fetchSourcePage('https://agency.gov.in/',()=>new Promise<Response>(r=>{finish=r;}),100);
    await vi.advanceTimersByTimeAsync(100);expect(await work).toEqual({kind:'network_failure'});
    const body=new ReadableStream<Uint8Array>({cancel(){cancellations++;}});
    finish(new Response(body,{headers:{'content-type':'text/html'}}));
    await vi.advanceTimersByTimeAsync(0);expect(cancellations).toBe(1);
  });
  it('returns bounded html and preserves non-200 status without following redirect',async()=>{
    const result=await fetchSourcePage('https://agency.gov.in/',async req=>{
      expect(req.redirect).toBe('manual');return new Response('<h1>Notice</h1>',{headers:{'content-type':'text/html'}});
    });
    expect(result.kind).toBe('response');if(result.kind==='response')expect(result.html).toBe('<h1>Notice</h1>');
    const redirect=await fetchSourcePage('https://agency.gov.in/',async()=>new Response(null,{status:302}));
    expect(redirect.kind).toBe('response');if(redirect.kind==='response')expect(redirect.response.status).toBe(302);
  });
});
