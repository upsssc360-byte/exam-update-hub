/** Resolve only the uniquely named staging D1 from an authenticated account list.
 * No IDs from configuration are accepted without matching the live listing. */
import { readFileSync } from 'node:fs';

try {
  const list = JSON.parse(readFileSync(0, 'utf8'));
  const configured = (process.env.STAGING_D1_DATABASE_ID || '').trim();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!Array.isArray(list) || (configured && !uuid.test(configured))) throw new Error();
  const matches = list.filter(item => item && typeof item === 'object' && item.name === 'exam-update-hub-staging-db');
  if (matches.length > 1) throw new Error();
  if (matches.length === 0) {
    if (configured) throw new Error(); // Never trust an unverified fallback ID.
    process.stdout.write('missing');
  } else {
    const id = matches[0].uuid;
    if (typeof id !== 'string' || !uuid.test(id) || (configured && configured.toLowerCase() !== id.toLowerCase())) throw new Error();
    process.stdout.write(id.toLowerCase());
  }
} catch {
  console.error('STAGING_D1_IDENTITY_NOT_VERIFIED');
  process.exit(1);
}
