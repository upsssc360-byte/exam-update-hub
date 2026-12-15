/** Local workerd runtime; no external sockets or real source requests. */
import { describe, expect, it } from 'vitest';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

describe('phase 3 workerd deny hold',()=>{
  it('denies the actual bundled helper before an injected transport can run',async()=>{
    const bundle=await build({stdin:{contents:`
      import {fetchSourcePage} from './apps/cloudflare/src/collection/source_http';
      export default {async fetch(){let calls=0;try {
        await fetchSourcePage('https://agency.invalid/',async()=>{calls++;return new Response('x');});
        return Response.json({calls,held:false});
      } catch(e){return Response.json({calls,held:e instanceof Error && e.message==='SOURCE_COLLECTION_HARD_HOLD'});}}};`,
      resolveDir:process.cwd(),sourcefile:'phase3-workerd-entry.ts',loader:'ts'},bundle:true,write:false,format:'esm',platform:'browser',target:'es2022'});
    const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2025-04-01'}));
    try {const res=await mf.dispatchFetch('https://local.invalid/');expect(await res.json()).toEqual({calls:0,held:true});}
    finally {await mf.dispose();}
  });
});
