-- Additive Phase 2B Source Intelligence schema; preserves 0001-0004 unchanged.
-- All timestamps are UTC ISO-8601. No live publishing or external side effects enabled.
PRAGMA foreign_keys = ON;

CREATE TABLE source_profiles (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 2 AND 64),
  organization TEXT NOT NULL CHECK(length(organization) BETWEEN 1 AND 200),
  jurisdiction TEXT NOT NULL CHECK(jurisdiction IN ('central','uttar_pradesh','bihar','other_state')),
  official_domain TEXT,
  official_homepage TEXT,
  page_render_mode TEXT NOT NULL DEFAULT 'unknown' CHECK(page_render_mode IN ('static_html','dynamic_server','js_spa','pdf_driven','unknown')),
  extraction_method TEXT NOT NULL DEFAULT 'unselected' CHECK(extraction_method IN ('html','pdf','rss','authorized_api','browser','unselected')),
  verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK(verification_status IN ('VERIFIED','PARTIAL','UNVERIFIED','DEGRADED','PENDING_ACCESS')),
  failure_policy TEXT NOT NULL DEFAULT 'disable_and_reverify' CHECK(failure_policy IN ('disable_and_reverify','degrade_and_alert')),
  degraded_reason TEXT,
  sections_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(sections_json) AND json_type(sections_json) = 'object'),
  last_verified_at TEXT CHECK(last_verified_at IS NULL OR last_verified_at GLOB '????-??-??T??:??:??*Z'),
  last_successful_verification_at TEXT CHECK(last_successful_verification_at IS NULL OR last_successful_verification_at GLOB '????-??-??T??:??:??*Z'),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL CHECK(created_at GLOB '????-??-??T??:??:??*Z'),
  updated_at TEXT NOT NULL CHECK(updated_at GLOB '????-??-??T??:??:??*Z')
);

CREATE TABLE exam_updates (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  source_id TEXT NOT NULL REFERENCES source_profiles(id) ON DELETE RESTRICT,
  organization TEXT NOT NULL CHECK(length(organization) BETWEEN 1 AND 200),
  exam_name TEXT NOT NULL CHECK(length(exam_name) BETWEEN 1 AND 200),
  category TEXT NOT NULL CHECK(length(category) BETWEEN 1 AND 64),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 500),
  official_source_url TEXT NOT NULL CHECK(length(official_source_url) BETWEEN 1 AND 2048),
  document_url TEXT CHECK(document_url IS NULL OR length(document_url) <= 2048),
  official_published_at TEXT CHECK(official_published_at IS NULL OR official_published_at GLOB '????-??-??T??:??:??*Z'),
  first_detected_at TEXT NOT NULL CHECK(first_detected_at GLOB '????-??-??T??:??:??*Z'),
  last_checked_at TEXT NOT NULL CHECK(last_checked_at GLOB '????-??-??T??:??:??*Z'),
  last_modified_at TEXT CHECK(last_modified_at IS NULL OR last_modified_at GLOB '????-??-??T??:??:??*Z'),
  application_deadline TEXT CHECK(application_deadline IS NULL OR application_deadline GLOB '????-??-??T??:??:??*Z'),
  verification_status TEXT NOT NULL CHECK(verification_status IN (
    'DISCOVERED','FETCHED','PARSED','VERIFICATION_PENDING','VERIFIED','PUBLISHED','SUPERSEDED','REJECTED','DEGRADED'
  )),
  confidence_score REAL NOT NULL CHECK(confidence_score >= 0.0 AND confidence_score <= 1.0),
  content_hash TEXT NOT NULL UNIQUE CHECK(length(content_hash) = 64),
  deduplication_key TEXT NOT NULL CHECK(length(deduplication_key) BETWEEN 1 AND 256),
  source_adapter_id TEXT NOT NULL CHECK(length(source_adapter_id) BETWEEN 1 AND 128),
  supersedes_id TEXT REFERENCES exam_updates(id) ON DELETE RESTRICT,
  superseded_by_id TEXT REFERENCES exam_updates(id) ON DELETE RESTRICT,
  conflict_flags_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(conflict_flags_json) AND json_type(conflict_flags_json) = 'array'),
  approved_by TEXT,
  approved_at TEXT CHECK(approved_at IS NULL OR approved_at GLOB '????-??-??T??:??:??*Z'),
  created_at TEXT NOT NULL CHECK(created_at GLOB '????-??-??T??:??:??*Z'),
  updated_at TEXT NOT NULL CHECK(updated_at GLOB '????-??-??T??:??:??*Z')
);

CREATE INDEX exam_updates_dedup_idx ON exam_updates(source_id, deduplication_key);
CREATE INDEX exam_updates_state_idx ON exam_updates(verification_status, last_checked_at);

CREATE TABLE newspaper_rights_evidence (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  newspaper_id TEXT NOT NULL CHECK(newspaper_id IN ('the_hindu','dainik_jagran','hindustan')),
  publisher_entity TEXT NOT NULL CHECK(length(publisher_entity) BETWEEN 1 AND 200),
  territory TEXT NOT NULL CHECK(length(territory) BETWEEN 1 AND 120),
  intended_audience TEXT NOT NULL CHECK(length(intended_audience) BETWEEN 1 AND 200),
  allowed_pages_json TEXT NOT NULL CHECK(json_valid(allowed_pages_json) AND json_type(allowed_pages_json) = 'array'),
  explicit_redistribution_granted INTEGER NOT NULL DEFAULT 0 CHECK(explicit_redistribution_granted IN (0,1)),
  personal_subscription_only INTEGER NOT NULL DEFAULT 1 CHECK(personal_subscription_only IN (0,1)),
  evidence_document_ref TEXT NOT NULL CHECK(length(evidence_document_ref) BETWEEN 1 AND 512),
  verified_by TEXT NOT NULL CHECK(length(verified_by) BETWEEN 1 AND 128),
  verified_at TEXT NOT NULL CHECK(verified_at GLOB '????-??-??T??:??:??*Z'),
  expires_at TEXT NOT NULL CHECK(expires_at GLOB '????-??-??T??:??:??*Z')
);
