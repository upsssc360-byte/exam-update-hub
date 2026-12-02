/**
 * Cloudflare Worker entrypoint.
 * Preserves Phase 0 /health contract while routing authenticated /api/admin/* endpoints.
 */

import { handleAdminRequest, type WorkerRuntimeEnv } from './admin/api';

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
};
