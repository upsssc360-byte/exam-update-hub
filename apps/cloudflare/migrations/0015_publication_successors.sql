-- Conservative one-time successor for a cancelled, never-claimed pending intent.
CREATE TABLE publication_successor_proposals (
 id TEXT PRIMARY KEY NOT NULL,
 parent_id TEXT NOT NULL REFERENCES publication_journal(id) ON DELETE RESTRICT,
 review_id TEXT NOT NULL REFERENCES publication_reviews(id) ON DELETE RESTRICT,
 content_hash TEXT NOT NULL CHECK(length(content_hash)=64),
 text_sha256 TEXT NOT NULL CHECK(length(text_sha256)=64),
 source_url TEXT NOT NULL CHECK(length(source_url) BETWEEN 1 AND 2048),
 destination TEXT NOT NULL CHECK(destination='@examupdatehub1'),
 reviewer_id TEXT NOT NULL CHECK(reviewer_id GLOB 'cf-access:*' AND length(reviewer_id) BETWEEN 11 AND 120),
 evidence_ref TEXT NOT NULL CHECK(length(evidence_ref) BETWEEN 8 AND 200),
 reason TEXT NOT NULL CHECK(reason='cancelled_before_claim'),
 reviewed_at TEXT NOT NULL CHECK(reviewed_at GLOB '????-??-??T??:??:??*Z')
);
CREATE TABLE publication_successors (
 id TEXT PRIMARY KEY NOT NULL,
 parent_id TEXT UNIQUE NOT NULL REFERENCES publication_journal(id) ON DELETE RESTRICT,
 proposal_id TEXT UNIQUE NOT NULL REFERENCES publication_successor_proposals(id) ON DELETE RESTRICT,
 confirmer_id TEXT NOT NULL CHECK(confirmer_id GLOB 'cf-access:*' AND length(confirmer_id) BETWEEN 11 AND 120),
 state TEXT NOT NULL CHECK(state IN ('pending','sending','sent','rejected','unknown')),
 claim_token TEXT,
 claimed_at TEXT,
 claim_day TEXT,
 external_message_id TEXT,
 outcome_code TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 CHECK((state='pending' AND claim_token IS NULL AND claimed_at IS NULL AND claim_day IS NULL)
    OR (state<>'pending' AND claim_token IS NOT NULL AND claimed_at IS NOT NULL AND claim_day IS NOT NULL)),
 CHECK((state='sent' AND external_message_id IS NOT NULL) OR (state<>'sent' AND external_message_id IS NULL))
);
CREATE TABLE publication_successor_cancellations (
 successor_id TEXT PRIMARY KEY NOT NULL REFERENCES publication_successors(id) ON DELETE RESTRICT,
 actor_id TEXT NOT NULL CHECK(actor_id GLOB 'cf-access:*' AND length(actor_id) BETWEEN 11 AND 120),
 reason TEXT NOT NULL CHECK(reason IN ('incorrect_content','source_changed','other_safety_hold')),
 cancelled_at TEXT NOT NULL CHECK(cancelled_at GLOB '????-??-??T??:??:??*Z')
);
CREATE TRIGGER successor_cancel_guard BEFORE INSERT ON publication_successor_cancellations
WHEN NOT EXISTS(SELECT 1 FROM publication_successors s WHERE s.id=NEW.successor_id AND s.state='pending')
BEGIN SELECT RAISE(ABORT,'cancellation requires pending successor'); END;
CREATE TRIGGER successor_cancel_no_update BEFORE UPDATE ON publication_successor_cancellations BEGIN SELECT RAISE(ABORT,'cancellation immutable'); END;
CREATE TRIGGER successor_cancel_no_delete BEFORE DELETE ON publication_successor_cancellations BEGIN SELECT RAISE(ABORT,'cancellation deletion forbidden'); END;
CREATE TRIGGER successor_cancel_blocks_claim BEFORE UPDATE OF state ON publication_successors
WHEN NEW.state='sending' AND EXISTS(SELECT 1 FROM publication_successor_cancellations c WHERE c.successor_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'cancelled successor cannot be claimed'); END;
CREATE TRIGGER successor_cancel_audit AFTER INSERT ON publication_successor_cancellations BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 VALUES(lower(hex(randomblob(16))),'admin',NEW.actor_id,'successor_cancelled','publication',NEW.successor_id,'success',json_object('reason',NEW.reason),NEW.cancelled_at);
END;
CREATE INDEX publication_successor_cap ON publication_successors(claim_day);
CREATE TRIGGER successor_proposal_guard BEFORE INSERT ON publication_successor_proposals
WHEN NOT EXISTS(SELECT 1 FROM publication_journal j JOIN publication_reviews r ON r.id=j.review_id
 JOIN publication_cancellations c ON c.publication_id=j.id
 WHERE j.id=NEW.parent_id AND j.state='pending' AND j.claim_token IS NULL AND j.claimed_at IS NULL AND j.claim_day IS NULL
 AND r.id=NEW.review_id AND r.revoked_at IS NULL AND r.update_content_hash=NEW.content_hash AND r.text_sha256=NEW.text_sha256
 AND r.source_url=NEW.source_url AND j.destination=NEW.destination AND c.cancelled_at<=NEW.reviewed_at)
 OR EXISTS(SELECT 1 FROM publication_successors WHERE parent_id=NEW.parent_id)
