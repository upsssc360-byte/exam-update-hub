-- Fail-closed local rights/snapshot fences. Evidence is an assertion, not proof.
-- Existing reviews deliberately have no binding and cannot be claimed after this migration.
CREATE TABLE source_fetch_permissions (
 evidence_id TEXT PRIMARY KEY NOT NULL REFERENCES source_rights_evidence(id) ON DELETE RESTRICT,
 permission TEXT NOT NULL CHECK(permission IN ('allowed','denied','unknown')),
 actor_id TEXT NOT NULL CHECK(actor_id GLOB 'cf-access:*' AND length(actor_id) BETWEEN 11 AND 120),
 recorded_at TEXT NOT NULL CHECK(julianday(recorded_at) IS NOT NULL)
);
CREATE TRIGGER fetch_permission_no_update BEFORE UPDATE ON source_fetch_permissions BEGIN SELECT RAISE(ABORT,'fetch permission immutable'); END;
CREATE TRIGGER fetch_permission_no_delete BEFORE DELETE ON source_fetch_permissions BEGIN SELECT RAISE(ABORT,'fetch permission immutable'); END;
CREATE TRIGGER fetch_permission_audit AFTER INSERT ON source_fetch_permissions BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 SELECT lower(hex(randomblob(16))),'admin',NEW.actor_id,'source_fetch_permission_recorded','source',e.source_id,'success',json_object('evidence_id',NEW.evidence_id,'permission',NEW.permission),NEW.recorded_at FROM source_rights_evidence e WHERE e.id=NEW.evidence_id;
 UPDATE source_profiles SET enabled=0,verification_status='DEGRADED',degraded_reason='SOURCE_RIGHTS_HOLD',updated_at=NEW.recorded_at
 WHERE id=(SELECT source_id FROM source_rights_evidence WHERE id=NEW.evidence_id) AND NEW.permission<>'allowed';
 UPDATE exam_updates SET verification_status='DEGRADED',updated_at=NEW.recorded_at
 WHERE source_id=(SELECT source_id FROM source_rights_evidence WHERE id=NEW.evidence_id) AND verification_status='VERIFIED' AND NEW.permission<>'allowed';
END;
-- Latest inserted evidence and latest applicable version win, including contradictory records.
CREATE VIEW source_current_authority AS
 SELECT u.id AS update_id,u.content_hash,u.official_source_url,e.id AS evidence_id,e.retrieved_at,e.expires_at,
 f.recorded_at AS permission_at,v.id AS version_id,v.observed_hash AS snapshot_hash,v.observed_at
 FROM exam_updates u JOIN source_profiles s ON s.id=u.source_id
 JOIN source_rights_evidence e ON e.source_id=s.id AND e.official_domain=s.official_domain
 JOIN source_fetch_permissions f ON f.evidence_id=e.id AND f.permission='allowed'
 JOIN source_version_events v ON v.source_id=s.id AND v.update_id=u.id AND v.event_type IN ('baseline','unchanged')
 WHERE s.enabled=1 AND s.verification_status='VERIFIED' AND s.last_verified_at IS NOT NULL
 AND e.storage_permission='allowed' AND e.summary_permission='allowed' AND e.quotation_permission='allowed' AND e.redistribution_permission='allowed'
 AND NOT EXISTS(SELECT 1 FROM source_evidence_revocations x WHERE x.evidence_id=e.id)
 AND NOT EXISTS(SELECT 1 FROM source_rights_evidence newer WHERE newer.source_id=e.source_id AND newer.rowid>e.rowid)
 AND NOT EXISTS(SELECT 1 FROM source_version_events newer WHERE newer.source_id=v.source_id AND (newer.update_id IS NULL OR newer.update_id=u.id) AND newer.rowid>v.rowid)
 AND julianday(e.retrieved_at)<=julianday(v.observed_at) AND julianday(f.recorded_at)<=julianday(v.observed_at);
