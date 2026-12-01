CREATE INDEX jobs_due_idx ON jobs(status, scheduled_at, priority DESC);
CREATE INDEX deliveries_job_idx ON deliveries(job_id);
CREATE INDEX audit_resource_idx ON audit_logs(resource_type, resource_id, created_at);
CREATE TRIGGER jobs_status_transition BEFORE UPDATE OF status ON jobs
WHEN NEW.status <> OLD.status AND NOT (
 (OLD.status = 'pending' AND NEW.status IN ('scheduled','processing','cancelled')) OR
 (OLD.status = 'scheduled' AND NEW.status IN ('processing','cancelled')) OR
 (OLD.status = 'processing' AND NEW.status IN ('completed','failed','dead_letter')) OR
 (OLD.status = 'failed' AND NEW.status IN ('pending','cancelled','dead_letter'))
)
BEGIN SELECT RAISE(ABORT, 'invalid job status transition'); END;
