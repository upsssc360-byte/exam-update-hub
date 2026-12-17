-- A cancellation is an irreversible, authenticated stop for a pending intent.
-- It does not assert non-delivery, resolve an in-flight/unknown send, or permit re-review/resend.
CREATE TABLE publication_cancellations (
  publication_id TEXT PRIMARY KEY NOT NULL REFERENCES publication_journal(id) ON DELETE RESTRICT,
  actor_id TEXT NOT NULL CHECK(actor_id GLOB 'cf-access:*' AND length(actor_id) BETWEEN 11 AND 120),
  reason TEXT NOT NULL CHECK(reason IN ('expired_review','incorrect_content','source_changed','other_safety_hold')),
  cancelled_at TEXT NOT NULL CHECK(cancelled_at GLOB '????-??-??T??:??:??*Z')
);
CREATE TRIGGER publication_cancel_pending_only BEFORE INSERT ON publication_cancellations
WHEN NOT EXISTS(SELECT 1 FROM publication_journal WHERE id=NEW.publication_id AND state='pending')
BEGIN SELECT RAISE(ABORT,'only pending publication may be cancelled'); END;
CREATE TRIGGER publication_cancel_no_update BEFORE UPDATE ON publication_cancellations
BEGIN SELECT RAISE(ABORT,'cancellation immutable'); END;
CREATE TRIGGER publication_cancel_no_delete BEFORE DELETE ON publication_cancellations
BEGIN SELECT RAISE(ABORT,'cancellation deletion forbidden'); END;
CREATE TRIGGER publication_cancel_blocks_claim BEFORE UPDATE OF state ON publication_journal
WHEN NEW.state='sending' AND EXISTS(SELECT 1 FROM publication_cancellations WHERE publication_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'cancelled publication cannot be claimed'); END;
CREATE TRIGGER publication_cancel_audit AFTER INSERT ON publication_cancellations
BEGIN
  INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
  VALUES(lower(hex(randomblob(16))),'admin',NEW.actor_id,'publication_cancelled','publication',NEW.publication_id,'success',json_object('reason',NEW.reason),NEW.cancelled_at);
END;