CREATE TABLE publication_source_bindings (
 review_id TEXT PRIMARY KEY NOT NULL REFERENCES publication_reviews(id) ON DELETE RESTRICT,
 evidence_id TEXT NOT NULL REFERENCES source_rights_evidence(id) ON DELETE RESTRICT,
 version_id TEXT NOT NULL REFERENCES source_version_events(id) ON DELETE RESTRICT,
 content_hash TEXT NOT NULL CHECK(length(content_hash)=64),
 snapshot_hash TEXT NOT NULL CHECK(length(snapshot_hash)=64),
 source_url TEXT NOT NULL,
 reviewer_id TEXT NOT NULL,
 bound_at TEXT NOT NULL
);
CREATE TRIGGER source_binding_no_update BEFORE UPDATE ON publication_source_bindings BEGIN SELECT RAISE(ABORT,'source binding immutable'); END;
CREATE TRIGGER source_binding_no_delete BEFORE DELETE ON publication_source_bindings BEGIN SELECT RAISE(ABORT,'source binding immutable'); END;
CREATE TRIGGER source_binding_guard BEFORE INSERT ON publication_source_bindings
WHEN NOT EXISTS(SELECT 1 FROM publication_reviews r JOIN source_current_authority a ON a.update_id=r.exam_update_id
 WHERE r.id=NEW.review_id AND NEW.reviewer_id=r.reviewer_id AND NEW.bound_at=r.reviewed_at
 AND a.evidence_id=NEW.evidence_id AND a.version_id=NEW.version_id AND a.snapshot_hash=NEW.snapshot_hash
 AND a.content_hash=r.update_content_hash AND NEW.content_hash=r.update_content_hash AND a.official_source_url=r.source_url AND NEW.source_url=r.source_url
 AND julianday(a.retrieved_at)<=julianday(r.reviewed_at) AND julianday(a.permission_at)<=julianday(r.reviewed_at)
 AND julianday(a.expires_at)>julianday(r.reviewed_at) AND julianday(a.observed_at)<=julianday(r.reviewed_at)
 AND julianday(a.observed_at)>=julianday(r.reviewed_at,'-1 day'))
BEGIN SELECT RAISE(ABORT,'source binding authority unavailable'); END;
CREATE TRIGGER source_approval_fence BEFORE UPDATE OF verification_status ON exam_updates
WHEN NEW.verification_status='VERIFIED' AND OLD.verification_status<>'VERIFIED' AND NOT EXISTS(
 SELECT 1 FROM source_current_authority a WHERE a.update_id=NEW.id AND a.content_hash=NEW.content_hash AND a.official_source_url=NEW.official_source_url
 AND julianday(a.expires_at)>julianday(NEW.approved_at) AND julianday(a.retrieved_at)<=julianday(NEW.approved_at)
 AND julianday(a.permission_at)<=julianday(NEW.approved_at) AND julianday(a.observed_at)<=julianday(NEW.approved_at)
 AND julianday(a.observed_at)>=julianday(NEW.approved_at,'-1 day'))
BEGIN SELECT RAISE(ABORT,'current source rights and snapshot required'); END;
CREATE TRIGGER source_review_fence BEFORE INSERT ON publication_reviews
WHEN NOT EXISTS(SELECT 1 FROM source_current_authority a WHERE a.update_id=NEW.exam_update_id AND a.content_hash=NEW.update_content_hash AND a.official_source_url=NEW.source_url
 AND julianday(a.expires_at)>julianday(NEW.reviewed_at) AND julianday(a.retrieved_at)<=julianday(NEW.reviewed_at)
 AND julianday(a.permission_at)<=julianday(NEW.reviewed_at) AND julianday(a.observed_at)<=julianday(NEW.reviewed_at)
 AND julianday(a.observed_at)>=julianday(NEW.reviewed_at,'-1 day'))
BEGIN SELECT RAISE(ABORT,'current source rights and snapshot required'); END;
CREATE TRIGGER source_review_binding AFTER INSERT ON publication_reviews BEGIN
 INSERT INTO publication_source_bindings(review_id,evidence_id,version_id,content_hash,snapshot_hash,source_url,reviewer_id,bound_at)
 SELECT NEW.id,a.evidence_id,a.version_id,NEW.update_content_hash,a.snapshot_hash,NEW.source_url,NEW.reviewer_id,NEW.reviewed_at
 FROM source_current_authority a WHERE a.update_id=NEW.exam_update_id;
END;
-- Eligibility is re-evaluated inside the same atomic claim as the journal state transition.
CREATE VIEW bound_current_authority AS
 SELECT b.review_id,a.retrieved_at,a.permission_at,a.expires_at,a.observed_at
 FROM publication_source_bindings b JOIN publication_reviews r ON r.id=b.review_id
 JOIN source_current_authority a ON a.update_id=r.exam_update_id AND a.evidence_id=b.evidence_id AND a.version_id=b.version_id
 AND a.snapshot_hash=b.snapshot_hash AND a.content_hash=b.content_hash AND a.official_source_url=b.source_url
 WHERE r.update_content_hash=b.content_hash AND r.source_url=b.source_url;
