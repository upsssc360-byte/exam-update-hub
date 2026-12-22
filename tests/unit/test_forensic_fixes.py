"""Comprehensive regression & integration tests for Forensic Audit Fixes (F-01 through F-20)."""
from __future__ import annotations

import json
import os
import sqlite3
import unittest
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

        # Allowed official domains
        self.assertTrue(relay_py.is_allowed_exam_url('https://upsssc.gov.in/AllNotifications.aspx'))
        self.assertTrue(relay_py.is_allowed_exam_url('https://ssc.gov.in/home/notice-board'))
        self.assertTrue(relay_py.is_allowed_exam_url('https://www.ibps.in/index.php/crp-updates/'))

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
        ):
            self.assertIsNotNone(hbs.NOISE_RE.search(noise), f'noise_re missed: {noise}')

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
        with mock.patch.dict(os.environ, {'ALLOW_INSECURE_GOV_HOSTS': 'upsssc.gov.in'}):
            ctx = hbs._build_ssl_context('https://upsssc.gov.in/Default.aspx')
            self.assertFalse(ctx.check_hostname)


class PublishPdfNoticeHardeningTests(unittest.TestCase):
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
        self.assertIn('ignore_https_errors=False', pub_src)
        self.assertIn('retry_after', pub_src)
        self.assertIn('--notice-id', pub_src)
        self.assertEqual(ppn._strip_html_tags('<b>Hello</b> <a href="x">World</a>'), 'Hello World')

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
