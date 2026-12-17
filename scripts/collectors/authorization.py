"""Fail-closed source-authorization gate (Phase 19).

Layering (outermost first):
  1. network_hold.require_source_collection_ready() — non-configurable hard hold,
     always raises until independently verified controlled egress + rights exist.
  2. require_collection_authorized() (this module) — per-source authorization
     against config/source_authorization_register.yaml. Survives independently of
     the hold so that, if the hold is ever lifted in an authorized phase, no source
     can be collected unless its register entry is explicitly approved with
     evidence, a verified canonical domain, an allowed method and a future
     review/expiry date.

Fail-closed semantics: missing register, malformed register, unsupported version,
unknown source, missing/blank fields, domain mismatch, non-approved status,
expired/review-due dates and disallowed methods all DENY. Exceptions never
contain credentials (the register holds none).
"""
from __future__ import annotations

import datetime as _dt
from pathlib import Path
from typing import Any

import yaml

REGISTER_PATH = Path(__file__).resolve().parents[2] / 'config' / 'source_authorization_register.yaml'
SUPPORTED_VERSIONS = {1}
APPROVED = 'approved'


class SourceAuthorizationDenied(Exception):
    """Raised when source authorization cannot be established (fail-closed)."""


def _deny(reason: str) -> None:
    raise SourceAuthorizationDenied(f'SOURCE_AUTHORIZATION_DENIED:{reason}')


def load_register(path: Path | None = None) -> dict[str, Any]:
    """Parse and validate the register. Any problem -> deny (fail-closed)."""
    p = path or REGISTER_PATH
    try:
        raw = p.read_text(encoding='utf-8')
    except OSError:
        _deny('REGISTER_UNAVAILABLE')
    try:
        doc = yaml.safe_load(raw)
    except yaml.YAMLError:
        _deny('REGISTER_MALFORMED')
    if not isinstance(doc, dict):
        _deny('REGISTER_MALFORMED')
    if doc.get('version') not in SUPPORTED_VERSIONS:
        _deny('REGISTER_VERSION_UNSUPPORTED')
    if doc.get('register_policy') != 'fail_closed':
        _deny('REGISTER_POLICY_NOT_FAIL_CLOSED')
    sources = doc.get('sources')
    if not isinstance(sources, list) or not sources:
        _deny('REGISTER_EMPTY')
    for entry in sources:
        if not isinstance(entry, dict) or not isinstance(entry.get('id'), str) or not entry['id']:
            _deny('REGISTER_ENTRY_INVALID')
    return doc


def _find_entry(reg: dict[str, Any], source_id: str | None, url: str | None) -> dict[str, Any] | None:
    by_id = {e['id']: e for e in reg['sources']}
    if source_id is not None:
        return by_id.get(source_id)
    if url is not None:
        import urllib.parse
        host = (urllib.parse.urlparse(url).hostname or '').lower().rstrip('.')
        matches = []
        for e in reg['sources']:
            dom = (e.get('canonical_domain') or '').lower().rstrip('.')
            if dom and (host == dom or host.endswith('.' + dom)):
                matches.append(e)
        if len(matches) == 1:
            return matches[0]
        return None  # zero or ambiguous matches deny
    return None


def _host_matches(url: str, canonical_domain: str) -> bool:
    import urllib.parse
    host = (urllib.parse.urlparse(url).hostname or '').lower().rstrip('.')
    dom = canonical_domain.lower().rstrip('.')
    return bool(host) and bool(dom) and (host == dom or host.endswith('.' + dom))


def authorize(
    source_id: str | None = None,
    url: str | None = None,
    method: str = 'https_fetch',
    *,
    register_path: Path | None = None,
    today: _dt.date | None = None,
) -> dict[str, Any]:
    """Return the approved entry or raise SourceAuthorizationDenied.

    Requires: approval_status == approved, canonical_domain verified and matching
    the requested URL host (when a URL is given), allowed_method covering
    ``method``, evidence_location present, and review_expiry a real date strictly
    in the future.
    """
    if source_id is None and url is None:
        _deny('NO_SOURCE_CONTEXT')
    reg = load_register(register_path)
    entry = _find_entry(reg, source_id, url)
    if entry is None:
        _deny('SOURCE_NOT_REGISTERED')
    if entry.get('approval_status') != APPROVED:
        _deny('NOT_APPROVED')
    canonical = entry.get('canonical_domain')
    if not isinstance(canonical, str) or not canonical.strip():
        _deny('CANONICAL_DOMAIN_MISSING')
    if url is not None and not _host_matches(url, canonical):
        _deny('DOMAIN_MISMATCH')
    allowed = entry.get('allowed_method')
    if not isinstance(allowed, str) or not allowed.strip() or allowed != method:
        _deny('METHOD_NOT_ALLOWED')
    if not isinstance(entry.get('evidence_location'), str) or not entry['evidence_location'].strip():
        _deny('EVIDENCE_MISSING')
    expiry = entry.get('review_expiry')
    try:
        expiry_date = _dt.date.fromisoformat(str(expiry))
    except (TypeError, ValueError):
        _deny('REVIEW_EXPIRY_MISSING_OR_INVALID')
    ref = today or _dt.date.today()
    if expiry_date <= ref:
        _deny('REVIEW_EXPIRED')
    if entry.get('approval_status') == 'revoked':  # pragma: no cover - caught by NOT_APPROVED
        _deny('REVOKED')
    return entry


def require_collection_authorized(
    source_id: str | None = None,
    url: str | None = None,
    method: str = 'https_fetch',
    *,
    register_path: Path | None = None,
    today: _dt.date | None = None,
) -> dict[str, Any]:
    """Collection-time enforcement point. Deny -> SourceAuthorizationDenied.

    Returns the approved register entry on success."""
    return authorize(source_id=source_id, url=url, method=method, register_path=register_path, today=today)


def register_status_summary(register_path: Path | None = None) -> dict[str, Any]:
    """Value-free summary for dashboards/status endpoints (no evidence contents)."""
    try:
        reg = load_register(register_path)
    except SourceAuthorizationDenied as exc:
        return {'available': False, 'reason': str(exc).split(':')[-1], 'approved': 0, 'total': 0}
    counts: dict[str, int] = {}
    for e in reg['sources']:
        st = str(e.get('approval_status'))
        counts[st] = counts.get(st, 0) + 1
    return {'available': True, 'total': len(reg['sources']), 'approved': counts.get(APPROVED, 0), 'by_status': counts}
