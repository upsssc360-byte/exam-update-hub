-- Remove non-competitive-exam / noisy portals (SBI, RBI, India Post, eCourts, CAT) and switch court & board primary URLs to verified Recruitment / Notice / Result sections.
DELETE FROM live_portals WHERE id IN ('sbi', 'rbi', 'india_post', 'ecourts_high_courts', 'central_administrative_tribunal');
DELETE FROM live_portal_health WHERE portal_id IN ('sbi', 'rbi', 'india_post', 'ecourts_high_courts', 'central_administrative_tribunal');
DELETE FROM watchdog_alerts WHERE portal_id IN ('sbi', 'rbi', 'india_post', 'ecourts_high_courts', 'central_administrative_tribunal');

UPDATE live_portals SET url = 'https://www.ibps.in/index.php/crp-updates/', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'ibps';
UPDATE live_portals SET url = 'https://ctet.nic.in/document-category/public-notices/', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'ctet';
UPDATE live_portals SET url = 'https://icar.org.in/en/archive-vacancies', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'icar';
UPDATE live_portals SET url = 'https://www.asrb.gov.in/', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'asrb';
UPDATE live_portals SET url = 'https://hpsc.gov.in/en-us/', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'hr_psc';
UPDATE live_portals SET url = 'https://www.hppsc.hp.gov.in/hppsc/', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'hp_psc';
UPDATE live_portals SET url = 'https://uppbpb.gov.in/home/notice', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'up_prpb';
UPDATE live_portals SET org = 'UP D.El.Ed', url = 'https://updeled.gov.in/DefaultDELED.aspx', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'up_deled';
UPDATE live_portals SET url = 'https://dsssb.delhi.gov.in/notifications', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'dl_dsssb';
UPDATE live_portals SET url = 'https://www.sci.gov.in/recruitments/', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'supreme_court_india';
UPDATE live_portals SET org = 'Allahabad High Court', url = 'https://allahabadhighcourt.in/calendar/itemWiseList.jsp?group=7', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'allahabad_high_court';
UPDATE live_portals SET org = 'Patna High Court', url = 'https://patnahighcourt.gov.in/notices/recruitments', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'patna_high_court';
UPDATE live_portals SET org = 'Delhi High Court', url = 'https://delhihighcourt.nic.in/web/job-openings', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'delhi_high_court';
