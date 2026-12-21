"""Disabled collector registrations for the national/Hindi-belt portal expansion.

The canonical registry is ``config/source_expansion/national_portal_expansion.yaml``.
Every expansion source is DISABLED and collection is
BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW pending independent rights review,
controlled-egress enablement and separate activation approval.

This module never performs network I/O. ``collect_expansion_portals`` returns no
notices and records a per-source blocked reason without constructing any
request. Official ownership or HTTP availability is never collection permission.
"""
from __future__ import annotations

import datetime as _dt
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from scripts.collectors import authorization, network_hold
from scripts.collectors.official_sites import CollectedNotice, parse_anchor_notices

ROOT = Path(__file__).resolve().parents[2]
EXPANSION_YAML_PATH = ROOT / 'config' / 'source_expansion' / 'national_portal_expansion.yaml'
COLLECTION_HOLD_STATUS = 'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW'
OPERATIONAL_STATUS = 'DISABLED'
RIGHTS_REVIEW_STATUS = 'pending_independent_review'
ADAPTER_STATUS = 'not_registered_collection_blocked'

# Canonical category badge -> canonical event label (config registry mapping).
COLLECTION_CATEGORY_TO_EVENT_LABEL = {
    'recruitment_announcement': 'RECRUITMENT_ANNOUNCEMENT',
    'admit_card': 'ADMIT_CARD',
    'result': 'RESULT',
    'official_clarification': 'OTHER_IMPORTANT_UPDATE',
}


class ExpansionCollectionBlocked(RuntimeError):
    """Raised when collection is requested for a disabled expansion source."""


@dataclass(frozen=True)
class ExpansionEndpoint:
    url: str | None
    status: str
    reason: str | None


@dataclass(frozen=True)
class ExpansionCollectorRegistration:
    """Disabled, collection-blocked registration for one expansion record."""

    source_id: str
    short_name: str
    organization: str
    record_type: str
    group: str
    parent_authority_id: str | None
    official_domain: str
    homepage_url: str | None
    tier: int
    verification_status: str
    operational_status: str
    collection_status: str
    rights_review_status: str
    parser_status: str
    adapter_status: str
    parser_adapter: str | None
    collection_enabled: bool
    endpoints: tuple[tuple[str, ExpansionEndpoint], ...]

    @property
    def verified_endpoints(self) -> tuple[str, ...]:
        return tuple(k for k, ep in self.endpoints if ep.url is not None and ep.status == 'VERIFIED')


@dataclass(frozen=True)
class ExpansionCollectionBlock:
    """Per-source reason no request was made."""

    source_id: str
    status: str
    reason: str
    attempted_requests: int = 0


@dataclass(frozen=True)
class ExpansionCollectionResult:
    notices: tuple[CollectedNotice, ...]
    blocks: tuple[ExpansionCollectionBlock, ...]
    attempted_requests: int = 0


def load_expansion_registry(path: Path | None = None) -> dict[str, Any]:
    """Load the canonical registry YAML; malformed input fails closed."""
    source = path or EXPANSION_YAML_PATH
    try:
        raw = source.read_text(encoding='utf-8')
    except OSError as exc:
        raise ExpansionCollectionBlocked('EXPANSION_REGISTRY_UNAVAILABLE') from exc
    try:
        doc = yaml.safe_load(raw)
    except yaml.YAMLError as exc:
        raise ExpansionCollectionBlocked('EXPANSION_REGISTRY_MALFORMED') from exc
    if not isinstance(doc, dict) or not isinstance(doc.get('sources'), list):
        raise ExpansionCollectionBlocked('EXPANSION_REGISTRY_MALFORMED')
    return doc


def _registrations_from_doc(doc: dict[str, Any]) -> tuple[ExpansionCollectorRegistration, ...]:
    records: list[ExpansionCollectorRegistration] = []
    for source in doc['sources']:
        endpoints = source.get('endpoints')
        if not isinstance(endpoints, dict):
            raise ExpansionCollectionBlocked('EXPANSION_REGISTRY_MALFORMED')
        parsed_endpoints = tuple(
            (
                key,
                ExpansionEndpoint(
                    url=value.get('url'),
                    status=str(value.get('status', 'UNVERIFIED')),
                    reason=value.get('reason'),
                ),
            )
            for key, value in endpoints.items()
        )
        records.append(ExpansionCollectorRegistration(
            source_id=str(source['id']),
            short_name=str(source['short_name']),
            organization=str(source['organization']),
            record_type=str(source['record_type']),
            group=str(source['group']),
            parent_authority_id=source.get('parent_authority_id'),
            official_domain=str(source['official_domain']),
            homepage_url=source.get('homepage_url'),
            tier=int(source['tier']),
            verification_status=str(source['verification_status']),
            operational_status=str(source['operational_status']),
            collection_status=str(source['collection_status']),
            rights_review_status=str(source['rights_review_status']),
            parser_status=str(source['parser_status']),
            adapter_status=str(source['adapter_status']),
            parser_adapter=source.get('parser_adapter'),
            # Registry presence never enables collection. Fail closed even if a
            # future YAML edit tried to flip a flag.
            collection_enabled=False,
            endpoints=parsed_endpoints,
        ))
    return tuple(records)


def expansion_collector_registrations(
    path: Path | None = None,
) -> tuple[ExpansionCollectorRegistration, ...]:
    """Return frozen, all-disabled registrations for every expansion record."""
    return _registrations_from_doc(load_expansion_registry(path))


def get_expansion_registration(
    source_id: str,
    path: Path | None = None,
) -> ExpansionCollectorRegistration | None:
    for record in expansion_collector_registrations(path):
        if record.source_id == source_id:
            return record
    return None


