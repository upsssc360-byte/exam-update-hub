-- Feature #1 (Last-Date Auto-Reminder) & Bihar PSC updated official domain.
CREATE TABLE IF NOT EXISTS exam_deadlines (
  id TEXT PRIMARY KEY,
  org TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  last_date TEXT NOT NULL,
  reminded_3d INTEGER NOT NULL DEFAULT 0,
  reminded_0d INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_exam_deadlines_last_date ON exam_deadlines(last_date);

UPDATE live_portals
SET url = 'https://bpsc.bihar.gov.in/', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 'br_bpsc';
