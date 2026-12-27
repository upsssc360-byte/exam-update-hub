"""Offline tests for the source inventory and the status-only probe (network is always mocked)."""

from __future__ import annotations

import ssl
import unittest
import urllib.error
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

from scripts import source_inventory as si


class HygieneTest(unittest.TestCase):
    def test_flags_http_port_and_credentials(self) -> None:
        self.assertEqual(si.hygiene_issues('https://example.gov.in/a'), [])
        self.assertIn('not_https', si.hygiene_issues('http://example.gov.in/a'))
        self.assertIn('nonstandard_port', si.hygiene_issues('https://example.gov.in:8443/a'))
        self.assertIn('embedded_credentials', si.hygiene_issues('https://u:p@example.gov.in/a'))

    def test_explicit_443_is_allowed(self) -> None:
        self.assertEqual(si.hygiene_issues('https://www.epfo.gov.in:443/'), [])


class CoverageTest(unittest.TestCase):
    def test_subdomain_covered_sibling_not(self) -> None:
        domains = {'upsssc.gov.in'}
        self.assertTrue(si.host_covered('upsssc.gov.in', domains))
        self.assertTrue(si.host_covered('www.upsssc.gov.in', domains))
        self.assertFalse(si.host_covered('evilupsssc.gov.in', domains))
        self.assertFalse(si.host_covered('upsssc.gov.in.attacker.test', domains))

    def test_shipped_register_covers_some_but_not_all_configured_hosts(self) -> None:
        inv = si.build_inventory(si.collect_urls(), si.register_domains())
        self.assertGreater(len(inv['uncovered_hosts']), 0, 'expected known coverage gap to be reported')
        self.assertEqual(inv['hygiene_failures'], [])


class ClassifyTest(unittest.TestCase):
    def test_classification(self) -> None:
        self.assertEqual(si.classify(200, None), 'ok')
        self.assertEqual(si.classify(301, None), 'ok')
        self.assertEqual(si.classify(403, None), 'forbidden_or_waf')
        self.assertEqual(si.classify(404, None), 'not_found')
        self.assertEqual(si.classify(503, None), 'server_error')
        self.assertEqual(si.classify(None, 'URLError'), 'network_error')


class ProbeTest(unittest.TestCase):
    def test_head_success_does_not_fetch_get(self) -> None:
        with mock.patch.object(si, '_request', return_value=200) as req:
            out = si.probe_url('https://example.gov.in/')
        self.assertEqual(out['result'], 'ok')
        req.assert_called_once_with('https://example.gov.in/', 'HEAD')

    def test_head_refused_falls_back_to_get(self) -> None:
        def fake(url: str, method: str) -> int:
            if method == 'HEAD':
                raise urllib.error.HTTPError(url, 405, 'Method Not Allowed', {}, None)
            return 200

        with mock.patch.object(si, '_request', side_effect=fake):
            out = si.probe_url('https://example.gov.in/')
        self.assertEqual((out['method'], out['result']), ('GET', 'ok'))

    def test_timeout_is_network_error_not_ok(self) -> None:
        with mock.patch.object(si, '_request', side_effect=TimeoutError()):
            out = si.probe_url('https://example.gov.in/')
        self.assertEqual(out['result'], 'network_error')

    def test_ssl_failure_is_network_error(self) -> None:
        with mock.patch.object(si, '_request', side_effect=ssl.SSLError('handshake')):
            out = si.probe_url('https://example.gov.in/')
        self.assertEqual(out['result'], 'network_error')

    def test_probe_is_status_only_and_never_writes_inventory(self) -> None:
        with TemporaryDirectory() as tmp:
            out_path = Path(tmp) / 'probe.json'
            with mock.patch.object(si, 'run_probe', return_value=[]), mock.patch.object(si, 'OUTPUT_MD') as md:
                rc = si.main(['--probe', '--json-out', str(out_path)])
            self.assertEqual(rc, 0)
            md.write_text.assert_not_called()
            self.assertTrue(out_path.exists())


if __name__ == '__main__':
    unittest.main()
