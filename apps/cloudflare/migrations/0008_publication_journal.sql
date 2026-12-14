-- Local foundation only. No endpoint, queue consumer or scheduled sender is enabled.
-- Production requires authenticated reviewer identity, deployment, and real staging tests.
CREATE TABLE publication_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  exam_update_id TEXT NOT NULL REFERENCES exam_updates(id) ON DELETE RESTRICT,
  update_content_hash TEXT NOT NULL CHECK(length(update_content_hash)=64),
  source_url TEXT NOT NULL CHECK(length(source_url) BETWEEN 1 AND 2048),
  reviewer_id TEXT NOT NULL CHECK(length(reviewer_id) BETWEEN 1 AND 128 AND reviewer_id <> 'shared-admin'),
  reviewed_text TEXT NOT NULL CHECK(length(reviewed_text) BETWEEN 1 AND 4000),
  text_sha256 TEXT NOT NULL CHECK(length(text_sha256)=64),
  reviewed_at TEXT NOT NULL CHECK(reviewed_at GLOB '????-??-??T??:??:??*Z'),
  revoked_at TEXT CHECK(revoked_at IS NULL OR revoked_at GLOB '????-??-??T??:??:??*Z'),
  UNIQUE(exam_update_id,update_content_hash)
);
CREATE TRIGGER publication_review_immutable BEFORE UPDATE ON publication_reviews
WHEN NEW.id<>OLD.id OR NEW.exam_update_id<>OLD.exam_update_id OR NEW.update_content_hash<>OLD.update_content_hash
 OR NEW.source_url<>OLD.source_url OR NEW.reviewer_id<>OLD.reviewer_id OR NEW.reviewed_text<>OLD.reviewed_text OR NEW.text_sha256<>OLD.text_sha256
 OR NEW.reviewed_at<>OLD.reviewed_at OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
BEGIN SELECT RAISE(ABORT,'review immutable except one-way revocation'); END;
CREATE TABLE publication_journal (
  id TEXT PRIMARY KEY NOT NULL,
  exam_update_id TEXT NOT NULL REFERENCES exam_updates(id) ON DELETE RESTRICT,
  review_id TEXT NOT NULL REFERENCES publication_reviews(id) ON DELETE RESTRICT,
  destination TEXT NOT NULL CHECK(destination='@examupdatehub1'),
  state TEXT NOT NULL CHECK(state IN ('pending','sending','sent','rejected','unknown')),
  claim_token TEXT,
  claimed_at TEXT,
  claim_day TEXT,
  external_message_id TEXT,
  outcome_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(exam_update_id,destination),
  CHECK((state='pending' AND claim_token IS NULL AND claimed_at IS NULL AND claim_day IS NULL)
     OR (state<>'pending' AND claim_token IS NOT NULL AND claimed_at IS NOT NULL AND claim_day IS NOT NULL)),
  CHECK((state='sent' AND external_message_id IS NOT NULL) OR (state<>'sent' AND external_message_id IS NULL))
);
CREATE INDEX publication_journal_cap_idx ON publication_journal(destination,claim_day);
CREATE INDEX publication_journal_stale_idx ON publication_journal(state,claimed_at);
CREATE TRIGGER publication_journal_immutable BEFORE UPDATE ON publication_journal
WHEN NEW.id<>OLD.id OR NEW.exam_update_id<>OLD.exam_update_id OR NEW.review_id<>OLD.review_id
 OR NEW.destination<>OLD.destination OR NEW.created_at<>OLD.created_at
 OR (OLD.claim_token IS NOT NULL AND (NEW.claim_token IS NOT OLD.claim_token OR NEW.claimed_at IS NOT OLD.claimed_at OR NEW.claim_day IS NOT OLD.claim_day))
 OR NOT ((OLD.state='pending' AND NEW.state='sending') OR (OLD.state='sending' AND NEW.state IN ('sent','rejected','unknown')))
BEGIN SELECT RAISE(ABORT,'invalid publication transition'); END;
CREATE TRIGGER publication_review_no_delete BEFORE DELETE ON publication_reviews
BEGIN SELECT RAISE(ABORT,'review deletion forbidden'); END;
CREATE TRIGGER publication_journal_no_delete BEFORE DELETE ON publication_journal
BEGIN SELECT RAISE(ABORT,'publication journal deletion forbidden'); END;
CREATE TRIGGER publication_journal_audit_created AFTER INSERT ON publication_journal
BEGIN
  INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
  VALUES(lower(hex(randomblob(16))),'system','publication_journal','publication_enqueued','publication',NEW.id,'success','{}',NEW.created_at);
END;
CREATE TRIGGER publication_journal_audit_state AFTER UPDATE OF state ON publication_journal
BEGIN
  INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
  VALUES(lower(hex(randomblob(16))),'system','publication_journal','publication_' || NEW.state,'publication',NEW.id,
    CASE WHEN NEW.state IN ('unknown','rejected') THEN 'failed' ELSE 'success' END,'{}',NEW.updated_at);
END;
CREATE TRIGGER publication_review_audit_created AFTER INSERT ON publication_reviews
BEGIN
  INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
  VALUES(lower(hex(randomblob(16))),'admin',NEW.reviewer_id,'publication_review_approved','exam_update',NEW.exam_update_id,'success','{}',NEW.reviewed_at);
END;
CREATE TRIGGER publication_review_audit_revoked AFTER UPDATE OF revoked_at ON publication_reviews
BEGIN
  INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
  VALUES(lower(hex(randomblob(16))),'system','database','publication_review_revoked','exam_update',NEW.exam_update_id,'success','{}',NEW.revoked_at);
END;
