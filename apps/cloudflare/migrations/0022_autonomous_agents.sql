-- Phase 1, 2, 3 Autonomous Agents schema: dynamic portals, admin drafts, AI model/key self-healing, and watchdog alerts.

CREATE TABLE IF NOT EXISTS live_portals (
  id TEXT PRIMARY KEY,
  org TEXT NOT NULL,
  url TEXT NOT NULL,
  tier INTEGER NOT NULL DEFAULT 2,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS admin_drafts (
  id TEXT PRIMARY KEY,
  media_type TEXT NOT NULL DEFAULT 'text',
  file_id TEXT DEFAULT '',
  caption TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS ai_model_state (
  state_key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS watchdog_alerts (
  portal_id TEXT PRIMARY KEY,
  last_alert_at INTEGER NOT NULL,
  suggested_url TEXT DEFAULT ''
);
