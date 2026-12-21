-- Fix stale/broken portal URLs in D1 live_portals, add HSSC, reset failure counters, and refresh AI model cache
UPDATE live_portals SET url = 'https://www.asrb.org.in/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'asrb';
UPDATE live_portals SET url = 'https://pmvbry.epfindia.gov.in/archive-recruitments/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'epfo';
UPDATE live_portals SET url = 'https://hpsc.gov.in/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'hr_psc';
INSERT OR IGNORE INTO live_portals (id, org, url, tier, enabled) VALUES ('hr_sssc', 'HSSC', 'https://hssc.gov.in/', 2, 1);

UPDATE live_portal_health SET consecutive_failures = 0, last_error = '' WHERE portal_id IN ('asrb', 'epfo', 'hr_psc', 'up_essc', 'mp_psc');
DELETE FROM watchdog_alerts WHERE portal_id IN ('asrb', 'epfo', 'hr_psc', 'up_essc', 'mp_psc');
DELETE FROM ai_model_state WHERE state_key IN ('models:gemini', 'models:groq');
