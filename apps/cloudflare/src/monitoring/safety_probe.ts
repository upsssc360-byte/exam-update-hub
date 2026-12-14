/** Optional read-only signal for an independently configured monitor.
 * It is NOT an end-to-end availability, cron heartbeat or delivery check. */
import type { WorkerRuntimeEnv } from '../admin/api';
import { inspectSourcePollHealth } from '../scheduler/source_poll_health';
import { inspectPublicationHealth } from '../telegram/reconciliation';

const headers = {'cache-control':'no-store', 'vary':'Authorization'};
function reply(body:object,status:number):Response { return Response.json(body,{status,headers}); }
function sameSecret(a:string,b:string):boolean {
  // Both inputs are capped before this call; compare a fixed number of characters.
  let diff=a.length ^ b.length;
  for(let i=0;i<128;i++) diff |= (a.charCodeAt(i)||0) ^ (b.charCodeAt(i)||0);
  return diff===0;
}

export async function handleSafetyProbe(request:Request,env:WorkerRuntimeEnv,now=new Date()):Promise<Response> {
  if(env.SAFETY_PROBE_ENABLED!=='true')return reply({error:'NOT_FOUND'},404);
  if(request.method!=='GET')return Response.json({error:'METHOD_NOT_ALLOWED'},{status:405,headers:{...headers,allow:'GET'}});
  if(env.SAFETY_PROBE_PERIMETER_VERIFIED!=='true')return reply({error:'PROBE_NOT_CONFIGURED'},503);
  const secret=env.SAFETY_PROBE_TOKEN,admin=env.ADMIN_API_TOKEN;
  // 32 random bytes encoded as unpadded base64url is 43 characters. Format is
  // not proof of entropy; operators must generate and store a random secret.
  if(typeof secret!=='string' || !/^[A-Za-z0-9_-]{43,128}$/.test(secret) ||
     typeof admin!=='string' || !admin.trim() || admin.length>128 || sameSecret(secret,admin.trim()))
    return reply({error:'PROBE_NOT_CONFIGURED'},503);
  const authorization=request.headers.get('Authorization')??'';
  if(authorization.length>140 || !/^Bearer [A-Za-z0-9_-]{43,128}$/i.test(authorization) ||
     !sameSecret(authorization.slice(7),secret))return reply({error:'UNAUTHORIZED'},401);
  if(!env.DB)return reply({error:'PROBE_UNAVAILABLE'},503);
  try {
    const [source,publication]=await Promise.all([
      inspectSourcePollHealth(env.DB,now),inspectPublicationHealth(env.DB,now),
    ]);
    const sourceEnabled=env.SOURCE_POLL_SCHEDULER_ENABLED==='true';
    const publicationEnabled=env.PUBLICATION_RECONCILIATION_ENABLED==='true';
    const sourceReady=sourceEnabled && env.SOURCE_POLL_CONSUMER_ENABLED==='true' &&
      env.SOURCE_POLL_DEPLOYMENT_VERIFIED==='true' && typeof env.JOBS_QUEUE?.send==='function' &&
      typeof env.JOBS_DLQ?.send==='function';
    const publicationReady=publicationEnabled && env.PUBLICATION_RECONCILIATION_DEPLOYMENT_VERIFIED==='true';
    const issues=Object.values(source).some(Boolean) || Object.values(publication).some(Boolean);
    // A disabled component is a hold, never green. Even a 200 response only
    // means these limited checks found no issues, not that a scheduler ran.
    const limitedChecksPassed=sourceReady && publicationReady && !issues;
    return reply({status:limitedChecksPassed?'limited_checks_passed':'attention_or_hold',
      source:{enabled:sourceEnabled,configured:sourceReady,...source},
      publication:{enabled:publicationEnabled,configured:publicationReady,...publication},
      scope:'point_in_time_not_a_heartbeat_or_delivery_verification'},limitedChecksPassed?200:503);
  } catch {return reply({error:'PROBE_UNAVAILABLE'},503);}
}
