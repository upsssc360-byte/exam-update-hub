-- Phase 8 / finding F-2: a direct INSERT must not fabricate claimed, sending,
-- sent or otherwise non-pending journal state, or pre-populate claim/delivery
-- outcome fields. Claim fencing (0008 immutable transition) and the source
-- authority fence (0017, BEFORE UPDATE OF state) only guard UPDATE paths;
-- this guard closes the INSERT path. Forward-only: no data is rewritten, no
-- existing trigger is dropped or altered, and there is deliberately no
-- down-migration that would remove the protection.
-- Works independently of recursive_triggers and foreign_keys because it is a
-- BEFORE INSERT trigger evaluated before SQLite conflict handling and before
-- the row is written. RAISE(ABORT) fails closed; callers must not convert
-- this error into success.

CREATE TRIGGER phase8_publication_journal_insert_pending_only BEFORE INSERT ON publication_journal
WHEN NEW.state<>'pending'
  OR NEW.claim_token IS NOT NULL
  OR NEW.claimed_at IS NOT NULL
  OR NEW.claim_day IS NOT NULL
  OR NEW.external_message_id IS NOT NULL
  OR NEW.outcome_code IS NOT NULL
BEGIN
  SELECT RAISE(ABORT,'publication journal insert must start pending without claim or outcome fields');
END;
