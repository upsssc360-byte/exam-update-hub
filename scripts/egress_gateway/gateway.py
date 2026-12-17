"""Egress gateway service — explicit destination policy + audited fetch.

Run standalone (owner host or staging VM):

    python -m scripts.egress_gateway.gateway \\
        --policy config/egress_policy.yaml \\
        --listen 127.0.0.1 --port 8788 \\
        --audit /var/log/examhub-egress.jsonl

Endpoints:
    GET  /healthz              -> 200 ok (no state disclosure)
    POST /fetch {"url": "..."} -> 200 + bounded body, or 403 policy deny,
                                  400 bad request, 502 transport failure

Optional shared secret: set EGRESS_GATEWAY_TOKEN; every /fetch must send
``Authorization: Bearer <token>``. The token is never logged or echoed.

Every decision (allow/deny) is appended to the audit log as one JSON object
with timestamp, decision, host and reason — never URLs with query strings,
never credentials.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, ClassVar
from urllib.parse import urlparse

from scripts.collectors import egress

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_POLICY = REPO_ROOT / 'config' / 'egress_policy.yaml'
DEFAULT_AUDIT = REPO_ROOT / 'data' / 'egress-gateway-audit.jsonl'
MAX_RESPONSE_BYTES = 5 * 1024 * 1024
SUPPORTED_POLICY_VERSIONS = {1}


class EgressPolicyDenied(Exception):
    """Destination not permitted by the explicit outbound policy (fail-closed)."""


def load_policy(path: Path | None = None) -> dict[str, Any]:
    """Load the outbound destination policy. Any problem -> deny (fail-closed)."""
    import yaml
    p = path or DEFAULT_POLICY
    try:
        raw = p.read_text(encoding='utf-8')
    except OSError:
        raise EgressPolicyDenied('policy_unavailable') from None
    try:
        doc = yaml.safe_load(raw)
    except Exception as exc:  # yaml errors
        raise EgressPolicyDenied('policy_malformed') from exc
    if not isinstance(doc, dict):
        raise EgressPolicyDenied('policy_malformed')
    if doc.get('version') not in SUPPORTED_POLICY_VERSIONS:
        raise EgressPolicyDenied('policy_version_unsupported')
    if doc.get('policy') != 'fail_closed':
        raise EgressPolicyDenied('policy_not_fail_closed')
    allow = doc.get('allow_domains')
    if not isinstance(allow, list) or not all(isinstance(x, str) and x.strip() for x in allow):
        raise EgressPolicyDenied('policy_allow_list_invalid')
    return doc


def host_allowed(host: str, policy: dict[str, Any]) -> bool:
    """Exact or dot-suffix match against the allow list; empty list denies all."""
    h = (host or '').lower().rstrip('.')
    if not h:
        return False
    for entry in policy.get('allow_domains', []):
        d = entry.lower().rstrip('.')
        if not d:
            continue
        if h == d or h.endswith('.' + d):
            return True
    return False


def check_destination(url: str, policy: dict[str, Any] | None = None) -> str:
    """Full gateway check: transport policy (egress) + destination allow list.

    Returns the normalized host on success; raises on any failure.
    Never includes query strings or userinfo in error text.
    """
    pol = policy if policy is not None else load_policy()
    parts = egress._require_policy(url)  # https/443/no-userinfo, raises EgressError
    host = (parts.hostname or '').lower().rstrip('.')
    if not host_allowed(host, pol):
        raise EgressPolicyDenied(f'destination_not_allowed:{host}')
    return host


def _strip_url_for_error(url: str) -> str:
    """Host-only rendering for messages (query may hold API keys)."""
    try:
        return (urlparse(url).hostname or 'invalid').lower()
    except (ValueError, TypeError):
        return 'invalid'


def audit_decision(audit_path: Path, decision: str, host: str, reason: str = '',
                   byte_count: int = 0) -> None:
    """Append one JSON audit record (no URLs, no query strings, no secrets)."""
    record = {
        'ts': _dt.datetime.now(_dt.UTC).isoformat(),
        'decision': decision,
        'host': host[:253],
        'reason': reason[:200],
        'bytes': int(byte_count),
    }
    audit_path.parent.mkdir(parents=True, exist_ok=True)
    with audit_path.open('a', encoding='utf-8') as fh:
        fh.write(json.dumps(record, separators=(',', ':')) + '\n')


def fetch(url: str, *, policy: dict[str, Any] | None = None,
          audit_path: Path | None = None, timeout: float = 20.0,
          opener=egress.urlopen) -> tuple[int, bytes, str]:
    """Policy-checked, transport-enforced, bounded, audited fetch."""
    audit = audit_path or DEFAULT_AUDIT
    try:
        host = check_destination(url, policy)
    except (EgressPolicyDenied, egress.EgressError) as exc:
        reason = str(exc)
        # EgressError text is already host/type only; strip anything after '?'
        reason = reason.split('?')[0][:200]
        host = _strip_url_for_error(url)
        audit_decision(audit, 'deny', host, reason)
        raise
    import urllib.error
    try:
        with opener(url, timeout=timeout) as resp:
            body = resp.read(MAX_RESPONSE_BYTES + 1)
            status = int(getattr(resp, 'status', 200) or 200)
            ctype = (resp.headers.get('Content-Type', '') if resp.headers else '')[:100]
    except urllib.error.HTTPError as upstream:
        # Proxy the upstream status (404/403/…) instead of masking it as 502;
        # the transport rules already applied to this exchange.
        try:
            body = upstream.read(MAX_RESPONSE_BYTES + 1)
        except OSError:
            body = b''
        ctype = (upstream.headers.get('Content-Type', '') if upstream.headers else '')[:100]
        audit_decision(audit, 'upstream_status', host, f'http_{upstream.code}', len(body))
        if len(body) > MAX_RESPONSE_BYTES:
            audit_decision(audit, 'deny', host, 'response_too_large', len(body))
            raise EgressPolicyDenied('response_too_large')
        return int(upstream.code), body, ctype
    except egress.EgressError as exc:
        audit_decision(audit, 'transport_deny', host, str(exc).split('?')[0][:200])
        raise
    if len(body) > MAX_RESPONSE_BYTES:
        audit_decision(audit, 'deny', host, 'response_too_large', len(body))
        raise EgressPolicyDenied('response_too_large')
    audit_decision(audit, 'allow', host, '', len(body))
    return status, body, ctype


class _GatewayHandler(BaseHTTPRequestHandler):
    server_version = 'ExamHubEgressGateway/1.0'
    policy: ClassVar[dict[str, Any]] = {}
    audit_path: ClassVar[Path] = DEFAULT_AUDIT
    token: ClassVar[str] = ''

    def log_message(self, fmt: str, *args) -> None:  # default http.server logging off
        return

    def _send(self, code: int, body: bytes, ctype: str = 'text/plain; charset=utf-8') -> None:
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == '/healthz':
            self._send(200, b'ok')
        else:
            self._send(404, b'not found')

    def do_POST(self) -> None:
        if self.path != '/fetch':
            self._send(404, b'not found')
            return
        if self.token:
            auth = self.headers.get('Authorization', '')
            if auth != f'Bearer {self.token}':
                audit_decision(self.audit_path, 'deny', 'gateway', 'bad_or_missing_token')
                self._send(401, b'unauthorized')
                return
        try:
            length = int(self.headers.get('Content-Length', '0') or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > 8192:
            self._send(400, b'bad request')
            return
        try:
            payload = json.loads(self.rfile.read(length).decode('utf-8'))
            url = payload.get('url') if isinstance(payload, dict) else None
        except (ValueError, UnicodeDecodeError):
            url = None
        if not isinstance(url, str) or not url:
            self._send(400, b'bad request')
            return
        try:
            status, body, ctype = fetch(url, policy=self.policy, audit_path=self.audit_path)
        except EgressPolicyDenied:
            self._send(403, b'destination not allowed by egress policy')
            return
        except egress.EgressError:
            self._send(502, b'egress transport failure (fail-closed)')
            return
        except (OSError, ValueError):
            audit_decision(self.audit_path, 'deny', _strip_url_for_error(url), 'gateway_error')
            self._send(502, b'gateway error (fail-closed)')
            return
        self._send(status, body, ctype or 'application/octet-stream')


def serve(policy_path: Path | None = None, listen: str = '127.0.0.1', port: int = 8788,
          audit_path: Path | None = None, token: str | None = None,
          server_cls=ThreadingHTTPServer) -> ThreadingHTTPServer:
    """Build a ready-to-run gateway server (fail-closed at construction)."""
    policy = load_policy(policy_path)  # raises EgressPolicyDenied if invalid
    audit = audit_path or DEFAULT_AUDIT
    resolved_token = token if token is not None else os.environ.get('EGRESS_GATEWAY_TOKEN', '')

    class Handler(_GatewayHandler):
        pass

    Handler.policy = policy
    Handler.audit_path = audit
    Handler.token = resolved_token
    httpd = server_cls((listen, port), Handler)
    return httpd


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Exam Update Hub egress gateway')
    parser.add_argument('--policy', type=Path, default=DEFAULT_POLICY)
    parser.add_argument('--listen', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8788)
    parser.add_argument('--audit', type=Path, default=DEFAULT_AUDIT)
    args = parser.parse_args(argv)
    try:
        httpd = serve(policy_path=args.policy, listen=args.listen, port=args.port,
                      audit_path=args.audit)
    except EgressPolicyDenied as exc:
        print(f'GATEWAY REFUSED TO START (fail-closed): {exc}', file=sys.stderr)
        return 2
    print(f'egress gateway listening on {args.listen}:{args.port} '
          f'(allow={len(load_policy(args.policy).get("allow_domains", []))} domains)')
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
