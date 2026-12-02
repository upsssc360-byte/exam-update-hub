-- Additive local-only foundation. No modification of existing rows.
CREATE TABLE outbox_events (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK(event_type = 'job.ready'),
  payload_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(payload_json) AND json_type(payload_json) = 'object' AND length(payload_json) <= 2048),
  correlation_id TEXT NOT NULL CHECK(length(correlation_id) BETWEEN 1 AND 128),
  status TEXT NOT NULL CHECK(status IN ('pending','leased','dispatched','dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0 AND attempts <= max_attempts),
  max_attempts INTEGER NOT NULL CHECK(max_attempts BETWEEN 1 AND 5),
  available_at TEXT NOT NULL CHECK(available_at GLOB '????-??-??T??:??:??*Z'),
  lease_owner TEXT, lease_expires_at TEXT,
  last_error_code TEXT, last_error_message TEXT,
  dispatched_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(job_id, event_type),
  CHECK((status = 'leased' AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)
     OR (status <> 'leased' AND lease_owner IS NULL AND lease_expires_at IS NULL)),
  CHECK((status = 'dispatched' AND dispatched_at IS NOT NULL) OR (status <> 'dispatched' AND dispatched_at IS NULL)),
  CHECK(last_error_code IS NULL OR length(last_error_code) <= 64),
  CHECK(last_error_message IS NULL OR length(last_error_message) <= 240),
  CHECK(created_at GLOB '????-??-??T??:??:??*Z' AND updated_at GLOB '????-??-??T??:??:??*Z'),
  CHECK(lease_expires_at IS NULL OR lease_expires_at GLOB '????-??-??T??:??:??*Z'),
  CHECK(dispatched_at IS NULL OR dispatched_at GLOB '????-??-??T??:??:??*Z')
);
CREATE INDEX outbox_eligible_idx ON outbox_events(status, available_at, id);
CREATE INDEX outbox_lease_idx ON outbox_events(status, lease_expires_at);
CREATE TRIGGER outbox_transition_guard BEFORE UPDATE OF status ON outbox_events
WHEN NEW.status <> OLD.status AND NOT (
 (OLD.status = 'pending' AND NEW.status IN ('leased','dead_letter')) OR
 (OLD.status = 'leased' AND NEW.status IN ('pending','dispatched','dead_letter'))
)
BEGIN SELECT RAISE(ABORT, 'invalid outbox status transition'); END;
-- Audit is generated in the same SQL transaction, without serializing payloads or errors.
CREATE TRIGGER audit_job_created AFTER INSERT ON jobs BEGIN
  INSERT INTO audit_logs VALUES(lower(hex(randomblob(16))), 'system','local','job_created','job',NEW.id,'success','{}',NEW.created_at);
END;
CREATE TRIGGER audit_job_status AFTER UPDATE OF status ON jobs
WHEN NEW.status <> OLD.status AND NEW.status IN ('processing','completed','failed','dead_letter') BEGIN
  INSERT INTO audit_logs VALUES(lower(hex(randomblob(16))), 'system','local',
    CASE NEW.status WHEN 'processing' THEN 'job_processing_started' WHEN 'completed' THEN 'job_processing_completed'
      WHEN 'failed' THEN 'job_processing_failed' ELSE 'job_dead_lettered' END,
    'job',NEW.id,'success','{}',NEW.updated_at);
END;
CREATE TRIGGER audit_outbox_created AFTER INSERT ON outbox_events BEGIN
  INSERT INTO audit_logs VALUES(lower(hex(randomblob(16))), 'system','local','outbox_event_created','outbox_event',NEW.id,'success','{}',NEW.created_at);
END;
CREATE TRIGGER audit_outbox_status AFTER UPDATE OF status ON outbox_events WHEN NEW.status <> OLD.status BEGIN
  INSERT INTO audit_logs VALUES(lower(hex(randomblob(16))), 'system','local',
    CASE WHEN NEW.status='leased' THEN 'outbox_event_claimed'
         WHEN NEW.status='dispatched' THEN 'queue_message_sent'
         WHEN NEW.last_error_code='LEASE_EXPIRED' THEN 'outbox_event_recovered'
         WHEN NEW.last_error_code='QUEUE_SEND_FAILED' THEN 'queue_send_failed'
         ELSE 'outbox_dead_lettered' END,
    'outbox_event',NEW.id, CASE WHEN NEW.status='dead_letter' THEN 'failed' ELSE 'success' END,'{}',NEW.updated_at);
END;
-- Processing ownership is separate from queue delivery; stale owners cannot complete another claim.
CREATE TABLE job_processing_leases (
  job_id TEXT PRIMARY KEY NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  lease_token TEXT NOT NULL UNIQUE, lease_expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK(lease_expires_at GLOB '????-??-??T??:??:??*Z' AND created_at GLOB '????-??-??T??:??:??*Z')
);
CREATE TRIGGER audit_reconciliation_repaired AFTER UPDATE OF status ON outbox_events
WHEN OLD.status='leased' AND NEW.status IN ('pending','dead_letter') AND NEW.last_error_code='LEASE_EXPIRED' BEGIN
  INSERT INTO audit_logs VALUES(lower(hex(randomblob(16))), 'system','reconciliation',
    'reconciliation_repaired','outbox_event',NEW.id,'success','{}',NEW.updated_at);
END;
CREATE TRIGGER audit_terminal_job_failure AFTER UPDATE OF status ON jobs
WHEN OLD.status='processing' AND NEW.status='dead_letter' BEGIN
  INSERT INTO audit_logs VALUES(lower(hex(randomblob(16))), 'system','local','job_processing_failed',
    'job',NEW.id,'failed','{}',NEW.updated_at);
END;
CREATE TRIGGER audit_outbox_exhausted AFTER UPDATE OF status ON outbox_events
WHEN OLD.status<>NEW.status AND NEW.status='dead_letter' BEGIN
  INSERT INTO audit_logs VALUES(lower(hex(randomblob(16))), 'system','local','outbox_dead_lettered',
    'outbox_event',NEW.id,'failed','{}',NEW.updated_at);
END;
