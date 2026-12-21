-- Activate 24 verified national expansion portals with their exact official notice-board / careers section URLs.
-- Pure login gateways (upsc_online, ibps_reg) and duplicates already covered as sections (rrb_apply, nta_home, ctet_home) remain disabled (enabled=0).

UPDATE live_portals SET url = 'https://bssc.bihar.gov.in/NoticeBoard.htm', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'bssc';
UPDATE live_portals SET url = 'https://csbc.bihar.gov.in/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'csbc';
UPDATE live_portals SET url = 'https://esb.mp.gov.in/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'mpesb';
UPDATE live_portals SET url = 'https://rsmssb.rajasthan.gov.in/page?menuName=Home', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'rssb';
UPDATE live_portals SET url = 'https://recruitment.rajasthan.gov.in/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'rajasthan_recruitment';
UPDATE live_portals SET url = 'https://sssc.uk.gov.in/recruitment-notification/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'uksssc';
UPDATE live_portals SET url = 'https://www.ossc.gov.in/Public/OSSC/Default.aspx', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'ossc';
UPDATE live_portals SET url = 'https://osssc.gov.in/Public/OSSSC/Default.aspx', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'osssc';
UPDATE live_portals SET url = 'https://jkssb.nic.in/WhatsNew.html', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'jkssb';
UPDATE live_portals SET url = 'https://psc.wb.gov.in/notification_announcement.jsp', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'wbpsc';
UPDATE live_portals SET url = 'https://sssb.punjab.gov.in/rules-notifications/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'psssb';
UPDATE live_portals SET url = 'https://www.westbengalssc.com/otr/recruitment/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'wbssc';
UPDATE live_portals SET url = 'https://opportunities.rbi.org.in/Scripts/Vacancies.aspx', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'rbi';
UPDATE live_portals SET url = 'https://licindia.in/careers', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'lic';
UPDATE live_portals SET url = 'https://indiapostgdsonline.gov.in/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'india_post_gds';
UPDATE live_portals SET url = 'https://www.aai.aero/en/careers/recruitment', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'aai';
UPDATE live_portals SET url = 'https://www.fssai.gov.in/jobs@fssai.php', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'fssai';
UPDATE live_portals SET url = 'https://rac.gov.in/content.php?lang=en&id=39', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'drdo_rac';
UPDATE live_portals SET url = 'https://www.isro.gov.in/Careers.html', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'isro';
UPDATE live_portals SET url = 'https://kvs.gov.in/en/notification/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'kvs';
UPDATE live_portals SET url = 'https://navodaya.gov.in/nvs/en/Recruitment/Notification-Vacancies/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'nvs';
UPDATE live_portals SET url = 'https://rrb.indianrailways.gov.in/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'rrb_unified';
UPDATE live_portals SET url = 'https://exams.nta.ac.in/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'nta_exams';
UPDATE live_portals SET url = 'https://ctet.nic.in/category/latest-news/', enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = 'ctet_latest_news';
