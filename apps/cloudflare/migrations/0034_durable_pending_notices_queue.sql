-- Migration 0034: Durable pending notice queue, persistent section scan state,
-- delivery metrics, and structured scheduler run logs for Model A (F-01, F-04, F-06, F-14, F-20).
-- Additive and idempotent: preserves all historical tables and rows.

CREATE TABLE IF NOT EXISTS live_pending_notices (
  id TEXT PRIMARY KEY,
  portal_id TEXT NOT NULL,
  org TEXT NOT NULL,
  original_title TEXT NOT NULL,
  normalized_title TEXT NOT NULL,
  original_url TEXT NOT NULL,
  canonical_url TEXT NOT NULL,
  url_hash TEXT NOT NULL UNIQUE,
  topic_hash TEXT NOT NULL,
  listed_date TEXT,
  observed_at TEXT NOT NULL,
  notice_category TEXT NOT NULL DEFAULT 'general',
  extracted_metadata TEXT,
  classification_result TEXT NOT NULL DEFAULT 'eligible',
  authorization_status TEXT NOT NULL DEFAULT 'protected_approved',
  queue_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (
    queue_status IN (
      'DISCOVERED',
      'PENDING',
      'HELD_UNAUTHORIZED',
      'PENDING_REVIEW',
      'APPROVED',
      'PROCESSING',
      'PUBLISHED',
      'RETRY',
      'REJECTED',
      'EXPIRED',
      'DEAD_LETTER'
    )
  ),
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 5,
  next_retry_at TEXT,
  lease_token TEXT,
  lease_expires_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  delivered_at TEXT,
  telegram_message_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_live_pending_status_retry
  ON live_pending_notices (queue_status, next_retry_at, created_at);

CREATE INDEX IF NOT EXISTS idx_live_pending_portal_status
  ON live_pending_notices (portal_id, queue_status, created_at);

CREATE INDEX IF NOT EXISTS idx_live_pending_lease_expires
  ON live_pending_notices (queue_status, lease_expires_at);

CREATE INDEX IF NOT EXISTS idx_live_pending_topic_hash
  ON live_pending_notices (topic_hash);

CREATE INDEX IF NOT EXISTS idx_live_pending_created_at
  ON live_pending_notices (created_at);

CREATE TABLE IF NOT EXISTS live_section_scan_state (
  portal_id TEXT NOT NULL,
  section_url TEXT NOT NULL,
  last_scanned_at TEXT NOT NULL,
  last_status TEXT NOT NULL DEFAULT 'ok',
  pages_scanned INTEGER NOT NULL DEFAULT 1,
  links_found INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  PRIMARY KEY (portal_id, section_url)
);

CREATE INDEX IF NOT EXISTS idx_live_section_scan_portal
  ON live_section_scan_state (portal_id, last_scanned_at);

CREATE TABLE IF NOT EXISTS live_delivery_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  portal_id TEXT,
  notice_id TEXT,
  http_status INTEGER,
  attempt_count INTEGER NOT NULL DEFAULT 1,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_live_delivery_metrics_type_time
  ON live_delivery_metrics (event_type, created_at);

CREATE TABLE IF NOT EXISTS live_scheduler_runs (
  run_id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  portals_selected INTEGER NOT NULL DEFAULT 0,
  portals_succeeded INTEGER NOT NULL DEFAULT 0,
  portals_failed INTEGER NOT NULL DEFAULT 0,
  notices_discovered INTEGER NOT NULL DEFAULT 0,
  notices_enqueued INTEGER NOT NULL DEFAULT 0,
  notices_dispatched INTEGER NOT NULL DEFAULT 0,
  notices_published INTEGER NOT NULL DEFAULT 0,
  notices_held_unauthorized INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_live_scheduler_runs_started
  ON live_scheduler_runs (started_at DESC);