def expansion_authorization_denial(
    source_id: str,
    *,
    register_path: Path | None = None,
    today: _dt.date | None = None,
) -> str:
    """Return the fail-closed authorization denial code for an expansion source.

    The authorization register is evaluated directly here (independent of the
    non-configurable hard hold) so the per-source denial stays explicit.
    """
    record = get_expansion_registration(source_id)
    if record is None:
        return 'SOURCE_NOT_REGISTERED'
    try:
        authorization.require_collection_authorized(
            source_id=source_id,
            url=record.homepage_url,
            method='https_fetch',
            register_path=register_path,
            today=today,
        )
    except authorization.SourceAuthorizationDenied as exc:
        return str(exc).rsplit(':', 1)[-1]
    return 'AUTHORIZED_UNEXPECTEDLY'


def require_expansion_collection_authorized(
    source_id: str,
    url: str | None = None,
    method: str = 'https_fetch',
    *,
    register_path: Path | None = None,
    today: _dt.date | None = None,
) -> dict[str, Any]:
    """Collection-time gate for an expansion source (always fails closed today).

    Layering: hard network hold first, then per-source authorization, then the
    registry's disabled/collection-blocked state. Any failure raises.
    """
    record = get_expansion_registration(source_id)
    if record is None:
        raise ExpansionCollectionBlocked(f'EXPANSION_COLLECTION_BLOCKED:{source_id}:SOURCE_NOT_REGISTERED')
    network_hold.require_source_collection_ready()
    authorization.require_collection_authorized(
        source_id=source_id,
        url=url or record.homepage_url,
        method=method,
        register_path=register_path,
        today=today,
    )
    # Defense in depth: even an approved register entry is not enough while
    # the registry record itself is disabled/collection-blocked.
    raise ExpansionCollectionBlocked(
        f'EXPANSION_COLLECTION_BLOCKED:{source_id}:{record.collection_status}'
    )


def collect_expansion_portals(
    source_ids: list[str] | tuple[str, ...] | None = None,
    *,
    fetcher: Any = None,
) -> ExpansionCollectionResult:
    """Fail-closed expansion collection: never issues a request.

    ``fetcher`` is accepted only to document that callers cannot inject a
    transport; it is never called. Returns no notices and one block per source.
    """
    del fetcher  # never invoked; there is no network path for disabled sources
    registry = {r.source_id: r for r in expansion_collector_registrations()}
    requested = list(source_ids) if source_ids is not None else list(registry)
    blocks: list[ExpansionCollectionBlock] = []
    for source_id in requested:
        record = registry.get(source_id)
        if record is None:
            blocks.append(ExpansionCollectionBlock(
                source_id=source_id,
                status=COLLECTION_HOLD_STATUS,
                reason='EXPANSION_SOURCE_UNKNOWN',
            ))
            continue
        denial = expansion_authorization_denial(source_id)
        blocks.append(ExpansionCollectionBlock(
            source_id=source_id,
            status=COLLECTION_HOLD_STATUS,
            reason=f'{record.collection_status};AUTHORIZATION={denial};OPERATIONAL={record.operational_status}',
        ))
    return ExpansionCollectionResult(notices=(), blocks=tuple(blocks), attempted_requests=0)


def parse_expansion_fixture_html(
    source_id: str,
    html: str,
    *,
    base_url: str | None = None,
    limit: int = 6,
) -> list[CollectedNotice]:
    """Offline fixture-only parsing using the existing anchor adapter.

    Only for offline tests/fixtures. Never fetches anything and does not bind a
    parser to a source: ``adapter_status`` stays
    ``not_registered_collection_blocked`` until reviewed binding.
    """
    record = get_expansion_registration(source_id)
    if record is None:
        raise ExpansionCollectionBlocked(f'EXPANSION_FIXTURE_UNKNOWN_SOURCE:{source_id}')
    url = base_url or record.homepage_url
    if not record.homepage_url or not url:
        raise ExpansionCollectionBlocked(f'EXPANSION_FIXTURE_NO_VERIFIED_HOMEPAGE:{source_id}')
    return parse_anchor_notices(
        html,
        source_id=record.source_id,
        organization=record.short_name,
        base_url=url,
        limit=limit,
    )


def canonical_event_mapping(path: Path | None = None) -> dict[str, str]:
    doc = load_expansion_registry(path)
    mapping = doc.get('canonical_event_mapping')
    if not isinstance(mapping, dict):
        raise ExpansionCollectionBlocked('EXPANSION_REGISTRY_MALFORMED')
    return {str(k): str(v) for k, v in mapping.items()}


def canonical_lifecycle_states(path: Path | None = None) -> tuple[str, ...]:
    doc = load_expansion_registry(path)
    states = doc.get('canonical_lifecycle_states')
    if not isinstance(states, list):
        raise ExpansionCollectionBlocked('EXPANSION_REGISTRY_MALFORMED')
    return tuple(str(s) for s in states)


def map_expansion_event(event_label: str, path: Path | None = None) -> str:
    """Resolve a canonical event label to its canonical event code (fail closed)."""
    try:
        return canonical_event_mapping(path)[event_label]
    except KeyError as exc:
        raise ValueError(f'UNKNOWN_CANONICAL_EVENT_LABEL:{event_label}') from exc


def notice_to_canonical_event(notice: CollectedNotice, path: Path | None = None) -> str:
    """Map a collected notice category to the canonical event code."""
    label = COLLECTION_CATEGORY_TO_EVENT_LABEL.get(notice.category, 'OTHER_IMPORTANT_UPDATE')
    return map_expansion_event(label, path)
