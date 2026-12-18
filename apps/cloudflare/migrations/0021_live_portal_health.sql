-- Live per-portal health telemetry for /api/live/status and Watchdog monitoring.
CREATE TABLE IF NOT EXISTS live_portal_health (
  portal_id TEXT PRIMARY KEY,
  org TEXT NOT NULL,
  url TEXT NOT NULL,
  last_status INTEGER NOT NULL DEFAULT 0,
  links_found INTEGER NOT NULL DEFAULT 0,
  last_error TEXT DEFAULT '',
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  last_checked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_ok_at TEXT
);
