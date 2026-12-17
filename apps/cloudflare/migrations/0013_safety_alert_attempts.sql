-- Atomic reservations suppress duplicate alerts within a 15-minute UTC window.
-- A reservation is an attempt, not proof that any human received an alert.
CREATE TABLE safety_alert_attempts (
  event_type TEXT NOT NULL CHECK(event_type IN ('scheduled_tick_failed','scheduled_tick_heartbeat')),
  window_start TEXT NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('critical','routine')),
  state TEXT NOT NULL CHECK(state IN ('reserved','accepted','unknown')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(event_type,window_start)
);
CREATE TRIGGER safety_alert_no_delete BEFORE DELETE ON safety_alert_attempts
BEGIN SELECT RAISE(ABORT,'alert history immutable'); END;
CREATE TRIGGER safety_alert_transition BEFORE UPDATE ON safety_alert_attempts
WHEN NEW.event_type<>OLD.event_type OR NEW.window_start<>OLD.window_start OR NEW.severity<>OLD.severity OR NEW.created_at<>OLD.created_at
 OR OLD.state<>'reserved' OR NEW.state NOT IN ('accepted','unknown')
BEGIN SELECT RAISE(ABORT,'invalid alert transition'); END;
