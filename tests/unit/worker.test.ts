import { describe, expect, it } from 'vitest';
import worker from '../../apps/cloudflare/src/index';

describe('Phase 0 health Worker', () => {
  it('returns truthful project metadata', async () => {
    const response = await worker.fetch(new Request('https://example.test/health'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ project: 'EXAM UPDATE HUB', version: '0.1.0', phase: 'foundation' });
  });
  it('rejects unknown routes', async () => {
    expect((await worker.fetch(new Request('https://example.test/'))).status).toBe(404);
  });
  it('does not accept writes on health', async () => {
    const response = await worker.fetch(new Request('https://example.test/health', { method: 'POST' }));
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET');
  });
});
