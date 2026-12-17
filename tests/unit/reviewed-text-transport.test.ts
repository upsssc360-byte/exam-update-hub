import { describe, expect, it, vi, afterEach } from 'vitest';
import { createReviewedTextTransport } from '../../apps/cloudflare/src/telegram/reviewed_text_transport';
import { PUBLIC_DESTINATION } from '../../apps/cloudflare/src/telegram/durable_journal';

const token = '123456:abcdefghijklmnopqrstuvwxyz012345'; // non-secret fixture
const message = 'परीक्षा सूचना: आधिकारिक वेबसाइट देखें।';
const json = (value:unknown,status=200) => new Response(JSON.stringify(value), {status,headers:{'content-type':'application/json'}});
const good = {ok:true,result:{message_id:42,chat:{type:'channel',username:'examupdatehub1'}}};
afterEach(()=>vi.useRealTimers());
describe('reviewed text Telegram transport (mock only; no live calls)',()=>{
  it('sends exact plain reviewed text once, to the fixed destination, without redirects',async()=>{
    const mock=vi.fn(async()=>json(good));
    const result=await createReviewedTextTransport(token,mock as typeof fetch).sendText(PUBLIC_DESTINATION,message);
    expect(result).toEqual({kind:'sent',messageId:42});expect(mock).toHaveBeenCalledOnce();
    const [url,init]=mock.mock.calls[0] as unknown as [string,RequestInit];
    expect(url).toMatch(/^https:\/\/api\.telegram\.org\/bot[^/]+\/sendMessage$/);
    expect(init.redirect).toBe('manual'); expect(init.signal).toBeDefined();
    expect(JSON.parse(String(init.body))).toEqual({chat_id:PUBLIC_DESTINATION,text:message,link_preview_options:{is_disabled:true}});
  });
  it('never follows a redirect and records an ambiguous result',async()=>{
    const mock=vi.fn(async()=>new Response(null,{status:302,headers:{location:'https://127.0.0.1/internal'}}));
    expect(await createReviewedTextTransport(token,mock as typeof fetch).sendText(PUBLIC_DESTINATION,message)).toEqual({kind:'unknown'});
    expect(mock).toHaveBeenCalledOnce();expect((mock.mock.calls[0] as unknown as [string,RequestInit])[1].redirect).toBe('manual');
  });
  it('refuses an alternate destination or invalid/oversized content before network',async()=>{
    const mock=vi.fn(async()=>json(good));const sender=createReviewedTextTransport(token,mock as typeof fetch);
    expect(await sender.sendText('@other',message)).toEqual({kind:'unknown'});
    expect(await sender.sendText(PUBLIC_DESTINATION,' ')).toEqual({kind:'unknown'});
    expect(await sender.sendText(PUBLIC_DESTINATION,'x'.repeat(4001))).toEqual({kind:'unknown'});
    expect(mock).not.toHaveBeenCalled();expect(()=>createReviewedTextTransport('invalid')).toThrow('TELEGRAM_TOKEN_INVALID');
  });
  it('accepts only matching explicit 4xx rejection; 408, 5xx and mismatched errors are ambiguous',async()=>{
    for(const [status,body,expected] of [
      [429,{ok:false,error_code:429},{kind:'rejected',code:429}],
      [403,{ok:false,error_code:403},{kind:'rejected',code:403}],
      [408,{ok:false,error_code:408},{kind:'unknown'}],
      [500,{ok:false,error_code:500},{kind:'unknown'}],
      [400,{ok:false,error_code:403},{kind:'unknown'}],
    ] as const){
      const sender=createReviewedTextTransport(token,vi.fn(async()=>json(body,status)) as typeof fetch);
      expect(await sender.sendText(PUBLIC_DESTINATION,message)).toEqual(expected);
    }
  });
  it('treats wrong chat, malformed, oversized and thrown errors as unknown without retry',async()=>{
    const mocks=[
      vi.fn(async()=>json({ok:true,result:{message_id:42,chat:{type:'channel',username:'other'}}})),
      vi.fn(async()=>new Response('{invalid')),
      vi.fn(async()=>new Response('x'.repeat(16385))),
      vi.fn(async()=>{throw new Error(`sensitive ${token}`);}),
    ];
    for(const mock of mocks){
      expect(await createReviewedTextTransport(token,mock as typeof fetch).sendText(PUBLIC_DESTINATION,message)).toEqual({kind:'unknown'});
      expect(mock).toHaveBeenCalledOnce();
    }
  });
  it('cancels a stalled response body at the deadline without retrying',async()=>{
    vi.useFakeTimers();let cancels=0;
    const body=new ReadableStream<Uint8Array>({pull(){return new Promise<void>(()=>{});},cancel(){cancels++;}});
    const mock=vi.fn(async()=>new Response(body));
    const pending=createReviewedTextTransport(token,mock as typeof fetch).sendText(PUBLIC_DESTINATION,message);
    await vi.advanceTimersByTimeAsync(10000);
    expect(await pending).toEqual({kind:'unknown'});expect(mock).toHaveBeenCalledOnce();expect(cancels).toBe(1);
  });
  it('times out even when fetch does not honor abort, without retry',async()=>{
    vi.useFakeTimers();
    const mock=vi.fn(()=>new Promise<Response>(()=>{}));
    const pending=createReviewedTextTransport(token,mock as typeof fetch).sendText(PUBLIC_DESTINATION,message);
    await vi.advanceTimersByTimeAsync(10000);expect(await pending).toEqual({kind:'unknown'});
    expect(mock).toHaveBeenCalledOnce();
  });
});
