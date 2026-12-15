-- Human attestations only. Never change the immutable journal or enable resend.
CREATE TABLE publication_resolution_proposals (
  id TEXT PRIMARY KEY NOT NULL,
  publication_id TEXT NOT NULL REFERENCES publication_journal(id) ON DELETE RESTRICT,
  finding TEXT NOT NULL CHECK(finding IN ('delivered','not_delivered','uncertain')),
  reason TEXT NOT NULL CHECK(reason IN ('provider_evidence','operator_investigation','insufficient_evidence')),
  evidence_ref TEXT NOT NULL CHECK(length(evidence_ref) BETWEEN 8 AND 200),
  external_message_id TEXT CHECK(external_message_id IS NULL OR (length(external_message_id) BETWEEN 1 AND 16 AND external_message_id NOT GLOB '*[^0-9]*' AND substr(external_message_id,1,1)<>'0')),
  proposer_id TEXT NOT NULL CHECK(proposer_id GLOB 'cf-access:*' AND length(proposer_id) BETWEEN 11 AND 120),
  proposed_at TEXT NOT NULL CHECK(proposed_at GLOB '????-??-??T??:??:??*Z'),
  CHECK((finding='delivered' AND external_message_id IS NOT NULL) OR (finding<>'delivered' AND external_message_id IS NULL)),
  UNIQUE(id,publication_id)
);
CREATE TABLE publication_resolution_confirmations (
  publication_id TEXT PRIMARY KEY NOT NULL REFERENCES publication_journal(id) ON DELETE RESTRICT,
  proposal_id TEXT UNIQUE NOT NULL,
  confirmer_id TEXT NOT NULL CHECK(confirmer_id GLOB 'cf-access:*' AND length(confirmer_id) BETWEEN 11 AND 120),
  confirmed_at TEXT NOT NULL CHECK(confirmed_at GLOB '????-??-??T??:??:??*Z'),
  FOREIGN KEY(proposal_id,publication_id) REFERENCES publication_resolution_proposals(id,publication_id) ON DELETE RESTRICT
);
CREATE TRIGGER publication_resolution_proposal_guard BEFORE INSERT ON publication_resolution_proposals
WHEN NOT EXISTS(SELECT 1 FROM publication_journal j WHERE j.id=NEW.publication_id AND j.state='unknown')
 OR EXISTS(SELECT 1 FROM publication_resolution_confirmations c WHERE c.publication_id=NEW.publication_id)
BEGIN SELECT RAISE(ABORT,'resolution requires unresolved unknown'); END;
CREATE TRIGGER publication_resolution_confirmation_guard BEFORE INSERT ON publication_resolution_confirmations
WHEN NOT EXISTS(SELECT 1 FROM publication_resolution_proposals p JOIN publication_journal j ON j.id=p.publication_id
 WHERE p.id=NEW.proposal_id AND p.publication_id=NEW.publication_id AND j.state='unknown'
 AND p.finding IN ('delivered','not_delivered') AND p.proposer_id<>NEW.confirmer_id AND p.proposed_at<=NEW.confirmed_at)
BEGIN SELECT RAISE(ABORT,'independent confirmation required'); END;
CREATE TRIGGER publication_resolution_proposal_no_update BEFORE UPDATE ON publication_resolution_proposals
BEGIN SELECT RAISE(ABORT,'resolution proposal immutable'); END;
CREATE TRIGGER publication_resolution_proposal_no_delete BEFORE DELETE ON publication_resolution_proposals
BEGIN SELECT RAISE(ABORT,'resolution proposal deletion forbidden'); END;
CREATE TRIGGER publication_resolution_confirmation_no_update BEFORE UPDATE ON publication_resolution_confirmations
BEGIN SELECT RAISE(ABORT,'resolution confirmation immutable'); END;
CREATE TRIGGER publication_resolution_confirmation_no_delete BEFORE DELETE ON publication_resolution_confirmations
BEGIN SELECT RAISE(ABORT,'resolution confirmation deletion forbidden'); END;
CREATE TRIGGER publication_resolution_proposal_audit AFTER INSERT ON publication_resolution_proposals
BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 VALUES(lower(hex(randomblob(16))),'admin',NEW.proposer_id,'publication_resolution_proposed','publication',NEW.publication_id,'success',json_object('finding',NEW.finding,'reason',NEW.reason),NEW.proposed_at);
END;
CREATE TRIGGER publication_resolution_confirmation_audit AFTER INSERT ON publication_resolution_confirmations
BEGIN
 INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
 VALUES(lower(hex(randomblob(16))),'admin',NEW.confirmer_id,'publication_resolution_confirmed','publication',NEW.publication_id,'success',json_object('proposal_id',NEW.proposal_id),NEW.confirmed_at);
END;
