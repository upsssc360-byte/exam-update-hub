/** Optional safety-only expiry sweep; never enables a source or performs network I/O. */
import type { AtomicDatabase } from '../outbox/create';

export async function reconcileExpiredSourceRights(input:{db?:AtomicDatabase;enabled:boolean;now:Date}):Promise<number> {
  if(!input.enabled || !input.db)return 0;
  const time=input.now.toISOString();
  const result=await input.db.prepare(`UPDATE source_profiles SET enabled=0,verification_status='DEGRADED',degraded_reason='SOURCE_RIGHTS_EXPIRED',updated_at=?
    WHERE id IN (SELECT s.id FROM source_profiles s WHERE s.enabled=1 AND NOT EXISTS(
      SELECT 1 FROM source_rights_evidence e JOIN source_fetch_permissions f ON f.evidence_id=e.id
      WHERE e.source_id=s.id AND e.official_domain=s.official_domain AND f.permission='allowed'
      AND e.storage_permission='allowed' AND e.summary_permission='allowed' AND e.quotation_permission='allowed' AND e.redistribution_permission='allowed'
      AND julianday(e.retrieved_at)<=julianday(?) AND julianday(f.recorded_at)<=julianday(?) AND julianday(e.expires_at)>julianday(?)
      AND NOT EXISTS(SELECT 1 FROM source_evidence_revocations x WHERE x.evidence_id=e.id)
      AND NOT EXISTS(SELECT 1 FROM source_rights_evidence newer WHERE newer.source_id=e.source_id AND newer.rowid>e.rowid)
    ) ORDER BY s.id LIMIT 25)`)
    .bind(time,time,time,time).run();
  return result.meta.changes;
}
