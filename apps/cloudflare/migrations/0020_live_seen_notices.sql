-- Permanent deduplication and baseline tracking for Model A 1-minute real-time portal monitor.
CREATE TABLE IF NOT EXISTS live_seen_notices (
  hash TEXT PRIMARY KEY,
  portal_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'url',
  title TEXT,
  url TEXT,
  seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_live_seen_notices_portal
  ON live_seen_notices (portal_id, kind);
