import { describe, expect, it } from 'vitest';
import { getLiveObservabilityMetrics } from '../../apps/cloudflare/src/live/durable_queue';

type MetricsDb = NonNullable<Parameters<typeof getLiveObservabilityMetrics>[0]>;

describe('getLiveObservabilityMetrics', () => {
  it('does not count healthy numeric-200 portal rows as failed', async () => {
    const healthRows = [
      {
        portal_id: 'ok_portal',
        last_checked_at: '2026-12-23T04:00:00.000Z',
        last_ok_at: '2026-12-23T04:00:00.000Z',
        last_status: 200,
        last_error: '',
        consecutive_failures: 0,
        links_found: 12,
      },
      {
        portal_id: 'another_ok',
        last_checked_at: '2026-12-23T04:01:00.000Z',
        last_ok_at: '2026-12-23T04:01:00.000Z',
        last_status: 200,
        last_error: '',
        consecutive_failures: 0,
        links_found: 5,
      },
      {
        portal_id: 'failing_portal',
        last_checked_at: '2026-12-23T04:02:00.000Z',
        last_ok_at: '2026-12-22T04:02:00.000Z',
        last_status: 504,
        last_error: 'upstream_timeout',
        consecutive_failures: 3,
        links_found: 0,
      },
      {
        portal_id: 'fresh_failure',
        last_checked_at: '2026-12-23T04:03:00.000Z',
        last_ok_at: null,
        last_status: 403,
        last_error: 'forbidden',
        consecutive_failures: 0,
        links_found: 0,
      },
    ];

    const fakeDb = {
      prepare(sql: string) {
        const rows = (): unknown => {
          if (sql.includes('FROM live_portal_health')) return healthRows;
          if (sql.includes('GROUP BY authorization_status')) {
            return [
              { authorization_status: 'protected_approved', c: 30 },
              { authorization_status: 'unverified', c: 29 },
            ];
          }
          if (sql.includes('FROM live_portals WHERE enabled = 1')) return { c: 54 };
          if (sql.includes('COUNT(*) as c FROM live_portals')) return { c: 59 };
          if (sql.includes('GROUP BY queue_status')) return [];
          if (sql.includes('created_at FROM live_pending_notices')) return null;
          if (sql.includes('GROUP BY event_type')) return [];
          if (sql.includes('FROM live_scheduler_runs')) return [];
          if (sql.includes('FROM live_pending_notices WHERE substr')) return { c: 3 };
          return null;
        };
        return {
          bind: (..._args: unknown[]) => ({
            all: async () => ({ results: rows() ?? [] }),
            first: async () => rows(),
          }),
        };
      },
    } as unknown as MetricsDb;

    const metrics = await getLiveObservabilityMetrics(fakeDb, new Date('2026-12-23T04:30:00.000Z'));
    const portals = metrics.portals as {
      failed_count: number;
      failed_portals: Array<{ portal_id: string }>;
      scanned_today: number;
      succeeded_today: number;
    };
    expect(metrics.ok).toBe(true);
    expect(portals.scanned_today).toBe(4);
    expect(portals.succeeded_today).toBe(2);
    expect(portals.failed_count).toBe(2);
    expect(portals.failed_portals.map((r) => r.portal_id).sort()).toEqual(['failing_portal', 'fresh_failure']);
  });
});