BEGIN SELECT RAISE(ABORT,'successor requires unclaimed cancelled parent'); END;
CREATE TRIGGER successor_creation_guard BEFORE INSERT ON publication_successors
WHEN NEW.state<>'pending' OR EXISTS(SELECT 1 FROM publication_journal WHERE id=NEW.id) OR NOT EXISTS(SELECT 1 FROM publication_successor_proposals p
 JOIN publication_journal j ON j.id=p.parent_id JOIN publication_cancellations c ON c.publication_id=j.id
 JOIN publication_reviews r ON r.id=p.review_id
 WHERE r.revoked_at IS NULL AND p.id=NEW.proposal_id AND p.parent_id=NEW.parent_id AND p.reviewer_id<>NEW.confirmer_id
 AND j.state='pending' AND j.claim_token IS NULL AND j.claimed_at IS NULL AND j.claim_day IS NULL
 AND julianday(p.reviewed_at)<=julianday(NEW.created_at) AND julianday(p.reviewed_at)>=julianday(NEW.created_at,'-1 day'))
BEGIN SELECT RAISE(ABORT,'successor requires fresh review and independent confirmation'); END;
CREATE TRIGGER successor_proposal_no_update BEFORE UPDATE ON publication_successor_proposals BEGIN SELECT RAISE(ABORT,'proposal immutable'); END;
CREATE TRIGGER successor_proposal_no_delete BEFORE DELETE ON publication_successor_proposals BEGIN SELECT RAISE(ABORT,'proposal deletion forbidden'); END;
CREATE TRIGGER successor_no_delete BEFORE DELETE ON publication_successors BEGIN SELECT RAISE(ABORT,'successor deletion forbidden'); END;
CREATE TRIGGER successor_transition BEFORE UPDATE ON publication_successors
WHEN NEW.id<>OLD.id OR NEW.parent_id<>OLD.parent_id OR NEW.proposal_id<>OLD.proposal_id OR NEW.confirmer_id<>OLD.confirmer_id OR NEW.created_at<>OLD.created_at
 OR (OLD.claim_token IS NOT NULL AND (NEW.claim_token IS NOT OLD.claim_token OR NEW.claimed_at IS NOT OLD.claimed_at OR NEW.claim_day IS NOT OLD.claim_day))
 OR NOT ((OLD.state='pending' AND NEW.state='sending') OR (OLD.state='sending' AND NEW.state IN ('sent','rejected','unknown')))
BEGIN SELECT RAISE(ABORT,'invalid successor transition'); END;
CREATE TRIGGER successor_proposal_audit AFTER INSERT ON publication_successor_proposals BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 VALUES(lower(hex(randomblob(16))),'admin',NEW.reviewer_id,'successor_reviewed','publication',NEW.parent_id,'success',json_object('proposal_id',NEW.id),NEW.reviewed_at);
END;
CREATE TRIGGER successor_created_audit AFTER INSERT ON publication_successors BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 VALUES(lower(hex(randomblob(16))),'admin',NEW.confirmer_id,'successor_authorized','publication',NEW.parent_id,'success',json_object('successor_id',NEW.id),NEW.created_at);
END;
CREATE TRIGGER successor_state_audit AFTER UPDATE OF state ON publication_successors BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 VALUES(lower(hex(randomblob(16))),'system','successor','successor_' || NEW.state,'publication',NEW.parent_id,
 CASE WHEN NEW.state IN ('unknown','rejected') THEN 'failed' ELSE 'success' END,json_object('successor_id',NEW.id),NEW.updated_at);
END;
CREATE TRIGGER publication_id_not_successor BEFORE INSERT ON publication_journal
WHEN EXISTS(SELECT 1 FROM publication_successors WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'publication id already used'); END;
