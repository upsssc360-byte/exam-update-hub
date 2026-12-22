"""Phase 19 source-authorization fail-closed tests (unit, offline)."""
from __future__ import annotations

import datetime as dt
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import yaml

from scripts.collectors import authorization, network_hold, run_pipeline

REPO = Path(__file__).resolve().parents[2]
REGISTER = REPO / 'config' / 'source_authorization_register.yaml'
FUTURE = (dt.date.today() + dt.timedelta(days=180)).isoformat()
PAST = (dt.date.today() - dt.timedelta(days=1)).isoformat()


def _entry(**over):
    base = {
        'id': 'example',
        'source_name': 'Example Commission',
        'canonical_domain': 'example.gov.in',
        'owner_publisher': 'Example Commission',
        'permission_terms': 'written permission on file',
        'allowed_method': 'https_fetch',
        'attribution_requirements': 'link + name',
        'restrictions': 'robots respected',
        'review_expiry': FUTURE,
        'evidence_location': 'evidence/example-permission.pdf',
        'approval_status': 'approved',
        'registry_file': None,
        'notes': 'test fixture',
    }
    base.update(over)
    return base


def _register(entries, path):
    doc = {'version': 1, 'register_policy': 'fail_closed', 'sources': entries}
    Path(path).write_text(yaml.safe_dump(doc, sort_keys=False))
    return Path(path)


class RegisterIntegrityTests(unittest.TestCase):
    def test_shipped_register_is_fail_closed_and_covers_all_sources(self):
        reg = yaml.safe_load(REGISTER.read_text())
        self.assertEqual(reg['version'], 1)
        self.assertEqual(reg['register_policy'], 'fail_closed')
        ids = {e['id'] for e in reg['sources']}
        # every planning-registry source is present
        for f in (REPO / 'config' / 'source_registry').glob('*.yaml'):
            for s in yaml.safe_load(f.read_text())['sources']:
                self.assertIn(s['id'], ids, f'missing register entry for {s["id"]}')
        # every live collector portal spec id is present
        import re
        spec_text = (REPO / 'scripts' / 'collectors' / 'official_sites.py').read_text()
        for m in re.finditer(r"\('([a-z0-9_]+)',\s*'[^']+',\s*'https?://", spec_text):
            self.assertIn(m.group(1), ids, f'missing register entry for collector id {m.group(1)}')
        # every wired provider fetch point has a register entry (completeness)
        for pid in ('pib_rss', 'gnews', 'serper', 'sarkariresult', 'google_drive_epaper'):
            self.assertIn(pid, ids, f'missing provider entry {pid}')
        # shipped register approves nothing: no collection can ever start from it
        for e in reg['sources']:
            self.assertEqual(e['approval_status'], 'unverified')
            self.assertIsNone(e['canonical_domain'])
            self.assertIsNone(e['evidence_location'])

    def test_register_status_summary_is_value_free(self):
        summary = authorization.register_status_summary()
        self.assertTrue(summary['available'])
        self.assertEqual(summary['approved'], 0)
        self.assertNotIn('evidence_location', str(summary))


