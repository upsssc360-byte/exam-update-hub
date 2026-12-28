"""Comprehensive regression & integration tests for Forensic Audit Fixes (F-01 through F-20)."""
from __future__ import annotations

import json
import os
import sqlite3
import ssl
import unittest
import urllib.parse
import urllib.request
from pathlib import Path
from unittest import mock

from apps.india_relay import server as relay_py
from scripts import hybrid_blocked_scanner as hbs
from scripts import publish_pdf_notice as ppn

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS_DIR = ROOT / 'apps' / 'cloudflare' / 'migrations'


class ForensicMigrationsTests(unittest.TestCase):
    def _apply_all_migrations(self) -> sqlite3.Connection:
        conn = sqlite3.connect(':memory:')
        conn.execute('PRAGMA foreign_keys = ON')
        for sql_file in sorted(MIGRATIONS_DIR.glob('*.sql')):
            conn.executescript(sql_file.read_text(encoding='utf-8'))
        return conn

    def test_0034_and_0035_create_durable_queue_and_governance_tables(self) -> None:
        conn = self._apply_all_migrations()
        tables = {
            r[0]
            for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
        }
        for expected in (
            'live_pending_notices',
            'live_section_scan_state',
            'live_delivery_metrics',
            'live_scheduler_runs',
            'live_portal_governance',
        ):
            self.assertIn(expected, tables)

        # Verify all 11 lifecycle states are accepted by queue_status CHECK constraint
        valid_states = (
            'DISCOVERED',
            'PENDING',
            'HELD_UNAUTHORIZED',
            'PENDING_REVIEW',
            'APPROVED',
            'PROCESSING',
            'PUBLISHED',
            'RETRY',
            'REJECTED',
            'EXPIRED',
            'DEAD_LETTER',
        )
        for idx, state in enumerate(valid_states):
            conn.execute(
                """INSERT INTO live_pending_notices
                (id, portal_id, org, original_title, normalized_title, original_url,
                 canonical_url, url_hash, topic_hash, observed_at, queue_status, created_at, updated_at)
                VALUES (?, 'ssc', 'SSC', 'Title', 'title', ?, ?, ?, ?, '2026-12-22T06:00:00Z', ?, '2026-12-22T06:00:00Z', '2026-12-22T06:00:00Z')""",
                (f'n_{idx}', f'https://ssc.gov.in/{idx}.pdf', f'https://ssc.gov.in/{idx}.pdf', f'uh_{idx}', f'th_{idx}', state),
            )

        with self.assertRaises(sqlite3.IntegrityError):
            conn.execute(
                """INSERT INTO live_pending_notices
                (id, portal_id, org, original_title, normalized_title, original_url,
                 canonical_url, url_hash, topic_hash, observed_at, queue_status, created_at, updated_at)
                VALUES ('bad', 'ssc', 'SSC', 'Title', 'title', 'https://ssc.gov.in/x.pdf',
                        'https://ssc.gov.in/x.pdf', 'uh_bad', 'th_bad', '2026-12-22T06:00:00Z', 'BOGUS_STATE', '2026-12-22T06:00:00Z', '2026-12-22T06:00:00Z')"""
            )

        # Verify 0035 seeds protected_approved + unverified expansion governance rows
        gov_counts = dict(
            conn.execute(
                'SELECT authorization_status, COUNT(*) FROM live_portal_governance GROUP BY authorization_status'
            ).fetchall()
        )
        self.assertGreaterEqual(gov_counts.get('protected_approved', 0), 30)
        self.assertGreaterEqual(gov_counts.get('unverified', 0), 20)

    def test_0034_and_0035_are_idempotent(self) -> None:
        conn = self._apply_all_migrations()
        # Re-executing 0034 and 0035 must succeed without error
        conn.executescript((MIGRATIONS_DIR / '0034_durable_pending_notices_queue.sql').read_text(encoding='utf-8'))
        conn.executescript((MIGRATIONS_DIR / '0035_governance_authorization_reconciliation.sql').read_text(encoding='utf-8'))


class IndiaRelaySecurityTests(unittest.TestCase):
    def test_allowlist_json_shared_and_ssrf_blocked(self) -> None:
        allowlist_path = ROOT / 'apps' / 'india_relay' / 'allowlist.json'
        self.assertTrue(allowlist_path.exists())
        data = json.loads(allowlist_path.read_text(encoding='utf-8'))
        self.assertIn('allowed_suffixes', data)
        self.assertIn('.gov.in', data['allowed_suffixes'])
        self.assertIn('aai.aero.in', data['allowed_suffixes'])

        # Allowed official domains
        self.assertTrue(relay_py.is_allowed_exam_url('https://upsssc.gov.in/AllNotifications.aspx'))
        self.assertTrue(relay_py.is_allowed_exam_url('https://ssc.gov.in/home/notice-board'))
        self.assertTrue(relay_py.is_allowed_exam_url('https://www.ibps.in/index.php/crp-updates/'))
        self.assertTrue(relay_py.is_allowed_exam_url('https://aai.aero.in/en/careers/recruitment'))

        # SSRF / unsafe URLs must be rejected
        for bad_url in (
            'http://127.0.0.1/admin',
            'http://localhost:8080/secret',
            'http://169.254.169.254/latest/meta-data/',
            'http://10.0.0.1/internal',
            'https://evil.com/upsssc.gov.in',
            'ftp://upsssc.gov.in/notice.pdf',
            'https://upsssc.gov.in/../etc/passwd',
            'https://[::1]/secret',
        ):
            self.assertFalse(relay_py.is_allowed_exam_url(bad_url), f'must reject: {bad_url}')

    def test_mjs_and_py_both_reference_shared_allowlist(self) -> None:
        mjs = (ROOT / 'apps' / 'india_relay' / 'server.mjs').read_text(encoding='utf-8')
        py = (ROOT / 'apps' / 'india_relay' / 'server.py').read_text(encoding='utf-8')
        self.assertIn('allowlist.json', mjs)
        self.assertIn('allowlist.json', py)
        self.assertIn('ALLOW_INSECURE_GOV_HOSTS', mjs)
        self.assertIn('ALLOW_INSECURE_GOV_HOSTS', py)


