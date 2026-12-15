import { requireSourceCollectionReady } from '../collection/source_hold';
/** Opt-in bounded scheduling of independently reviewed static HTML sections. */
import type { AtomicDatabase } from '../outbox/create';
import type { DbStatement } from '../repositories/jobs';
import { sectionFor } from '../collection/source_poll';
import { enqueueSourceIntelligenceJob } from '../outbox/source_jobs';
import { dispatchOne,recoverOneExpired,type QueueProducer } from '../outbox/dispatcher';
interface ListStatement extends DbStatement { all<T>(): Promise<{results:T[]}> }
interface Profile {id:string; official_domain:string; sections_json:string}
export interface ReviewedScheduleResult { enqueued:number; dispatched:number; recovered:number; degraded:boolean; eligible:number }
async function hashKey(value:string):Promise<string> {
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(n=>n.toString(16).padStart(2,'0')).join('');
}
/** At most ten jobs / sends per tick. Existing outbox data outside source.poll is not dispatched. */
export async function scheduleReviewedSourcePolls(db:AtomicDatabase,queue:QueueProducer,now:Date):Promise<ReviewedScheduleResult> {
  requireSourceCollectionReady();
  const stmt=db.prepare(`SELECT id,official_domain,sections_json FROM source_profiles
    WHERE enabled=1 AND verification_status='VERIFIED' AND official_domain IS NOT NULL AND last_verified_at IS NOT NULL
    ORDER BY id LIMIT 101`) as ListStatement;
  const profiles=(await stmt.all<Profile>()).results;
  if(profiles.length>100)throw new Error('SOURCE_PROFILE_LIMIT_EXCEEDED');
  const eligible:{sourceId:string;section:string}[]=[];
  for(const profile of profiles){
    let sections:unknown;try{sections=JSON.parse(profile.sections_json);}catch{continue;}
    if(!sections || typeof sections!=='object' || Array.isArray(sections))continue;
    for(const section of Object.keys(sections).sort()){
      if(/^[a-z_]{2,64}$/.test(section) && sectionFor(profile.sections_json,section,profile.official_domain))
        eligible.push({sourceId:profile.id,section});
    }
  }
  if(eligible.length===0)return {enqueued:0,dispatched:0,recovered:0,degraded:false,eligible:0};
  const hour=Math.floor(now.getTime()/3_600_000);const offset=(hour*10)%eligible.length;
  const selected=eligible.length?[...eligible.slice(offset),...eligible.slice(0,offset)].slice(0,10):[];
  let enqueued=0,dispatched=0,recovered=0,degraded=false;
  for(const item of selected){
    const key=await hashKey(`${item.sourceId}\n${item.section}`);
    const result=await enqueueSourceIntelligenceJob(db,{jobType:'source.poll',
      payload:{sourceId:item.sourceId,targetId:item.section,dryRun:true},idempotencyKey:`poll:${hour}:${key}`},now);
    if(result.kind==='created')enqueued++;
  }
  for(let i=0;i<10;i++){
    if(await recoverOneExpired(db,()=>now,'source.poll'))recovered++;else break;
  }
  for(let i=0;i<10;i++){
    const outcome=await dispatchOne(db,queue,()=>now,undefined,'source.poll');
    if(outcome==='empty')break;
    if(outcome==='sent')dispatched++;else degraded=true;
  }
  return {enqueued,dispatched,recovered,degraded,eligible:eligible.length};
}
