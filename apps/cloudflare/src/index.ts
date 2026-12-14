/**
 * Cloudflare Worker entrypoint.
 * Preserves Phase 0 /health contract, routes authenticated /api/admin/* endpoints,
 * and connects bounded scheduled() cron execution to the transactional outbox.
 */

import { handleAdminRequest, type WorkerRuntimeEnv } from './admin/api';
import { handleScheduledTick } from './scheduler/orchestrator';

export default {
  async fetch(request: Request, env: WorkerRuntimeEnv = {}): Promise<Response> {
    const pathname = new URL(request.url).pathname;

    if (pathname === '/health') {
      if (request.method !== 'GET') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
      }
      return Response.json({ project: 'EXAM UPDATE HUB', version: '0.1.0', phase: 'foundation' });
    }

    if (pathname.startsWith('/api/admin/')) {
      return handleAdminRequest(request, env);
    }

    return new Response('Not found', { status: 404 });
  },

  async scheduled(
    _controller: { scheduledTime?: number; cron?: string },
    env: WorkerRuntimeEnv = {},
    ctx?: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<void> {
    const work = handleScheduledTick({ db: env.DB, queue: env.JOBS_QUEUE });
    if (ctx) ctx.waitUntil(work);
    else await work;
  },
};
