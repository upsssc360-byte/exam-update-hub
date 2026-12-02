/** Local foundation only: no route exposes this validator. */
export interface ValidatedJobRequest {
  jobType: 'foundation.noop';
  payload: Record<string, never>;
  idempotencyKey: string;
  scheduledAt: string | null;
  priority: number;
  maxAttempts: number;
}
export class JobValidationError extends Error {
  constructor() { super('Invalid job request'); this.name = 'JobValidationError'; }
}
function plainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}
export function validateJobRequest(value: unknown): ValidatedJobRequest {
  if (!plainObject(value)) throw new JobValidationError();
  const allowed = new Set(['jobType', 'payload', 'idempotencyKey', 'scheduledAt', 'priority', 'maxAttempts']);
  if (Object.keys(value).some(key => !allowed.has(key))) throw new JobValidationError();
  if (value.jobType !== 'foundation.noop' || !plainObject(value.payload) || Object.keys(value.payload).length !== 0)
    throw new JobValidationError();
  if (typeof value.idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.idempotencyKey))
    throw new JobValidationError();
  const scheduled = value.scheduledAt === undefined ? null : value.scheduledAt;
  if (scheduled !== null && (typeof scheduled !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(scheduled) ||
      Number.isNaN(Date.parse(scheduled)) || new Date(scheduled).toISOString() !== scheduled))
    throw new JobValidationError();
  const priority = value.priority === undefined ? 0 : value.priority;
  const maxAttempts = value.maxAttempts === undefined ? 3 : value.maxAttempts;
  if (typeof priority !== 'number' || !Number.isInteger(priority) || priority < 0 || priority > 9 ||
      typeof maxAttempts !== 'number' || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5)
    throw new JobValidationError();
  return { jobType: 'foundation.noop', payload: {}, idempotencyKey: value.idempotencyKey,
    scheduledAt: scheduled, priority, maxAttempts };
}
