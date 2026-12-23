-- Production endpoint corrections from live portal probes (2026-12-23).
-- Updates only unreachable/redirected URLs; authorization/governance status is unchanged.
-- hp_psc: www.hppsc.hp.gov.in/hppsc/ is NXDOMAIN; official working host is hppsc.hp.gov.in.
-- aai: www.aai.aero redirects to the SPA host aai.aero.in (allowlisted in India Relay).
UPDATE live_portals
SET url = 'https://hppsc.hp.gov.in/',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 'hp_psc';

UPDATE live_portals
SET url = 'https://aai.aero.in/en/careers/recruitment',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 'aai';
