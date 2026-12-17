"""Offline unit tests for live collectors, PNG card renderer, and caption builders."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import pymupdf

from scripts.collectors.card_renderer import (
    render_morning_digest_pack,
    render_notice_card,
)
from scripts.collectors.court_and_news import (
    NewsDigestItem,
    classify_student_section,
    fetch_jagranjosh_student_news,
    fetch_official_x_updates_via_serper,
    fetch_sarkariresult_verified_updates,
    fetch_serper_court_and_exam_updates,
    fetch_spa_portal_updates_via_serper,
    is_approved_source_url,
    is_exam_relevant_news,
    is_official_exam_url,
    is_official_x_url,
)
from scripts.collectors.official_sites import (
    LIVE_PORTAL_SPECS,
    CollectedNotice,
    parse_anchor_notices,
    parse_uppsc_notifications,
)
from scripts.collectors.pdf_renderer import (
    extract_student_epaper_pages,
    render_pdf_first_page,
)
from scripts.collectors.run_pipeline import (
    _try_download_official_pdf,
    format_digest_caption,
    format_morning_card_caption,
    format_morning_text_digest,
    format_notice_caption,
    format_notice_message,
    resolve_worker_url_from_cloudflare,
    sync_notices_to_worker,
)


class CollectorsAndCardTests(unittest.TestCase):
    def test_uppsc_and_anchor_notice_parsers(self):
        html = """
        <table>
          <tr><th>Mode</th><th>Examination Name</th><th>Advt. Number</th><th>Start</th><th>Application Filling Last Date</th><th>Fee</th></tr>
          <tr><td>Examination</td><td>Civil Judge Exam</td><td>A-6/E-1/2026, 20/11/2026</td><td>20/11/2026</td><td>21/12/2026</td><td>28/12/2026</td></tr>
        </table>
        """
        rows = parse_uppsc_notifications(html)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].advt_no, 'A-6/E-1/2026')
        self.assertEqual(rows[0].deadline, '21/12/2026')

        ibps_html = '<a href="/index.php/rural-bank-xv/">Online Preliminary Exam Call Letter for CRP-RRBs-XV</a>'
        anchors = parse_anchor_notices(ibps_html, source_id='ibps', organization='IBPS', base_url='https://www.ibps.in/')
        self.assertEqual(len(anchors), 1)
        self.assertEqual(anchors[0].category, 'admit_card')

    def test_student_news_classifier_and_noise_filter(self):
        self.assertEqual(classify_student_section('India wins hockey World Cup gold medal'), 'SPORTS / खेल')
        self.assertEqual(classify_student_section('RBI holds repo rate steady on GDP outlook'), 'ECONOMY / आर्थिक')
        self.assertFalse(is_exam_relevant_news('Party leader slams rival in political taunt'))
        self.assertTrue(is_exam_relevant_news('ISRO launches next-gen navigation satellite'))

    def test_render_notice_and_10_card_morning_digest_pack(self):
        notice = CollectedNotice(
            source_id='uppsc',
            organization='UPPSC',
            category='recruitment_announcement',
            title='Civil Judge (JD) Exam (A-6/E-1/2026)',
            source_url='https://uppsc.up.nic.in/CandidatePages/Notifications.aspx',
            deadline='21/12/2026',
            advt_no='A-6/E-1/2026',
            content_hash='abc123',
        )
        hi_items = [
            NewsDigestItem('NATIONAL / राष्ट्रीय', 'hi', f'समाचार {i}', f'सारांश {i}', 'PIB India', 'https://pib.gov.in/', '2026-12-02', f'h{i}')
            for i in range(1, 7)
        ]
        en_items = [
            NewsDigestItem('ECONOMY / आर्थिक', 'en', f'Headline {i}', f'Summary {i}', 'RBI / PIB', 'https://pib.gov.in/', '2026-12-02', f'e{i}')
            for i in range(1, 5)
        ]
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            notice_png = render_notice_card(notice, tmp_dir / 'notice.png', '2026-12-02')
            self.assertTrue(notice_png.exists())
            self.assertTrue(notice_png.read_bytes().startswith(b'\x89PNG'))

            cards = render_morning_digest_pack(hi_items, en_items, tmp_dir / 'morning', '2026-12-02')
            self.assertEqual(len(cards), 10)
            self.assertEqual(sum(1 for c in cards if '_hi.png' in c.name), 6)
            self.assertEqual(sum(1 for c in cards if '_en.png' in c.name), 4)
            for card in cards:
                self.assertTrue(card.read_bytes().startswith(b'\x89PNG'))

        cap = format_notice_caption(notice)
        self.assertIn('https://t.me/examupdatehub1', cap)
        msg = format_notice_message(notice)
        self.assertIn('🟢', msg)
        self.assertIn('<blockquote>', msg)
        self.assertIn('https://uppsc.up.nic.in/CandidatePages/Notifications.aspx', msg)
        digest_cap = format_digest_caption('2026-12-02', 10)
        self.assertIn('10 Pages', digest_cap)
        text_digest = format_morning_text_digest(hi_items[:2], '2026-12-02', heading='Hindi Brief')
        self.assertIn('Hindi Brief', text_digest)
        self.assertIn('https://t.me/examupdatehub1', text_digest)
        burst_cap = format_morning_card_caption(hi_items[0])
        self.assertTrue(burst_cap.startswith('🔰'))
        self.assertIn('✔️', burst_cap)
        self.assertIn('https://t.me/examupdatehub1', burst_cap)

    def test_real_pdf_page1_and_student_epaper_page_filter(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            sample_pdf = tmp_dir / 'sample.pdf'
            with pymupdf.open() as doc:
                p0 = doc.new_page()
                p0.insert_text((72, 72), 'UPPSC Official Notification Front Page Vacancy 2026')
                p1 = doc.new_page()
                p1.insert_text((72, 72), 'Horoscope Astrology Rashifal classifieds')
                p2 = doc.new_page()
                p2.insert_text((72, 72), 'RBI monetary policy GDP inflation economy report')
                doc.save(str(sample_pdf))

            page1_png = render_pdf_first_page(sample_pdf, tmp_dir / 'page1.png')
            self.assertIsNotNone(page1_png)
            self.assertTrue(page1_png.read_bytes().startswith(b'\x89PNG'))

            cuttings = extract_student_epaper_pages(sample_pdf, tmp_dir / 'cuts', max_pages=3)
            self.assertEqual(len(cuttings), 2)
            self.assertEqual(cuttings[0][1], 'FRONT PAGE / मुख्य पृष्ठ')
            self.assertEqual(cuttings[1][1], 'ECONOMY / आर्थिक')
            for png_path, _ in cuttings:
                self.assertTrue(png_path.read_bytes().startswith(b'\x89PNG'))

    def test_all_india_portal_specs_and_pdf_domain_guard(self):
        ids = {spec[0] for spec in LIVE_PORTAL_SPECS}
        for required in ('uppsc', 'upsssc', 'upprpb', 'upsc', 'ibps', 'rrb', 'nta', 'bpsc', 'bssc'):
            self.assertIn(required, ids)
        self.assertGreaterEqual(len(LIVE_PORTAL_SPECS), 15)
        with tempfile.TemporaryDirectory() as tmp, patch('scripts.collectors.network_hold.require_source_collection_ready'), patch('scripts.collectors.authorization.require_collection_authorized'):
            self.assertIsNone(_try_download_official_pdf('https://evil.example.com/notice.pdf', Path(tmp) / 'x.pdf'))
            self.assertIsNone(_try_download_official_pdf('https://upsc.gov.in/page.html', Path(tmp) / 'y.pdf'))

    def test_sync_notices_to_worker_parses_inserted_hashes(self):
        notice = CollectedNotice('uppsc', 'UPPSC', 'recruitment_announcement', 'Exam 2026', 'https://uppsc.up.nic.in/', None, None, 'h-sync-1')
        mock_resp = MagicMock()
        mock_resp.read.return_value = b'{"ok":true,"inserted":[{"id":"u1","contentHash":"h-sync-1"}],"deduplicatedCount":0}'
        mock_resp.__enter__.return_value = mock_resp
        with patch('scripts.collectors.network_hold.require_source_collection_ready'), \
             patch('scripts.collectors.egress.urlopen', return_value=mock_resp) as mock_open:
            inserted = sync_notices_to_worker('https://staging.example.workers.dev', 'admin-tok', [notice])
            self.assertEqual(inserted, {'h-sync-1'})
            req = mock_open.call_args[0][0]
            self.assertEqual(req.full_url, 'https://staging.example.workers.dev/api/admin/ingest')

    def test_official_domain_allowlist_blocks_careers360_and_aggregators(self):
        self.assertTrue(is_official_exam_url('https://uppsc.up.nic.in/CandidatePages/Notifications.aspx'))
        self.assertTrue(is_official_exam_url('https://ssc.gov.in/'))
        self.assertTrue(is_official_exam_url('https://allahabadhighcourt.in/'))
        self.assertFalse(is_official_exam_url('https://www.careers360.com/exams/ssc-chsl'))
        self.assertFalse(is_official_exam_url('https://www.shiksha.com/news/ssc'))
        self.assertTrue(is_official_x_url('https://x.com/PIB_India/status/123456'))
        self.assertFalse(is_official_x_url('https://x.com/random_blog/status/123'))
        self.assertTrue(is_approved_source_url('https://x.com/RailMinIndia/status/99'))
        self.assertFalse(is_approved_source_url('https://www.careers360.com/'))
        self.assertFalse(is_official_exam_url('https://www.sarkariresult.com/'))

        mock_resp = MagicMock()
        mock_resp.read.return_value = b'''{
            "organic": [
                {"title": "SSC CGL 2026 Tier 1 Notice", "link": "https://www.careers360.com/exams/ssc-cgl", "snippet": "unofficial"},
                {"title": "Login to your Account", "link": "https://ssc.gov.in/login", "snippet": "nav"},
                {"title": "Official Recruitment Notification 2026 PDF", "link": "https://ssc.gov.in/notice.pdf", "snippet": "official"}
            ]
        }'''
        mock_resp.__enter__.return_value = mock_resp
        with patch('scripts.collectors.network_hold.require_source_collection_ready'), patch('scripts.collectors.authorization.require_collection_authorized'), patch('scripts.collectors.egress.urlopen', return_value=mock_resp):
            court = fetch_serper_court_and_exam_updates('k-test')
            self.assertEqual([c.source_url for c in court], ['https://ssc.gov.in/notice.pdf'])
            spa = fetch_spa_portal_updates_via_serper('k-test')
            self.assertEqual([s.source_url for s in spa], ['https://ssc.gov.in/notice.pdf'])

    def test_jagranjosh_official_x_and_sarkariresult_verified_links(self):
        serper_jj = MagicMock()
        serper_jj.read.return_value = b'{"organic":[{"title":"RBI launches digital rupee update 2026","link":"https://www.jagranjosh.com/current-affairs/rbi-2026","snippet":"economy"}]}'
        serper_jj.__enter__.return_value = serper_jj
        with patch('scripts.collectors.network_hold.require_source_collection_ready'), patch('scripts.collectors.authorization.require_collection_authorized'), patch('scripts.collectors.egress.urlopen', return_value=serper_jj):
            jj = fetch_jagranjosh_student_news('k-test')
            self.assertEqual(len(jj), 1)
            self.assertEqual(jj[0].source_name, 'Jagran Josh (Exam News)')

        serper_x = MagicMock()
        serper_x.read.return_value = b'{"organic":[{"title":"PIB India: Cabinet approves recruitment mission","link":"https://x.com/PIB_India/status/987654","snippet":"Cabinet note"},{"title":"Fake Blog Post X Account","link":"https://x.com/fake_user/status/111","snippet":"spam"}]}'
        serper_x.__enter__.return_value = serper_x
        with patch('scripts.collectors.network_hold.require_source_collection_ready'), patch('scripts.collectors.authorization.require_collection_authorized'), patch('scripts.collectors.egress.urlopen', return_value=serper_x):
            x_posts = fetch_official_x_updates_via_serper('k-test')
            self.assertEqual([p.source_url for p in x_posts], ['https://x.com/PIB_India/status/987654'])

        sr_search = MagicMock()
        sr_search.read.return_value = b'{"organic":[{"title":"UPPSC PCS 2026 Online Form - Sarkari Result","link":"https://www.sarkariresult.com/up/uppsc-pcs-2026/","snippet":"Apply"}]}'
        sr_search.__enter__.return_value = sr_search
        sr_page = MagicMock()
        sr_page.read.return_value = b'<a href="https://uppsc.up.nic.in/advt.pdf">Download Notification</a>'
        sr_page.__enter__.return_value = sr_page
        with patch('scripts.collectors.network_hold.require_source_collection_ready'), patch('scripts.collectors.authorization.require_collection_authorized'), patch('scripts.collectors.egress.urlopen', side_effect=[sr_search, sr_page]):
            sr_items = fetch_sarkariresult_verified_updates('k-test')
            self.assertEqual(len(sr_items), 1)
            self.assertEqual(sr_items[0].source_url, 'https://uppsc.up.nic.in/advt.pdf')

    def test_resolve_worker_url_from_cloudflare_api(self):
        mock_resp = MagicMock()
        mock_resp.read.return_value = b'{"success":true,"result":{"subdomain":"examhub-sub"}}'
        mock_resp.__enter__.return_value = mock_resp
        with patch('scripts.collectors.network_hold.require_source_collection_ready'), \
             patch('scripts.collectors.egress.urlopen', return_value=mock_resp):
            url = resolve_worker_url_from_cloudflare('acc123', 'cf-tok')
            self.assertEqual(url, 'https://exam-update-hub-staging-worker.examhub-sub.workers.dev')
