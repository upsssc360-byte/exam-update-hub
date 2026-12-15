-- Forward-only hardening: abort conflicts BEFORE SQLite's REPLACE deletes a row.
-- Applies regardless of recursive_triggers and catches ALL unique keys listed below.
-- RAISE(ABORT) intentionally also rejects duplicate DO NOTHING/UPSERT inserts;
-- guarded callers must prefilter expected duplicates. No permissive fallback.
-- Does not protect against schema administrators dropping/disabling constraints.

CREATE TRIGGER phase6_publication_journal_no_conflicting_insert BEFORE INSERT ON publication_journal
WHEN EXISTS(SELECT 1 FROM publication_journal WHERE id=NEW.id OR (exam_update_id=NEW.exam_update_id AND destination=NEW.destination))
BEGIN SELECT RAISE(ABORT,'publication_journal immutable conflict'); END;

CREATE TRIGGER phase6_publication_reviews_no_conflicting_insert BEFORE INSERT ON publication_reviews
WHEN EXISTS(SELECT 1 FROM publication_reviews WHERE id=NEW.id OR (exam_update_id=NEW.exam_update_id AND update_content_hash=NEW.update_content_hash))
BEGIN SELECT RAISE(ABORT,'publication_reviews immutable conflict'); END;

CREATE TRIGGER phase6_publication_observations_no_conflicting_insert BEFORE INSERT ON publication_observations
WHEN EXISTS(SELECT 1 FROM publication_observations WHERE id=NEW.id OR external_message_id=NEW.external_message_id)
BEGIN SELECT RAISE(ABORT,'publication_observations immutable conflict'); END;

CREATE TRIGGER phase6_publication_cancellations_no_conflicting_insert BEFORE INSERT ON publication_cancellations
WHEN EXISTS(SELECT 1 FROM publication_cancellations WHERE publication_id=NEW.publication_id)
BEGIN SELECT RAISE(ABORT,'publication_cancellations immutable conflict'); END;

CREATE TRIGGER phase6_publication_resolution_proposals_no_conflicting_insert BEFORE INSERT ON publication_resolution_proposals
WHEN EXISTS(SELECT 1 FROM publication_resolution_proposals WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'publication_resolution_proposals immutable conflict'); END;

CREATE TRIGGER phase6_publication_resolution_confirmations_no_conflicting_insert BEFORE INSERT ON publication_resolution_confirmations
WHEN EXISTS(SELECT 1 FROM publication_resolution_confirmations WHERE publication_id=NEW.publication_id OR proposal_id=NEW.proposal_id)
BEGIN SELECT RAISE(ABORT,'publication_resolution_confirmations immutable conflict'); END;

CREATE TRIGGER phase6_publication_rereviews_no_conflicting_insert BEFORE INSERT ON publication_rereviews
WHEN EXISTS(SELECT 1 FROM publication_rereviews WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'publication_rereviews immutable conflict'); END;

CREATE TRIGGER phase6_publication_rereview_revocations_no_conflicting_insert BEFORE INSERT ON publication_rereview_revocations
WHEN EXISTS(SELECT 1 FROM publication_rereview_revocations WHERE rereview_id=NEW.rereview_id)
BEGIN SELECT RAISE(ABORT,'publication_rereview_revocations immutable conflict'); END;

CREATE TRIGGER phase6_publication_successor_proposals_no_conflicting_insert BEFORE INSERT ON publication_successor_proposals
WHEN EXISTS(SELECT 1 FROM publication_successor_proposals WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'publication_successor_proposals immutable conflict'); END;

CREATE TRIGGER phase6_publication_successors_no_conflicting_insert BEFORE INSERT ON publication_successors
WHEN EXISTS(SELECT 1 FROM publication_successors WHERE id=NEW.id OR parent_id=NEW.parent_id OR proposal_id=NEW.proposal_id)
BEGIN SELECT RAISE(ABORT,'publication_successors immutable conflict'); END;

CREATE TRIGGER phase6_publication_successor_cancellations_no_conflicting_insert BEFORE INSERT ON publication_successor_cancellations
WHEN EXISTS(SELECT 1 FROM publication_successor_cancellations WHERE successor_id=NEW.successor_id)
BEGIN SELECT RAISE(ABORT,'publication_successor_cancellations immutable conflict'); END;

CREATE TRIGGER phase6_deliveries_no_conflicting_insert BEFORE INSERT ON deliveries
WHEN EXISTS(SELECT 1 FROM deliveries WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'deliveries immutable conflict'); END;

CREATE TRIGGER phase6_telegram_delivery_attempts_no_conflicting_insert BEFORE INSERT ON telegram_delivery_attempts
WHEN EXISTS(SELECT 1 FROM telegram_delivery_attempts WHERE id=NEW.id OR (exam_update_id=NEW.exam_update_id AND chat_id=NEW.chat_id AND message_hash=NEW.message_hash AND dry_run=NEW.dry_run))
BEGIN SELECT RAISE(ABORT,'telegram_delivery_attempts immutable conflict'); END;

-- Legacy attempt/delivery rows are append-only in checked-in application code.
CREATE TRIGGER phase6_telegram_attempt_no_update BEFORE UPDATE ON telegram_delivery_attempts
BEGIN SELECT RAISE(ABORT,'telegram attempt immutable'); END;
CREATE TRIGGER phase6_telegram_attempt_no_delete BEFORE DELETE ON telegram_delivery_attempts
BEGIN SELECT RAISE(ABORT,'telegram attempt immutable'); END;
CREATE TRIGGER phase6_delivery_no_update BEFORE UPDATE ON deliveries
BEGIN SELECT RAISE(ABORT,'delivery immutable'); END;
CREATE TRIGGER phase6_delivery_no_delete BEFORE DELETE ON deliveries
BEGIN SELECT RAISE(ABORT,'delivery immutable'); END;
