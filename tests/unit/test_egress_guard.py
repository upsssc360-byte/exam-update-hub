"""Adversarial offline tests for the controlled-egress transport guard (Phase 12).

Every test mocks DNS (``socket.getaddrinfo``) and sockets — no packet leaves
the process. These are LOCAL unit tests proving policy behaviour, not
independently witnessed network-level egress evidence; the hosted perimeter
gate stays BLOCKED until separately verified.
"""

from __future__ import annotations

import os
import socket
import ssl
import unittest
from unittest.mock import MagicMock, patch

from scripts.collectors import egress
from scripts.collectors.egress import EgressError, MAX_REDIRECTS, _require_policy


def _addr(ip: str, port: int = 443):
    family = socket.AF_INET6 if ':' in ip else socket.AF_INET
    return (family, socket.SOCK_STREAM, 6, '', (ip, port))


class PolicyTests(unittest.TestCase):
    def test_https_public_url_passes_policy(self):
        parts = _require_policy('https://example.com/notice?file=1')
        self.assertEqual(parts.hostname, 'example.com')

    def test_scheme_port_and_userinfo_rejected(self):
        cases = {
            'http://example.com/': 'scheme_rejected',
            'ftp://example.com/': 'scheme_rejected',
            'https://example.com:8443/': 'port_rejected',
            'https://user:pass@example.com/': 'userinfo_rejected',
            'https:///path-only': 'host_missing',
            'https://example.com:notaport/': 'url_malformed',
        }
        for url, reason in cases.items():
            with self.subTest(url=url):
                with self.assertRaises(EgressError) as ctx:
                    _require_policy(url)
                self.assertIn(reason, str(ctx.exception))

    def test_egress_error_is_urllib_urlerror_for_compatibility(self):
        self.assertTrue(issubclass(EgressError, __import__('urllib.error', fromlist=['URLError']).URLError))


class ResolutionTests(unittest.TestCase):
    def test_public_address_pinned(self):
        with patch('socket.getaddrinfo', return_value=[_addr('93.184.216.34')]) as gai:
            self.assertEqual(egress._resolve_public('example.com'), '93.184.216.34')
            gai.assert_called_once_with('example.com', 443, type=socket.SOCK_STREAM)

    def test_all_special_use_and_internal_addresses_rejected(self):
        bad = [
            '127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.0.1',
            '169.254.169.254', '100.64.0.1', '192.0.2.1', '198.18.0.1',
            '203.0.113.7', '0.0.0.0', '240.0.0.1', '224.0.0.1',
            '::1', 'fe80::1', 'fc00::1', '::', '2001:db8::1',
            '::ffff:10.0.0.1', '::ffff:169.254.169.254',
        ]
        for ip in bad:
            with self.subTest(ip=ip), \
                    patch('socket.getaddrinfo', return_value=[_addr(ip)]):
                with self.assertRaises(EgressError) as ctx:
                    egress._resolve_public('host.example')
                self.assertIn('address_rejected', str(ctx.exception))

    def test_mixed_public_private_answer_rejected_wholesale(self):
        with patch('socket.getaddrinfo',
                   return_value=[_addr('93.184.216.34'), _addr('10.0.0.5')]):
            with self.assertRaises(EgressError) as ctx:
                egress._resolve_public('poisoned.example')
        self.assertIn('address_rejected', str(ctx.exception))

    def test_dns_failure_fails_closed(self):
        with patch('socket.getaddrinfo', side_effect=socket.gaierror(-2, 'NXDOMAIN')):
            with self.assertRaises(EgressError) as ctx:
                egress._resolve_public('absent.example')
        self.assertIn('dns_failed', str(ctx.exception))

    def test_empty_dns_answer_fails_closed(self):
        with patch('socket.getaddrinfo', return_value=[]):
            with self.assertRaises(EgressError) as ctx:
                egress._resolve_public('empty.example')
        self.assertIn('no_address', str(ctx.exception))


