import { describe, expect, it } from 'vitest';
import { publishCooldownThresholdMs } from '../../apps/cloudflare/src/live/model_a_monitor';

describe('publication interval', () => {
  it('does not shorten the interval for a workflow callback', () => {
    for (let second = 0; second <= 240; second++) {
      const direct = publishCooldownThresholdMs(second * 1000);
      const workflow = publishCooldownThresholdMs(second * 1000, 180_000, true);
      expect(workflow).toBe(direct);
      expect(direct).toBeGreaterThanOrEqual(180_000);
      expect(direct).toBeLessThanOrEqual(230_000);
    }
  });

  it('enforces the minimum when a shorter interval is configured', () => {
    expect(publishCooldownThresholdMs(0, 1000, true)).toBeGreaterThanOrEqual(180_000);
  });
});
