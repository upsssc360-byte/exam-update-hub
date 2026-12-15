-- Local-only append-only evidence/invalidation foundation. It does not enable collection.
CREATE TABLE source_rights_evidence (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES source_profiles(id) ON DELETE RESTRICT,
  official_domain TEXT NOT NULL CHECK(length(official_domain) BETWEEN 3 AND 253),
  ownership_ref TEXT NOT NULL CHECK(length(ownership_ref) BETWEEN 8 AND 200),
  terms_ref TEXT NOT NULL CHECK(length(terms_ref) BETWEEN 8 AND 200),
  crawl_policy_ref TEXT NOT NULL CHECK(length(crawl_policy_ref) BETWEEN 8 AND 200),
  storage_permission TEXT NOT NULL CHECK(storage_permission IN ('allowed','denied','unknown')),
  summary_permission TEXT NOT NULL CHECK(summary_permission IN ('allowed','denied','unknown')),
  quotation_permission TEXT NOT NULL CHECK(quotation_permission IN ('allowed','denied','unknown')),
  redistribution_permission TEXT NOT NULL CHECK(redistribution_permission IN ('allowed','denied','unknown')),
  actor_id TEXT NOT NULL CHECK(actor_id GLOB 'cf-access:*' AND length(actor_id) BETWEEN 11 AND 120),
  retrieved_at TEXT NOT NULL CHECK(julianday(retrieved_at) IS NOT NULL),
  expires_at TEXT NOT NULL CHECK(julianday(expires_at)>julianday(retrieved_at))
);
CREATE TRIGGER source_evidence_domain_guard BEFORE INSERT ON source_rights_evidence
WHEN NOT EXISTS(SELECT 1 FROM source_profiles WHERE id=NEW.source_id AND official_domain=NEW.official_domain)
BEGIN SELECT RAISE(ABORT,'source domain mismatch'); END;
CREATE TRIGGER source_evidence_no_update BEFORE UPDATE ON source_rights_evidence BEGIN SELECT RAISE(ABORT,'source evidence immutable'); END;
CREATE TRIGGER source_evidence_no_delete BEFORE DELETE ON source_rights_evidence BEGIN SELECT RAISE(ABORT,'source evidence immutable'); END;
CREATE TABLE source_evidence_revocations (
  evidence_id TEXT PRIMARY KEY NOT NULL REFERENCES source_rights_evidence(id) ON DELETE RESTRICT,
  actor_id TEXT NOT NULL CHECK(actor_id GLOB 'cf-access:*' AND length(actor_id) BETWEEN 11 AND 120),
  reason TEXT NOT NULL CHECK(reason IN ('revoked_permission','contradictory_evidence','other_safety_hold')),
  revoked_at TEXT NOT NULL CHECK(julianday(revoked_at) IS NOT NULL)
);
CREATE TRIGGER source_revocation_no_update BEFORE UPDATE ON source_evidence_revocations BEGIN SELECT RAISE(ABORT,'source revocation immutable'); END;
CREATE TRIGGER source_revocation_no_delete BEFORE DELETE ON source_evidence_revocations BEGIN SELECT RAISE(ABORT,'source revocation immutable'); END;
CREATE TABLE source_version_events (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES source_profiles(id) ON DELETE RESTRICT,
  update_id TEXT REFERENCES exam_updates(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK(event_type IN ('baseline','unchanged','modified','corrected','withdrawn','deleted','unavailable')),
  previous_hash TEXT CHECK(previous_hash IS NULL OR (length(previous_hash)=64 AND previous_hash NOT GLOB '*[^0-9a-f]*')),
  observed_hash TEXT CHECK(observed_hash IS NULL OR (length(observed_hash)=64 AND observed_hash NOT GLOB '*[^0-9a-f]*')),
  evidence_ref TEXT NOT NULL CHECK(length(evidence_ref) BETWEEN 8 AND 200),
  actor_id TEXT NOT NULL CHECK(actor_id GLOB 'cf-access:*' AND length(actor_id) BETWEEN 11 AND 120),
  observed_at TEXT NOT NULL CHECK(julianday(observed_at) IS NOT NULL),
  CHECK(event_type NOT IN ('baseline','unchanged','modified','corrected') OR observed_hash IS NOT NULL),
  CHECK(event_type NOT IN ('modified','corrected') OR (previous_hash IS NOT NULL AND previous_hash<>observed_hash))
);
CREATE TRIGGER source_version_update_guard BEFORE INSERT ON source_version_events
WHEN NEW.update_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM exam_updates WHERE id=NEW.update_id AND source_id=NEW.source_id)
BEGIN SELECT RAISE(ABORT,'update source mismatch'); END;
CREATE TRIGGER source_version_no_update BEFORE UPDATE ON source_version_events BEGIN SELECT RAISE(ABORT,'source version immutable'); END;
CREATE TRIGGER source_version_no_delete BEFORE DELETE ON source_version_events BEGIN SELECT RAISE(ABORT,'source version immutable'); END;
CREATE TRIGGER source_version_audit AFTER INSERT ON source_version_events BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 VALUES(lower(hex(randomblob(16))),'admin',NEW.actor_id,'source_'||NEW.event_type,'source',NEW.source_id,'success',json_object('event_id',NEW.id,'update_id',NEW.update_id),NEW.observed_at);
 UPDATE source_profiles SET enabled=0,verification_status='DEGRADED',degraded_reason='SOURCE_LIFECYCLE_HOLD',updated_at=NEW.observed_at
 WHERE id=NEW.source_id AND NEW.event_type NOT IN ('baseline','unchanged');
 UPDATE exam_updates SET verification_status='DEGRADED',updated_at=NEW.observed_at
 WHERE source_id=NEW.source_id AND verification_status='VERIFIED' AND NEW.event_type NOT IN ('baseline','unchanged');
