export interface QueueMessage {
  schemaVersion: 1; eventId: string; eventType: 'job.ready'; jobId: string; createdAt: string; correlationId: string;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function validateQueueMessage(value: unknown): QueueMessage | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join(',') !== 'correlationId,createdAt,eventId,eventType,jobId,schemaVersion') return null;
  if (v.schemaVersion !== 1 || v.eventType !== 'job.ready' || typeof v.eventId !== 'string' || !uuid.test(v.eventId)
    || typeof v.jobId !== 'string' || !uuid.test(v.jobId) || typeof v.correlationId !== 'string' || !uuid.test(v.correlationId)
    || typeof v.createdAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v.createdAt)
    || Number.isNaN(Date.parse(v.createdAt)) || new Date(v.createdAt).toISOString() !== v.createdAt) return null;
  return v as unknown as QueueMessage;
}
