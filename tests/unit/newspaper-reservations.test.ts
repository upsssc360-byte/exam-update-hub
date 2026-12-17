import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
import { reserveNewspaperPages } from '../../apps/cloudflare/src/newspaper/page_reservations';
import { evaluateNewspaperPublicationGate } from '../../apps/cloudflare/src/newspaper/rights_gate';

let mf:Miniflare, db:AtomicDatabase;
const clock=new Date('2026-12-01T12:00:00.000Z');
const verifyReviewer=async (token:string)=>token==='human' ? {actorId:'cf-access:person-1'} : null;
const args=()=>({db,newspaperId:'the_hindu' as const,editionDate:'2026-12-01',pages:[1,2],rightsId:'license',assertion:'human',verifyReviewer,now:clock});
function split(source:string):string[]{
  const output:string[]=[];let current='';let trigger=false;
  for(const line of source.split('\n')){
    if(line.trim().startsWith('--'))continue;current+=line+'\n';
    if(/^\s*CREATE TRIGGER\b/i.test(current))trigger=true;
    if((!trigger&&/;\s*$/.test(line))||(trigger&&/END;\s*$/.test(line))){if(current.trim())output.push(current.trim());current='';trigger=false;}
  }
  if(current.trim())throw new Error('incomplete migration');return output;
}
async function license(){
  await db.prepare(`INSERT INTO newspaper_rights_evidence
    (id,newspaper_id,publisher_entity,territory,intended_audience,allowed_pages_json,explicit_redistribution_granted,
      personal_subscription_only,evidence_document_ref,verified_by,verified_at,expires_at)
    VALUES('license','the_hindu','Publisher','IN','@examupdatehub1','[1,2,3,4,5]',1,0,'fixture-license','cf-access:verifier',?,?)`)
    .bind('2026-11-01T00:00:00.000Z','2027-01-01T00:00:00.000Z').run();
}
async function count(){return (await db.prepare('SELECT count(*) AS n FROM newspaper_page_reservations').first<{n:number}>())?.n;}

