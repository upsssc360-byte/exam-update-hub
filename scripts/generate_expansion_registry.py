#!/usr/bin/env python3
"""Generate the expansion runtime registry + additive SQL from the canonical YAML.

The canonical YAML (config/source_expansion/national_portal_expansion.yaml) is the
single source of truth. Generated outputs are deterministic and checked in CI with
``python scripts/generate_expansion_registry.py --check`` (via the validator).
No network access, no database access and no source activation occur here.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]
YAML_PATH = ROOT / 'config' / 'source_expansion' / 'national_portal_expansion.yaml'
TS_PATH = ROOT / 'apps' / 'cloudflare' / 'src' / 'live' / 'expansion_portals.ts'
SQL_PATH = ROOT / 'apps' / 'cloudflare' / 'migrations' / '0031_national_portal_expansion.sql'

ENDPOINT_KEYS = (
    'recruitment', 'notice', 'admit_card', 'exam_city', 'answer_key',
    'result', 'calendar', 'corrigendum', 'candidate',
)
ENDPOINT_STATUSES = ('VERIFIED', 'PARTIALLY_VERIFIED', 'UNVERIFIED')
VERIFICATION_STATUSES = ('VERIFIED', 'PARTIALLY_VERIFIED', 'UNVERIFIED', 'BLOCKED')
PAGE_RENDER_MODES = ('static_html', 'dynamic_server', 'js_spa', 'unknown')
DB_VERIFICATION_STATUS = {
    'VERIFIED': 'PARTIAL',
    'PARTIALLY_VERIFIED': 'PARTIAL',
    'UNVERIFIED': 'UNVERIFIED',
    'BLOCKED': 'PENDING_ACCESS',
}
DB_JURISDICTION = {
    'central': 'central',
    'uttar_pradesh': 'uttar_pradesh',
    'bihar': 'bihar',
}
SOURCE_KEY_ORDER = (
    'id', 'short_name', 'record_type', 'group', 'parent_authority_id',
    'organization', 'source_category', 'categories', 'jurisdiction',
    'official_domain', 'allowed_subdomains', 'homepage_url',
    'verification_status', 'verification_reason', 'verification_date',
    'verified_at', 'evidence_url', 'verification_method', 'verification_client',
    'http_status', 'page_title', 'access_restrictions', 'rights_review_status',
    'operational_status', 'collection_status', 'parser_status', 'adapter_status',
    'parser_adapter', 'tier', 'page_render_mode', 'endpoints',
    'verified_auxiliary_urls', 'observed_redirect_url',
    'duplicate_reconciliation', 'notes',
)
RECONCILIATION_KEY_ORDER = (
    'existing_planning_ids', 'existing_intelligence_ids',
    'existing_runtime_portal_ids', 'existing_collector_spec_ids',
    'existing_auth_register_entry', 'action', 'notes',
)


def load_registry(path: Path = YAML_PATH) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding='utf-8'))
    if not isinstance(data, dict):
        raise TypeError('expansion registry must be a YAML mapping')
    if not isinstance(data.get('sources'), list):
        raise TypeError('expansion registry requires a sources list')
    return data


def _ordered_source(source: dict[str, Any]) -> dict[str, Any]:
    missing = [key for key in SOURCE_KEY_ORDER if key not in source]
    extra = [key for key in source if key not in SOURCE_KEY_ORDER]
    if missing or extra:
        raise ValueError(f'source {source.get("id")}: key mismatch missing={missing} extra={extra}')
    out: dict[str, Any] = {}
    for key in SOURCE_KEY_ORDER:
        value = source[key]
        if key == 'endpoints':
            if list(value.keys()) != list(ENDPOINT_KEYS):
                raise ValueError(f'source {source["id"]}: endpoint keys/order mismatch')
            out[key] = {
                ep: {
                    'url': value[ep]['url'],
                    'status': value[ep]['status'],
                    'reason': value[ep]['reason'],
                }
                for ep in ENDPOINT_KEYS
            }
        elif key == 'duplicate_reconciliation':
            recon = value
            if list(recon.keys()) != list(RECONCILIATION_KEY_ORDER):
                raise ValueError(f'source {source["id"]}: reconciliation keys mismatch')
            out[key] = {k: recon[k] for k in RECONCILIATION_KEY_ORDER}
        else:
            out[key] = value
    return out


def _json(value: Any, indent: int = 2) -> str:
    return json.dumps(value, ensure_ascii=False, indent=indent)


def build_ts(doc: dict[str, Any]) -> str:
    sources = [_ordered_source(s) for s in doc['sources']]
    metadata = {
        k: v
        for k, v in doc.items()
        if k not in ('sources', 'canonical_event_mapping', 'canonical_lifecycle_states',
                     'monitoring_policy', 'activation_preconditions')
    }
    live_portals = [
        {
            'id': s['id'],
            'org': s['short_name'],
            'url': s['homepage_url'],
            'tier': s['tier'],
            'enabled': False,
        }
        for s in sources
        if s['homepage_url'] is not None
    ]
    lines = [
        '/**',
        ' * AUTO-GENERATED FILE — DO NOT EDIT BY HAND.',
        ' * Source: config/source_expansion/national_portal_expansion.yaml',
        ' * Regenerate: python scripts/generate_expansion_registry.py',
        ' *',
        ' * Registry metadata only. Every expansion source is DISABLED and collection is',
        ' * BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW pending independent rights review,',
        ' * controlled-egress enablement and separate activation approval. Official',
        ' * ownership or HTTP availability is never collection permission.',
        ' */',
        '',
        "export type ExpansionVerificationStatus = 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'UNVERIFIED' | 'BLOCKED';",
        "export type ExpansionOperationalStatus = 'DISABLED';",
        "export type ExpansionEndpointStatus = 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'UNVERIFIED';",
        "export type ExpansionRecordType = 'candidate_authority' | 'supplementary_endpoint';",
        '',
        'export interface ExpansionEndpoint {',
        '  readonly url: string | null;',
        '  readonly status: ExpansionEndpointStatus;',
        '  readonly reason: string | null;',
        '}',
        '',
        'export interface ExpansionAuxiliaryUrl {',
        '  readonly label: string;',
        '  readonly url: string;',
        '  readonly status: string;',
        '  readonly http_status: number | null;',
        '  readonly note: string | null;',
        '}',
        '',
        'export interface ExpansionDuplicateReconciliation {',
        '  readonly existing_planning_ids: readonly string[];',
        '  readonly existing_intelligence_ids: readonly string[];',
        '  readonly existing_runtime_portal_ids: readonly string[];',
        '  readonly existing_collector_spec_ids: readonly string[];',
        '  readonly existing_auth_register_entry: boolean;',
        '  readonly action: string;',
        '  readonly notes: string;',
        '}',
        '',
        'export interface ExpansionSource {',
        '  readonly id: string;',
        '  readonly short_name: string;',
        '  readonly record_type: ExpansionRecordType;',
        '  readonly group: string;',
        '  readonly parent_authority_id: string | null;',
        '  readonly organization: string;',
        '  readonly source_category: string;',
        '  readonly categories: readonly string[];',
        '  readonly jurisdiction: string;',
        '  readonly official_domain: string;',
        '  readonly allowed_subdomains: readonly string[];',
        '  readonly homepage_url: string | null;',
        '  readonly verification_status: ExpansionVerificationStatus;',
        '  readonly verification_reason: string | null;',
        '  readonly verification_date: string;',
        '  readonly verified_at: string;',
        '  readonly evidence_url: string | null;',
        '  readonly verification_method: string;',
        '  readonly verification_client: string;',
        '  readonly http_status: number | null;',
        '  readonly page_title: string | null;',
        '  readonly access_restrictions: readonly string[];',
        '  readonly rights_review_status: string;',
        '  readonly operational_status: ExpansionOperationalStatus;',
        '  readonly collection_status: string;',
        '  readonly parser_status: string;',
        '  readonly adapter_status: string;',
        '  readonly parser_adapter: string | null;',
        '  readonly tier: 1 | 2 | 3;',
        '  readonly page_render_mode: string;',
        '  readonly endpoints: Readonly<Record<string, ExpansionEndpoint>>;',
        '  readonly verified_auxiliary_urls: readonly ExpansionAuxiliaryUrl[];',
        '  readonly observed_redirect_url: string | null;',
        '  readonly duplicate_reconciliation: ExpansionDuplicateReconciliation;',
        '  readonly notes: string;',
        '}',
        '',
        'export interface ExpansionLivePortalSeed {',
        '  readonly id: string;',
        '  readonly org: string;',
        '  readonly url: string;',
        '  readonly tier: 1 | 2 | 3;',
        '  readonly enabled: false;',
        '}',
        '',
        f"export const EXPANSION_REGISTRY_METADATA = {_json(metadata)} as const;",
        '',
        f"export const EXPANSION_EVENT_MAPPING = {_json(doc['canonical_event_mapping'])} as const;",
        '',
        (
            'export const EXPANSION_LIFECYCLE_STATES: readonly string[] = '
            f"{_json(doc['canonical_lifecycle_states'])};"
        ),
        '',
        f"export const EXPANSION_MONITORING_POLICY = {_json(doc['monitoring_policy'])} as const;",
        '',
        (
            'export const EXPANSION_ACTIVATION_PRECONDITIONS: readonly string[] = '
            f"{_json(doc['activation_preconditions'])};"
        ),
        '',
        f'export const EXPANSION_SOURCES: readonly ExpansionSource[] = {_json(sources)};',
        '',
        (
            'export const EXPANSION_LIVE_PORTALS: readonly ExpansionLivePortalSeed[] = '
            f'{_json(live_portals)};'
        ),
        '',
        'export const EXPANSION_SOURCE_BY_ID: ReadonlyMap<string, ExpansionSource> = new Map(',
        '  EXPANSION_SOURCES.map((source) => [source.id, source]),',
        ');',
        '',
    ]
    return '\n'.join(lines)


def _sql_literal(value: Any) -> str:
    if value is None:
        return 'NULL'
    if isinstance(value, bool):
        return '1' if value else '0'
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def _sections_json(source: dict[str, Any]) -> str:
    payload = {
        key: {
            'url': source['endpoints'][key]['url'],
            'status': source['endpoints'][key]['status'],
            'reason': source['endpoints'][key]['reason'],
        }
        for key in ENDPOINT_KEYS
    }
    return json.dumps(payload, ensure_ascii=False, separators=(',', ':'))


def build_sql(doc: dict[str, Any]) -> str:
    sources = [_ordered_source(s) for s in doc['sources']]
    verified_on = str(doc['verified_on'])
    verified_at = f'{verified_on}T00:00:00Z'
    lines = [
        '-- 0031: National & Hindi-belt official portal expansion inventory (registry metadata only).',
        '-- Additive, idempotent, forward-only: INSERT OR IGNORE rows only;',
        '-- no UPDATE/DELETE/REPLACE/DROP/ALTER and no historical migration may be revived or pruned.',
        '-- All expansion source_profiles/live_portals rows are enabled=0 (DISABLED) and are NOT',
        '-- approved for collection; registry/DB presence never permits polling or publishing.',
        '-- Canonical source: config/source_expansion/national_portal_expansion.yaml',
        '',
    ]
    columns = (
        'id, organization, jurisdiction, official_domain, official_homepage, '
        'page_render_mode, extraction_method, verification_status, failure_policy, '
        'degraded_reason, sections_json, last_verified_at, last_successful_verification_at, '
        'enabled, created_at, updated_at'
    )
    for s in sources:
        blocked = s['verification_status'] == 'BLOCKED'
        values = [
            s['id'],
            s['organization'],
            DB_JURISDICTION.get(s['jurisdiction'], 'other_state'),
            s['official_domain'],
            s['homepage_url'],
            s['page_render_mode'],
            'unselected',
            DB_VERIFICATION_STATUS[s['verification_status']],
            'disable_and_reverify',
            None,
            _sections_json(s),
            None if blocked else verified_at,
            None,
            0,
            verified_at,
            verified_at,
        ]
        lines.append(f'INSERT OR IGNORE INTO source_profiles ({columns}) VALUES (')
        lines.append('  ' + ', '.join(_sql_literal(v) for v in values) + ');')
    lines.append('')
    lines.append('-- Disabled live_portal rows for non-blocked expansion records only (homepage evidence required).')
    lines.append('-- Blocked records with no verified homepage never receive a live_portals row.')
    live_columns = 'id, org, url, tier, enabled, updated_at'
    for s in sources:
        if s['homepage_url'] is None:
            continue
        values = [
            s['id'], s['short_name'], s['homepage_url'], s['tier'], 0,
            f'{verified_on}T00:00:00.000Z',
        ]
        lines.append(
            f'INSERT OR IGNORE INTO live_portals ({live_columns}) VALUES ('
            + ', '.join(_sql_literal(v) for v in values)
            + ');'
        )
    lines.append('')
    return '\n'.join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='fail if generated files drift')
    args = parser.parse_args()
    doc = load_registry()
    expected = {TS_PATH: build_ts(doc), SQL_PATH: build_sql(doc)}
    if args.check:
        drifted = []
        for path, content in expected.items():
            actual = path.read_text(encoding='utf-8') if path.exists() else None
            if actual != content:
                drifted.append(str(path.relative_to(ROOT)))
        if drifted:
            print('Generated expansion artifacts are out of date: ' + ', '.join(drifted))
            return 1
        print('Expansion generated artifacts are up to date.')
        return 0
    for path, content in expected.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding='utf-8', newline='\n')
        print(f'wrote {path.relative_to(ROOT)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
