#!/usr/bin/env python3
"""Lightweight Mumbai (India IP) HTTP Fetch Relay for Exam Update Hub.

Runs on Voroa Free Nano tier (512 MB RAM, Mumbai region, ~20 MB RAM usage, zero pip dependencies).
Allows Cloudflare Worker & GitHub Actions to fetch India-geo-blocked .gov.in exam portals & PDFs
cleanly through a Mumbai Indian IP.

Security:
- Requires `Authorization: Bearer <INDIA_RELAY_TOKEN>` (falls back to ADMIN_API_TOKEN).
- Strictly restricted to Indian government / competitive exam domains (never an open proxy).
"""
from __future__ import annotations

import gzip
import ipaddress
from pathlib import Path
import json
import os
import ssl
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

UA = (
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
    'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
)
MAX_BYTES = 12 * 1024 * 1024  # 12 MB ceiling (HTML + official PDFs)

_ALLOWLIST_PATH = Path(__file__).resolve().with_name('allowlist.json')
ALLOWED_SUFFIXES = tuple(json.loads(_ALLOWLIST_PATH.read_text(encoding='utf-8'))['allowed_suffixes'])
INSECURE_TLS_ALLOWLIST = frozenset(
    h.strip().lower() for h in os.environ.get('ALLOW_INSECURE_GOV_HOSTS', '').split(',') if h.strip()
)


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
    if not host:
        return False
    return any(host == s.lstrip('.') or host.endswith(s if s.startswith('.') else f'.{s}') for s in ALLOWED_SUFFIXES)


def get_expected_token() -> str:
    return (os.environ.get('INDIA_RELAY_TOKEN') or os.environ.get('ADMIN_API_TOKEN') or '').strip()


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
        if not expected or auth != f'Bearer {expected}':
            self._send_json(401, {'ok': False, 'error': 'unauthorized'})
            return

        qs = urllib.parse.parse_qs(parsed.query)
        target_url = (qs.get('url') or [''])[0].strip()
        if not target_url or not is_allowed_exam_url(target_url):
            self._send_json(403, {'ok': False, 'error': 'domain_not_allowed'})
            return

        ctx = ssl.create_default_context()
        target_host = (urllib.parse.urlsplit(target_url).hostname or '').lower()
        if target_host in INSECURE_TLS_ALLOWLIST:
            print(f'TLS_EXCEPTION host={target_host}')
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE

        req = urllib.request.Request(
            target_url,
            headers={
                'User-Agent': UA,
                'Accept': 'text/html,application/xhtml+xml,application/pdf,*/*;q=0.8',
                'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
                'Accept-Encoding': 'gzip',
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=20, context=ctx) as resp:
                final_url = resp.geturl()
                if not is_allowed_exam_url(final_url):
                    self._send_json(403, {'ok': False, 'error': 'redirect_domain_not_allowed'})
                    return
                status = resp.status
                ctype = resp.headers.get('Content-Type') or 'application/octet-stream'
                enc = (resp.headers.get('Content-Encoding') or '').lower()
                data = resp.read(MAX_BYTES)
                if 'gzip' in enc:
                    try:
                        data = gzip.decompress(data)
                    except OSError:
                        pass
                self.send_response(status)
                self.send_header('Content-Type', ctype)
                self.send_header('X-Final-URL', resp.geturl())
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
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
