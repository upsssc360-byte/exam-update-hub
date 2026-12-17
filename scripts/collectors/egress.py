"""Controlled-egress transport for every collector HTTP call (Phase 12).

Fail-closed policy enforced in-process before any socket is opened:

1. ``https`` scheme only, port 443 only, no userinfo in the URL.
2. One DNS resolution per request; EVERY returned A/AAAA address must be a
   global public unicast address. Loopback, RFC1918, link-local, CGNAT,
   documentation/TEST-NET, reserved, unspecified and multicast addresses are
   rejected; IPv4-mapped IPv6 is unwrapped and checked as IPv4. Mixed
   public/private answers are rejected wholesale (poisoned-DNS defense).
3. The TCP connection is pinned to the validated address; the hostname is
   used only for TLS SNI and certificate verification, so DNS changes
   between validation and connect cannot move the socket (rebinding TOCTOU).
4. Redirects follow one hop at a time with the same validation on every hop
   (max 5). https->http downgrade or any policy failure aborts the chain.
5. Caller-supplied TLS contexts must keep certificate and hostname
   verification enabled.
6. Plain http is denied at the handler layer even if a caller bypasses the
   pre-check; environment proxy variables are ignored.
7. Policy and transport failures raise :class:`EgressError`, a subclass of
   ``urllib.error.URLError`` so existing ``URLError`` handling keeps
   working. Error text carries host/type only — never full URLs (query
   strings may contain API keys).

Scope honesty: this is in-process transport enforcement, not an OS/firewall
or proxy boundary. Hosted network-level egress control and independently
witnessed network tests remain a separate BLOCKED release gate
(``docs/FINAL_SECURITY_RELEASE_GATE.md``). The collection hard hold
(:mod:`scripts.collectors.network_hold`) remains the outer gate and is
unchanged by this module.
"""

from __future__ import annotations

import http.client
import ipaddress
import socket
import ssl
import urllib.error
import urllib.parse
import urllib.request

__all__ = ['MAX_REDIRECTS', 'EgressError', 'urlopen']

MAX_REDIRECTS = 5
ALLOWED_PORT = 443


class EgressError(urllib.error.URLError):
    """Controlled-egress policy violation or fail-closed transport failure."""


def _reject(reason: str) -> EgressError:
    # Host/type only: never include path or query (API keys live in queries).
    return EgressError(f'egress_{reason}')


def _require_policy(url: str) -> urllib.parse.SplitResult:
    try:
        parts = urllib.parse.urlsplit(url)
        port = parts.port  # raises ValueError for malformed ports
    except ValueError as exc:  # pragma: no cover - defensive
        raise _reject('url_malformed') from exc
    if parts.scheme != 'https':
        raise _reject(f'scheme_rejected:{parts.scheme or "none"}')
    if parts.username is not None or parts.password is not None:
        raise _reject('userinfo_rejected')
    if not parts.hostname:
        raise _reject('host_missing')
    if port not in (None, ALLOWED_PORT):
        raise _reject(f'port_rejected:{port}')
    return parts


def _resolve_public(host: str, port: int = ALLOWED_PORT) -> str:
    """Resolve once; every answer must be public unicast. Returns pinned IP."""
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise _reject(f'dns_failed:{host}') from exc
    except (UnicodeError, ValueError) as exc:
        raise _reject(f'dns_invalid:{host}') from exc
    pinned: list[str] = []
    for _family, _kind, _proto, _canon, sockaddr in infos:
        raw = sockaddr[0].split('%', 1)[0]
        try:
            ip = ipaddress.ip_address(raw)
        except ValueError as exc:
            raise _reject(f'address_unparsable:{host}') from exc
        if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
            ip = ip.ipv4_mapped
        if not ip.is_global or ip.is_multicast:
            # Rejects loopback/private/link-local/CGNAT/TEST-NET/reserved/
            # unspecified/mapped-v4 and multicast answers, mixed or not.
            raise _reject(f'address_rejected:{host}:{ip}')
        pinned.append(str(ip))
    if not pinned:
        raise _reject(f'no_address:{host}')
    return pinned[0]