class FailClosedAuthorizationTests(unittest.TestCase):
    def test_missing_register_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            missing = Path(tmp) / 'nope.yaml'
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(source_id='x', register_path=missing)
            self.assertIn('REGISTER_UNAVAILABLE', str(ctx.exception))

    def test_malformed_register_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / 'bad.yaml'
            bad.write_text('version: 1\nregister_policy: fail_closed\nsources: [not-a-dict, {id: ok}]\n')  # invalid entries
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(source_id='x', register_path=bad)
            self.assertIn('REGISTER_ENTRY_INVALID', str(ctx.exception))

    def test_wrong_version_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry()], Path(tmp) / 'r.yaml')
            doc = yaml.safe_load(p.read_text())
            doc['version'] = 99
            p.write_text(yaml.safe_dump(doc))
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(source_id='example', register_path=p)
            self.assertIn('REGISTER_VERSION_UNSUPPORTED', str(ctx.exception))

    def test_unregistered_source_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry()], Path(tmp) / 'r.yaml')
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(source_id='not-there', register_path=p)
            self.assertIn('SOURCE_NOT_REGISTERED', str(ctx.exception))

    def test_unverified_status_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry(approval_status='unverified')], Path(tmp) / 'r.yaml')
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(source_id='example', register_path=p)
            self.assertIn('NOT_APPROVED', str(ctx.exception))

    def test_revoked_status_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry(approval_status='revoked')], Path(tmp) / 'r.yaml')
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(source_id='example', register_path=p)
            self.assertIn('NOT_APPROVED', str(ctx.exception))

    def test_expired_review_date_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry(review_expiry=PAST)], Path(tmp) / 'r.yaml')
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(source_id='example', register_path=p)
            self.assertIn('REVIEW_EXPIRED', str(ctx.exception))

    def test_missing_expiry_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry(review_expiry=None)], Path(tmp) / 'r.yaml')
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(source_id='example', register_path=p)
            self.assertIn('REVIEW_EXPIRY_MISSING_OR_INVALID', str(ctx.exception))

    def test_missing_evidence_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry(evidence_location=None)], Path(tmp) / 'r.yaml')
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(source_id='example', register_path=p)
            self.assertIn('EVIDENCE_MISSING', str(ctx.exception))

    def test_domain_mismatch_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry()], Path(tmp) / 'r.yaml')
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(
                    source_id='example', url='https://evil.example.org/x', register_path=p)
            self.assertIn('DOMAIN_MISMATCH', str(ctx.exception))

    def test_missing_canonical_domain_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry(canonical_domain=None)], Path(tmp) / 'r.yaml')
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(
                    source_id='example', url='https://example.gov.in/a', register_path=p)
            self.assertIn('CANONICAL_DOMAIN_MISSING', str(ctx.exception))

    def test_method_not_allowed_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry(allowed_method='rss_fetch')], Path(tmp) / 'r.yaml')
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(source_id='example', register_path=p)
            self.assertIn('METHOD_NOT_ALLOWED', str(ctx.exception))

    def test_missing_context_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry()], Path(tmp) / 'r.yaml')
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(register_path=p)
            self.assertIn('NO_SOURCE_CONTEXT', str(ctx.exception))

    def test_fully_approved_entry_allows(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry()], Path(tmp) / 'r.yaml')
            entry = authorization.require_collection_authorized(
                source_id='example', url='https://www.example.gov.in/notice.pdf', register_path=p)
            self.assertEqual(entry['id'], 'example')
            # subdomain of the canonical domain is allowed, sibling domain is not
            authorization.require_collection_authorized(
                url='https://results.example.gov.in/r', register_path=p)
            with self.assertRaises(authorization.SourceAuthorizationDenied):
                authorization.require_collection_authorized(
                    url='https://example.gov.in.evil.example/x', register_path=p)

    def test_no_query_or_credentials_leak_into_denial_messages(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _register([_entry(approval_status='unverified')], Path(tmp) / 'r.yaml')
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                authorization.require_collection_authorized(
                    source_id='example',
                    url='https://example.gov.in/a?apikey=SUPERSECRETVALUE',
                    register_path=p)
            self.assertNotIn('SUPERSECRETVALUE', str(ctx.exception))


class LayeringTests(unittest.TestCase):
    def test_hard_hold_still_fires_before_authorization_in_fetch_html(self):
        # unpatched hold: SourceCollectionHeld wins even though register would deny too
        from scripts.collectors import official_sites
        with patch('scripts.collectors.authorization.require_collection_authorized') as authz:
            with self.assertRaises(network_hold.SourceCollectionHeld):
                official_sites.fetch_html('https://example.gov.in/x')
            authz.assert_not_called()

    def test_authorization_denies_fetch_html_when_hold_is_lifted(self):
        from scripts.collectors import official_sites
        with patch('scripts.collectors.network_hold.require_source_collection_ready'), \
             patch('scripts.collectors.egress.urlopen') as net:
            with self.assertRaises(authorization.SourceAuthorizationDenied):
                official_sites.fetch_html('https://uppsc.up.nic.in/x')
            net.assert_not_called()

    def test_authorization_denies_drive_token_and_pdf_when_hold_is_lifted(self):
        from scripts.collectors import pdf_renderer
        with patch('scripts.collectors.network_hold.require_source_collection_ready'):
            with self.assertRaises(authorization.SourceAuthorizationDenied) as ctx:
                pdf_renderer._load_drive_access_token('{}')
            self.assertIn('NOT_APPROVED', str(ctx.exception))
            with self.assertRaises(authorization.SourceAuthorizationDenied):
                pdf_renderer._download_pdf_bytes('https://example.gov.in/a.pdf', 't')

    def test_authorization_denies_pdf_download_when_hold_is_lifted(self):
        with tempfile.TemporaryDirectory() as tmp, \
             patch('scripts.collectors.network_hold.require_source_collection_ready'), \
             patch('scripts.collectors.egress.urlopen') as net:
            with self.assertRaises(authorization.SourceAuthorizationDenied):
                run_pipeline._try_download_official_pdf(
                    'https://uppsc.up.nic.in/a.pdf', Path(tmp) / 'a.pdf')
            net.assert_not_called()

    def test_pipeline_main_fails_closed_on_register_problems(self):
        import sys
        with patch.object(sys, 'argv', ['collector', '--mode', 'all']), \
             patch('scripts.collectors.network_hold.require_source_collection_ready'), \
             patch.object(authorization, 'REGISTER_PATH', Path('/nonexistent/register.yaml')):
            self.assertEqual(run_pipeline.main(), 2)

    def test_pipeline_main_still_reports_hard_hold_first(self):
        import sys
        with patch.object(sys, 'argv', ['collector', '--mode', 'all']):
            self.assertEqual(run_pipeline.main(), 2)


if __name__ == '__main__':
    unittest.main()
