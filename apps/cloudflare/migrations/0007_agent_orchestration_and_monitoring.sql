-- Additive Phase 4 migration: 14-agent registry, execution audit, orchestrator lock/state, and Telegram monitoring deduplication.
-- Preserves 0001-0006 unchanged. All timestamps are UTC ISO-8601.
PRAGMA foreign_keys = ON;

CREATE TABLE agent_registry (
  agent_id TEXT PRIMARY KEY NOT NULL CHECK(length(agent_id) BETWEEN 3 AND 40),
  agent_name TEXT NOT NULL CHECK(length(agent_name) BETWEEN 1 AND 120),
  role TEXT NOT NULL CHECK(length(role) BETWEEN 1 AND 240),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  health_status TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK(health_status IN ('HEALTHY','DEGRADED','BLOCKED','DISABLED','NOT_IMPLEMENTED','UNKNOWN')),
  execution_status TEXT NOT NULL DEFAULT 'IDLE' CHECK(execution_status IN ('IDLE','RUNNING','SUCCEEDED','FAILED','BLOCKED','SKIPPED')),
  last_started_at TEXT CHECK(last_started_at IS NULL OR last_started_at GLOB '????-??-??T??:??:??*Z'),
  last_completed_at TEXT CHECK(last_completed_at IS NULL OR last_completed_at GLOB '????-??-??T??:??:??*Z'),
  last_error TEXT CHECK(last_error IS NULL OR length(last_error) <= 300),
  last_result TEXT CHECK(last_result IS NULL OR length(last_result) <= 400),
  execution_count INTEGER NOT NULL DEFAULT 0 CHECK(execution_count >= 0),
  success_count INTEGER NOT NULL DEFAULT 0 CHECK(success_count >= 0),
  failure_count INTEGER NOT NULL DEFAULT 0 CHECK(failure_count >= 0),
  updated_at TEXT NOT NULL CHECK(updated_at GLOB '????-??-??T??:??:??*Z')
);

CREATE TABLE agent_executions (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  cycle_id TEXT NOT NULL CHECK(length(cycle_id) BETWEEN 1 AND 128),
  agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id) ON DELETE RESTRICT,
  task_name TEXT NOT NULL CHECK(length(task_name) BETWEEN 1 AND 120),
  status TEXT NOT NULL CHECK(status IN ('RUNNING','SUCCEEDED','FAILED','BLOCKED','SKIPPED')),
  attempt INTEGER NOT NULL DEFAULT 1 CHECK(attempt >= 1),
  duration_ms INTEGER CHECK(duration_ms IS NULL OR duration_ms >= 0),
  result_summary TEXT CHECK(result_summary IS NULL OR length(result_summary) <= 400),
  error_summary TEXT CHECK(error_summary IS NULL OR length(error_summary) <= 300),
  started_at TEXT NOT NULL CHECK(started_at GLOB '????-??-??T??:??:??*Z'),
  completed_at TEXT CHECK(completed_at IS NULL OR completed_at GLOB '????-??-??T??:??:??*Z')
);

CREATE INDEX agent_executions_cycle_idx ON agent_executions(cycle_id, started_at);
CREATE INDEX agent_executions_agent_idx ON agent_executions(agent_id, started_at);

CREATE TABLE orchestrator_state (
  id TEXT PRIMARY KEY NOT NULL CHECK(id = 'singleton'),
  lifecycle_state TEXT NOT NULL DEFAULT 'STOPPED' CHECK(lifecycle_state IN ('RUNNING','PAUSED','STOPPED')),
  active_cycle_id TEXT,
  lock_expires_at TEXT CHECK(lock_expires_at IS NULL OR lock_expires_at GLOB '????-??-??T??:??:??*Z'),
  last_cycle_started_at TEXT CHECK(last_cycle_started_at IS NULL OR last_cycle_started_at GLOB '????-??-??T??:??:??*Z'),
  last_cycle_completed_at TEXT CHECK(last_cycle_completed_at IS NULL OR last_cycle_completed_at GLOB '????-??-??T??:??:??*Z'),
  last_cycle_outcome TEXT,
  updated_at TEXT NOT NULL CHECK(updated_at GLOB '????-??-??T??:??:??*Z')
);

CREATE TABLE monitoring_notifications (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  notification_type TEXT NOT NULL CHECK(length(notification_type) BETWEEN 1 AND 64),
  severity TEXT NOT NULL CHECK(severity IN ('critical','routine')),
  chat_id TEXT NOT NULL CHECK(length(chat_id) BETWEEN 1 AND 128),
  dedup_hash TEXT NOT NULL CHECK(length(dedup_hash) = 64),
  status TEXT NOT NULL CHECK(status IN ('sent','dry_run_ok','dedup_suppressed','rate_limited','failed','not_configured')),
  telegram_message_id TEXT,
  error_summary TEXT CHECK(error_summary IS NULL OR length(error_summary) <= 240),
  created_at TEXT NOT NULL CHECK(created_at GLOB '????-??-??T??:??:??*Z')
);

CREATE INDEX monitoring_notifications_dedup_idx ON monitoring_notifications(dedup_hash, created_at);