class _PinnedHTTPSConnection(http.client.HTTPSConnection):
    """HTTPS connection that dials the pre-validated IP, not the hostname."""

    def __init__(self, host: str, port: int | None = None, *,
                 pinned_ip: str, context: ssl.SSLContext | None = None,
                 timeout: float | None = None) -> None:
        super().__init__(host, port, timeout=timeout,
                         context=context or ssl.create_default_context())
        self._pinned_ip = pinned_ip

    def connect(self) -> None:
        sock = socket.create_connection(
            (self._pinned_ip, self.port or ALLOWED_PORT), self.timeout,
            source_address=self.source_address)
        if self._tunnel_host:  # proxies are disabled; belt-and-braces
            sock.close()
            raise EgressError('egress_tunnel_denied')
        # Connected-peer binding: the kernel socket must actually terminate on
        # the validated address. Anything else (route rewrite, transparent
        # proxy, socket substitution) aborts before TLS.
        try:
            peer_ip = sock.getpeername()[0]
        except OSError as exc:
            sock.close()
            raise EgressError(f'peer_unverifiable:{self.host}') from exc
        try:
            peer_matches = ipaddress.ip_address(peer_ip) == ipaddress.ip_address(self._pinned_ip)
        except ValueError:
            peer_matches = False
        if not peer_matches:
            sock.close()
            raise EgressError(f'peer_mismatch:{self.host}')
        self.sock = self._context.wrap_socket(sock, server_hostname=self.host)


class _PinnedHTTPSHandler(urllib.request.HTTPSHandler):
    """Resolve+validate per request, then hand the pin to the connection."""

    def __init__(self, context: ssl.SSLContext | None = None) -> None:
        super().__init__(context=context or ssl.create_default_context())

    def https_open(self, req: urllib.request.Request):
        parts = _require_policy(req.full_url)
        pinned_ip = _resolve_public(parts.hostname, ALLOWED_PORT)
        return self.do_open(
            _PinnedHTTPSConnection, req,
            pinned_ip=pinned_ip, context=self._context)


class _DenyPlainHTTPHandler(urllib.request.HTTPHandler):
    """Any plain-http attempt that reaches transport is refused."""

    def http_open(self, req: urllib.request.Request):
        raise _reject('plain_http_denied')


class _GuardRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Re-run the full policy on every redirect hop; bounded chain."""

    def __init__(self, allow: bool = True) -> None:
        self._allow = allow
        self._hops = 0

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not self._allow:
            raise _reject('redirect_denied')
        self._hops += 1
        if self._hops > MAX_REDIRECTS:
            raise _reject(f'redirect_limit:{MAX_REDIRECTS}')
        redirected = super().redirect_request(req, fp, code, msg, headers, newurl)
        if redirected is None:
            return None
        parts = _require_policy(redirected.full_url)
        # Fresh validation of the next hop (may be a different host).
        _resolve_public(parts.hostname, ALLOWED_PORT)
        return redirected


def urlopen(target, *, timeout=socket._GLOBAL_DEFAULT_TIMEOUT, data=None,
            context: ssl.SSLContext | None = None,
            allow_redirects: bool = True):
    """Policy-enforced replacement for ``urllib.request.urlopen``."""
    req = target if isinstance(target, urllib.request.Request) \
        else urllib.request.Request(target, data=data)
    _require_policy(req.full_url)
    if context is not None and (
            context.verify_mode != ssl.CERT_REQUIRED
            or not context.check_hostname):
        raise _reject('tls_verification_disabled')
    if timeout is not None:
        req.timeout = timeout
    opener = urllib.request.build_opener(
        _PinnedHTTPSHandler(context=context),
        _DenyPlainHTTPHandler(),
        _GuardRedirectHandler(allow=allow_redirects),
        urllib.request.ProxyHandler({}),  # ignore http_proxy/https_proxy env
    )
    try:
        return opener.open(req, timeout=timeout)
    except EgressError:
        raise
    except urllib.error.HTTPError:
        raise
    except (urllib.error.URLError, OSError, http.client.HTTPException) as exc:
        raise EgressError(
            f'egress_transport_failed:{type(exc).__name__}') from exc
