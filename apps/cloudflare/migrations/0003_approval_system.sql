CREATE TABLE approvals (
  id TEXT PRIMARY KEY NOT NULL,
  resource_type TEXT NOT NULL CHECK(length(resource_type) BETWEEN 1 AND 40),
  resource_id TEXT NOT NULL CHECK(length(resource_id) BETWEEN 1 AND 128),
  approval_status TEXT NOT NULL CHECK(approval_status IN ('pending','approved','rejected')),
  approved_by TEXT,
  reviewed_at TEXT CHECK(reviewed_at IS NULL OR reviewed_at GLOB '????-??-??T??:??:??*Z'),
  created_at TEXT NOT NULL CHECK(created_at GLOB '????-??-??T??:??:??*Z'),
  CHECK((approval_status = 'pending' AND approved_by IS NULL AND reviewed_at IS NULL) OR
        (approval_status IN ('approved','rejected') AND approved_by IS NOT NULL AND length(approved_by) > 0 AND reviewed_at IS NOT NULL))
);
CREATE INDEX approvals_resource_idx ON approvals(resource_type, resource_id, approval_status);
