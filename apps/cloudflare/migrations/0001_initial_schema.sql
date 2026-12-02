-- Additive initial schema; local tests use synthetic data only. All timestamps are UTC ISO 8601.
PRAGMA foreign_keys = ON;
CREATE TABLE sources (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
  source_type TEXT NOT NULL CHECK(length(source_type) BETWEEN 1 AND 40),
  source_url TEXT NOT NULL CHECK(length(source_url) BETWEEN 1 AND 2048),
  category TEXT NOT NULL CHECK(length(category) BETWEEN 1 AND 80),
  is_active INTEGER NOT NULL DEFAULT 0 CHECK(is_active IN (0,1)),
  trust_level TEXT NOT NULL CHECK(trust_level IN ('unverified','reviewed','official')),
  created_at TEXT NOT NULL CHECK(created_at GLOB '????-??-??T??:??:??*Z'),
  updated_at TEXT NOT NULL CHECK(updated_at GLOB '????-??-??T??:??:??*Z')
);
CREATE TABLE jobs (
  id TEXT PRIMARY KEY NOT NULL,
  job_type TEXT NOT NULL CHECK(length(job_type) BETWEEN 1 AND 80),
  status TEXT NOT NULL CHECK(status IN ('pending','scheduled','processing','completed','failed','cancelled','dead_letter')),
  priority INTEGER NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 9),
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json) AND json_type(payload_json) = 'object' AND length(payload_json) <= 8192),
  scheduled_at TEXT CHECK(scheduled_at IS NULL OR scheduled_at GLOB '????-??-??T??:??:??*Z'),
  started_at TEXT CHECK(started_at IS NULL OR started_at GLOB '????-??-??T??:??:??*Z'),
  completed_at TEXT CHECK(completed_at IS NULL OR completed_at GLOB '????-??-??T??:??:??*Z'),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0 AND attempts <= max_attempts),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK(max_attempts BETWEEN 1 AND 5),
  idempotency_key TEXT NOT NULL UNIQUE CHECK(length(idempotency_key) BETWEEN 1 AND 128),
  error_code TEXT CHECK(error_code IS NULL OR length(error_code) <= 64),
  error_message TEXT CHECK(error_message IS NULL OR length(error_message) <= 240),
  created_at TEXT NOT NULL CHECK(created_at GLOB '????-??-??T??:??:??*Z'),
  updated_at TEXT NOT NULL CHECK(updated_at GLOB '????-??-??T??:??:??*Z')
);
CREATE TABLE content_items (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
  content_type TEXT NOT NULL CHECK(length(content_type) BETWEEN 1 AND 40),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 500),
  canonical_url TEXT NOT NULL CHECK(length(canonical_url) BETWEEN 1 AND 2048),
  content_hash TEXT NOT NULL CHECK(length(content_hash) BETWEEN 1 AND 128),
  summary TEXT CHECK(summary IS NULL OR length(summary) <= 2000),
  published_at TEXT CHECK(published_at IS NULL OR published_at GLOB '????-??-??T??:??:??*Z'),
  discovered_at TEXT NOT NULL CHECK(discovered_at GLOB '????-??-??T??:??:??*Z'),
  verification_status TEXT NOT NULL CHECK(verification_status IN ('unverified','in_review','verified','rejected')),
  created_at TEXT NOT NULL CHECK(created_at GLOB '????-??-??T??:??:??*Z'),
  updated_at TEXT NOT NULL CHECK(updated_at GLOB '????-??-??T??:??:??*Z'),
  UNIQUE(source_id, canonical_url),
  UNIQUE(content_hash)
);
CREATE TABLE deliveries (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  content_item_id TEXT REFERENCES content_items(id) ON DELETE RESTRICT,
  destination_type TEXT NOT NULL CHECK(length(destination_type) BETWEEN 1 AND 40),
  destination_identifier TEXT NOT NULL CHECK(length(destination_identifier) BETWEEN 1 AND 200),
  delivery_status TEXT NOT NULL CHECK(delivery_status IN ('pending','delivered','failed','unknown')),
  external_message_id TEXT,
  delivered_at TEXT CHECK(delivered_at IS NULL OR delivered_at GLOB '????-??-??T??:??:??*Z'),
  error_message TEXT CHECK(error_message IS NULL OR length(error_message) <= 240),
  created_at TEXT NOT NULL CHECK(created_at GLOB '????-??-??T??:??:??*Z')
);
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  actor_type TEXT NOT NULL CHECK(length(actor_type) BETWEEN 1 AND 40),
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 128),
  action TEXT NOT NULL CHECK(length(action) BETWEEN 1 AND 100),
  resource_type TEXT NOT NULL CHECK(length(resource_type) BETWEEN 1 AND 40),
  resource_id TEXT NOT NULL CHECK(length(resource_id) BETWEEN 1 AND 128),
  result TEXT NOT NULL CHECK(length(result) BETWEEN 1 AND 40),
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata_json) AND json_type(metadata_json) = 'object' AND length(metadata_json) <= 2048),
  created_at TEXT NOT NULL CHECK(created_at GLOB '????-??-??T??:??:??*Z')
);
CREATE TABLE system_health (
  id TEXT PRIMARY KEY NOT NULL,
  component TEXT NOT NULL UNIQUE CHECK(length(component) BETWEEN 1 AND 80),
  status TEXT NOT NULL CHECK(status IN ('healthy','degraded','unavailable','not_configured','configured','connected')),
  last_checked_at TEXT NOT NULL CHECK(last_checked_at GLOB '????-??-??T??:??:??*Z'),
  error_code TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata_json) AND json_type(metadata_json) = 'object' AND length(metadata_json) <= 2048)
);