describe('newspaper page reservations (local D1; not a license or live send)',()=>{
  beforeEach(async()=>{
    mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("local")}}',d1Databases:['DB']}));
    db=await mf.getD1Database('DB') as unknown as AtomicDatabase;
    for(const file of ['0001_initial_schema.sql','0002_job_indexes.sql','0003_approval_system.sql','0004_transactional_outbox.sql','0005_source_intelligence.sql','0010_newspaper_page_reservations.sql'])
      for(const statement of split(readFileSync(`apps/cloudflare/migrations/${file}`,'utf8')))await db.prepare(statement).run();
    await license();
  },45000);
  afterEach(async()=>{if(mf)await mf.dispose();});
  it('reserves all selected pages together; duplicate and overflow requests reserve none',async()=>{
    const first=await reserveNewspaperPages(args());expect(first.kind).toBe('reserved');
    expect(await count()).toBe(2);
    expect((await reserveNewspaperPages(args())).kind).toBe('blocked');
    expect((await reserveNewspaperPages({...args(),pages:[3,4]})).kind).toBe('blocked');
    expect(await count()).toBe(2);
    expect((await reserveNewspaperPages({...args(),pages:[3]})).kind).toBe('reserved');expect(await count()).toBe(3);
    const modeA=evaluateNewspaperPublicationGate({mode:'mode_a_licensed_pages',newspaperId:'the_hindu',editionDate:'2026-12-01',selectedPages:[1],digestHeadlines:[],includesFullArticleText:false,includesPageImages:true,evaluatedAt:clock.toISOString()},[]);
    expect(modeA.allowed).toBe(false);
  });
  it('enforces cumulative cap atomically across concurrent requests',async()=>{
    const results=await Promise.all([reserveNewspaperPages(args()),reserveNewspaperPages({...args(),pages:[3,4]})]);
    expect(results.map(x=>x.kind).sort()).toEqual(['blocked','reserved']);expect(await count()).toBe(2);
  });
  it('independently enforces Jagran four and Hindustan one per India day',async()=>{
    for(const id of ['dainik_jagran','hindustan']){
      await db.prepare(`INSERT INTO newspaper_rights_evidence
        (id,newspaper_id,publisher_entity,territory,intended_audience,allowed_pages_json,explicit_redistribution_granted,
        personal_subscription_only,evidence_document_ref,verified_by,verified_at,expires_at)
        VALUES(?,?,'Publisher','IN','@examupdatehub1','[1,2,3,4,5]',1,0,'fixture','cf-access:verifier',?,?)`)
        .bind(id,id,'2026-11-01T00:00:00Z','2027-01-01T00:00:00Z').run();
    }
    const jag={...args(),newspaperId:'dainik_jagran' as const,rightsId:'dainik_jagran',pages:[1,2,3,4]};
    expect((await reserveNewspaperPages(jag)).kind).toBe('reserved');
    expect((await reserveNewspaperPages({...jag,editionDate:'2026-11-30',pages:[5]})).kind).toBe('blocked');
    const hind={...args(),newspaperId:'hindustan' as const,rightsId:'hindustan',pages:[1]};
    expect((await reserveNewspaperPages(hind)).kind).toBe('reserved');
    expect((await reserveNewspaperPages({...hind,editionDate:'2026-11-30',pages:[2]})).kind).toBe('blocked');
    expect(await count()).toBe(5);
  });
  it('rejects forged identity, future edition, invalid or duplicate pages without state changes',async()=>{
    expect((await reserveNewspaperPages({...args(),assertion:'not-human'})).kind).toBe('unauthorized');
    expect((await reserveNewspaperPages({...args(),editionDate:'2026-12-02'})).kind).toBe('invalid');
    expect((await reserveNewspaperPages({...args(),editionDate:'2026-02-30'})).kind).toBe('invalid');
    expect((await reserveNewspaperPages({...args(),pages:[1,1]})).kind).toBe('invalid');
    expect((await reserveNewspaperPages({...args(),pages:[0]})).kind).toBe('invalid');
    expect(await count()).toBe(0);
  });
  it('fails closed on missing, expired, out-of-scope and personal-only license metadata',async()=>{
    expect((await reserveNewspaperPages({...args(),rightsId:'missing'})).kind).toBe('blocked');
    for(const change of ["personal_subscription_only=1","territory='US'","intended_audience='another channel'","expires_at='2026-01-01T00:00:00Z'","verified_at='2026-12-02T00:00:00Z'","allowed_pages_json='[1]'","verified_by='shared-admin'"]){
      await db.prepare(`UPDATE newspaper_rights_evidence SET ${change} WHERE id='license'`).run();
      expect((await reserveNewspaperPages(args())).kind).toBe('blocked');
      await db.prepare(`UPDATE newspaper_rights_evidence SET personal_subscription_only=0,territory='IN',intended_audience='@examupdatehub1',
        expires_at='2027-01-01T00:00:00.000Z',verified_at='2026-11-01T00:00:00.000Z',allowed_pages_json='[1,2,3,4,5]',
        verified_by='cf-access:verifier' WHERE id='license'`).run();
    }
    expect(await count()).toBe(0);
  });
  it('uses India calendar day and never refunds or deletes reservations',async()=>{
    const before=new Date('2026-12-01T18:29:59.000Z'),after=new Date('2026-12-01T18:30:00.000Z');
    const first=await reserveNewspaperPages({...args(),now:before,pages:[1,2,3]});expect(first).toMatchObject({kind:'reserved',usageDay:'2026-12-01'});
    const second=await reserveNewspaperPages({...args(),now:after,pages:[4,5]});expect(second).toMatchObject({kind:'reserved',usageDay:'2026-12-02'});
    expect(await count()).toBe(5);
    await expect(db.prepare('DELETE FROM newspaper_page_reservations').run()).rejects.toThrow();
    await expect(db.prepare('UPDATE newspaper_page_reservations SET page_number=6').run()).rejects.toThrow();
  });
});
