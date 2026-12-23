#!/usr/bin/env python3
"""Lightweight Mumbai (India IP) HTTP Fetch Relay for Exam Update Hub.

Runs on Voroa Free Nano tier (512 MB RAM, Mumbai region, ~20 MB RAM usage, zero pip dependencies).
Allows Cloudflare Worker & GitHub Actions to fetch India-geo-blocked .gov.in exam portals & PDFs
cleanly through a Mumbai Indian IP.

Security:
- Requires `Authorization: Bearer <INDIA_RELAY_TOKEN>` (falls back to ADMIN_API_TOKEN) with constant-time compare.
- Strictly restricted to Indian government / competitive exam domains (never an open proxy).
- Validates URL scheme, credentials, path traversal, allowlisted domain, and resolved public IPv4/IPv6 DNS
  BEFORE every connection and BEFORE following every redirect hop.
"""
from __future__ import annotations

import gzip
import hmac
import ipaddress
import json
import os
import socket
import ssl
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

UA = (
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
    'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
)
MAX_BYTES = 12 * 1024 * 1024  # 12 MB ceiling (HTML + official PDFs)
MAX_REDIRECTS = 5

_ALLOWLIST_PATH = Path(__file__).resolve().with_name('allowlist.json')
ALLOWED_SUFFIXES = tuple(json.loads(_ALLOWLIST_PATH.read_text(encoding='utf-8'))['allowed_suffixes'])
INSECURE_TLS_ALLOWLIST = frozenset(
    h.strip().lower() for h in os.environ.get('ALLOW_INSECURE_GOV_HOSTS', '').split(',') if h.strip()
)


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ANN001, ARG002
        return None


def is_public_ip(ip_str: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        addr = addr.ipv4_mapped
    return bool(addr.is_global)


def resolve_and_validate_public_dns(host: str) -> bool:
    try:
        infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except OSError:
        return False
    if not infos:
        return False
    for info in infos:
        ip_str = str(info[4][0]).split('%')[0]
        if not is_public_ip(ip_str):
            return False
    return True


def is_allowed_exam_url(url: str) -> bool:
    try:
        parsed = urllib.parse.urlsplit(url)
    except ValueError:
        return False
    if parsed.scheme not in ('http', 'https') or parsed.username or parsed.password or '..' in (parsed.path or ''):
        return False
    host = (parsed.hostname or '').lower().strip('.')
    if not host or host == 'localhost' or '..' in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return any(host == s.lstrip('.') or host.endswith(s if s.startswith('.') else f'.{s}') for s in ALLOWED_SUFFIXES)


def get_expected_token() -> str:
    return (os.environ.get('INDIA_RELAY_TOKEN') or os.environ.get('ADMIN_API_TOKEN') or '').strip()


def _verify_bearer_token(auth_header: str, expected: str) -> bool:
    if not expected:
        return False
    return hmac.compare_digest(auth_header.encode('utf-8'), f'Bearer {expected}'.encode('utf-8'))


def _build_ssl_context_for_host(host: str) -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    # Compatibility for official portals still using legacy TLS renegotiation.
    # Hostname/certificate verification remains fully enforced unless the host
    # is explicitly allowlisted for insecure TLS via ALLOW_INSECURE_GOV_HOSTS.
    if hasattr(ssl, 'OP_LEGACY_SERVER_CONNECT'):
        ctx.options |= ssl.OP_LEGACY_SERVER_CONNECT
    if host in INSECURE_TLS_ALLOWLIST:
        print(f'TLS_EXCEPTION host={host}', flush=True)
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    return ctx


def fetch_upstream_safe(
    target_url: str,
    *,
    timeout: int = 20,
    max_redirects: int = MAX_REDIRECTS,
) -> tuple[int, str, str, bytes]:
    """Fetch target_url with pre-hop allowlist + public-DNS validation on every redirect."""
    current_url = target_url
    for hop in range(max_redirects + 1):
        if not is_allowed_exam_url(current_url):
            raise PermissionError('domain_not_allowed' if hop == 0 else 'redirect_domain_not_allowed')
        host = (urllib.parse.urlsplit(current_url).hostname or '').lower().strip('.')
        if not resolve_and_validate_public_dns(host):
            raise PermissionError('private_ip_blocked')

        ctx = _build_ssl_context_for_host(host)
        opener = urllib.request.build_opener(
            _NoRedirectHandler(),
            urllib.request.HTTPSHandler(context=ctx),
        )
        req = urllib.request.Request(
            current_url,
            headers={
                'User-Agent': UA,
                'Accept': 'text/html,application/xhtml+xml,application/pdf,*/*;q=0.8',
                'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
                'Accept-Encoding': 'gzip',
            },
        )
        try:
            with opener.open(req, timeout=timeout) as resp:
                status = resp.status
                ctype = resp.headers.get('Content-Type') or 'application/octet-stream'
                enc = (resp.headers.get('Content-Encoding') or '').lower()
                data = resp.read(MAX_BYTES)
                if 'gzip' in enc or (len(data) >= 2 and data[0] == 0x1F and data[1] == 0x8B):
                    try:
                        data = gzip.decompress(data)
                    except OSError:
                        pass
                return status, ctype, current_url, data
        except urllib.error.HTTPError as e:
            loc = e.headers.get('Location') if e.headers else None
            if loc and 300 <= e.code < 400:
                next_url = urllib.parse.urljoin(current_url, loc.strip())
                if not is_allowed_exam_url(next_url):
                    raise PermissionError('redirect_domain_not_allowed') from e
                current_url = next_url
                continue
            raise
    raise urllib.error.URLError('too_many_redirects')


class RelayHandler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt: str, *args) -> None:  # noqa: A002
        print(f'[india-relay] {self.address_string()} - {fmt % args}', flush=True)

    def _send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path in ('/', '/health'):
            self._send_json(200, {'ok': True, 'service': 'exam-hub-india-relay', 'region': 'mumbai-in'})
            return

        if parsed.path != '/fetch':
            self._send_json(404, {'ok': False, 'error': 'not_found'})
            return

        expected = get_expected_token()
        auth = (self.headers.get('Authorization') or '').strip()
        if not _verify_bearer_token(auth, expected):
            self._send_json(401, {'ok': False, 'error': 'unauthorized'})
            return

        qs = urllib.parse.parse_qs(parsed.query)
        target_url = (qs.get('url') or [''])[0].strip()
        if not target_url or not is_allowed_exam_url(target_url):
            self._send_json(403, {'ok': False, 'error': 'domain_not_allowed'})
            return

        try:
            status, ctype, final_url, data = fetch_upstream_safe(target_url, timeout=20)
            self.send_response(status)
            self.send_header('Content-Type', ctype)
            self.send_header('X-Final-URL', final_url)
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except PermissionError as e:
            self._send_json(403, {'ok': False, 'error': str(e) or 'domain_not_allowed'})
        except urllib.error.HTTPError as e:
            self._send_json(502, {'ok': False, 'upstream_status': e.code, 'error': f'http_{e.code}'})
        except (urllib.error.URLError, TimeoutError, OSError, ssl.SSLError) as e:
            self._send_json(504, {'ok': False, 'error': str(e)[:120]})


def main() -> None:
    port = int(os.environ.get('PORT', '8080'))
    server = ThreadingHTTPServer(('0.0.0.0', port), RelayHandler)
    print(f'[india-relay] Listening on 0.0.0.0:{port}', flush=True)
    server.serve_forever()


if __name__ == '__main__':
    main()