class PinningTests(unittest.TestCase):
    def test_connection_dials_validated_ip_with_hostname_sni(self):
        conn = egress._PinnedHTTPSConnection(
            'example.com', 443, pinned_ip='93.184.216.34',
            context=ssl.create_default_context())
        conn._context = MagicMock()
        fake_sock = MagicMock()
        fake_sock.getpeername.return_value = ('93.184.216.34', 443)
        with patch('socket.create_connection', return_value=fake_sock) as create:
            conn.connect()
        create.assert_called_once()
        self.assertEqual(create.call_args[0][0], ('93.184.216.34', 443))
        conn._context.wrap_socket.assert_called_once()
        self.assertEqual(
            conn._context.wrap_socket.call_args.kwargs.get('server_hostname'),
            'example.com')

    def test_single_resolution_per_request_closes_rebinding_window(self):
        """Rebinding defense: one lookup, then dial the pin — no second DNS."""
        with patch('socket.getaddrinfo',
                   return_value=[_addr('93.184.216.34')]) as gai, \
                patch.object(egress._PinnedHTTPSConnection, 'connect',
                             side_effect=OSError('probe-stop')):
            with self.assertRaises(EgressError):
                egress.urlopen('https://example.com/notice')
        self.assertEqual(gai.call_count, 1)
        gai.assert_called_with('example.com', 443, type=socket.SOCK_STREAM)

    def test_unverified_tls_context_rejected_before_dns(self):
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        with patch('socket.getaddrinfo') as gai:
            with self.assertRaises(EgressError) as caught:
                egress.urlopen('https://example.com/', context=ctx)
        self.assertIn('tls_verification_disabled', str(caught.exception))
        gai.assert_not_called()

    def test_plain_http_denied_at_transport_layer(self):
        with self.assertRaises(EgressError) as ctx:
            egress._DenyPlainHTTPHandler().http_open(MagicMock())
        self.assertIn('plain_http_denied', str(ctx.exception))

    def test_error_text_never_contains_path_query_or_credentials(self):
        with patch('socket.getaddrinfo', return_value=[_addr('93.184.216.34')]):
            with self.assertRaises(EgressError) as ctx:
                egress.urlopen(
                    'https://apikey123@example.com:8443/fetch?key=supersecret')
        text = str(ctx.exception)
        self.assertNotIn('supersecret', text)
        self.assertNotIn('apikey123', text)
        self.assertNotIn('/fetch', text)

    def test_environment_proxy_is_ignored(self):
        with patch.dict(os.environ, {
                'https_proxy': 'http://127.0.0.1:9999',
                'HTTPS_PROXY': 'http://127.0.0.1:9999',
                'http_proxy': 'http://127.0.0.1:9999'}), \
                patch('socket.getaddrinfo',
                      return_value=[_addr('93.184.216.34')]) as gai, \
                patch.object(egress._PinnedHTTPSConnection, 'connect',
                             side_effect=OSError('probe-stop')):
            with self.assertRaises(EgressError):
                egress.urlopen('https://example.com/direct')
        gai.assert_called_with('example.com', 443, type=socket.SOCK_STREAM)


class RedirectTests(unittest.TestCase):
    def _handler(self, allow: bool = True) -> egress._GuardRedirectHandler:
        return egress._GuardRedirectHandler(allow=allow)

    def _req(self, url: str = 'https://example.com/a'):
        import urllib.request
        return urllib.request.Request(url)

    def test_redirect_to_metadata_ip_rejected(self):
        handler = self._handler()
        with patch('socket.getaddrinfo',
                   return_value=[_addr('169.254.169.254')]):
            with self.assertRaises(EgressError) as ctx:
                handler.redirect_request(
                    self._req(), MagicMock(), 302, 'Found', {},
                    'https://169.254.169.254/latest/meta-data/')
        self.assertIn('address_rejected', str(ctx.exception))

    def test_redirect_to_private_hostname_rejected(self):
        handler = self._handler()
        with patch('socket.getaddrinfo', return_value=[_addr('10.1.2.3')]):
            with self.assertRaises(EgressError):
                handler.redirect_request(
                    self._req(), MagicMock(), 301, 'Moved', {},
                    'https://internal.corp./admin')

    def test_https_to_http_downgrade_rejected_before_dns(self):
        handler = self._handler()
        with patch('socket.getaddrinfo') as gai:
            with self.assertRaises(EgressError) as ctx:
                handler.redirect_request(
                    self._req(), MagicMock(), 302, 'Found', {},
                    'http://example.com/next')
        self.assertIn('scheme_rejected', str(ctx.exception))
        gai.assert_not_called()

    def test_redirect_chain_bounded(self):
        handler = self._handler()
        with patch('socket.getaddrinfo', return_value=[_addr('93.184.216.34')]):
            for hop in range(MAX_REDIRECTS):
                handler.redirect_request(
                    self._req(), MagicMock(), 302, 'Found', {},
                    f'https://example.com/hop{hop}')
            with self.assertRaises(EgressError) as ctx:
                handler.redirect_request(
                    self._req(), MagicMock(), 302, 'Found', {},
                    'https://example.com/one-too-many')
        self.assertIn('redirect_limit', str(ctx.exception))

    def test_redirects_can_be_refused_entirely(self):
        handler = self._handler(allow=False)
        with self.assertRaises(EgressError) as ctx:
            handler.redirect_request(
                self._req(), MagicMock(), 302, 'Found', {},
                'https://example.com/next')
        self.assertIn('redirect_denied', str(ctx.exception))


if __name__ == '__main__':
    unittest.main()
