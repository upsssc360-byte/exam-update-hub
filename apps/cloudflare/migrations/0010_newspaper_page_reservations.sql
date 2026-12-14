-- Local foundation only. Reservations do not authorize a live image send.
-- Usage day is Asia/Kolkata. Append-only rows conservatively consume quota even
-- if a later operation fails or its outcome is uncertain.
CREATE TABLE newspaper_page_reservations (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL CHECK(length(request_id) BETWEEN 1 AND 128),
  newspaper_id TEXT NOT NULL CHECK(newspaper_id IN ('the_hindu','dainik_jagran','hindustan')),
  edition_date TEXT NOT NULL CHECK(edition_date GLOB '????-??-??'),
  usage_day TEXT NOT NULL CHECK(usage_day GLOB '????-??-??'),
  page_number INTEGER NOT NULL CHECK(page_number BETWEEN 1 AND 10000),
  rights_id TEXT NOT NULL REFERENCES newspaper_rights_evidence(id) ON DELETE RESTRICT,
  actor_id TEXT NOT NULL CHECK(actor_id GLOB 'cf-access:*' AND length(actor_id) BETWEEN 11 AND 120),
  reserved_at TEXT NOT NULL CHECK(reserved_at GLOB '????-??-??T??:??:??*Z'),
  UNIQUE(newspaper_id,edition_date,page_number),
  UNIQUE(request_id,page_number)
);
CREATE INDEX newspaper_reservation_daily_idx ON newspaper_page_reservations(newspaper_id,usage_day);
CREATE TRIGGER newspaper_reservation_no_update BEFORE UPDATE ON newspaper_page_reservations
BEGIN SELECT RAISE(ABORT,'reservation immutable'); END;
CREATE TRIGGER newspaper_reservation_no_delete BEFORE DELETE ON newspaper_page_reservations
BEGIN SELECT RAISE(ABORT,'reservation deletion forbidden'); END;
CREATE TRIGGER newspaper_reservation_audit AFTER INSERT ON newspaper_page_reservations
BEGIN
  INSERT INTO audit_logs(id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at)
  VALUES(lower(hex(randomblob(16))),'admin',NEW.actor_id,'newspaper_page_reserved','newspaper_reservation',NEW.request_id,'success','{}',NEW.reserved_at);
END;
