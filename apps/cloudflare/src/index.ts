/** Phase 0 only: no external connections or live integrations. */
export default {
  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname !== '/health') {
      return new Response('Not found', { status: 404 });
    }
    if (request.method !== 'GET') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
    }
    return Response.json({ project: 'EXAM UPDATE HUB', version: '0.1.0', phase: 'foundation' });
  },
};
