import { describe, expect, it } from 'vitest';
import { validateJobRequest } from '../../apps/cloudflare/src/validation/job';
const valid = {jobType:'foundation.noop',payload:{},idempotencyKey:'fixture:2026-12-01'};
describe('Phase 2 local job validation (not exposed by a route)', () => {
  it('allows only a typed no-op with explicit defaults', () => {
    expect(validateJobRequest(valid)).toEqual({...valid,scheduledAt:null,priority:0,maxAttempts:3});
  });
  it.each([
    null, [], 'x', {}, {...valid, jobType:'telegram.send'}, {...valid, payload:{secret:'value'}},
    {...valid, unexpected:true}, {...valid, idempotencyKey:"' OR 1=1 --"}, {...valid, maxAttempts:6},
    {...valid, priority:1.1}, {...valid, scheduledAt:'2026-02-30T00:00:00.000Z'},
    {...valid, scheduledAt:'2026-12-01T00:00:00+05:30'},
  ])('rejects invalid and unapproved request %#', value => {
    expect(() => validateJobRequest(value)).toThrow('Invalid job request');
  });
});
