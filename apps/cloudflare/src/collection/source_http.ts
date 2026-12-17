import { requireSourceCollectionReady } from './source_hold';
/** Deadline- and size-bounded read of one pre-approved static HTML URL. */
export type Fetcher = (request: Request) => Promise<Response>;
export type SourceHttpResult =
  | {kind:'response';response:Response;html:string|null}
  | {kind:'network_failure'}
  | {kind:'body_failure'};
const MAX_BYTES=512*1024;
const DEADLINE_MS=8_000;
async function boundedText(response:Response,signal:AbortSignal):Promise<string> {
  const header=response.headers.get('content-length');
  if(header && /^\d+$/.test(header) && Number(header)>MAX_BYTES)throw new Error('BODY_TOO_LARGE');
  if(!response.body)throw new Error('EMPTY_BODY');
  const reader=response.body.getReader(),parts:Uint8Array[]=[];let size=0;
  const cancel=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener('abort',cancel,{once:true});
  if(signal.aborted)cancel();
  try {
    for(;;){const chunk=await reader.read();if(chunk.done)break;
      size+=chunk.value.byteLength;if(size>MAX_BYTES)throw new Error('BODY_TOO_LARGE');parts.push(chunk.value);}
  }catch(error){void reader.cancel().catch(()=>{});throw error;}finally{signal.removeEventListener('abort',cancel);reader.releaseLock();}
  if(signal.aborted)throw new Error('ABORTED');
  const data=new Uint8Array(size);let offset=0;for(const part of parts){data.set(part,offset);offset+=part.byteLength;}
  return new TextDecoder('utf-8').decode(data);
}
/** A hard deadline covers headers AND body, even when a fetch mock ignores abort. */
export async function fetchSourcePage(url:string,fetcher:Fetcher,deadlineMs=DEADLINE_MS):Promise<SourceHttpResult> {
  requireSourceCollectionReady(); // before Request construction or injected fetcher
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;let bodyReading=false;
  try {
    const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{reject(new Error('TIMEOUT'));controller.abort();},deadlineMs);});
    const work=(async():Promise<SourceHttpResult>=>{
      const response=await fetcher(new Request(url,{method:'GET',redirect:'manual',
        headers:{'Accept':'text/html','User-Agent':'ExamUpdateHub-SourceMonitor/1.0'},signal:controller.signal}));
      if(controller.signal.aborted){if(response.body)void response.body.cancel().catch(()=>{});throw new Error('ABORTED');}
      if(response.status!==200 || !/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type')??''))
        return {kind:'response',response,html:null};
      bodyReading=true;
      return {kind:'response',response,html:await boundedText(response,controller.signal)};
    })();
    return await Promise.race([work,timeout]);
  }catch{return {kind:bodyReading?'body_failure':'network_failure'};}
  finally{if(timer!==undefined)clearTimeout(timer);controller.abort();}
}
