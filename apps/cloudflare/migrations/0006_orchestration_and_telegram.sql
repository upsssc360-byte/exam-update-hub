-- Additive Milestone 5/6 forward migration; preserves 0001-0005 unchanged.
-- Adds orchestration snapshots, scheduler runs, publication caps, AI assessments, and Telegram delivery attempts.
PRAGMA foreign_keys = ON;

CREATE TABLE source_snapshots (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  source_id TEXT NOT NULL REFERENCES source_profiles(id) ON DELETE RESTRICT,
  section_key TEXT NOT NULL CHECK(length(section_key) BETWEEN 1 AND 64),
  checked_at TEXT NOT NULL CHECK(checked_at GLOB '????-??-??T??:??:??*Z'),
  http_status INTEGER,
  extraction_status TEXT NOT NULL CHECK(extraction_status IN ('ok','degraded','failed')),
  degraded_reason TEXT,
  snapshot_hash TEXT CHECK(snapshot_hash IS NULL OR length(snapshot_hash) = 64),
  items_discovered INTEGER NOT NULL DEFAULT 0 CHECK(items_discovered >= 0)
);

CREATE INDEX source_snapshots_source_idx ON source_snapshots(source_id, checked_at);

CREATE TABLE scheduler_runs (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  correlation_id TEXT NOT NULL CHECK(length(correlation_id) BETWEEN 1 AND 128),
  started_at TEXT NOT NULL CHECK(started_at GLOB '????-??-??T??:??:??*Z'),
  completed_at TEXT CHECK(completed_at IS NULL OR completed_at GLOB '????-??-??T??:??:??*Z'),
  sources_scanned INTEGER NOT NULL DEFAULT 0 CHECK(sources_scanned >= 0),
  jobs_enqueued INTEGER NOT NULL DEFAULT 0 CHECK(jobs_enqueued >= 0),
  status TEXT NOT NULL CHECK(status IN ('running','completed','failed'))
);

CREATE TABLE publication_caps (
  channel_id TEXT PRIMARY KEY NOT NULL CHECK(length(channel_id) BETWEEN 1 AND 128),
  daily_limit INTEGER NOT NULL DEFAULT 20 CHECK(daily_limit BETWEEN 1 AND 100),
  published_today INTEGER NOT NULL DEFAULT 0 CHECK(published_today >= 0),
  window_date TEXT NOT NULL CHECK(window_date GLOB '????-??-??'),
  updated_at TEXT NOT NULL CHECK(updated_at GLOB '????-??-??T??:??:??*Z')
);

CREATE TABLE telegram_delivery_attempts (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  delivery_id TEXT NOT NULL REFERENCES deliveries(id) ON DELETE RESTRICT,
  exam_update_id TEXT REFERENCES exam_updates(id) ON DELETE RESTRICT,
  chat_id TEXT NOT NULL CHECK(length(chat_id) BETWEEN 1 AND 128),
  message_hash TEXT NOT NULL CHECK(length(message_hash) = 64),
  dry_run INTEGER NOT NULL DEFAULT 1 CHECK(dry_run IN (0,1)),
  attempt_number INTEGER NOT NULL CHECK(attempt_number >= 1),
  status TEXT NOT NULL CHECK(status IN ('dry_run_ok','sent','retryable_failed','permanent_failed')),
  telegram_message_id TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL CHECK(created_at GLOB '????-??-??T??:??:??*Z'),
  UNIQUE(exam_update_id, chat_id, message_hash, dry_run)
);

CREATE TABLE ai_verification_assessments (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  exam_update_id TEXT NOT NULL REFERENCES exam_updates(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK(length(provider) BETWEEN 1 AND 64),
  hindi_summary TEXT NOT NULL CHECK(length(hindi_summary) BETWEEN 1 AND 2000),
  english_summary TEXT CHECK(english_summary IS NULL OR length(english_summary) <= 2000),
  extracted_dates_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(extracted_dates_json)),
  contradictions_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(contradictions_json)),
  missing_fields_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(missing_fields_json)),
  confidence_score REAL NOT NULL CHECK(confidence_score >= 0.0 AND confidence_score <= 1.0),
  requires_manual_review INTEGER NOT NULL DEFAULT 1 CHECK(requires_manual_review IN (0,1)),
  created_at TEXT NOT NULL CHECK(created_at GLOB '????-??-??T??:??:??*Z')
);
