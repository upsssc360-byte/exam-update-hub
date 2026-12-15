import { describe, expect, it, vi } from 'vitest';
import { probePrivateStaging } from '../../scripts/staging/telegram_private_probe.mjs';

const stageToken='11111:'+'a'.repeat(30);
const referenceToken='22222:'+'b'.repeat(30);
const base={stagingToken:stageToken,referenceToken,chatId:'123456789',explicit:true,runAttempt:'1'};
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
function transport(options:{sameBot?:boolean;group?:boolean;send?:()=>Promise<Response>}={}) {
  return vi.fn(async (url:string,init:RequestInit)=>{
    const method=url.split('/').at(-1);
    if(method==='getMe')return response({ok:true,result:{id:url.includes(stageToken)?11:(options.sameBot?11:22),is_bot:true}});
    if(method==='getChat')return response({ok:true,result:{id:123456789,type:options.group?'supergroup':'private'}});
    if(method==='sendMessage')return options.send?options.send():response({ok:true,result:{message_id:3,chat:{id:123456789,type:'private'}}});
    throw Error('unexpected');
  });
}

describe('explicit private staging Telegram probe',()=>{
  it('sends exactly one non-public message after bot and private-chat checks',async()=>{
    const fetcher=transport();expect(await probePrivateStaging(base,fetcher)).toBe('CONFIRMED');
    expect(fetcher).toHaveBeenCalledTimes(4);
    const [url,init]=fetcher.mock.calls[3];expect(url.endsWith('/sendMessage')).toBe(true);
    expect(JSON.parse(String(init.body))).toEqual({chat_id:'123456789',text:'Exam Update Hub: private staging connectivity test. No public publication.'});
    expect(init.redirect).toBe('error');
  });
  it('makes no request without explicit, distinct, private, first-attempt configuration',async()=>{
    for(const input of [{...base,explicit:false},{...base,runAttempt:'2'},{...base,referenceToken:stageToken},
      {...base,chatId:'-100123456'},{...base,chatId:'@examupdatehub1'},{...base,stagingToken:'bad'}]){
      const fetcher=transport();expect(await probePrivateStaging(input,fetcher)).toBe('NOT_CONFIGURED_OR_NOT_EXPLICIT');expect(fetcher).not.toHaveBeenCalled();
    }
  });
  it('blocks same bot identity and non-private chat before sending',async()=>{
    const same=transport({sameBot:true});expect(await probePrivateStaging(base,same)).toBe('BOT_ISOLATION_NOT_VERIFIED');expect(same).toHaveBeenCalledTimes(2);
    const group=transport({group:true});expect(await probePrivateStaging(base,group)).toBe('PRIVATE_CHAT_NOT_VERIFIED');expect(group).toHaveBeenCalledTimes(3);
  });
  it('never retries an ambiguous or malformed send',async()=>{
    const send=vi.fn(async()=>{throw Error(`sensitive ${stageToken}`);});const fetcher=transport({send});
    expect(await probePrivateStaging(base,fetcher)).toBe('UNKNOWN_DO_NOT_RETRY');expect(send).toHaveBeenCalledOnce();
    const malformed=transport({send:async()=>response({ok:true,result:{message_id:3,chat:{id:999,type:'private'}}})});
    expect(await probePrivateStaging(base,malformed)).toBe('UNKNOWN_DO_NOT_RETRY');expect(malformed).toHaveBeenCalledTimes(4);
  });
  it('fails before sending if preflight is malformed, oversized, or times out',async()=>{
    for(const fetcher of [
      vi.fn(async()=>new Response('{bad')),
      vi.fn(async()=>new Response('x'.repeat(16385))),
      vi.fn(()=>new Promise<Response>(()=>{})),
    ]) {
      expect(await probePrivateStaging(base,fetcher,10)).toBe('PREFLIGHT_FAILED');
      expect(fetcher).toHaveBeenCalledOnce();
    }
  });
  it('cancels a stalled private probe body at timeout without a second request',async()=>{
    let cancelled=0;
    const body=new ReadableStream<Uint8Array>({pull(){return new Promise<void>(()=>{});},cancel(){cancelled++;}});
    const fetcher=vi.fn(async()=>new Response(body));
    expect(await probePrivateStaging(base,fetcher,10)).toBe('PREFLIGHT_FAILED');
    expect(cancelled).toBe(1);expect(fetcher).toHaveBeenCalledOnce();
  });
  it('distinguishes confirmed rejection from timeout; still never retries',async()=>{
    const reject=transport({send:async()=>response({ok:false,error_code:403},403)});
    expect(await probePrivateStaging(base,reject)).toBe('REJECTED');expect(reject).toHaveBeenCalledTimes(4);
    const hung=transport({send:()=>new Promise(()=>{})});
    expect(await probePrivateStaging(base,hung,10)).toBe('UNKNOWN_DO_NOT_RETRY');expect(hung).toHaveBeenCalledTimes(4);
  });
});