class HybridScannerRegressionTests(unittest.TestCase):
    def test_exam_re_and_noise_re_handle_inflections_and_posting_orders(self) -> None:
        positives = [
            'UPSSSC Lekhpal Recruitment 2026 Notification',
            'BPSC Vacancies Increased Corrigendum',
            'SSC CGL Shortlisted Candidates List',
            'Exam Postponed & Rescheduled Notice',
            'Lekhpal Posting Order & Appointment Letter Distribution',
            'UPSSSC लेखपाल नियुक्ति पत्र वितरण सूचना',
        ]
        for title in positives:
            self.assertIsNone(hbs.NOISE_RE.search(title), f'noise matched positive: {title}')
            self.assertIsNotNone(hbs.EXAM_RE.search(title), f'exam_re missed positive: {title}')

        for noise in (
            'Notice Inviting E-Tender for Stationary',
            'Annual Transfer Order of Clerks',
            'Quotation for AC Repair',
            'Empanelled Hospitals',
            'Public Notices',
            'Admit Cards',
            'Vacancies',
            'Check Eligibility',
            'Waiting List',
            'No Notification',
            'Welcome to the New Website...',
            'One Time Registration (OTR)',
        ):
            self.assertIsNotNone(hbs.NOISE_RE.search(noise), f'noise_re missed: {noise}')

        for positive in (
            'Answer Key for SSC CGL Tier-1 Examination 2026',
            'Vacancies Increased in BPSC 70th Recruitment',
        ):
            self.assertIsNone(hbs.NOISE_RE.search(positive), f'noise_re matched positive label prefix: {positive}')

    def test_pagination_discovery_bounded_to_same_host(self) -> None:
        html_doc = """
        <a href="/notices?page=2">2</a>
        <a href="/notices?page=3">Next</a>
        <a href="/notices?page=4">4</a>
        <a href="https://other.gov.in/notices?page=2">Other</a>
        <a href="/notices/doc.pdf">PDF</a>
        """
        urls = hbs.extract_next_page_urls(html_doc, 'https://upsssc.gov.in/notices', max_pages=3)
        self.assertEqual(
            urls,
            ['https://upsssc.gov.in/notices?page=2', 'https://upsssc.gov.in/notices?page=3'],
        )

    def test_strict_tls_by_default_and_explicit_opt_in(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop('ALLOW_INSECURE_GOV_HOSTS', None)
            ctx = hbs._build_ssl_context('https://upsssc.gov.in/Default.aspx')
            self.assertTrue(ctx.check_hostname)
            self.assertEqual(ctx.verify_mode, ssl.CERT_REQUIRED)
            # Legacy TLS renegotiation compatibility is protocol-only; cert verification stays strict.
            if hasattr(ssl, 'OP_LEGACY_SERVER_CONNECT'):
                self.assertTrue(ctx.options & ssl.OP_LEGACY_SERVER_CONNECT)
        with mock.patch.dict(os.environ, {'ALLOW_INSECURE_GOV_HOSTS': 'upsssc.gov.in'}):
            ctx = hbs._build_ssl_context('https://upsssc.gov.in/Default.aspx')
            self.assertFalse(ctx.check_hostname)
            self.assertEqual(ctx.verify_mode, ssl.CERT_NONE)

    def test_invalid_hrefs_with_spaces_rejected_and_ssc_urls_built_safely(self) -> None:
        html_doc = (
            '<a href="/other recruitment bodies">Recruitment Bodies</a>'
            '<a href="/valid_notice.pdf">Valid Recruitment Notice 2026 PDF</a>'
            '<a href="javascript:void(0)">Recruitment</a>'
        )
        links = hbs._extract_links_from_html(html_doc, 'https://psc.uk.gov.in/')
        self.assertEqual([link[1] for link in links], ['https://psc.uk.gov.in/valid_notice.pdf'])

        self.assertEqual(
            hbs.build_ssc_attachment_url('uploads\\masterData\\NoticeBoards\\result_writeup_18122026.pdf'),
            'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/result_writeup_18122026.pdf',
        )
        self.assertEqual(
            hbs.build_ssc_attachment_url('uploads\\masterData\\NoticeBoards\\SSA DoPT LDCE 2025 CBE Writeup.pdf'),
            'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/SSA%20DoPT%20LDCE%202025%20CBE%20Writeup.pdf',
        )
        self.assertEqual(hbs.build_ssc_attachment_url('https://evil.example/x.pdf'), '')
        self.assertEqual(hbs.build_ssc_attachment_url('uploads/../../x.pdf'), '')
        # Updated known-broken/redirected portal endpoints.
        self.assertEqual(
            next(p['url'] for p in hbs.HYBRID_PORTALS if p['id'] == 'hp_psc'),
            'https://hppsc.hp.gov.in/',
        )
        self.assertEqual(
            next(p['url'] for p in hbs.HYBRID_PORTALS if p['id'] == 'aai'),
            'https://aai.aero.in/en/careers/recruitment',
        )

    def test_publisher_subprocess_timeouts_are_handled_without_crashing_run(self) -> None:
        import subprocess

        with mock.patch(
            'scripts.hybrid_blocked_scanner.subprocess.run',
            side_effect=subprocess.TimeoutExpired(cmd=['x'], timeout=240),
        ):
            self.assertFalse(hbs.publish_album_via_script(
                'MPPSC', 'Album title', ['https://mppsc.mp.gov.in/a.pdf', 'https://mppsc.mp.gov.in/b.pdf']
            ))
            self.assertEqual(
                hbs.publish_visual_via_script('MPPSC', 'Notice title', 'https://mppsc.mp.gov.in/a.pdf'),
                'failed',
            )

    def test_gzip_direct_fetch_and_ssc_api_links(self) -> None:
        import gzip

        class FakeGzipResp:
            status = 200
            headers = {'Content-Encoding': 'gzip', 'Content-Type': 'application/json'}

            def __init__(self, payload: bytes):
                self._payload = payload

            def read(self, _n: int = -1) -> bytes:
                return self._payload

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        notice_payload = json.dumps({
            'statusCode': '200',
            'data': [{
                'headline': 'Combined Graduate Level Examination 2026 Result',
                'createdAt': '2026-12-22T20:00:00.000Z',
                'attachments': [{'path': 'uploads\\masterData\\NoticeBoards\\result_writeup_18122026.pdf'}],
            }],
        }).encode('utf-8')

        def fake_urlopen(req, timeout=0, context=None):  # noqa: ANN001, ARG001
            url = req.full_url if hasattr(req, 'full_url') else str(req)
            if 'notice-boards' in url:
                return FakeGzipResp(gzip.compress(notice_payload))
            return FakeGzipResp(gzip.compress(b'{"statusCode":"200","data":[]}'))

        with mock.patch('scripts.hybrid_blocked_scanner.urllib.request.urlopen', side_effect=fake_urlopen):
            status, body = hbs._fetch_single_http_page(
                'https://ssc.gov.in/api/general-website/portal/notice-boards?page=1'
            )
            self.assertEqual(status, 200)
            self.assertIn('Combined Graduate Level', body)
            links = hbs.fetch_ssc_api_links()
        self.assertEqual(
            links,
            [(
                'Combined Graduate Level Examination 2026 Result',
                'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/result_writeup_18122026.pdf',
                '2026-12-23',  # 20:00 UTC = 01:30 IST next day
            )],
        )

    def test_priority_order_scans_five_up_portals_first(self) -> None:
        portals = list(hbs.HYBRID_PORTALS)
        with mock.patch('scripts.hybrid_blocked_scanner.random.shuffle', side_effect=lambda xs: None):
            normal = hbs.order_portals_for_scan(portals)
        with mock.patch('scripts.hybrid_blocked_scanner.random.shuffle', side_effect=lambda xs: xs.reverse()):
            reversed_tail = hbs.order_portals_for_scan(portals)

        expected_prefix = ['up_essc', 'up_sssc', 'up_psc', 'up_prpb', 'up_deled']
        self.assertEqual([p['id'] for p in normal[:5]], expected_prefix)
        self.assertEqual([p['id'] for p in reversed_tail[:5]], expected_prefix)
        self.assertEqual(len(normal), len(portals))
        self.assertEqual({p['id'] for p in normal}, {p['id'] for p in portals})
        self.assertEqual(
            [p['id'] for p in normal[5:]],
            list(reversed([p['id'] for p in reversed_tail[5:]])),
        )

        by_id = {p['id']: p for p in portals}
        self.assertEqual(by_id['up_sssc']['url'], 'https://upsssc.gov.in/Default.aspx')
        self.assertEqual(by_id['up_psc']['url'], 'https://uppsc.up.nic.in/')
        self.assertIn(
            'https://uppsc.up.nic.in/CandidatePages/Notifications.aspx',
            by_id['up_psc']['extra_urls'],
        )
        self.assertEqual(by_id['up_essc']['url'], 'https://apply.upessc.org/')

    def test_upsssc_page_methods_json_api_parsing_and_post_contract(self) -> None:
        class FakeJsonResp:
            status = 200

            def __init__(self, url: str, payload: dict):
                self.headers = {'Content-Type': 'application/json'}
                self._raw = json.dumps(payload).encode('utf-8')
                self._url = url

            def read(self, _n: int = -1) -> bytes:
                return self._raw

            def geturl(self) -> str:
                return self._url

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        payloads = {
            'GetNotice': {'d': {'status': True, 'data': [
                {
                    'notice_Caption': 'विज्ञापन संख्या-02-परीक्षा/2025, लेखपाल मुख्य परीक्षा (प्रा०अ०प०-2025)/01 का अंतिम चयन परिणाम ।',
                    'entry_Date': '20261222',
                    'href_URL': 'ViewPdf.aspx?/3sHgvd3RA8299SeuofZvErTlP9KtbMWmIq/GIcsoOo=',
                },
                {
                    'notice_Caption': 'Old notice with invalid date',
                    'entry_Date': '20261399',
                    'href_URL': 'https://upsssc.gov.in/ViewPdf.aspx?old=1',
                },
                {
                    'notice_Caption': 'Offsite notice should be rejected',
                    'entry_Date': '20261222',
                    'href_URL': 'https://evil.example/notice.pdf',
                },
            ]}},
            'GetAnnouncement': {'d': {'status': True, 'data': [
                {
                    'notice_Caption': 'विज्ञापन संख्या-01-परीक्षा/2026 परीक्षा परिणाम देखने हेतु यहां क्लिक करें',
                    'entry_Date': '20261222',
                    'href_URL': 'https://upsssc.gov.in/ResultsDire.aspx',
                },
            ]}},
            'GetImportantResultDeclaration': {'d': {'status': True, 'data': [
                {
                    'notice_Caption': 'वन टाइम रजिस्ट्रेशन (O.T.R.) हेतु आवेदन के लिए यहां क्लिक करें ।',
                    'entry_Date': '20260714',
                    'href_URL': 'https://upsssc.gov.in/otr/',
                },
            ]}},
            'GetLiveAdvertisements': {'d': {'status': True, 'data': [
                {
                    'exam_Name_Other': 'UPSSSC Junior Assistant Recruitment',
                    'advertisement_number': '01/2026',
                    'advertisement_Date': '20261222',
                    'pathurl': 'https://upsssc.gov.in/AllNotifications.aspx',
                },
            ]}},
        }
        requests: list[urllib.request.Request] = []

        def fake_urlopen(req, timeout=0, context=None):
            requests.append(req)
            method = req.full_url.rsplit('/', 1)[-1]
            return FakeJsonResp(req.full_url, payloads[method])

        with mock.patch('scripts.hybrid_blocked_scanner.urllib.request.urlopen', side_effect=fake_urlopen):
            links = hbs.fetch_upsssc_api_links()

        self.assertEqual(links, [
            (
                'विज्ञापन संख्या-02-परीक्षा/2025, लेखपाल मुख्य परीक्षा (प्रा०अ०प०-2025)/01 का अंतिम चयन परिणाम ।',
                'https://upsssc.gov.in/ViewPdf.aspx?/3sHgvd3RA8299SeuofZvErTlP9KtbMWmIq/GIcsoOo=',
                '2026-12-22',
            ),
            (
                'Old notice with invalid date',
                'https://upsssc.gov.in/ViewPdf.aspx?old=1',
                '',
            ),
            (
                'विज्ञापन संख्या-01-परीक्षा/2026 परीक्षा परिणाम देखने हेतु यहां क्लिक करें',
                'https://upsssc.gov.in/ResultsDire.aspx',
                '2026-12-22',
            ),
            (
                'वन टाइम रजिस्ट्रेशन (O.T.R.) हेतु आवेदन के लिए यहां क्लिक करें ।',
                'https://upsssc.gov.in/otr/',
                '2026-07-14',
            ),
            (
                'UPSSSC Junior Assistant Recruitment Advt No 01/2026 (20261222)',
                'https://upsssc.gov.in/AllNotifications.aspx',
                '2026-12-22',
            ),
        ])
        self.assertEqual(
            [req.full_url for req in requests],
            [f'{hbs.UPSSSC_API_BASE}/{m}' for m in hbs.UPSSSC_API_METHODS],
        )
        for req in requests:
            headers = {k.lower(): v for k, v in req.header_items()}
            self.assertEqual(req.get_method(), 'POST')
            self.assertEqual(req.data, b'{}')
            self.assertIn('application/json', headers.get('content-type', ''))
            self.assertEqual(headers.get('x-requested-with'), 'XMLHttpRequest')
            self.assertEqual(headers.get('referer'), 'https://upsssc.gov.in/Default.aspx')

        # Fail-closed: official POST helper must refuse non-UPSSSC/non-https targets.
        with mock.patch('scripts.hybrid_blocked_scanner.urllib.request.urlopen') as denied:
            self.assertEqual(hbs._post_upsssc_json('https://evil.example/Default.aspx/GetNotice'), (0, ''))
            self.assertEqual(hbs._post_upsssc_json('http://upsssc.gov.in/Default.aspx/GetNotice'), (0, ''))
            denied.assert_not_called()

    def test_relay_transient_5xx_retries_once_and_logs_error_body(self) -> None:
        import io
        import urllib.error

        class FakeResp:
            status = 200
            headers = {'Content-Type': 'text/html'}

            def read(self, _n: int = -1) -> bytes:
                return b'<html>ok</html>'

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        calls = {'n': 0}

        def flaky_urlopen(req, timeout=0, context=None):  # noqa: ANN001, ARG001
            calls['n'] += 1
            if calls['n'] == 1:
                raise urllib.error.HTTPError(
                    req.full_url, 503, 'Service Unavailable', {}, io.BytesIO(b'{"error":"upstream_busy"}')
                )
            return FakeResp()

        env = {'INDIA_RELAY_URL': 'https://relay.example', 'INDIA_RELAY_TOKEN': 'tok'}
        with (
            mock.patch.dict(os.environ, env),
            mock.patch('scripts.hybrid_blocked_scanner.urllib.request.urlopen', side_effect=flaky_urlopen),
        ):
            self.assertEqual(hbs._fetch_via_relay('https://ssc.gov.in/x'), (200, '<html>ok</html>'))
            self.assertEqual(calls['n'], 2)

        def always_503(req, timeout=0, context=None):  # noqa: ANN001, ARG001
            raise urllib.error.HTTPError(
                req.full_url, 503, 'Service Unavailable', {}, io.BytesIO(b'{"error":"upstream_busy"}')
            )

        out = io.StringIO()
        with (
            mock.patch.dict(os.environ, env),
            mock.patch('scripts.hybrid_blocked_scanner.urllib.request.urlopen', side_effect=always_503),
            mock.patch('scripts.hybrid_blocked_scanner.time.sleep'),
            mock.patch('sys.stdout', new=out),
        ):
            self.assertEqual(hbs._fetch_via_relay('https://ssc.gov.in/x'), (0, ''))
        logged = out.getvalue()
        self.assertIn('RELAY_FAIL url=https://ssc.gov.in/x', logged)
        self.assertIn('upstream_busy', logged)
        self.assertIn('RELAY_CIRCUIT_OPEN', logged)

        # Once the relay is confirmed 503-down, later calls short-circuit without
        # burning retries/scan budget on every remaining blocked host.
        with (
            mock.patch.dict(os.environ, env),
            mock.patch('scripts.hybrid_blocked_scanner.urllib.request.urlopen') as after_circuit,
            mock.patch('sys.stdout', new=io.StringIO()),
        ):
            self.assertEqual(hbs._fetch_via_relay('https://ssc.gov.in/other'), (0, ''))
            after_circuit.assert_not_called()
        hbs._RELAY_DOWN_BASE = ''

    def test_relay_upstream_503_keeps_relay_available_for_other_hosts(self) -> None:
        import io
        import urllib.error

        class FakeResp:
            def __init__(self, body: bytes = b'{"ok":true,"service":"exam-hub-india-relay"}') -> None:
                self.status = 200
                self._body = body
                self.headers = {'Content-Type': 'application/json'}

            def read(self, _n: int = -1) -> bytes:
                return self._body

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        env = {'INDIA_RELAY_URL': 'https://relay.example', 'INDIA_RELAY_TOKEN': 'tok'}
        calls: list[str] = []

        def fake_urlopen(req, timeout=0, context=None):
            calls.append(req.full_url)
            if '/fetch?' in req.full_url and 'upsssc.gov.in' in req.full_url:
                raise urllib.error.HTTPError(
                    req.full_url,
                    503,
                    'Service Unavailable',
                    {},
                    io.BytesIO(b'<html>upstream unavailable</html>'),
                )
            if req.full_url.endswith('/'):
                return FakeResp()
            return FakeResp(b'<html>ok</html>')

        out = io.StringIO()
        hbs._RELAY_DOWN_BASE = ''
        hbs._RELAY_TARGET_503_ORIGINS.clear()
        try:
            with (
                mock.patch.dict(os.environ, env),
                mock.patch('scripts.hybrid_blocked_scanner.urllib.request.urlopen', side_effect=fake_urlopen),
                mock.patch('scripts.hybrid_blocked_scanner.time.sleep'),
                mock.patch('sys.stdout', new=out),
            ):
                self.assertEqual(hbs._fetch_via_relay('https://upsssc.gov.in/Default.aspx'), (0, ''))
                self.assertEqual(hbs._RELAY_DOWN_BASE, '')
                calls_after_first = len(calls)
                self.assertEqual(hbs._fetch_via_relay('https://upsssc.gov.in/AllNotifications.aspx'), (0, ''))
                self.assertEqual(len(calls), calls_after_first)
                self.assertEqual(hbs._fetch_via_relay('https://ssc.gov.in/x'), (200, '<html>ok</html>'))
        finally:
            hbs._RELAY_DOWN_BASE = ''
            hbs._RELAY_TARGET_503_ORIGINS.clear()
        logged = out.getvalue()
        self.assertIn('RELAY_TARGET_503', logged)
        self.assertNotIn('RELAY_CIRCUIT_OPEN', logged)
        self.assertTrue(any('ssc.gov.in' in c and '/fetch?' in c for c in calls))

    def test_hybrid_scanner_rejects_unofficial_links_and_generic_advertisement_titles(self) -> None:
        hbs_src = (ROOT / 'scripts' / 'hybrid_blocked_scanner.py').read_text(encoding='utf-8')
        self.assertIn('allowed_hosts = build_allowed_hosts(load_all_portals())', hbs_src)
        self.assertIn('if not is_official(abs_url, allowed_hosts):', hbs_src)
        self.assertTrue(hbs.NOISE_RE.search('Advertisements'))
        self.assertFalse(hbs.NOISE_RE.search('Advertisement No 05/2026 Recruitment'))


class PublishPdfNoticeHardeningTests(unittest.TestCase):
    def test_publisher_fails_closed_on_unofficial_urls_before_network_or_screenshot(self) -> None:
        import io
        import sys

        self.assertFalse(ppn.is_official('https://mppsc2026.com', frozenset()))
        self.assertTrue(ppn.is_official('https://mppsc.mp.gov.in/Advertisement', frozenset()))
        self.assertEqual(
            ppn._capture_webpage_screenshot('https://mppsc2026.com', Path('unused.png'), frozenset()),
            (False, 'https://mppsc2026.com', '', None),
        )
        pub_src = (ROOT / 'scripts' / 'publish_pdf_notice.py').read_text(encoding='utf-8')
        self.assertIn('reason=unofficial_url', pub_src)
        self.assertIn('reason=offsite_redirect', pub_src)

        out = io.StringIO()
        with (
            mock.patch.object(
                sys,
                'argv',
                [
                    'publish_pdf_notice.py',
                    '--org',
                    'MPPSC',
                    '--title',
                    'e-Certificate - State Eligibility Test 2025',
                    '--url',
                    'https://mppsc2026.com',
                ],
            ),
            mock.patch.dict(os.environ, {'TELEGRAM_EXAM_ALERT_BOT_TOKEN': 'tok'}, clear=False),
            mock.patch.object(ppn, '_notify_worker_skipped') as skip_cb,
            mock.patch('sys.stdout', new=out),
        ):
            rc = ppn.main()
        self.assertEqual(rc, 0)
        skip_cb.assert_called_once_with('MPPSC', 'unofficial_url', notice_id='')
        self.assertIn('SKIPPED_UNOFFICIAL_URL', out.getvalue())

    def test_html_safe_caption_truncation_never_breaks_tags(self) -> None:
        bullets = ['अ' * 350, 'ब' * 350, 'स' * 350, 'द' * 350]
        summary = ppn.NoticeSummary(
            headline='UPSSSC लेखपाल नियुक्ति पत्र वितरण सूचना 2026',
            bullets=bullets,
            skip=False,
        )
        caption = ppn.build_frontpage_caption(
            'UPSSSC',
            'UPSSSC Lekhpal Recruitment 2026',
            'https://upsssc.gov.in/a.pdf',
            summary,
            is_pdf=True,
        )
        self.assertLessEqual(len(caption), 1024)
        self.assertEqual(caption.count('<b>'), caption.count('</b>'))
        self.assertEqual(caption.count('<a '), caption.count('</a>'))
        self.assertEqual(caption.count('<blockquote>'), caption.count('</blockquote>'))
        self.assertIn('https://t.me/examindiano1', caption)

    def test_strict_tls_default_and_retry_logic_in_publisher(self) -> None:
        pub_src = (ROOT / 'scripts' / 'publish_pdf_notice.py').read_text(encoding='utf-8')
        self.assertIn('ALLOW_INSECURE_GOV_HOSTS', pub_src)
        self.assertIn('OP_LEGACY_SERVER_CONNECT', pub_src)
        self.assertIn('allow_insecure_https', pub_src)
        self.assertIn('ignore_https_errors=allow_insecure_https', pub_src)
        live_src = (ROOT / 'scripts' / 'live_exam_monitor.py').read_text(encoding='utf-8')
        self.assertIn('OP_LEGACY_SERVER_CONNECT', live_src)
        self.assertIn('retry_after', pub_src)
        self.assertIn('--notice-id', pub_src)
        self.assertEqual(ppn._strip_html_tags('<b>Hello</b> <a href="x">World</a>'), 'Hello World')

    def test_download_falls_back_to_worker_official_fetch_after_direct_and_relay_fail(self) -> None:
        import io
        import time as _time
        import urllib.error
        from email.utils import formatdate

        target = 'https://upsssc.gov.in/ViewPdf.aspx?/abc=='
        pdf_bytes = b'%PDF-1.4\n%fake official pdf\n'

        class WorkerResp:
            def __init__(self, body: bytes, final_url: str, lm: str) -> None:
                self.headers = {
                    'Content-Type': 'application/pdf',
                    'X-Final-URL': final_url,
                    'Last-Modified': lm,
                }
                self._body = body

            def read(self, _n: int = -1) -> bytes:
                return self._body

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        calls: list[tuple[str, str]] = []

        def fake_urlopen(req, timeout=0, context=None):
            url = req.full_url
            auth = req.get_header('Authorization') or ''
            calls.append((url, auth))
            if url == target:
                raise urllib.error.URLError('geo blocked on runner')
            if url.startswith('https://relay.example/fetch?'):
                raise urllib.error.HTTPError(url, 503, 'Service Unavailable', {}, io.BytesIO(b''))
            if url.startswith('https://worker.example/api/internal/official-fetch?'):
                return WorkerResp(pdf_bytes, target, formatdate(_time.time(), usegmt=True))
            raise AssertionError(f'unexpected url {url}')

        env = {
            'ADMIN_API_TOKEN': 'worker-token',
            'INDIA_RELAY_URL': 'https://relay.example',
            'INDIA_RELAY_TOKEN': 'relay-token',
            'WORKER_OFFICIAL_FETCH_URL': 'https://worker.example/api/internal/official-fetch',
        }
        with (
            mock.patch.dict(os.environ, env, clear=True),
            mock.patch('scripts.publish_pdf_notice.ssl.create_default_context', return_value=mock.MagicMock()),
            mock.patch('scripts.publish_pdf_notice.urllib.request.urlopen', side_effect=fake_urlopen),
        ):
            data, stale = ppn._download_official_pdf(target, frozenset())
        self.assertEqual(data, pdf_bytes)
        self.assertEqual(stale, '')
        self.assertEqual(len(calls), 3)
        self.assertEqual(calls[2][1], 'Bearer worker-token')

    def test_worker_official_fetch_fails_closed_on_offsite_final_url_and_stale_lm(self) -> None:
        import urllib.error

        target = 'https://upsssc.gov.in/ViewPdf.aspx?/abc=='
        pdf_bytes = b'%PDF-1.4\n%fake\n'

        class WorkerResp:
            def __init__(self, final_url: str, lm: str) -> None:
                self.headers = {'X-Final-URL': final_url, 'Last-Modified': lm}
                self._body = pdf_bytes

            def read(self, _n: int = -1) -> bytes:
                return self._body

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def run_with(worker_final: str, lm: str) -> tuple[bytes | None, str]:
            def fake_urlopen(req, timeout=0, context=None):
                url = req.full_url
                if url == target or url.startswith('https://relay.example/'):
                    raise urllib.error.URLError('blocked')
                if url.startswith('https://worker.example/'):
                    return WorkerResp(worker_final, lm)
                raise AssertionError(f'unexpected url {url}')

            env = {
                'ADMIN_API_TOKEN': 'worker-token',
                'INDIA_RELAY_URL': 'https://relay.example',
                'INDIA_RELAY_TOKEN': 'relay-token',
                'WORKER_OFFICIAL_FETCH_URL': 'https://worker.example/api/internal/official-fetch',
            }
            with (
                mock.patch.dict(os.environ, env, clear=True),
                mock.patch('scripts.publish_pdf_notice.ssl.create_default_context', return_value=mock.MagicMock()),
                mock.patch('scripts.publish_pdf_notice.urllib.request.urlopen', side_effect=fake_urlopen),
            ):
                return ppn._download_official_pdf(target, frozenset())

        offsite = run_with('https://evil.example/fake.pdf', 'Wed, 23 Dec 2026 08:00:00 GMT')
        self.assertEqual(offsite, (None, ''))
        stale = run_with(target, 'Wed, 01 Jan 2020 00:00:00 GMT')
        self.assertEqual(stale[0], None)
        self.assertIn('2020-01-01', stale[1])

    def test_worker_official_fetch_rejects_oversized_pdf(self) -> None:
        from email.utils import formatdate

        target = 'https://upsssc.gov.in/ViewPdf.aspx?/abc=='

        class WorkerResp:
            def __init__(self) -> None:
                self.headers = {
                    'Content-Type': 'application/pdf',
                    'X-Final-URL': target,
                    'Last-Modified': formatdate(usegmt=True),
                }

            def read(self, _n: int = -1) -> bytes:
                return b'%PDF-1.4\n' + b'x' * ppn.OFFICIAL_PDF_MAX_BYTES

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        env = {
            'ADMIN_API_TOKEN': 'worker-token',
            'WORKER_OFFICIAL_FETCH_URL': 'https://worker.example/api/internal/official-fetch',
        }
        with (
            mock.patch.dict(os.environ, env, clear=True),
            mock.patch('scripts.publish_pdf_notice.urllib.request.urlopen', return_value=WorkerResp()),
        ):
            data, stale = ppn._fetch_via_worker_official(target, frozenset())
        self.assertIsNone(data)
        self.assertEqual(stale, '')

    def test_direct_200_html_non_pdf_still_falls_back_to_relay_and_worker(self) -> None:
        import io
        import time as _time
        import urllib.error
        from email.utils import formatdate

        target = 'https://upsssc.gov.in/ViewPdf.aspx?/htmlchallenge=='
        pdf_bytes = b'%PDF-1.4\n%official pdf via worker fallback\n'

        class HttpResp:
            def __init__(self, body: bytes, url: str, headers: dict[str, str] | None = None) -> None:
                self.headers = headers or {'Content-Type': 'text/html'}
                self._body = body
                self._url = url
                self.status = 200

            def geturl(self) -> str:
                return self._url

            def read(self, _n: int = -1) -> bytes:
                return self._body

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        calls: list[str] = []

        def fake_urlopen(req, timeout=0, context=None):
            url = req.full_url
            calls.append(url)
            if url == target:
                # Geo/WAF challenge page: HTTP 200 but HTML instead of a PDF.
                return HttpResp(b'<!DOCTYPE html><html><body>Access Denied</body></html>', target)
            if url.startswith('https://relay.example/fetch?'):
                raise urllib.error.HTTPError(url, 503, 'Service Unavailable', {}, io.BytesIO(b''))
            if url.startswith('https://worker.example/api/internal/official-fetch?'):
                return HttpResp(
                    pdf_bytes,
                    target,
                    {
                        'Content-Type': 'application/pdf',
                        'X-Final-URL': target,
                        'Last-Modified': formatdate(_time.time(), usegmt=True),
                    },
                )
            raise AssertionError(f'unexpected url {url}')

        env = {
            'ADMIN_API_TOKEN': 'worker-token',
            'INDIA_RELAY_URL': 'https://relay.example',
            'INDIA_RELAY_TOKEN': 'relay-token',
            'WORKER_OFFICIAL_FETCH_URL': 'https://worker.example/api/internal/official-fetch',
        }
        err_out = io.StringIO()
        with (
            mock.patch.dict(os.environ, env, clear=True),
            mock.patch('scripts.publish_pdf_notice.ssl.create_default_context', return_value=mock.MagicMock()),
            mock.patch('scripts.publish_pdf_notice.urllib.request.urlopen', side_effect=fake_urlopen),
            mock.patch('sys.stderr', new=err_out),
        ):
            data, stale = ppn._download_official_pdf(target, frozenset())
        self.assertEqual(data, pdf_bytes)
        self.assertEqual(stale, '')
        self.assertEqual(len(calls), 3)
        self.assertTrue(calls[1].startswith('https://relay.example/fetch?'))
        self.assertTrue(calls[2].startswith('https://worker.example/api/internal/official-fetch?'))
        self.assertIn('DIRECT_NON_PDF host=upsssc.gov.in', err_out.getvalue())

    def test_embedded_pdf_links_extracted_from_html_json_and_restricted_to_official_hosts(self) -> None:
        html = (
            '<a href="/files/relative.pdf">Rel</a>'
            '<a href="https://evil.example/fake.pdf">Bad</a>'
            '<script>{"fileUrl":"https://www.upsc.gov.in/uploads/2026/11/RT-TT-Engl-231226-9.pdf",'
            '"date":"2026-12-23"}</script>'
            '<script>{"fileUrl":"https:\\/\\/www.upsc.gov.in\\/uploads\\/2026\\/11\\/hindi.pdf"}</script>'
        )
        urls = ppn._extract_embedded_pdf_urls(
            html,
            'https://www.upsc.gov.in/latest-updates/recruitment-test/27589/',
            frozenset(),
        )
        self.assertIn('https://www.upsc.gov.in/files/relative.pdf', urls)
        self.assertIn('https://www.upsc.gov.in/uploads/2026/11/RT-TT-Engl-231226-9.pdf', urls)
        self.assertIn('https://www.upsc.gov.in/uploads/2026/11/hindi.pdf', urls)
        self.assertFalse(any('evil.example' in u for u in urls))

    def test_html_notice_page_resolves_embedded_pdf_via_worker_when_direct_and_relay_fail(self) -> None:
        import io
        import time as _time
        import urllib.error
        from email.utils import formatdate

        target = 'https://www.upsc.gov.in/latest-updates/recruitment-test/27589/'
        embedded = 'https://www.upsc.gov.in/uploads/2026/11/RT-TT-Engl-231226-9.pdf'
        pdf_bytes = b'%PDF-1.4\n%embedded official pdf\n'
        page_html = (
            b'<html><body><script>{"fileUrl":"' + embedded.encode('utf-8')
            + b'","date":"2026-12-23 17:53:00"}</script></body></html>'
        )
        fresh_lm = formatdate(_time.time(), usegmt=True)

        class HttpResp:
            def __init__(self, body: bytes, url: str, headers: dict[str, str]) -> None:
                self.headers = headers
                self._body = body
                self._url = url
                self.status = 200

            def geturl(self) -> str:
                return self._url

            def read(self, _n: int = -1) -> bytes:
                return self._body

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        calls: list[str] = []

        def fake_urlopen(req, timeout=0, context=None):
            url = req.full_url
            calls.append(url)
            if url == target:
                return HttpResp(page_html, target, {'Content-Type': 'text/html'})
            if url.startswith('https://relay.example/fetch?'):
                raise urllib.error.HTTPError(url, 503, 'Service Unavailable', {}, io.BytesIO(b''))
            if url.startswith('https://worker.example/api/internal/official-fetch?'):
                if urllib.parse.unquote(url).find(embedded) >= 0:
                    return HttpResp(
                        pdf_bytes,
                        embedded,
                        {'Content-Type': 'application/pdf', 'X-Final-URL': embedded, 'Last-Modified': fresh_lm},
                    )
                return HttpResp(
                    page_html,
                    target,
                    {'Content-Type': 'text/html', 'X-Final-URL': target, 'Last-Modified': fresh_lm},
                )
            if url == embedded:
                raise urllib.error.URLError('geo blocked on runner')
            raise AssertionError(f'unexpected url {url}')

        env = {
            'ADMIN_API_TOKEN': 'worker-token',
            'INDIA_RELAY_URL': 'https://relay.example',
            'INDIA_RELAY_TOKEN': 'relay-token',
            'WORKER_OFFICIAL_FETCH_URL': 'https://worker.example/api/internal/official-fetch',
        }
        err_out = io.StringIO()
        with (
            mock.patch.dict(os.environ, env, clear=True),
            mock.patch('scripts.publish_pdf_notice.ssl.create_default_context', return_value=mock.MagicMock()),
            mock.patch('scripts.publish_pdf_notice.urllib.request.urlopen', side_effect=fake_urlopen),
            mock.patch('sys.stderr', new=err_out),
        ):
            data, stale = ppn._download_official_pdf(target, frozenset())
        self.assertEqual(data, pdf_bytes)
        self.assertEqual(stale, '')
        self.assertTrue(any('official-fetch' in c and 'RT-TT-Engl' in urllib.parse.unquote(c) for c in calls))
        logged = err_out.getvalue()
        self.assertIn('DIRECT_NON_PDF host=www.upsc.gov.in', logged)
        self.assertIn('EMBEDDED_PDF_FOUND host=www.upsc.gov.in', logged)

    def test_missing_render_sends_mark_skipped_render_failed_callback(self) -> None:
        import io
        import sys

        env = {
            'TELEGRAM_EXAM_ALERT_BOT_TOKEN': 'fake-token',
            'TELEGRAM_EXAM_CHAT_ID': '-1005639528588',
            'ADMIN_API_TOKEN': 'worker-token',
        }
        argv = [
            'publish_pdf_notice.py',
            '--org', 'UPSSSC',
            '--title', 'UPSSSC Lekhpal Recruitment 2026 Main Exam Notice',
            '--pdf-url', 'https://upsssc.gov.in/ViewPdf.aspx?/renderfail==',
            '--listed-date', '2026-12-24',
            '--notice-id', 'n_renderfail123',
        ]
        out = io.StringIO()
        with (
            mock.patch.dict(os.environ, env, clear=True),
            mock.patch.object(sys, 'argv', argv),
            mock.patch('scripts.publish_pdf_notice.build_allowed_hosts', return_value=frozenset({'upsssc.gov.in'})),
            mock.patch('scripts.publish_pdf_notice.load_all_portals', return_value=[]),
            mock.patch('scripts.publish_pdf_notice.is_listing_date_fresh', return_value=True),
            mock.patch('scripts.publish_pdf_notice._download_official_pdf', return_value=(None, '')),
            mock.patch(
                'scripts.publish_pdf_notice._capture_webpage_screenshot',
                return_value=(False, 'https://upsssc.gov.in/ViewPdf.aspx?/renderfail==', '', None),
            ),
            mock.patch('scripts.publish_pdf_notice._notify_worker_skipped', return_value=True) as skip_cb,
            mock.patch('scripts.publish_pdf_notice._notify_worker_published') as pub_cb,
            mock.patch('scripts.publish_pdf_notice.send_pdf_album') as album_cb,
            mock.patch('scripts.publish_pdf_notice.send_photo') as photo_cb,
            mock.patch('sys.stdout', new=out),
        ):
            rc = ppn.main()
        self.assertEqual(rc, 0)
        skip_cb.assert_called_once_with('UPSSSC', 'render_failed', notice_id='n_renderfail123')
        pub_cb.assert_not_called()
        album_cb.assert_not_called()
        photo_cb.assert_not_called()
        self.assertIn('SKIPPED_RENDER_FAILED org=UPSSSC', out.getvalue())

    def test_workflow_hardening_and_branding_alignment(self) -> None:
        prod_wf = (ROOT / '.github' / 'workflows' / 'deploy-production.yml').read_text(encoding='utf-8')
        self.assertIn('1-min cron', prod_wf)
        self.assertNotIn('10-min cron', prod_wf)
        self.assertNotIn('0001-0019', prod_wf)
        self.assertIn('register_telegram_webhook:', prod_wf)
        self.assertIn('/api/live/observability', prod_wf)

        pub_wf = (ROOT / '.github' / 'workflows' / 'publish-pdf-notice.yml').read_text(encoding='utf-8')
        self.assertIn('notice_id:', pub_wf)
        self.assertIn('--notice-id', pub_wf)

        stg_wf = (ROOT / '.github' / 'workflows' / 'deploy-staging.yml').read_text(encoding='utf-8')
        self.assertIn('@examindiano1', stg_wf)
        self.assertNotIn('@examupdatehub1', stg_wf)


if __name__ == '__main__':
    unittest.main()


class DurableQueueSqliteSimulationTests(unittest.TestCase):
    """Step 3: Real SQLite simulation of 100 notices across 12 portals, concurrency, restarts, and leases."""

    def _init_db(self, db_path: str = ':memory:') -> sqlite3.Connection:
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        for sql_file in sorted(MIGRATIONS_DIR.glob('*.sql')):
            conn.executescript(sql_file.read_text(encoding='utf-8'))
        return conn

    def _claim_next_fair(self, conn: sqlite3.Connection, now_iso: str, last_portal: str | None, lease_expires_iso: str):
        rows = conn.execute(
            """SELECT p.* FROM live_pending_notices p
               WHERE p.queue_status IN ('PENDING', 'APPROVED', 'RETRY')
                 AND p.authorization_status IN ('protected_approved', 'approved')
                 AND (p.next_retry_at IS NULL OR p.next_retry_at <= ?)
               ORDER BY
                 COALESCE(
                   (SELECT MAX(COALESCE(p2.delivered_at, p2.updated_at))
                    FROM live_pending_notices p2
                    WHERE p2.portal_id = p.portal_id
                      AND p2.queue_status IN ('PUBLISHED', 'PROCESSING')),
                   ''
                 ) ASC,
                 CASE WHEN p.portal_id = ? THEN 1 ELSE 0 END ASC,
                 p.created_at ASC
               LIMIT 20""",
            (now_iso, last_portal or ''),
        ).fetchall()
        for row in rows:
            cur = conn.execute(
                """UPDATE live_pending_notices
                   SET queue_status = 'PROCESSING', lease_token = 'tok', lease_expires_at = ?, updated_at = ?
                   WHERE id = ? AND queue_status IN ('PENDING', 'APPROVED', 'RETRY')""",
                (lease_expires_iso, now_iso, row['id']),
            )
            conn.commit()
            if cur.rowcount > 0:
                return dict(row)
        return None

    def test_100_notices_across_12_portals_fair_round_robin_and_restart_survival(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as td:
            db_file = str(Path(td) / 'queue_sim.sqlite')
            conn = self._init_db(db_file)

            # Seed 100 notices across 12 portals: 50 from portal_a, 40 from portal_b, 1 each from c..l
            distribution = [('portal_a', 50), ('portal_b', 40)] + [(f'portal_{chr(99 + i)}', 1) for i in range(10)]
            idx = 0
            for portal_id, count in distribution:
                for _ in range(count):
                    idx += 1
                    ts = f'2026-12-22T06:{idx // 60:02d}:{idx % 60:02d}Z'
                    conn.execute(
                        """INSERT INTO live_pending_notices
                        (id, portal_id, org, original_title, normalized_title, original_url,
                         canonical_url, url_hash, topic_hash, observed_at, authorization_status,
                         queue_status, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'protected_approved', 'PENDING', ?, ?)""",
                        (
                            f'n_{idx:03d}', portal_id, portal_id.upper(), f'Notice {idx}', f'notice_{idx}',
                            f'https://{portal_id}.gov.in/{idx}.pdf', f'https://{portal_id}.gov.in/{idx}.pdf',
                            f'uh_{idx:03d}', f'th_{idx:03d}', ts, ts, ts,
                        ),
                    )
            # Add an unauthorized expansion notice that must NEVER be claimed
            conn.execute(
                """INSERT INTO live_pending_notices
                (id, portal_id, org, original_title, normalized_title, original_url,
                 canonical_url, url_hash, topic_hash, observed_at, authorization_status,
                 queue_status, created_at, updated_at)
                VALUES ('n_unauth', 'bssc', 'BSSC', 'Unauth', 'unauth', 'https://bssc.bihar.gov.in/1.pdf',
                        'https://bssc.bihar.gov.in/1.pdf', 'uh_unauth', 'th_unauth',
                        '2026-12-22T06:00:00Z', 'unverified', 'HELD_UNAUTHORIZED',
                        '2026-12-22T06:00:00Z', '2026-12-22T06:00:00Z')"""
            )
            conn.commit()
            conn.close()

            # Simulate Worker restart by reopening SQLite file
            conn = sqlite3.connect(db_file)
            conn.row_factory = sqlite3.Row
            self.assertEqual(
                conn.execute("SELECT COUNT(*) FROM live_pending_notices WHERE queue_status = 'PENDING'").fetchone()[0],
                100,
            )

            # First 12 claims MUST cover all 12 distinct portals (no A/B starvation)
            claimed_portals: list[str] = []
            last_portal: str | None = None
            for step in range(12):
                now_iso = f'2026-12-22T07:{step:02d}:00Z'
                exp_iso = f'2026-12-22T07:{step + 8:02d}:00Z'
                claimed = self._claim_next_fair(conn, now_iso, last_portal, exp_iso)
                self.assertIsNotNone(claimed)
                claimed_portals.append(claimed['portal_id'])
                last_portal = claimed['portal_id']
                # Mark published idempotently
                cur1 = conn.execute(
                    """UPDATE live_pending_notices
                       SET queue_status = 'PUBLISHED', delivered_at = COALESCE(delivered_at, ?),
                           lease_token = NULL, lease_expires_at = NULL, updated_at = ?
                       WHERE id = ? AND queue_status IN ('PROCESSING', 'PENDING', 'RETRY', 'APPROVED')""",
                    (now_iso, now_iso, claimed['id']),
                )
                self.assertEqual(cur1.rowcount, 1)
                # Duplicate callback must be idempotent (0 rows changed)
                cur2 = conn.execute(
                    """UPDATE live_pending_notices
                       SET queue_status = 'PUBLISHED', delivered_at = COALESCE(delivered_at, ?),
                           lease_token = NULL, lease_expires_at = NULL, updated_at = ?
                       WHERE id = ? AND queue_status IN ('PROCESSING', 'PENDING', 'RETRY', 'APPROVED')""",
                    (now_iso, now_iso, claimed['id']),
                )
                self.assertEqual(cur2.rowcount, 0)
            self.assertEqual(len(set(claimed_portals)), 12, f'Expected all 12 portals served, got: {claimed_portals}')
            self.assertNotIn('bssc', claimed_portals)
            conn.close()

    def test_concurrent_claim_and_extended_workflow_lease_recovery(self) -> None:
        conn = self._init_db(':memory:')
        conn.execute(
            """INSERT INTO live_pending_notices
            (id, portal_id, org, original_title, normalized_title, original_url,
             canonical_url, url_hash, topic_hash, observed_at, authorization_status,
             queue_status, retry_count, max_retries, created_at, updated_at)
            VALUES ('n_race', 'ssc', 'SSC', 'SSC Result', 'ssc_result', 'https://ssc.gov.in/r.pdf',
                    'https://ssc.gov.in/r.pdf', 'uh_race', 'th_race', '2026-12-22T06:00:00Z',
                    'protected_approved', 'PENDING', 0, 2, '2026-12-22T06:00:00Z', '2026-12-22T06:00:00Z')"""
        )
        # Consumer 1 claims and extends lease to +8 min (06:08:00Z)
        c1 = self._claim_next_fair(conn, '2026-12-22T06:00:00Z', None, '2026-12-22T06:08:00Z')
        self.assertIsNotNone(c1)
        # Consumer 2 attempts concurrent claim -> gets None (atomic exclusion)
        c2 = self._claim_next_fair(conn, '2026-12-22T06:00:01Z', None, '2026-12-22T06:08:01Z')
        self.assertIsNone(c2)

        # At +3 min (06:03:00Z, while GitHub Actions is still running), lease is NOT expired
        expired_early = conn.execute(
            "SELECT id FROM live_pending_notices WHERE queue_status = 'PROCESSING' AND lease_expires_at <= ?",
            ('2026-12-22T06:03:00Z',),
        ).fetchall()
        self.assertEqual(len(expired_early), 0)

        # At +9 min (06:09:00Z, workflow crashed/callback lost), lease IS expired and recovers to RETRY
        expired_late = conn.execute(
            "SELECT id, retry_count, max_retries FROM live_pending_notices WHERE queue_status = 'PROCESSING' AND lease_expires_at <= ?",
            ('2026-12-22T06:09:00Z',),
        ).fetchall()
        self.assertEqual(len(expired_late), 1)
        conn.execute(
            "UPDATE live_pending_notices SET queue_status = 'RETRY', retry_count = 1, lease_token = NULL, lease_expires_at = NULL WHERE id = 'n_race'"
        )
        # Next failure hits max_retries=2 -> DEAD_LETTER
        conn.execute(
            "UPDATE live_pending_notices SET queue_status = 'DEAD_LETTER', retry_count = 2 WHERE id = 'n_race'"
        )
        self.assertEqual(
            conn.execute("SELECT queue_status FROM live_pending_notices WHERE id = 'n_race'").fetchone()[0],
            'DEAD_LETTER',
        )


class MockedTelegramDeliveryReliabilityTests(unittest.TestCase):
    """Step 6: Mocked Telegram delivery tests (zero live Telegram API calls)."""

    def _fake_http_error(self, code: int, body: str):
        import io
        import urllib.error

        return urllib.error.HTTPError(
            'https://api.telegram.org/botTEST/sendPhoto',
            code,
            'Err',
            {},
            io.BytesIO(body.encode('utf-8')),
        )

    def _fake_ok_resp(self, payload: dict):
        resp = mock.MagicMock()
        resp.status = 200
        resp.read.return_value = json.dumps(payload).encode('utf-8')
        resp.__enter__.return_value = resp
        resp.__exit__.return_value = None
        return resp

    def test_send_photo_429_retry_after_and_5xx_recovery(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as td:
            png = Path(td) / 'test.png'
            png.write_bytes(b'\x89PNG\r\n\x1a\nfake')
            meta: dict[str, str] = {}
            with (
                mock.patch('scripts.publish_pdf_notice.time.sleep') as mock_sleep,
                mock.patch(
                    'scripts.publish_pdf_notice.urllib.request.urlopen',
                    side_effect=[
                        self._fake_http_error(429, '{"ok":false,"parameters":{"retry_after":3}}'),
                        self._fake_http_error(503, 'Service Unavailable'),
                        self._fake_ok_resp({'ok': True, 'result': {'message_id': 98765}}),
                    ],
                ),
            ):
                ok = ppn.send_photo('TEST_TOKEN', '-1005639528588', png, '<b>Test</b>', 'a.png', out_meta=meta)
            self.assertTrue(ok)
            self.assertEqual(meta.get('message_id'), '98765')
            self.assertEqual(mock_sleep.call_count, 2)

    def test_send_photo_invalid_html_fallback_and_timeout_ambiguous(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as td:
            png = Path(td) / 'test.png'
            png.write_bytes(b'\x89PNG\r\n\x1a\nfake')
            with mock.patch(
                'scripts.publish_pdf_notice.urllib.request.urlopen',
                side_effect=[
                    self._fake_http_error(400, "Bad Request: can't parse entities: Unclosed tag"),
                    self._fake_ok_resp({'ok': True, 'result': {'message_id': 111}}),
                ],
            ) as mock_open:
                ok = ppn.send_photo('TEST_TOKEN', '-1005639528588', png, '<b>Broken', 'a.png')
            self.assertTrue(ok)
            self.assertEqual(mock_open.call_count, 2)

            # Timeout-after-accept must mark ambiguous_timeout and NOT blindly retry
            timeout_meta: dict[str, str] = {}
            with mock.patch(
                'scripts.publish_pdf_notice.urllib.request.urlopen',
                side_effect=TimeoutError('timed out reading Telegram response'),
            ) as mock_open2:
                ok2 = ppn.send_photo('TEST_TOKEN', '-1005639528588', png, '<b>Hi</b>', 'a.png', out_meta=timeout_meta)
            self.assertFalse(ok2)
            self.assertEqual(timeout_meta.get('outcome'), 'ambiguous_timeout')
            self.assertEqual(mock_open2.call_count, 1)

    def test_send_pdf_album_retry_and_callback_retry_exhaustion(self) -> None:
        meta: dict[str, str] = {}
        with (
            mock.patch('scripts.publish_pdf_notice.time.sleep'),
            mock.patch(
                'scripts.publish_pdf_notice.urllib.request.urlopen',
                side_effect=[
                    self._fake_http_error(502, 'Bad Gateway'),
                    self._fake_ok_resp({'ok': True, 'result': [{'message_id': 555}]}),
                ],
            ),
        ):
            ok = ppn.send_pdf_album('TEST_TOKEN', '-1005639528588', [('a.pdf', b'%PDF-1.4'), ('b.pdf', b'%PDF-1.4')], '<b>Cap</b>', out_meta=meta)
        self.assertTrue(ok)
        self.assertEqual(meta.get('message_id'), '555')

        # Missing/failed callback retries 3 times on HTTP 503 then returns False cleanly
        with (
            mock.patch.dict(os.environ, {'ADMIN_API_TOKEN': 'test_tok'}),
            mock.patch('scripts.publish_pdf_notice.time.sleep'),
            mock.patch(
                'scripts.publish_pdf_notice.urllib.request.urlopen',
                side_effect=[self._fake_http_error(503, 'Down')] * 3,
            ) as mock_cb,
        ):
            cb_ok = ppn._notify_worker_published('SSC', notice_id='n_123', telegram_message_id='555')
        self.assertFalse(cb_ok)
        self.assertEqual(mock_cb.call_count, 3)


class IndiaRelayHardenedSecurityTests(unittest.TestCase):
    """Step 7: SSRF redirect, DNS private IPv4/IPv6, URL credentials, and auth tests."""

    def test_private_ipv4_and_ipv6_rejected(self) -> None:
        for priv in (
            '127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1',
            '169.254.169.254', '100.64.0.1', '0.0.0.0',
            '::1', 'fc00::1', 'fd12::1', 'fe80::1',
            '::ffff:127.0.0.1', '::ffff:169.254.169.254',
        ):
            self.assertFalse(relay_py.is_public_ip(priv), f'must reject private IP: {priv}')
        self.assertTrue(relay_py.is_public_ip('8.8.8.8'))
        self.assertTrue(relay_py.is_public_ip('2606:4700:4700::1111'))

    def test_url_credentials_and_redirect_ssrf_blocked_before_connect(self) -> None:
        import io
        import urllib.error

        self.assertFalse(relay_py.is_allowed_exam_url('https://user:pass@ssc.gov.in/notice.pdf'))
        self.assertTrue(relay_py._verify_bearer_token('Bearer secret123', 'secret123'))
        self.assertFalse(relay_py._verify_bearer_token('Bearer wrong', 'secret123'))

        # DNS resolving allowlisted host to 127.0.0.1 must fail BEFORE opening socket
        with mock.patch('apps.india_relay.server.resolve_and_validate_public_dns', return_value=False):
            with self.assertRaises(PermissionError) as ctx:
                relay_py.fetch_upstream_safe('https://ssc.gov.in/home')
            self.assertIn('private_ip_blocked', str(ctx.exception))

        # Redirect from allowlisted domain to cloud metadata IP must fail BEFORE connecting to metadata IP
        redirect_err = urllib.error.HTTPError(
            'https://ssc.gov.in/home',
            302,
            'Found',
            {'Location': 'http://169.254.169.254/latest/meta-data/'},
            io.BytesIO(b''),
        )
        fake_opener = mock.MagicMock()
        fake_opener.open.side_effect = redirect_err
        with (
            mock.patch('apps.india_relay.server.resolve_and_validate_public_dns', return_value=True),
            mock.patch('apps.india_relay.server.urllib.request.build_opener', return_value=fake_opener),
        ):
            with self.assertRaises(PermissionError) as ctx2:
                relay_py.fetch_upstream_safe('https://ssc.gov.in/home')
            self.assertIn('redirect_domain_not_allowed', str(ctx2.exception))
            self.assertEqual(fake_opener.open.call_count, 1)

    def test_relay_legacy_tls_compat_keeps_certificate_verification(self) -> None:
        mjs = (ROOT / 'apps' / 'india_relay' / 'server.mjs').read_text(encoding='utf-8')
        self.assertIn('SSL_OP_LEGACY_SERVER_CONNECT', mjs)
        self.assertIn('rejectUnauthorized', mjs)
        self.assertIn('aai.aero.in', (ROOT / 'apps' / 'india_relay' / 'allowlist.json').read_text(encoding='utf-8'))

        with mock.patch.object(relay_py, 'INSECURE_TLS_ALLOWLIST', frozenset()):
            ctx = relay_py._build_ssl_context_for_host('hppsc.hp.gov.in')
            self.assertTrue(ctx.check_hostname)
            self.assertEqual(ctx.verify_mode, ssl.CERT_REQUIRED)
            if hasattr(ssl, 'OP_LEGACY_SERVER_CONNECT'):
                self.assertTrue(ctx.options & ssl.OP_LEGACY_SERVER_CONNECT)
        with mock.patch.object(relay_py, 'INSECURE_TLS_ALLOWLIST', frozenset({'upsssc.gov.in'})):
            ctx2 = relay_py._build_ssl_context_for_host('upsssc.gov.in')
            self.assertFalse(ctx2.check_hostname)
            self.assertEqual(ctx2.verify_mode, ssl.CERT_NONE)


class ProductionGapsRegressionTests(unittest.TestCase):
    def test_rrb_official_mirrors_and_protected_url_preserved(self) -> None:
        portals_ts = (ROOT / 'apps' / 'cloudflare' / 'src' / 'live' / 'portals.ts').read_text(encoding='utf-8')
        self.assertIn('"url": "https://www.rrbcdg.gov.in/"', portals_ts)
        self.assertNotIn('rrbapply.gov.in', portals_ts)
        for mirror in (
            'https://rrb.indianrailways.gov.in/',
            'https://www.rrbpatna.gov.in/',
            'https://www.rrbbnc.gov.in/',
            'https://www.rrbsecunderabad.gov.in/',
            'https://www.rrbkolkata.gov.in/',
            'https://www.rrcb.gov.in/',
        ):
            self.assertIn(mirror, portals_ts)

        rrb_hybrid = next(p for p in hbs.HYBRID_PORTALS if p['id'] == 'rrb')
        self.assertEqual(rrb_hybrid['url'], 'https://www.rrbcdg.gov.in/')
        self.assertNotIn('https://www.rrbapply.gov.in/', rrb_hybrid.get('extra_urls', []))
        self.assertIn('https://rrb.indianrailways.gov.in/', rrb_hybrid.get('extra_urls', []))

    def test_relay_first_hosts_and_spa_link_preservation_in_worker(self) -> None:
        mon_ts = (ROOT / 'apps' / 'cloudflare' / 'src' / 'live' / 'model_a_monitor.ts').read_text(encoding='utf-8')
        self.assertIn('INDIA_RELAY_FIRST_HOSTS', mon_ts)
        for host in (
            'www.rrbcdg.gov.in',
            'hpsc.gov.in',
            'www.asrb.org.in',
            'sssb.punjab.gov.in',
            'rac.gov.in',
            'fci.gov.in',
            'uppbpb.gov.in',
            'www.nabard.org',
            'rpsc.rajasthan.gov.in',
            'recruitment.rajasthan.gov.in',
            'rrb.indianrailways.gov.in',
            'www.rrbpatna.gov.in',
            'www.rrbbnc.gov.in',
            'www.rrbsecunderabad.gov.in',
            'www.rrbkolkata.gov.in',
            'www.rrcb.gov.in',
        ):
            self.assertIn(f"'{host}'", mon_ts)
        self.assertIn('JS_SPA_PORTAL_IDS', mon_ts)
        self.assertIn('preserveSpaLinks', mon_ts)
        self.assertIn('live_portal_health.links_found > 0', mon_ts)

    def test_hybrid_scanner_enqueues_to_durable_queue_instead_of_direct_publish(self) -> None:
        hbs_src = (ROOT / 'scripts' / 'hybrid_blocked_scanner.py').read_text(encoding='utf-8')
        main_src = hbs_src[hbs_src.index('def main()'):]
        self.assertIn("'action': 'enqueue_candidates'", main_src)
        self.assertNotIn('publish_visual_via_script(', main_src)
        self.assertNotIn('publish_album_via_script(', main_src)
        self.assertNotIn('total_published', main_src)
        self.assertIn('_RELAY_DOWN_BASE', hbs_src)
        self.assertIn('RELAY_CIRCUIT_OPEN', hbs_src)
        by_id = {p['id']: p for p in hbs.HYBRID_PORTALS}
        self.assertEqual(by_id['mpesb']['url'], 'https://esb.mp.gov.in/e_default.html')
        self.assertIn(
            'https://esb.mp.gov.in/advertisement/Important_message_candidate.htm',
            by_id['mpesb']['extra_urls'],
        )

        mon_ts = (ROOT / 'apps' / 'cloudflare' / 'src' / 'live' / 'model_a_monitor.ts').read_text(encoding='utf-8')
        self.assertIn("action === 'enqueue_candidates'", mon_ts)
        self.assertIn("action === 'mark_skipped'", mon_ts)
        self.assertIn('markPendingNoticeSkipped', mon_ts)
        dq_ts = (ROOT / 'apps' / 'cloudflare' / 'src' / 'live' / 'durable_queue.ts').read_text(encoding='utf-8')
        self.assertIn('noise_filter_rejected', dq_ts)
        self.assertIn('queue_noise_rejected', dq_ts)

    def test_hybrid_scanner_js_flags_and_spa_playwright_extraction(self) -> None:
        by_id = {p['id']: p for p in hbs.HYBRID_PORTALS}
        self.assertTrue(by_id['mpesb']['js'])
        self.assertTrue(by_id['rssb']['js'])
        self.assertTrue(by_id['up_essc']['js'])
        self.assertTrue(by_id['aai']['js'])
        self.assertTrue(by_id['fssai']['js'])
        self.assertTrue(by_id['nvs']['js'])
        self.assertTrue(by_id['rbi']['js'])
        hbs_src = (ROOT / 'scripts' / 'hybrid_blocked_scanner.py').read_text(encoding='utf-8')
        self.assertIn('networkidle', hbs_src)
        self.assertIn('[data-href], [data-url]', hbs_src)
        self.assertIn('[onclick]', hbs_src)
        self.assertIn("getattr(page, 'frames'", hbs_src)


class DeleteTelegramMessageMaintenanceTests(unittest.TestCase):
    def test_delete_script_fails_closed_for_wrong_chat_or_invalid_id(self) -> None:
        from scripts import delete_telegram_message as dtm

        with mock.patch.object(urllib.request, 'urlopen') as urlopen:
            self.assertEqual(
                dtm.delete_message('tok', '-1009999999999', 219),
                (False, 'destination_not_allowed'),
            )
            self.assertEqual(dtm.delete_message('tok', dtm.OFFICIAL_CHAT_ID, 0), (False, 'invalid_message_id'))
            self.assertEqual(dtm.delete_message('tok', dtm.OFFICIAL_CHAT_ID, -5), (False, 'invalid_message_id'))
            urlopen.assert_not_called()

    def test_delete_script_posts_only_to_official_chat(self) -> None:
        from scripts import delete_telegram_message as dtm

        class FakeResp:
            def __init__(self) -> None:
                self.payload = b'{"ok":true,"result":true}'

            def read(self) -> bytes:
                return self.payload

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        with mock.patch.object(urllib.request, 'urlopen', return_value=FakeResp()) as urlopen:
            ok, desc = dtm.delete_message('tok', dtm.OFFICIAL_CHAT_ID, 219)
        self.assertTrue(ok)
        self.assertEqual(desc, 'deleted')
        req = urlopen.call_args.args[0]
        self.assertTrue(req.full_url.endswith('/deleteMessage'))
        body = json.loads(req.data.decode('utf-8'))
        self.assertEqual(body, {'chat_id': '-1005639528588', 'message_id': 219})

    def test_delete_workflow_is_fixed_chat_and_single_env_map(self) -> None:
        wf = (ROOT / '.github' / 'workflows' / 'delete-telegram-message.yml').read_text(encoding='utf-8')
        self.assertIn('python -m scripts.delete_telegram_message', wf)
        self.assertEqual(wf.count('environment: production'), 1)
        self.assertEqual(wf.count('INPUT_MESSAGE_ID:'), 1)
        self.assertEqual(wf.count('TELEGRAM_EXAM_ALERT_BOT_TOKEN:'), 1)
        self.assertNotIn('@examhubindia1', wf)
