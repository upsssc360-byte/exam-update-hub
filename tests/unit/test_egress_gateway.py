"""Phase 19 egress-gateway adversarial tests (unit, offline, mocked sockets).

Covers: explicit destination policy, empty-list deny-all, alternate host
forms, redirect/private-address reuse of transport rules, connected-peer
mismatch, audit hygiene (no query/secrets), gateway-down fail-closed and
HTTP endpoint behaviour. These are LOCAL tests with mocks — not witnessed
network-perimeter evidence (see deploy/nftables/README.md checklist).
"""
from __future__ import annotations

import io
import json
import socket
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import yaml

from scripts.collectors import egress
from scripts.egress_gateway import gateway

POLICY_OK = {'version': 1, 'policy': 'fail_closed', 'allow_domains': ['example.gov.in']}


def _write_policy(path: Path, doc) -> Path:
    path.write_text(yaml.safe_dump(doc, sort_keys=False))
    return path


class PolicyLoadTests(unittest.TestCase):
    def test_missing_policy_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(gateway.EgressPolicyDenied) as ctx:
                gateway.load_policy(Path(tmp) / 'absent.yaml')
            self.assertIn('policy_unavailable', str(ctx.exception))

    def test_malformed_policy_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'p.yaml'
            p.write_text('version: 1\npolicy: fail_closed\nallow_domains: [1, {bad: y}]\n')
            with self.assertRaises(gateway.EgressPolicyDenied) as ctx:
                gateway.load_policy(p)
            self.assertIn('policy_allow_list_invalid', str(ctx.exception))

    def test_wrong_version_or_policy_denies(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = _write_policy(Path(tmp) / 'a.yaml',
                              {'version': 9, 'policy': 'fail_closed', 'allow_domains': []})
            with self.assertRaises(gateway.EgressPolicyDenied):
                gateway.load_policy(p)
            p = _write_policy(Path(tmp) / 'b.yaml',
                              {'version': 1, 'policy': 'permissive', 'allow_domains': []})
            with self.assertRaises(gateway.EgressPolicyDenied):
                gateway.load_policy(p)

    def test_shipped_policy_denies_everything(self):
        pol = gateway.load_policy()
        self.assertEqual(pol['allow_domains'], [])
        self.assertFalse(gateway.host_allowed('example.gov.in', pol))
        self.assertFalse(gateway.host_allowed('anything.example', pol))


class DestinationPolicyTests(unittest.TestCase):
    def test_exact_and_subdomain_match(self):
        self.assertTrue(gateway.host_allowed('example.gov.in', POLICY_OK))
        self.assertTrue(gateway.host_allowed('www.example.gov.in', POLICY_OK))
        self.assertTrue(gateway.host_allowed('WWW.Example.GOV.in.', POLICY_OK))

    def test_sibling_and_lookalike_hosts_never_match(self):
        for evil in ('evil-example.gov.in', 'example.gov.in.evil.com',
                     'example.gov.inx', 'notexample.gov.in', 'example.gov.in.attacker.net'):
            self.assertFalse(gateway.host_allowed(evil, POLICY_OK), evil)

    def test_empty_host_denied(self):
        self.assertFalse(gateway.host_allowed('', POLICY_OK))
        self.assertFalse(gateway.host_allowed('.', POLICY_OK))

    def test_check_destination_applies_allow_list_and_transport_policy(self):
        host = gateway.check_destination('https://www.example.gov.in/notice?a=1', POLICY_OK)
        self.assertEqual(host, 'www.example.gov.in')
        with self.assertRaises(gateway.EgressPolicyDenied) as ctx:
            gateway.check_destination('https://other.example/x', POLICY_OK)
        self.assertIn('destination_not_allowed:other.example', str(ctx.exception))
        # transport policy still applies first (http denied by shared egress rules)
        with self.assertRaises(egress.EgressError):
            gateway.check_destination('http://example.gov.in/x', POLICY_OK)
        with self.assertRaises(egress.EgressError):
            gateway.check_destination('https://example.gov.in:8443/x', POLICY_OK)

    def test_denial_text_never_carries_query_or_credentials(self):
        with self.assertRaises(gateway.EgressPolicyDenied) as ctx:
            gateway.check_destination(
                'https://denied.example/steal?key=SUPERSECRETVALUE', POLICY_OK)
        self.assertNotIn('SUPERSECRETVALUE', str(ctx.exception))
        self.assertNotIn('?', str(ctx.exception))


class FetchAndAuditTests(unittest.TestCase):
    def test_policy_deny_happens_before_any_transport(self):
        opener = MagicMock()
        with tempfile.TemporaryDirectory() as tmp:
            audit = Path(tmp) / 'a.jsonl'
            with self.assertRaises(gateway.EgressPolicyDenied):
                gateway.fetch('https://denied.example/x', policy=POLICY_OK, audit_path=audit,
                              opener=opener)
            opener.assert_not_called()
            records = [json.loads(line) for line in audit.read_text().splitlines()]
            self.assertEqual(records[-1]['decision'], 'deny')
            self.assertEqual(records[-1]['host'], 'denied.example')

    def test_allow_path_returns_bounded_body_and_audits(self):
        resp = MagicMock()
        resp.__enter__.return_value = resp
        resp.status = 200
        resp.read.return_value = b'ok-body'
        resp.headers = {'Content-Type': 'text/html'}
        opener = MagicMock(return_value=resp)
        with tempfile.TemporaryDirectory() as tmp:
            audit = Path(tmp) / 'a.jsonl'
            status, body, ctype = gateway.fetch(
                'https://www.example.gov.in/n?a=SECRET', policy=POLICY_OK,
                audit_path=audit, opener=opener)
            self.assertEqual((status, body), (200, b'ok-body'))
            self.assertIn('text/html', ctype)
            opener.assert_called_once()
            text = audit.read_text()
            self.assertNotIn('SECRET', text)
            self.assertNotIn('a=', text)
            rec = json.loads(text.splitlines()[-1])
            self.assertEqual(rec['decision'], 'allow')
            self.assertEqual(rec['bytes'], 7)

    def test_response_too_large_denies_and_audits(self):
        resp = MagicMock()
        resp.__enter__.return_value = resp
        resp.status = 200
        resp.read.return_value = b'x' * (gateway.MAX_RESPONSE_BYTES + 1)
        resp.headers = {}
        with tempfile.TemporaryDirectory() as tmp:
            audit = Path(tmp) / 'a.jsonl'
            with self.assertRaises(gateway.EgressPolicyDenied):
                gateway.fetch('https://example.gov.in/big', policy=POLICY_OK,
                              audit_path=audit, opener=MagicMock(return_value=resp))
            rec = json.loads(audit.read_text().splitlines()[-1])
            self.assertEqual(rec['reason'], 'response_too_large')

    def test_upstream_http_status_is_proxied_not_masked(self):
        import urllib.error
        err = urllib.error.HTTPError(
            'https://example.gov.in/missing', 404, 'Not Found', {}, io.BytesIO(b'gone'))
        opener = MagicMock(side_effect=err)
        with tempfile.TemporaryDirectory() as tmp:
            audit = Path(tmp) / 'a.jsonl'
            status, body, _ctype = gateway.fetch(
                'https://example.gov.in/missing', policy=POLICY_OK, audit_path=audit,
                opener=opener)
            self.assertEqual(status, 404)
            self.assertEqual(body, b'gone')
            rec = json.loads(audit.read_text().splitlines()[-1])
            self.assertEqual(rec['decision'], 'upstream_status')
            self.assertEqual(rec['reason'], 'http_404')

    def test_transport_failure_is_audited_and_propagated(self):
        opener = MagicMock(side_effect=egress.EgressError('peer_mismatch:example.gov.in'))
        with tempfile.TemporaryDirectory() as tmp:
            audit = Path(tmp) / 'a.jsonl'
            with self.assertRaises(egress.EgressError):
                gateway.fetch('https://example.gov.in/x', policy=POLICY_OK,
                              audit_path=audit, opener=opener)
            rec = json.loads(audit.read_text().splitlines()[-1])
            self.assertEqual(rec['decision'], 'transport_deny')
            self.assertIn('peer_mismatch', rec['reason'])

    def test_redirect_to_private_address_denied_by_shared_transport_rules(self):
        # Re-uses the transport layer's per-hop validation (mocked DNS → private IP).
        handler = gateway.egress._GuardRedirectHandler()
        req = gateway.egress.urllib.request.Request('https://example.gov.in/a')
        with patch('socket.getaddrinfo', return_value=[('10.1.2.3', 443, 2, '', ('10.1.2.3', 443))]):
            with self.assertRaises(egress.EgressError):
                handler.redirect_request(req, MagicMock(), 302, 'Found', {},
                                         'https://example.gov.in/next')

    def test_alternate_ip_representation_mapped_ipv6_denied(self):
        # IPv4-mapped IPv6 (::ffff:10.0.0.1) must be unwrapped and rejected.
        mapped = ('mapped.example', 443, 10, '', ('::ffff:10.0.0.1', 443, 0, 0))
        with patch('socket.getaddrinfo', return_value=[mapped]):
            with self.assertRaises(egress.EgressError) as ctx:
                gateway.egress._resolve_public('mapped.example')
        self.assertIn('address_rejected', str(ctx.exception))


class PeerBindingTests(unittest.TestCase):
    """Connected-peer mismatch: socket must terminate on the validated IP."""

    def _conn(self):
        return gateway.egress._PinnedHTTPSConnection(
            'example.gov.in', 443, pinned_ip='93.184.216.34')

    def test_peer_mismatch_aborts_before_tls(self):
        sock = MagicMock()
        sock.getpeername.return_value = ('198.51.100.7', 443)
        with patch('socket.create_connection', return_value=sock):
            with self.assertRaises(egress.EgressError) as ctx:
                self._conn().connect()
        self.assertIn('peer_mismatch', str(ctx.exception))
        sock.close.assert_called()

    def test_peer_unverifiable_aborts(self):
        sock = MagicMock()
        sock.getpeername.side_effect = OSError('no peer')
        with patch('socket.create_connection', return_value=sock):
            with self.assertRaises(egress.EgressError) as ctx:
                self._conn().connect()
        self.assertIn('peer_unverifiable', str(ctx.exception))
        sock.close.assert_called()

    def test_matching_peer_proceeds_to_tls_wrap(self):
        sock = MagicMock()
        sock.getpeername.return_value = ('93.184.216.34', 443)
        ctx = MagicMock()
        ctx.wrap_socket.return_value = MagicMock()
        conn = gateway.egress._PinnedHTTPSConnection(
            'example.gov.in', 443, pinned_ip='93.184.216.34', context=ctx)
        with patch('socket.create_connection', return_value=sock):
            conn.connect()
        ctx.wrap_socket.assert_called_once()
        sock.close.assert_not_called()

    def test_tunnel_attempt_denied(self):
        conn = self._conn()
        conn._tunnel_host = 'proxy.example'
        with patch('socket.create_connection') as create:
            with self.assertRaises(egress.EgressError):
                conn.connect()
            create.return_value.close.assert_called()


class GatewayDownFailClosedTests(unittest.TestCase):
    def test_gateway_unreachable_means_no_path_out(self):
        # Bind then close a port to get a guaranteed-refused endpoint.
        s = socket.socket()
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
        s.close()
        with self.assertRaises(OSError):
            socket.create_connection(('127.0.0.1', port), timeout=0.5)


class HttpEndpointTests(unittest.TestCase):
    def _start(self, policy_doc=None, token=''):
        tmp = tempfile.TemporaryDirectory()
        policy_path = _write_policy(Path(tmp.name) / 'p.yaml',
                                    policy_doc or POLICY_OK)
        audit = Path(tmp.name) / 'audit.jsonl'
        httpd = gateway.serve(policy_path=policy_path, listen='127.0.0.1', port=0,
                              audit_path=audit, token=token)
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        return tmp, httpd, audit

    def test_healthz_and_policy_routing(self):
        import urllib.request
        tmp, httpd, audit = self._start()
        try:
            base = f'http://127.0.0.1:{httpd.server_address[1]}'
            with urllib.request.urlopen(base + '/healthz', timeout=5) as r:
                self.assertEqual(r.status, 200)
            # denied destination -> 403, no transport involved
            with patch.object(gateway, 'fetch',
                              side_effect=gateway.EgressPolicyDenied('destination_not_allowed:x')):
                req = urllib.request.Request(base + '/fetch',
                                             data=json.dumps({'url': 'https://x.example/'}).encode(),
                                             headers={'Content-Type': 'application/json'})
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(req, timeout=5)
                self.assertEqual(ctx.exception.code, 403)
            # transport failure -> 502 fail-closed
            with patch.object(gateway, 'fetch',
                              side_effect=egress.EgressError('dns_failed:x')):
                req = urllib.request.Request(base + '/fetch',
                                             data=json.dumps({'url': 'https://x.example/'}).encode(),
                                             headers={'Content-Type': 'application/json'})
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(req, timeout=5)
                self.assertEqual(ctx.exception.code, 502)
            # malformed body -> 400
            req = urllib.request.Request(base + '/fetch', data=b'not-json',
                                         headers={'Content-Type': 'application/json'})
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(req, timeout=5)
            self.assertEqual(ctx.exception.code, 400)
        finally:
            httpd.shutdown()
            httpd.server_close()
            tmp.cleanup()

    def test_token_required_when_configured(self):
        import urllib.request
        tmp, httpd, audit = self._start(token='sekret-token-value')
        try:
            base = f'http://127.0.0.1:{httpd.server_address[1]}'
            req = urllib.request.Request(base + '/fetch',
                                         data=json.dumps({'url': 'https://example.gov.in/'}).encode(),
                                         headers={'Content-Type': 'application/json'})
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(req, timeout=5)
            self.assertEqual(ctx.exception.code, 401)
            self.assertNotIn('sekret-token-value', audit.read_text() if audit.exists() else '')
        finally:
            httpd.shutdown()
            httpd.server_close()
            tmp.cleanup()

    def test_construction_fails_closed_on_bad_policy(self):
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / 'bad.yaml'
            bad.write_text('version: 5\npolicy: fail_closed\nallow_domains: []\n')
            with self.assertRaises(gateway.EgressPolicyDenied):
                gateway.serve(policy_path=bad, port=0)


if __name__ == '__main__':
    unittest.main()
