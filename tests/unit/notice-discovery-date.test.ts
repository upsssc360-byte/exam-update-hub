import { describe, expect, it } from 'vitest';
import { isFreshListedDate } from '../../apps/cloudflare/src/live/model_a_monitor';

describe('listing date at discovery', () => {
  const now = new Date('2026-12-25T20:00:00Z'); // 26 December in IST

  it('accepts today and yesterday in IST on a first scan', () => {
    expect(isFreshListedDate('2026-12-26', now)).toBe(true);
    expect(isFreshListedDate('2026-12-25', now)).toBe(true);
  });

  it('does not treat missing, old or future dates as fresh', () => {
    for (const date of ['', '2026-12-24', '2026-12-27', '26/12/2026']) {
      expect(isFreshListedDate(date, now)).toBe(false);
    }
  });
});
