/**
 * Cloudflare Worker entrypoint.
 * Preserves Phase 0 /health contract, routes authenticated /api/admin/* endpoints,
 * and connects bounded scheduled() cron execution to the transactional outbox.
 */

import { handleAdminRequest, type WorkerRuntimeEnv } from './admin/api';
import { handleScheduledTick } from './scheduler/orchestrator';
import { consumeQueueJob } from './queue/consumer';
import { validateQueueMessage } from './queue/message';
import { pollReviewedSource } from './collection/source_poll';
import { requireSourceCollectionReady } from './collection/source_hold';
import { reconcilePublications } from './telegram/reconciliation';
import { emitSafetyAlert } from './monitoring/alert_adapter';
import { handleSafetyProbe } from './monitoring/safety_probe';
import { reconcileExpiredSourceRights } from './sources/rights_reconciliation';
import { getLiveMonitorStatus, getLiveObservabilityResponse, handleHybridSyncRequest, handleOfficialFetchRequest, processModelAQueueMessage, runModelAScheduledTick } from './live/model_a_monitor';
import { handleTelegramWebhook } from './live/admin_bot';

export default {
  async fetch(request: Request, env: WorkerRuntimeEnv = {}, ctx?: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
    const pathname = new URL(request.url).pathname;

    if (pathname === '/health') {
      if (request.method !== 'GET') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
      }
      return Response.json({ project: 'EXAM UPDATE HUB', version: '0.1.0', phase: 'foundation' });
    }

    if (pathname === '/api/live/status') {
      if (request.method !== 'GET') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
      }
      return getLiveMonitorStatus(env);
    }

    if (pathname === '/api/live/observability') {
      if (request.method !== 'GET') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
      }
      return getLiveObservabilityResponse(request, env);
    }

    if (pathname === '/api/internal/hybrid-sync') return handleHybridSyncRequest(request, env);

    if (pathname === '/api/internal/official-fetch') return handleOfficialFetchRequest(request, env);

    if (pathname === '/api/telegram/webhook') return handleTelegramWebhook(request, env, ctx);

    if (pathname === '/api/monitor/safety') return handleSafetyProbe(request,env);

    if (pathname.startsWith('/api/admin/')) {
      return handleAdminRequest(request, env);
    }

    return new Response('Not found', { status: 404 });
  },

  /** Connected queue handler: processes model_a.dispatch messages while keeping source.poll strictly held. */
  async queue(batch: { messages: readonly {body: unknown; ack(): void; retry(options?: {delaySeconds: number}): void}[] }, env: WorkerRuntimeEnv = {}): Promise<void> {
    for (const message of batch.messages) {
      const body = message.body as { kind?: string } | null;
      if (body && typeof body === 'object' && body.kind === 'model_a.dispatch' && env.LIVE_MODEL_A_ENABLED === 'true') {
        try {
          const decision = await processModelAQueueMessage(body, env, new Date());
          if (decision === 'ack' || decision === 'dead_letter') message.ack();
          else message.retry({ delaySeconds: 60 });
        } catch {
          message.retry({ delaySeconds: 60 });
        }
        continue;
      }
      message.retry({ delaySeconds: 300 });
    }
  },

  async scheduled(
    _controller: { scheduledTime?: number; cron?: string },
    env: WorkerRuntimeEnv = {},
    ctx?: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<void> {
    if (env.LIVE_MODEL_A_ENABLED === 'true') {
      const now = new Date();
      const liveRun = runModelAScheduledTick(env, now)
        .then((res) => {
          console.log('MODEL_A_TICK', JSON.stringify(res));
        })
        .catch((err) => {
          console.error('MODEL_A_TICK_ERROR', err instanceof Error ? err.message : String(err));
        });
      const backgroundChecks: Promise<unknown>[] = [liveRun];
      if (env.PUBLICATION_RECONCILIATION_ENABLED === 'true') {
        backgroundChecks.push(
          reconcilePublications({
            db: env.DB,
            now,
            enabled: true,
            deploymentVerified: env.PUBLICATION_RECONCILIATION_DEPLOYMENT_VERIFIED === 'true',
          }).catch(() => undefined),
        );
      }
      if (env.SOURCE_RIGHTS_EXPIRY_RECONCILIATION_ENABLED === 'true') {
        backgroundChecks.push(
          reconcileExpiredSourceRights({ db: env.DB, now, enabled: true }).catch(() => undefined),
        );
      }
      const combined = Promise.allSettled(backgroundChecks);
      if (ctx) ctx.waitUntil(combined);
      else await combined;
      return;
    }
    const work = handleScheduledTick({ db: env.DB, queue: env.JOBS_QUEUE,
      reviewedSourcePollingEnabled: env.SOURCE_POLL_SCHEDULER_ENABLED==='true',
      consumerEnabled: env.SOURCE_POLL_CONSUMER_ENABLED==='true',
      deploymentVerified: false /* hard hold: controlled egress not implemented/verified */ });
    const publications = reconcilePublications({db:env.DB,now:new Date(),
      enabled:env.PUBLICATION_RECONCILIATION_ENABLED==='true',
      deploymentVerified:env.PUBLICATION_RECONCILIATION_DEPLOYMENT_VERIFIED==='true'});
    const rights = reconcileExpiredSourceRights({db:env.DB,now:new Date(),enabled:env.SOURCE_RIGHTS_EXPIRY_RECONCILIATION_ENABLED==='true'});
    // Wait for independent components even if one fails, and expose only
    // sanitized status codes. No publication send or retry is performed here.
    const observable=Promise.allSettled([work,publications,rights]).then(([source,journal,rightsResult])=>{
      if(source.status==='rejected' || journal.status==='rejected' || rightsResult.status==='rejected')throw new Error('SCHEDULED_COMPONENT_FAILED');
      if(source.value.issues>0 || (env.SOURCE_POLL_SCHEDULER_ENABLED==='true' && !source.value.executed))
        throw new Error(source.value.reason);
      if(rightsResult.value>0)throw new Error('SOURCE_RIGHTS_REVIEW_REQUIRED');
      if(journal.value.executed && journal.value.health && Object.values(journal.value.health).some(Boolean))
        throw new Error('PUBLICATION_RECONCILIATION_REQUIRED');
      if(!source.value.executed)console.warn(source.value.reason);
    });
    const notify=async(event:'scheduled_tick_failed'|'scheduled_tick_heartbeat')=>{
      const outcome=await emitSafetyAlert({db:env.DB,enabled:env.SAFETY_ALERTS_ENABLED==='true',
        deploymentVerified:env.SAFETY_ALERTS_DEPLOYMENT_VERIFIED==='true',webhook:env.SAFETY_ALERT_WEBHOOK_URL??'',event,now:new Date()});
      if(outcome==='not_configured' || outcome==='unknown')throw new Error('SAFETY_ALERT_UNCONFIRMED');
    };
    const monitored=observable.then(async()=>{await notify('scheduled_tick_heartbeat');},async(error:unknown)=>{
      try {await notify('scheduled_tick_failed');}catch{/* preserve the existing scheduled failure */}
      throw error;
    });
    if (ctx) ctx.waitUntil(monitored);
    else await monitored;
  },
};