CREATE TRIGGER source_original_claim_fence BEFORE UPDATE OF state ON publication_journal
WHEN NEW.state='sending' AND NOT EXISTS(SELECT 1 FROM bound_current_authority a WHERE a.review_id=NEW.review_id
 AND julianday(a.expires_at)>julianday(NEW.claimed_at) AND julianday(a.retrieved_at)<=julianday(NEW.claimed_at)
 AND julianday(a.permission_at)<=julianday(NEW.claimed_at) AND julianday(a.observed_at)<=julianday(NEW.claimed_at)
 AND julianday(a.observed_at)>=julianday(NEW.claimed_at,'-1 day'))
BEGIN SELECT RAISE(ABORT,'current bound source authority required'); END;
CREATE TRIGGER source_successor_proposal_fence BEFORE INSERT ON publication_successor_proposals
WHEN NOT EXISTS(SELECT 1 FROM bound_current_authority a WHERE a.review_id=NEW.review_id
 AND julianday(a.expires_at)>julianday(NEW.reviewed_at) AND julianday(a.observed_at)<=julianday(NEW.reviewed_at)
 AND julianday(a.observed_at)>=julianday(NEW.reviewed_at,'-1 day'))
BEGIN SELECT RAISE(ABORT,'current bound source authority required'); END;
CREATE TRIGGER source_successor_claim_fence BEFORE UPDATE OF state ON publication_successors
WHEN NEW.state='sending' AND NOT EXISTS(SELECT 1 FROM publication_journal j JOIN bound_current_authority a ON a.review_id=j.review_id WHERE j.id=NEW.parent_id
 AND julianday(a.expires_at)>julianday(NEW.claimed_at) AND julianday(a.observed_at)<=julianday(NEW.claimed_at)
 AND julianday(a.observed_at)>=julianday(NEW.claimed_at,'-1 day'))
BEGIN SELECT RAISE(ABORT,'current bound source authority required'); END;
CREATE TRIGGER source_successor_creation_fence BEFORE INSERT ON publication_successors
WHEN NOT EXISTS(SELECT 1 FROM publication_journal j JOIN bound_current_authority a ON a.review_id=j.review_id WHERE j.id=NEW.parent_id
 AND julianday(a.expires_at)>julianday(NEW.created_at) AND julianday(a.observed_at)<=julianday(NEW.created_at)
 AND julianday(a.observed_at)>=julianday(NEW.created_at,'-1 day'))
BEGIN SELECT RAISE(ABORT,'current bound source authority required'); END;
CREATE TRIGGER source_rights_expiry_audit AFTER UPDATE OF verification_status ON source_profiles
WHEN NEW.verification_status='DEGRADED' AND NEW.degraded_reason='SOURCE_RIGHTS_EXPIRED' AND OLD.enabled=1 AND NEW.enabled=0 BEGIN
 UPDATE exam_updates SET verification_status='DEGRADED',updated_at=NEW.updated_at WHERE source_id=NEW.id AND verification_status='VERIFIED';
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 VALUES(lower(hex(randomblob(16))),'system','rights_reconciler','source_rights_expired','source',NEW.id,'success','{}',NEW.updated_at);
END;
-- INSERT OR REPLACE must not silently erase immutable rows with recursive_triggers off.
CREATE TRIGGER source_rights_no_replace BEFORE INSERT ON source_rights_evidence WHEN EXISTS(SELECT 1 FROM source_rights_evidence WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'rights evidence already exists'); END;
CREATE TRIGGER source_version_no_replace BEFORE INSERT ON source_version_events WHEN EXISTS(SELECT 1 FROM source_version_events WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'source version already exists'); END;
CREATE TRIGGER source_revocation_no_replace BEFORE INSERT ON source_evidence_revocations WHEN EXISTS(SELECT 1 FROM source_evidence_revocations WHERE evidence_id=NEW.evidence_id)
BEGIN SELECT RAISE(ABORT,'source revocation already exists'); END;
CREATE TRIGGER source_fetch_no_replace BEFORE INSERT ON source_fetch_permissions WHEN EXISTS(SELECT 1 FROM source_fetch_permissions WHERE evidence_id=NEW.evidence_id)
BEGIN SELECT RAISE(ABORT,'fetch permission already exists'); END;
CREATE TRIGGER publication_source_binding_no_replace BEFORE INSERT ON publication_source_bindings WHEN EXISTS(SELECT 1 FROM publication_source_bindings WHERE review_id=NEW.review_id)
BEGIN SELECT RAISE(ABORT,'publication binding already exists'); END;
-- A version must reference an existing update, so insertion as VERIFIED is never admissible.
CREATE TRIGGER source_no_initial_verified BEFORE INSERT ON exam_updates WHEN NEW.verification_status='VERIFIED'
BEGIN SELECT RAISE(ABORT,'verified update requires existing bound source authority'); END;
