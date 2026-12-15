-- New individual decisions on the identical frozen text; no journal recreation.
CREATE TABLE publication_rereviews (
 id TEXT PRIMARY KEY NOT NULL,
 publication_id TEXT NOT NULL REFERENCES publication_journal(id) ON DELETE RESTRICT,
 review_id TEXT NOT NULL REFERENCES publication_reviews(id) ON DELETE RESTRICT,
 update_content_hash TEXT NOT NULL CHECK(length(update_content_hash)=64),
 text_sha256 TEXT NOT NULL CHECK(length(text_sha256)=64),
 source_url TEXT NOT NULL CHECK(length(source_url) BETWEEN 1 AND 2048),
 reviewer_id TEXT NOT NULL CHECK(reviewer_id GLOB 'cf-access:*' AND length(reviewer_id) BETWEEN 11 AND 120),
 evidence_ref TEXT NOT NULL CHECK(length(evidence_ref) BETWEEN 8 AND 200),
 reviewed_at TEXT NOT NULL CHECK(reviewed_at GLOB '????-??-??T??:??:??*Z')
);
CREATE INDEX publication_rereview_lookup ON publication_rereviews(publication_id,reviewed_at);
CREATE TABLE publication_rereview_revocations (
 rereview_id TEXT PRIMARY KEY NOT NULL REFERENCES publication_rereviews(id) ON DELETE RESTRICT,
 actor_id TEXT NOT NULL CHECK(actor_id GLOB 'cf-access:*' AND length(actor_id) BETWEEN 11 AND 120),
 reason TEXT NOT NULL CHECK(reason IN ('incorrect_content','source_changed','other_safety_hold')),
 revoked_at TEXT NOT NULL CHECK(revoked_at GLOB '????-??-??T??:??:??*Z')
);
CREATE TRIGGER publication_rereview_pending_only BEFORE INSERT ON publication_rereviews
WHEN NOT EXISTS(SELECT 1 FROM publication_journal j JOIN publication_reviews r ON r.id=j.review_id
 WHERE j.id=NEW.publication_id AND j.state='pending' AND r.id=NEW.review_id AND r.update_content_hash=NEW.update_content_hash
 AND r.text_sha256=NEW.text_sha256 AND r.source_url=NEW.source_url)
 OR EXISTS(SELECT 1 FROM publication_cancellations c WHERE c.publication_id=NEW.publication_id)
BEGIN SELECT RAISE(ABORT,'rereview requires unchanged pending intent'); END;
CREATE TRIGGER publication_rereview_no_update BEFORE UPDATE ON publication_rereviews BEGIN SELECT RAISE(ABORT,'rereview immutable'); END;
CREATE TRIGGER publication_rereview_no_delete BEFORE DELETE ON publication_rereviews BEGIN SELECT RAISE(ABORT,'rereview deletion forbidden'); END;
CREATE TRIGGER publication_rereview_revocation_no_update BEFORE UPDATE ON publication_rereview_revocations BEGIN SELECT RAISE(ABORT,'revocation immutable'); END;
CREATE TRIGGER publication_rereview_revocation_no_delete BEFORE DELETE ON publication_rereview_revocations BEGIN SELECT RAISE(ABORT,'revocation deletion forbidden'); END;
CREATE TRIGGER publication_rereview_audit AFTER INSERT ON publication_rereviews BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 VALUES(lower(hex(randomblob(16))),'admin',NEW.reviewer_id,'publication_rereviewed','publication',NEW.publication_id,'success',json_object('rereview_id',NEW.id),NEW.reviewed_at);
END;
CREATE TRIGGER publication_rereview_revocation_audit AFTER INSERT ON publication_rereview_revocations BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 SELECT lower(hex(randomblob(16))),'admin',NEW.actor_id,'publication_rereview_revoked','publication',r.publication_id,'success',json_object('reason',NEW.reason),NEW.revoked_at
 FROM publication_rereviews r WHERE r.id=NEW.rereview_id;
END;
CREATE TRIGGER publication_rereview_revocation_pending_only BEFORE INSERT ON publication_rereview_revocations
WHEN NOT EXISTS(SELECT 1 FROM publication_rereviews r JOIN publication_journal j ON j.id=r.publication_id
 WHERE r.id=NEW.rereview_id AND j.state='pending')
BEGIN SELECT RAISE(ABORT,'revocation requires pending intent'); END;
