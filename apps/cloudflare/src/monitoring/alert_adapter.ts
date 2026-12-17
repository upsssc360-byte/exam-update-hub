/** Default-off alert adapter. Endpoint acknowledgement is not human delivery. */
import type { AtomicDatabase } from '../outbox/create';
type AlertEvent='scheduled_tick_failed'|'scheduled_tick_heartbeat';
export async function emitSafetyAlert(input:{db?:AtomicDatabase;enabled:boolean;deploymentVerified:boolean;webhook:string;event:AlertEvent;now:Date;fetchImpl?:typeof fetch;timeoutMs?:number}):
 Promise<'disabled'|'not_configured'|'deduplicated'|'accepted'|'unknown'> {
  if(!input.enabled)return 'disabled';
  if(!input.deploymentVerified || !input.db)return 'not_configured';
  let url:URL;try{url=new URL(input.webhook);}catch{return 'not_configured';}
  if(url.protocol!=='https:' || url.hostname!=='hooks.slack.com' || url.username || url.password || url.port || url.search || url.hash ||
    !/^\/services\/[A-Za-z0-9_-]{4,100}\/[A-Za-z0-9_-]{4,100}\/[A-Za-z0-9_-]{8,200}$/.test(url.pathname))return 'not_configured';
  const time=input.now.toISOString();const windowStart=new Date(Math.floor(input.now.getTime()/900000)*900000).toISOString();
  const severity=input.event==='scheduled_tick_failed'?'critical':'routine';
  const reserved=await input.db.prepare(`INSERT INTO safety_alert_attempts(event_type,window_start,severity,state,created_at,updated_at)
    VALUES(?,?,?,'reserved',?,?) ON CONFLICT DO NOTHING`).bind(input.event,windowStart,severity,time,time).run();
  if(reserved.meta.changes===0)return 'deduplicated';
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;let state:'accepted'|'unknown'='unknown';
  try {
    const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('TIMEOUT'));},input.timeoutMs??5000);});
    const message=input.event==='scheduled_tick_failed'
      ? 'Exam Update Hub: CRITICAL scheduled component failed. Check the operator runbook; do not blindly retry publication.'
      : 'Exam Update Hub: scheduler heartbeat tick. This does not prove system health or message delivery.';
    const result=await Promise.race([(input.fetchImpl??fetch)(url.toString(),{method:'POST',redirect:'manual',signal:controller.signal,
      headers:{'content-type':'application/json'},body:JSON.stringify({text:message})}),timeout]);
    if(result.ok)state='accepted';
    if(result.body)void result.body.cancel().catch(()=>{});
  }catch{/* Timeout or transport failure may have reached endpoint. No immediate retry. */}
  finally{if(timer!==undefined)clearTimeout(timer);controller.abort();}
  await input.db.prepare(`UPDATE safety_alert_attempts SET state=?,updated_at=? WHERE event_type=? AND window_start=? AND state='reserved'`)
    .bind(state,new Date().toISOString(),input.event,windowStart).run();
  return state;
}