/** Internal processing primitive for local mock tests; Worker queue entrypoint is hard-held. */
export async function consumeSourceQueue(
    batch: { messages: readonly {body: unknown; ack(): void; retry(options?: {delaySeconds: number}): void}[] },
    env: WorkerRuntimeEnv = {},
  ): Promise<void> {
    for (const message of batch.messages) {
      try { requireSourceCollectionReady(); } catch { message.retry({delaySeconds:300}); continue; }
      if (env.SOURCE_POLL_CONSUMER_ENABLED !== 'true' || !env.DB || typeof env.SOURCE_EGRESS?.fetch !== 'function') { message.retry({delaySeconds: 300}); continue; }
      try {
        const decision=await consumeQueueJob(env.DB,message.body,new Date(),{
          'source.poll': {run: (payload,lease)=>pollReviewedSource(env.DB!,payload,new Date(),lease,request=>env.SOURCE_EGRESS!.fetch(request))},
        }, {allowSourceLeaseRecovery: env.SOURCE_POLL_LEASE_RECOVERY_ENABLED==='true' &&
          env.SOURCE_POLL_DEPLOYMENT_VERIFIED==='true' && Boolean(env.JOBS_DLQ) && typeof env.SOURCE_EGRESS?.fetch==='function'});
        if(decision==='ack') message.ack();
        else if(decision==='dead_letter') {
          const original=validateQueueMessage(message.body);
          // D1 failure state is durable; forward only sanitized identifiers to a
          // separately bound dead-letter Queue. Duplicate DLQ copies are possible.
          if(!original || !env.JOBS_DLQ) {message.retry({delaySeconds:60});continue;}
          await env.JOBS_DLQ.send({schemaVersion:1,kind:'job.dead_letter',jobId:original.jobId,eventId:original.eventId});
          message.ack();
        } else message.retry({delaySeconds:60});
      } catch { message.retry({delaySeconds:60}); }
    }
}
