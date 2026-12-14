-- Append-only human observations for ambiguous sends; never enables resend.
-- This is an operator attestation, not automated proof of Telegram delivery.
CREATE TABLE publication_observations (
  id TEXT PRIMARY KEY NOT NULL,
  publication_id TEXT NOT NULL REFERENCES publication_journal(id) ON DELETE RESTRICT,
  external_message_id TEXT NOT NULL CHECK(length(external_message_id) BETWEEN 1 AND 16 AND external_message_id NOT GLOB '*[^0-9]*' AND substr(external_message_id,1,1) <> '0'),
  observer_id TEXT NOT NULL CHECK(observer_id GLOB 'cf-access:*' AND length(observer_id) BETWEEN 11 AND 120),
  observed_at TEXT NOT NULL CHECK(observed_at GLOB '????-??-??T??:??:??*Z'),
  UNIQUE(publication_id,external_message_id),
  UNIQUE(external_message_id)
);
CREATE TRIGGER publication_observation_unknown_only BEFORE INSERT ON publication_observations
WHEN NOT EXISTS(SELECT 1 FROM publication_journal j WHERE j.id=NEW.publication_id AND j.state='unknown')
BEGIN SELECT RAISE(ABORT,'observation requires unknown delivery'); END;
CREATE TRIGGER publication_observation_no_update BEFORE UPDATE ON publication_observations
BEGIN SELECT RAISE(ABORT,'observation immutable'); END;
CREATE TRIGGER publication_observation_no_delete BEFORE DELETE ON publication_observations
BEGIN SELECT RAISE(ABORT,'observation deletion forbidden'); END;
CREATE TRIGGER publication_observation_audit AFTER INSERT ON publication_observations
BEGIN
  INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
  VALUES(lower(hex(randomblob(16))),'admin',NEW.observer_id,'publication_observed','publication',NEW.publication_id,'success','{}',NEW.observed_at);
END;