END;
CREATE TRIGGER source_revocation_audit AFTER INSERT ON source_evidence_revocations BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 SELECT lower(hex(randomblob(16))),'admin',NEW.actor_id,'source_rights_revoked','source',source_id,'success',json_object('evidence_id',NEW.evidence_id,'reason',NEW.reason),NEW.revoked_at FROM source_rights_evidence WHERE id=NEW.evidence_id;
 UPDATE source_profiles SET enabled=0,verification_status='DEGRADED',degraded_reason='SOURCE_RIGHTS_HOLD',updated_at=NEW.revoked_at
 WHERE id=(SELECT source_id FROM source_rights_evidence WHERE id=NEW.evidence_id);
 UPDATE exam_updates SET verification_status='DEGRADED',updated_at=NEW.revoked_at
 WHERE source_id=(SELECT source_id FROM source_rights_evidence WHERE id=NEW.evidence_id) AND verification_status='VERIFIED';
END;
CREATE TRIGGER source_evidence_audit AFTER INSERT ON source_rights_evidence BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 VALUES(lower(hex(randomblob(16))),'admin',NEW.actor_id,'source_evidence_recorded','source',NEW.source_id,'success',json_object('evidence_id',NEW.id),NEW.retrieved_at);
 UPDATE source_profiles SET enabled=0,verification_status='DEGRADED',degraded_reason='SOURCE_RIGHTS_HOLD',updated_at=NEW.retrieved_at
 WHERE id=NEW.source_id AND (NEW.storage_permission<>'allowed' OR NEW.summary_permission<>'allowed' OR NEW.quotation_permission<>'allowed' OR NEW.redistribution_permission<>'allowed' OR julianday(NEW.expires_at)<=julianday('now'));
 UPDATE exam_updates SET verification_status='DEGRADED',updated_at=NEW.retrieved_at
 WHERE source_id=NEW.source_id AND verification_status='VERIFIED' AND (NEW.storage_permission<>'allowed' OR NEW.summary_permission<>'allowed' OR NEW.quotation_permission<>'allowed' OR NEW.redistribution_permission<>'allowed' OR julianday(NEW.expires_at)<=julianday('now'));
END;
-- D1 logical immutability; privileged schema administrators can still bypass it.
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT,'audit immutable'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT,'audit immutable'); END;
CREATE TRIGGER audit_no_replace BEFORE INSERT ON audit_logs WHEN EXISTS(SELECT 1 FROM audit_logs WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'audit id already exists'); END;
