-- Fix UPSSSC primary URL to Default.aspx (daily Notice Board) and clear 2025-advt notices falsely marked stale_old
UPDATE live_portals SET url = 'https://upsssc.gov.in/Default.aspx', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'up_sssc';
DELETE FROM live_seen_notices WHERE kind = 'stale_old' AND (title LIKE '%2025%' OR url LIKE '%2025%');
