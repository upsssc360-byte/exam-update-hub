#!/usr/bin/env python3
"""Validate the disabled national/Hindi-belt portal expansion registry.

Offline-only structural and regression checks. Never fetches any website and
never writes to any database. Fails closed on missing evidence, count drift,
protected-runtime regression, auth-register approval, or generated-file drift.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))

from generate_expansion_registry import (
    ENDPOINT_KEYS,
    ENDPOINT_STATUSES,
    PAGE_RENDER_MODES,
    SQL_PATH,
    TS_PATH,
    VERIFICATION_STATUSES,
    build_sql,
    build_ts,
    load_registry,
)

ROOT = Path(__file__).resolve().parents[1]
PROTECTED_PORTALS_PATH = ROOT / 'apps' / 'cloudflare' / 'src' / 'live' / 'portals.ts'
AUTH_REGISTER_PATH = ROOT / 'config' / 'source_authorization_register.yaml'
EXPANSION_REGISTRY_FILE = 'config/source_expansion/national_portal_expansion.yaml'
MIGRATIONS_DIR = ROOT / 'apps' / 'cloudflare' / 'migrations'
HISTORICAL_IMMUTABLE_MIGRATIONS = (
    '0024_prune_non_hindi_portals.sql',
    '0026_prune_non_exam_and_fix_urls.sql',
    '0027_remove_archive_urls.sql',
    '0028_add_upessc_portal.sql',
    '0029_update_upessc_apply_url.sql',
    '0030_fix_failing_portals.sql',
)

# Exact protected runtime snapshot (ALL_EXAM_PORTALS in portals.ts) — 30 portals.
PROTECTED_PORTAL_SNAPSHOT: tuple[tuple[str, str, str, int], ...] = (
    ('upsc', 'UPSC', 'https://www.upsc.gov.in/whats-new', 1),
    ('ssc', 'SSC', 'https://ssc.gov.in/home/notice-board', 1),
    ('nta', 'NTA', 'https://nta.ac.in/NoticeBoardArchive', 1),
    ('rrb', 'RRB', 'https://www.rrbcdg.gov.in/', 1),
    ('ibps', 'IBPS', 'https://www.ibps.in/index.php/crp-updates/', 1),
    ('nabard', 'NABARD', 'https://www.nabard.org/careers-notices1.aspx?cid=693&id=26', 1),
    ('fci', 'FCI', 'https://fci.gov.in/', 1),
    ('ctet', 'CTET', 'https://ctet.nic.in/document-category/public-notices/', 1),
    ('epfo', 'EPFO', 'https://pmvbry.epfindia.gov.in/archive-recruitments/', 2),
    ('icar', 'ICAR', 'https://icar.org.in/', 2),
    ('asrb', 'ASRB', 'https://www.asrb.org.in/', 2),
    ('br_bpsc', 'BPSC', 'https://bpsc.bihar.gov.in/', 2),
    ('cg_psc', 'CGPSC', 'https://psc.cg.gov.in/', 2),
    ('hr_psc', 'HPSC', 'https://hpsc.gov.in/', 2),
    ('hr_sssc', 'HSSC', 'https://hssc.gov.in/', 2),
    ('hp_psc', 'HPPSC', 'https://hppsc.hp.gov.in/', 3),
    ('jh_psc', 'JPSC', 'https://www.jpsc.gov.in/', 2),
    ('mp_psc', 'MPPSC', 'https://mppsc.mp.gov.in/', 2),
    ('rj_psc', 'RPSC', 'https://rpsc.rajasthan.gov.in/', 2),
    ('up_psc', 'UPPSC', 'https://uppsc.up.nic.in/', 1),
    ('up_sssc', 'UPSSSC', 'https://upsssc.gov.in/Default.aspx', 1),
    ('up_prpb', 'UPPRPB', 'https://uppbpb.gov.in/home/notice', 1),
    ('up_deled', 'UP D.El.Ed', 'https://updeled.gov.in/DefaultDELED.aspx', 1),
    ('up_essc', 'UPESSC', 'https://apply.upessc.org/', 1),
    ('uk_psc', 'UKPSC', 'https://psc.uk.gov.in/', 2),
    ('dl_dsssb', 'DSSSB', 'https://dsssb.delhi.gov.in/notifications', 2),
    ('supreme_court_india', 'Supreme Court of India', 'https://www.sci.gov.in/recruitments/', 2),
    ('allahabad_high_court', 'Allahabad High Court', 'https://allahabadhighcourt.in/calendar/itemWiseList.jsp?group=7', 2),
    ('patna_high_court', 'Patna High Court', 'https://patnahighcourt.gov.in/notices/recruitments', 2),
    ('delhi_high_court', 'Delhi High Court', 'https://delhihighcourt.nic.in/web/job-openings', 2),
)
ALLOWED_GROUPS = ('hindi_belt', 'other_state', 'banking_psu', 'teaching_national', 'supplementary')
ALLOWED_JURISDICTIONS = {
    'central', 'bihar', 'jammu_and_kashmir', 'jharkhand', 'madhya_pradesh', 'odisha',
    'punjab', 'rajasthan', 'uttarakhand', 'west_bengal', 'uttar_pradesh',
}
ALLOWED_RECORD_TYPES = ('candidate_authority', 'supplementary_endpoint')
ALLOWED_PARSER_STATUSES = {
    'blocked_source_unavailable', 'existing_anchor_parser_candidate_unbound',
    'not_selected_pending_review', 'shell_page_no_static_parser',
}
FORBIDDEN_SOURCE_KEYS = {
    'selector', 'selectors', 'css_selector', 'xpath', 'pdf_pattern', 'pdf_patterns',
    'expected_marker', 'expectedMarker', 'crawl_allowed', 'crawlAllowed',
    'extraction_method', 'extractionMethod', 'evidence_marker',
}
SOURCE_ID_RE = re.compile(r'^[a-z0-9_]{2,64}$')
URL_USERINFO_RE = re.compile(r'^[a-z][a-z0-9+.-]*://[^/@\s]+@', re.IGNORECASE)


def parse_protected_portals(text: str) -> list[tuple[str, str, str, int]]:
    matches = list(re.finditer(r'"id":\s*"([^"]+)"', text))
    parsed: list[tuple[str, str, str, int]] = []
    for index, match in enumerate(matches):
        block = text[match.end(): matches[index + 1].start() if index + 1 < len(matches) else len(text)]
        org = re.search(r'"org":\s*"([^"]+)"', block)
        url = re.search(r'"url":\s*"([^"]+)"', block)
        tier = re.search(r'"tier":\s*(\d)', block)
        if not (org and url and tier):
            raise ValueError(f'incomplete protected portal entry for {match.group(1)}')
        parsed.append((match.group(1), org.group(1), url.group(1), int(tier.group(1))))
    return parsed


def _host(url: str) -> str:
    parsed = urlsplit(url)
    if parsed.scheme != 'https' or parsed.username or parsed.password:
        raise ValueError(f'expected credential-free https URL: {url}')
    host = (parsed.hostname or '').lower().rstrip('.')
    if not host:
        raise ValueError(f'URL has no host: {url}')
    return host


def _host_allowed(host: str, official_domain: str, allowed_subdomains: list[str]) -> bool:
    domain = official_domain.lower().rstrip('.')
    return (
        host == domain
        or host.endswith('.' + domain)
        or host in {s.lower().rstrip('.') for s in allowed_subdomains}
    )


def _check_keys(obj: Any, expected: set[str], where: str, errors: list[str]) -> bool:
    if not isinstance(obj, dict):
        errors.append(f'{where}: expected mapping')
        return False
    actual = set(obj.keys())
    if actual != expected:
        errors.append(f'{where}: keys mismatch missing={sorted(expected - actual)} extra={sorted(actual - expected)}')
        return False
    return True


def _check_source_keys(source: dict[str, Any], where: str, errors: list[str]) -> None:
    forbidden = FORBIDDEN_SOURCE_KEYS.intersection(source)
    if forbidden:
        errors.append(f'{where}: forbidden invented selector/pattern/marker keys: {sorted(forbidden)}')
    # No single-quote escaping issue: check nested endpoint keys too.
    for key, value in source.items():
        if isinstance(value, dict) and key not in ('endpoints', 'duplicate_reconciliation'):
            nested_forbidden = FORBIDDEN_SOURCE_KEYS.intersection(value)
            if nested_forbidden:
                errors.append(f'{where}.{key}: forbidden keys {sorted(nested_forbidden)}')


def validate_registry(doc: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    expected_top = {
        'version', 'expansion_id', 'status', 'verified_on', 'source_count',
        'candidate_authority_count', 'supplementary_endpoint_count', 'group_counts',
        'record_type_counts', 'verification_status_counts', 'operational_status_counts',
        'collection_status_counts', 'tier_counts', 'rights_review_status_counts',
        'protected_runtime_portal_count', 'protected_runtime_portal_source', 'policy',
        'canonical_event_mapping', 'canonical_lifecycle_states', 'monitoring_policy',
        'activation_preconditions', 'sources',
    }
    if not _check_keys(doc, expected_top, 'registry', errors):
        return errors
    sources = doc['sources']
    if not isinstance(sources, list):
        return ['registry.sources must be a list']
    if doc['version'] != 1:
        errors.append('registry.version must be 1')
    if doc['status'] != 'REGISTRY_ONLY_DISABLED_PENDING_AUTHORIZATION':
        errors.append('registry.status must be REGISTRY_ONLY_DISABLED_PENDING_AUTHORIZATION')
    if doc['verified_on'] != '2026-12-24':
        errors.append('registry.verified_on must be 2026-12-24')
    if doc['source_count'] != len(sources):
        errors.append(f'source_count mismatch: {doc["source_count"]} != {len(sources)}')
    if len(sources) != 39:
        errors.append(f'expected 39 sources, found {len(sources)}')

    ids = [s.get('id') for s in sources if isinstance(s, dict)]
    if len(ids) != len(set(ids)):
        errors.append('duplicate source IDs in expansion registry')

    expected_endpoint_keys = set(ENDPOINT_KEYS)
    record_type_counts: dict[str, int] = {}
    group_counts: dict[str, int] = {}
    verification_counts: dict[str, int] = {}
    operational_counts: dict[str, int] = {}
    collection_counts: dict[str, int] = {}
    tier_counts: dict[str, int] = {}
    rights_counts: dict[str, int] = {}

    for index, source in enumerate(sources):
        where = f'sources[{index}]'
        if not isinstance(source, dict):
            errors.append(f'{where}: expected mapping')
            continue
        sid = source.get('id')
        where = f'sources[{index}]({sid})'
        if not isinstance(sid, str) or not SOURCE_ID_RE.match(sid):
            errors.append(f'{where}: invalid source id')
        _check_source_keys(source, where, errors)
        # Core per-source metadata required by the expansion spec.
        required_fields = (
            'id', 'short_name', 'record_type', 'group', 'parent_authority_id',
            'organization', 'source_category', 'categories', 'jurisdiction',
            'official_domain', 'allowed_subdomains', 'homepage_url',
            'verification_status', 'verification_reason', 'verification_date',
            'verified_at', 'evidence_url', 'verification_method',
            'verification_client', 'http_status', 'page_title',
            'access_restrictions', 'rights_review_status', 'operational_status',
            'collection_status', 'parser_status', 'adapter_status', 'parser_adapter',
            'tier', 'page_render_mode', 'endpoints', 'verified_auxiliary_urls',
            'observed_redirect_url', 'duplicate_reconciliation', 'notes',
        )
        missing_fields = [field for field in required_fields if field not in source]
        if missing_fields:
            errors.append(f'{where}: missing fields {missing_fields}')
            continue

        if source['record_type'] not in ALLOWED_RECORD_TYPES:
            errors.append(f'{where}: invalid record_type {source["record_type"]}')
        record_type_counts[source['record_type']] = record_type_counts.get(source['record_type'], 0) + 1
        if source['group'] not in ALLOWED_GROUPS:
            errors.append(f'{where}: invalid group {source["group"]}')
        group_counts[source['group']] = group_counts.get(source['group'], 0) + 1
        if source['tier'] not in (1, 2, 3):
            errors.append(f'{where}: invalid tier {source["tier"]}')
        else:
            tier_counts[str(source['tier'])] = tier_counts.get(str(source['tier']), 0) + 1
        if source['jurisdiction'] not in ALLOWED_JURISDICTIONS:
            errors.append(f'{where}: invalid jurisdiction {source["jurisdiction"]}')
        if source['verification_status'] not in VERIFICATION_STATUSES:
            errors.append(f'{where}: invalid verification_status {source["verification_status"]}')
        verification_counts[source['verification_status']] = verification_counts.get(source['verification_status'], 0) + 1
        if source['operational_status'] != 'DISABLED':
            errors.append(f'{where}: operational_status must be DISABLED')
        operational_counts[source['operational_status']] = operational_counts.get(source['operational_status'], 0) + 1
        if source['collection_status'] != 'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW':
            errors.append(f'{where}: collection_status must be BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW')
        collection_counts[source['collection_status']] = collection_counts.get(source['collection_status'], 0) + 1
        if source['rights_review_status'] != 'pending_independent_review':
            errors.append(f'{where}: rights_review_status must be pending_independent_review')
        rights_counts[source['rights_review_status']] = rights_counts.get(source['rights_review_status'], 0) + 1
        if source['adapter_status'] != 'not_registered_collection_blocked':
            errors.append(f'{where}: adapter_status must be not_registered_collection_blocked')
        if source['parser_status'] not in ALLOWED_PARSER_STATUSES:
            errors.append(f'{where}: invalid parser_status {source["parser_status"]}')
        if source['parser_adapter'] is not None and not isinstance(source['parser_adapter'], str):
            errors.append(f'{where}: parser_adapter must be string or null')
        if source['page_render_mode'] not in PAGE_RENDER_MODES:
            errors.append(f'{where}: invalid page_render_mode {source["page_render_mode"]}')
        if source['verification_date'] not in ('2026-12-21', '2026-12-24'):
            errors.append(f'{where}: verification_date must be 2026-12-21 or 2026-12-24')
        expected_verified_at = f"{source['verification_date']}T00:00:00Z"
        if source['verified_at'] != expected_verified_at:
            errors.append(f'{where}: verified_at must match verification_date')
        if not isinstance(source['notes'], str) or not source['notes'].strip():
            errors.append(f'{where}: notes required for verification evidence context')

        domain = str(source['official_domain']).lower().rstrip('.')
        if not domain or '/' in domain or ':' in domain or ' ' in domain:
            errors.append(f'{where}: invalid official_domain {domain!r}')
        allowed_subdomains = source['allowed_subdomains']
        if not isinstance(allowed_subdomains, list) or not all(isinstance(s, str) for s in allowed_subdomains):
            errors.append(f'{where}: allowed_subdomains must be list of strings')
            allowed_subdomains = []
        for sub in allowed_subdomains:
            sub_clean = sub.lower().rstrip('.')
            if (
                not sub_clean
                or '/' in sub_clean
                or ':' in sub_clean
                or ' ' in sub_clean
                or not all(ch.isalnum() or ch in '.-' for ch in sub_clean)
            ):
                errors.append(f'{where}: invalid allowed subdomain {sub!r}')

        homepage = source['homepage_url']
        if source['verification_status'] == 'BLOCKED':
            if homepage is not None:
                errors.append(f'{where}: BLOCKED source must have homepage_url null')
            if not isinstance(source['verification_reason'], str) or not source['verification_reason'].strip():
                errors.append(f'{where}: BLOCKED source requires verification_reason')
        else:
            if not isinstance(homepage, str):
                errors.append(f'{where}: verified/partial source requires homepage_url')
            else:
                try:
                    host = _host(homepage)
                    if URL_USERINFO_RE.match(homepage) or not _host_allowed(host, domain, allowed_subdomains):
                        errors.append(f'{where}: homepage host {host} not under official_domain {domain}')
                except ValueError as exc:
                    errors.append(f'{where}: {exc}')
            if source['verification_reason'] is not None and not isinstance(source['verification_reason'], str):
                errors.append(f'{where}: verification_reason must be string or null')

        evidence = source['evidence_url']
        if not isinstance(evidence, str):
            errors.append(f'{where}: evidence_url required')
        else:
            try:
                host = _host(evidence)
                if URL_USERINFO_RE.match(evidence) or not _host_allowed(host, domain, allowed_subdomains):
                    errors.append(f'{where}: evidence_url host {host} not under official_domain {domain}')
            except ValueError as exc:
                errors.append(f'{where}: evidence_url {exc}')

        redirect = source['observed_redirect_url']
        if redirect is not None:
            if not isinstance(redirect, str):
                errors.append(f'{where}: observed_redirect_url must be string or null')
            else:
                try:
                    _host(redirect)
                except ValueError as exc:
                    errors.append(f'{where}: observed_redirect_url {exc}')
                else:
                    redir_host = _host(redirect)
                    # An off-domain redirect requires an explicit access restriction note.
                    if (
                        not _host_allowed(redir_host, domain, allowed_subdomains)
                        and not (
                            isinstance(source['access_restrictions'], list)
                            and source['access_restrictions']
                        )
                    ):
                        errors.append(f'{where}: off-domain redirect requires explicit access_restrictions')

        endpoints = source['endpoints']
        if not isinstance(endpoints, dict) or set(endpoints.keys()) != expected_endpoint_keys:
            errors.append(f'{where}: endpoints must have exact keys {sorted(expected_endpoint_keys)}')
        else:
            for ep_key in ENDPOINT_KEYS:
                ep = endpoints[ep_key]
                ep_where = f'{where}.endpoints.{ep_key}'
                if not _check_keys(ep, {'url', 'status', 'reason'}, ep_where, errors):
                    continue
                status = ep['status']
                if status not in ENDPOINT_STATUSES:
                    errors.append(f'{ep_where}: invalid status {status}')
                if ep['url'] is None:
                    if status != 'UNVERIFIED':
                        errors.append(f'{ep_where}: null URL must be UNVERIFIED')
                    if not isinstance(ep['reason'], str) or not ep['reason'].strip():
                        errors.append(f'{ep_where}: null URL requires non-empty reason')
                else:
                    if not isinstance(ep['url'], str):
                        errors.append(f'{ep_where}: URL must be string or null')
                    else:
                        try:
                            host = _host(ep['url'])
                            if URL_USERINFO_RE.match(ep['url']) or not _host_allowed(host, domain, allowed_subdomains):
                                errors.append(f'{ep_where}: host {host} not under official_domain {domain}')
                        except ValueError as exc:
                            errors.append(f'{ep_where}: {exc}')
                    if status == 'UNVERIFIED':
                        errors.append(f'{ep_where}: non-null URL must not be UNVERIFIED')
                    if status == 'VERIFIED' and ep['reason'] is not None:
                        errors.append(f'{ep_where}: VERIFIED endpoint must not carry partial reason')
                    if status == 'PARTIALLY_VERIFIED' and (not isinstance(ep['reason'], str) or not ep['reason'].strip()):
                        errors.append(f'{ep_where}: PARTIALLY_VERIFIED endpoint requires reason')
                if ep['reason'] is not None and not isinstance(ep['reason'], str):
                    errors.append(f'{ep_where}: reason must be string or null')

        recon = source['duplicate_reconciliation']
        aux_urls = source['verified_auxiliary_urls']
        if not isinstance(aux_urls, list):
            errors.append(f'{where}: verified_auxiliary_urls must be a list')
        else:
            for aux_index, aux in enumerate(aux_urls):
                aux_where = f'{where}.verified_auxiliary_urls[{aux_index}]'
                if not _check_keys(aux, {'label', 'url', 'status', 'http_status', 'note'}, aux_where, errors):
                    continue
                if not isinstance(aux['label'], str) or not aux['label'].strip():
                    errors.append(f'{aux_where}: label required')
                if aux['status'] not in ('VERIFIED', 'PARTIALLY_VERIFIED'):
                    errors.append(f'{aux_where}: status must be VERIFIED or PARTIALLY_VERIFIED')
                if aux['note'] is not None and not isinstance(aux['note'], str):
                    errors.append(f'{aux_where}: note must be string or null')
                if not isinstance(aux['url'], str):
                    errors.append(f'{aux_where}: url must be a string')
                else:
                    try:
                        aux_host = _host(aux['url'])
                        if URL_USERINFO_RE.match(aux['url']) or not _host_allowed(aux_host, domain, allowed_subdomains):
                            errors.append(f'{aux_where}: host {aux_host} not under official_domain {domain}')
                    except ValueError as exc:
                        errors.append(f'{aux_where}: {exc}')
        if not _check_keys(
            recon,
            {'existing_planning_ids', 'existing_intelligence_ids', 'existing_runtime_portal_ids',
             'existing_collector_spec_ids', 'existing_auth_register_entry', 'action', 'notes'},
            f'{where}.duplicate_reconciliation', errors,
        ):
            continue
        for list_field in ('existing_planning_ids', 'existing_intelligence_ids',
                           'existing_runtime_portal_ids', 'existing_collector_spec_ids'):
            if not isinstance(recon[list_field], list) or not all(isinstance(x, str) for x in recon[list_field]):
                errors.append(f'{where}.duplicate_reconciliation.{list_field} must be list of strings')
        if recon['action'] == 'reused_existing_id':
            if not recon['existing_auth_register_entry']:
                errors.append(f'{where}: reused_existing_id must have existing auth register entry')
            if not (recon['existing_planning_ids'] or recon['existing_intelligence_ids']):
                errors.append(f'{where}: reused_existing_id must reference existing planning/intelligence IDs')
            for list_field in (
                'existing_planning_ids', 'existing_intelligence_ids',
                'existing_collector_spec_ids',
            ):
                if any(existing != sid for existing in recon[list_field]):
                    errors.append(f'{where}: reconciled {list_field} may only reference {sid}')
        elif recon['action'] in ('new_id', 'new_supplementary_endpoint_id'):
            if recon['existing_auth_register_entry']:
                errors.append(f'{where}: new id must not claim existing auth register entry')
            if any(recon[list_field] for list_field in (
                'existing_planning_ids', 'existing_intelligence_ids',
                'existing_runtime_portal_ids', 'existing_collector_spec_ids',
            )):
                errors.append(f'{where}: new id must not claim existing registry/runtime IDs')
        else:
            errors.append(f'{where}: unknown reconciliation action {recon["action"]}')

        if source['record_type'] == 'supplementary_endpoint':
            if source['group'] != 'supplementary':
                errors.append(f'{where}: supplementary endpoint must be in supplementary group')
            if not isinstance(source['parent_authority_id'], str) or not source['parent_authority_id']:
                errors.append(f'{where}: supplementary endpoint requires parent_authority_id')
        else:
            if source['parent_authority_id'] is not None and (
                not isinstance(source['parent_authority_id'], str)
                or not re.match(r'^[a-z0-9_]+$', source['parent_authority_id'])
            ):
                errors.append(f'{where}: candidate parent_authority_id must be null or a valid parent id')

    expected_candidate_count = 31
    expected_supplementary_count = 8
    actual_supplementary = sum(1 for s in sources if s.get('record_type') == 'supplementary_endpoint')
    actual_candidates = sum(1 for s in sources if s.get('record_type') == 'candidate_authority')
    if doc['candidate_authority_count'] != actual_candidates or actual_candidates != expected_candidate_count:
        errors.append(f'candidate_authority_count mismatch: {doc["candidate_authority_count"]}/{actual_candidates}')
    if doc['supplementary_endpoint_count'] != actual_supplementary or actual_supplementary != expected_supplementary_count:
        errors.append(f'supplementary_endpoint_count mismatch: {doc["supplementary_endpoint_count"]}/{actual_supplementary}')
    if doc['group_counts'] != group_counts:
        errors.append(f'group_counts mismatch: declared={doc["group_counts"]} actual={group_counts}')
    if doc['record_type_counts'] != record_type_counts:
        errors.append(f'record_type_counts mismatch: declared={doc["record_type_counts"]} actual={record_type_counts}')
    if doc['verification_status_counts'] != verification_counts:
        errors.append(f'verification_status_counts mismatch: declared={doc["verification_status_counts"]} actual={verification_counts}')
    if doc['operational_status_counts'] != operational_counts:
        errors.append(f'operational_status_counts mismatch: declared={doc["operational_status_counts"]} actual={operational_counts}')
    if doc['collection_status_counts'] != collection_counts:
        errors.append(f'collection_status_counts mismatch: declared={doc["collection_status_counts"]} actual={collection_counts}')
    if doc['tier_counts'] != tier_counts:
        errors.append(f'tier_counts mismatch: declared={doc["tier_counts"]} actual={tier_counts}')
    if doc['rights_review_status_counts'] != rights_counts:
        errors.append(f'rights_review_status_counts mismatch: declared={doc["rights_review_status_counts"]} actual={rights_counts}')

    # Expected summary values (explicit regression anchors).
    if doc['candidate_authority_count'] != 31 or doc['supplementary_endpoint_count'] != 8:
        errors.append('expected 31 candidate authorities + 8 supplementary endpoints')
    if doc['group_counts'] != {
        'hindi_belt': 8, 'other_state': 7, 'banking_psu': 8,
        'teaching_national': 8, 'supplementary': 8,
    }:
        errors.append('group_counts differ from reviewed plan')
    if doc['verification_status_counts'] != {
        'VERIFIED': 25, 'PARTIALLY_VERIFIED': 10, 'BLOCKED': 4,
    }:
        errors.append('verification_status_counts differ from reviewed plan')
    if doc['operational_status_counts'] != {'DISABLED': 39}:
        errors.append('all 39 expansion sources must be DISABLED')
    if doc['collection_status_counts'] != {'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW': 39}:
        errors.append('all 39 expansion sources must be collection-blocked')
    if doc['tier_counts'] != {'1': 17, '2': 19, '3': 3}:
        errors.append('tier_counts differ from reviewed plan')
    if doc['rights_review_status_counts'] != {'pending_independent_review': 39}:
        errors.append('all 39 expansion sources must be pending independent review')

    policy = doc['policy']
    if not isinstance(policy, dict):
        errors.append('policy must be a mapping')
    else:
        for key in (
            'official_ownership_is_not_collection_permission',
            'no_selectors_or_pdf_patterns_invented',
            'unverified_endpoints_must_be_null_with_reason',
            'all_new_sources_remain_disabled',
        ):
            if policy.get(key) is not True:
                errors.append(f'policy.{key} must be true')
        for key in ('live_collection_enabled', 'public_telegram_publishing_enabled'):
            if policy.get(key) is not False:
                errors.append(f'policy.{key} must be false')

    if doc['protected_runtime_portal_count'] != 30:
        errors.append('protected_runtime_portal_count must be 30')
    if doc['protected_runtime_portal_source'] != 'apps/cloudflare/src/live/portals.ts':
        errors.append('protected_runtime_portal_source must be apps/cloudflare/src/live/portals.ts')

    mapping = doc['canonical_event_mapping']
    if not isinstance(mapping, dict) or len(mapping) < 20 or not all(
        isinstance(k, str) and isinstance(v, str) and v for k, v in mapping.items()
    ):
        errors.append('canonical_event_mapping must be a non-empty string map')
    lifecycles = doc['canonical_lifecycle_states']
    expected_lifecycle = [
        'DISCOVERED', 'FETCHED', 'PARSED', 'CONTENT_EXTRACTION_PENDING', 'DRAFT_READY',
        'NEEDS_VERIFICATION', 'READY_FOR_ADMIN_REVIEW', 'APPROVED', 'REJECTED',
        'SCHEDULED', 'PUBLISHED', 'DELIVERY_FAILED', 'ARCHIVED',
    ]
    if lifecycles != expected_lifecycle:
        errors.append('canonical_lifecycle_states mismatch')

    mp = doc['monitoring_policy']
    if not isinstance(mp, dict):
        errors.append('monitoring_policy must be a mapping')
    else:
        if mp.get('tier_intervals_minutes') != {'tier1': 60, 'tier2': 180, 'tier3': 360}:
            errors.append('monitoring_policy.tier_intervals_minutes mismatch')
        if not isinstance(mp.get('min_interval_minutes'), int) or mp['min_interval_minutes'] < 30:
            errors.append('monitoring_policy.min_interval_minutes must be >= 30')
        if not isinstance(mp.get('max_concurrent_portals'), int) or mp['max_concurrent_portals'] > 2:
            errors.append('monitoring_policy.max_concurrent_portals must be <= 2')
        if not isinstance(mp.get('max_requests_per_portal_per_hour'), int) or mp['max_requests_per_portal_per_hour'] > 4:
            errors.append('monitoring_policy.max_requests_per_portal_per_hour must be <= 4')
        if not isinstance(mp.get('max_requests_per_portal_per_minute'), int) or mp['max_requests_per_portal_per_minute'] > 1:
            errors.append('monitoring_policy.max_requests_per_portal_per_minute must be <= 1')
        retry = mp.get('retry', {})
        if retry.get('max_attempts', 99) > 3 or retry.get('max_backoff_seconds', 0) > 3600:
            errors.append('monitoring_policy.retry must be bounded')
        if retry.get('initial_backoff_seconds', 0) < 60:
            errors.append('monitoring_policy.retry initial backoff too aggressive')
        cache = mp.get('cache', {})
        if cache.get('respect_cache_control') is not True or cache.get('send_if_none_match') is not True:
            errors.append('monitoring_policy.cache must respect cache headers/conditional requests')
        fp = mp.get('fingerprint', {})
        if fp.get('detect_same_url_content_change') is not True or fp.get('detect_pdf_content_change_at_same_url') is not True:
            errors.append('monitoring_policy.fingerprint must detect same-URL content/PDF changes')
        health = mp.get('health', {})
        if health.get('alert_channel') != 'internal_audit_admin_only' or health.get('last_success_field') != 'last_ok_at':
            errors.append('monitoring_policy.health must alert internally and track last_ok_at')
        redirects = mp.get('redirects', {})
        for key in ('revalidate_dns_ip_each_hop', 'revalidate_tls_hostname', 'deny_proxy', 'allowed_hosts_only'):
            if redirects.get(key) is not True:
                errors.append(f'monitoring_policy.redirects.{key} must be true')
        if redirects.get('domain_change_action') != 'disable_and_alert':
            errors.append('monitoring_policy.redirects.domain_change_action must be disable_and_alert')
        guard = mp.get('egress_guard', {})
        for key in ('public_unicast_only', 'dns_rebinding_protection', 'allowlist_required',
                    'authorization_required', 'independent_review_required'):
            if guard.get(key) is not True:
                errors.append(f'monitoring_policy.egress_guard.{key} must be true')

    pre = doc['activation_preconditions']
    if not isinstance(pre, list) or len(pre) < 5 or not all(isinstance(x, str) and x.strip() for x in pre):
        errors.append('activation_preconditions must list explicit preconditions')

    # Cross-check IDs against protected runtime snapshot (no collisions).
    protected = parse_protected_portals(PROTECTED_PORTALS_PATH.read_text(encoding='utf-8'))
    protected_ids = {pid for pid, _, _, _ in protected}
    collisions = protected_ids.intersection(ids)
    if collisions:
        errors.append(f'expansion IDs collide with protected runtime portals: {sorted(collisions)}')
    return errors


def validate_protected_runtime(errors: list[str]) -> None:
    text = PROTECTED_PORTALS_PATH.read_text(encoding='utf-8')
    try:
        parsed = parse_protected_portals(text)
    except ValueError as exc:
        errors.append(f'protected runtime portals parse error: {exc}')
        return
    if len(parsed) != 30:
        errors.append(f'protected runtime portal count changed: {len(parsed)} != 30')
    if tuple(parsed) != PROTECTED_PORTAL_SNAPSHOT:
        missing = sorted(set(PROTECTED_PORTAL_SNAPSHOT) - set(parsed))
        added = sorted(set(parsed) - set(PROTECTED_PORTAL_SNAPSHOT))
        errors.append(f'protected runtime snapshot changed: missing={missing} added={added}')
    if text.count('"id":') != 30 or text.count('"url":') != 30:
        errors.append('protected portals.ts must contain exactly 30 id/url entries')


def validate_generated(doc: dict[str, Any], errors: list[str]) -> None:
    for path, expected, label in (
        (TS_PATH, build_ts(doc), 'expansion_portals.ts'),
        (SQL_PATH, build_sql(doc), '0031_national_portal_expansion.sql'),
    ):
        if not path.exists():
            errors.append(f'missing generated file {path.relative_to(ROOT)}')
            continue
        actual = path.read_text(encoding='utf-8')
        if actual != expected:
            errors.append(f'generated {label} is out of date; run python scripts/generate_expansion_registry.py')

    # Additive-only SQL checks (defense in depth against destructive statements).
    if not SQL_PATH.exists():
        return
    sql = SQL_PATH.read_text(encoding='utf-8')
    lines = [line for line in sql.splitlines() if not line.strip().startswith('--')]
    body = '\n'.join(lines)
    forbidden = re.compile(
        r'\b(DELETE|UPDATE|REPLACE|DROP|ALTER|TRUNCATE|CREATE|PRAGMA|ATTACH|DETACH|VACUUM)\b',
        re.IGNORECASE,
    )
    if forbidden.search(body):
        errors.append('0031 migration contains a destructive/non-additive SQL keyword')
    statements = [s.strip() for s in body.split(';') if s.strip()]
    if len(statements) != 74:
        errors.append(f'0031 migration must contain exactly 74 INSERT OR IGNORE statements (39+35), found {len(statements)}')
    if any(not s.upper().startswith('INSERT OR IGNORE INTO ') for s in statements):
        errors.append('0031 migration statements must be INSERT OR IGNORE only')
    source_inserts = [s for s in statements if s.upper().startswith('INSERT OR IGNORE INTO SOURCE_PROFILES')]
    portal_inserts = [s for s in statements if s.upper().startswith('INSERT OR IGNORE INTO LIVE_PORTALS')]
    if len(source_inserts) != 39:
        errors.append(f'0031 migration must insert 39 source_profiles rows, found {len(source_inserts)}')
    if len(portal_inserts) != 35:
        errors.append(f'0031 migration must insert 35 disabled live_portals rows, found {len(portal_inserts)}')
    if 'crawlAllowed' in sql or 'expectedMarker' in sql or 'extractionMethod' in sql:
        errors.append('0031 sections_json must not grant collection permissions/markers')

    # Historical migrations must remain present and must not be renamed/removed.
    for name in HISTORICAL_IMMUTABLE_MIGRATIONS:
        path = MIGRATIONS_DIR / name
        if not path.exists() or not path.read_text(encoding='utf-8').strip():
            errors.append(f'historical migration missing or empty: {name}')


def validate_authorization_register(errors: list[str]) -> None:
    if not AUTH_REGISTER_PATH.exists():
        errors.append('authorization register missing')
        return
    register = yaml.safe_load(AUTH_REGISTER_PATH.read_text(encoding='utf-8'))
    entries = register.get('sources')
    if not isinstance(entries, list):
        errors.append('authorization register sources must be a list')
        return
    ids = [e.get('id') for e in entries if isinstance(e, dict)]
    if len(ids) != len(set(ids)):
        errors.append('authorization register contains duplicate IDs')
    if len(entries) != 79:
        errors.append(f'authorization register must contain 46 existing + 33 new = 79 entries, found {len(entries)}')
    by_id = {e['id']: e for e in entries if isinstance(e, dict) and 'id' in e}
    doc = load_registry()
    expansion_ids = [s['id'] for s in doc['sources']]
    for sid in expansion_ids:
        entry = by_id.get(sid)
        if not entry:
            errors.append(f'authorization register missing expansion source {sid}')
            continue
        if entry.get('approval_status') != 'unverified':
            errors.append(f'{sid}: approval_status must remain unverified')
        for field in (
            'canonical_domain', 'owner_publisher', 'permission_terms', 'allowed_method',
            'attribution_requirements', 'restrictions', 'review_expiry', 'evidence_location',
        ):
            if entry.get(field) is not None:
                errors.append(f'{sid}: {field} must remain null (fail-closed)')
        source = next(s for s in doc['sources'] if s['id'] == sid)
        if source['duplicate_reconciliation']['existing_auth_register_entry']:
            if entry.get('candidate_homepage') not in (None, source['official_domain']):
                errors.append(f'{sid}: reused register candidate_homepage changed unexpectedly')
            if entry.get('registry_file') not in (
                'config/source_registry/bihar.yaml', 'config/source_registry/central.yaml',
                'config/source_registry/future_states.yaml', 'config/source_registry/uttar_pradesh.yaml', None,
            ):
                errors.append(f'{sid}: reused register entry registry_file changed unexpectedly')
        else:
            if entry.get('candidate_homepage') != source['official_domain']:
                errors.append(f'{sid}: new expansion candidate_homepage must equal official_domain')
            if entry.get('registry_file') != EXPANSION_REGISTRY_FILE:
                errors.append(f'{sid}: new expansion entry registry_file must be {EXPANSION_REGISTRY_FILE}')
    # All existing fail-closed entries (including providers) remain unverified/unapproved.
    for entry in entries:
        if not isinstance(entry, dict):
            errors.append('authorization register contains non-mapping entry')
            continue
        if entry.get('approval_status') != 'unverified':
            errors.append(f'{entry.get("id")}: all shipped register entries must remain unverified')
        if entry.get('canonical_domain') is not None or entry.get('evidence_location') is not None:
            errors.append(f'{entry.get("id")}: shipped register entry must not carry domain/evidence approval')


def validate_all() -> list[str]:
    errors: list[str] = []
    try:
        doc = load_registry()
    except Exception as exc:  # noqa: BLE001 - report validator errors plainly
        return [f'failed to load expansion registry: {exc}']
    errors.extend(validate_registry(doc))
    validate_protected_runtime(errors)
    validate_generated(doc, errors)
    validate_authorization_register(errors)
    return errors


def main() -> int:
    errors = validate_all()
    if errors:
        for error in errors:
            print(f'ERROR: {error}')
        print(f'Portal expansion validation failed with {len(errors)} error(s).')
        return 1
    doc = load_registry()
    print(
        'Portal expansion registry valid: '
        f'{doc["source_count"]} sources ({doc["candidate_authority_count"]} candidate authorities + '
        f'{doc["supplementary_endpoint_count"]} supplementary endpoints), all DISABLED, '
        f'{doc["protected_runtime_portal_count"]} protected runtime portals unchanged, '
        'auth register fail-closed, migration 0031 additive/idempotent, generated artifacts in sync.'
    )
    return 0


if __name__ == '__main__':
    sys.exit(main())
