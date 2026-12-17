#!/usr/bin/env python3
"""Validate National Government Exam Directory (28 states + 8 UTs, social, court sources)."""
from __future__ import annotations

import sys
from pathlib import Path
from urllib.parse import urlsplit

import yaml

ROOT = Path(__file__).resolve().parents[1]
NATIONAL_DIR = ROOT / 'config' / 'national_directory'

BLOCKED_AGGREGATORS = (
    'sarkariresult.com', 'testbook.com', 'adda247.com', 'freejobalert.com',
    'careers360.com', 'shiksha.com', 'collegedunia.com', 'byjus.com', 'toppr.com',
)
OFFICIAL_GOV_SUFFIXES = ('.gov.in', '.nic.in', '.ac.in', '.res.in', '.org.in')
OFFICIAL_EXACT_DOMAINS = (
    'pscwbapplication.in', 'allahabadhighcourt.in', 'ibps.in', 'sbi.co.in', 'nabard.org',
)


def _host_of(url: str) -> str:
    parsed = urlsplit((url or '').strip())
    if parsed.scheme not in {'http', 'https'} or parsed.username or parsed.password:
        raise ValueError(f'invalid url scheme or credentials: {url}')
    host = (parsed.hostname or '').lower().rstrip('.')
    if not host:
        raise ValueError(f'missing host: {url}')
    return host


def is_official_government_domain(host: str) -> bool:
    h = host.lower().strip().rstrip('.')
    if any(h == b or h.endswith(f'.{b}') for b in BLOCKED_AGGREGATORS):
        return False
    return h.endswith(OFFICIAL_GOV_SUFFIXES) or any(
        h == d or h.endswith(f'.{d}') for d in OFFICIAL_EXACT_DOMAINS
    )


def validate_states_and_uts(path: Path) -> dict[str, int]:
    doc = yaml.safe_load(path.read_text(encoding='utf-8'))
    if not isinstance(doc, dict) or doc.get('directory_policy') != 'fail_closed':
        raise ValueError('states_and_uts must declare directory_policy: fail_closed')
    jurisdictions = doc.get('jurisdictions')
    if not isinstance(jurisdictions, list):
        raise TypeError('jurisdictions must be a list')

    states = 0
    uts = 0
    seen_codes: set[str] = set()
    seen_ids: set[str] = set()
    total_sources = 0

    for j in jurisdictions:
        code = j.get('code')
        jtype = j.get('type')
        if not code or code in seen_codes:
            raise ValueError(f'duplicate or missing jurisdiction code: {code}')
        seen_codes.add(code)
        if jtype == 'state':
            states += 1
        elif jtype == 'union_territory':
            uts += 1
        else:
            raise ValueError(f'invalid jurisdiction type: {jtype}')

        sources = j.get('sources') or []
        if not sources:
            raise ValueError(f'jurisdiction {code} has no sources')
        for src in sources:
            sid = src.get('id')
            if not sid or sid in seen_ids:
                raise ValueError(f'duplicate or missing source id: {sid}')
            seen_ids.add(sid)
            total_sources += 1
            if src.get('enabled') is not False:
                raise ValueError(f'source {sid} must remain enabled: false until rights-approved')
            if src.get('authorization_status') != 'unverified':
                raise ValueError(f'source {sid} must start authorization_status: unverified')
            host = _host_of(src.get('official_url', ''))
            if not is_official_government_domain(host):
                raise ValueError(f'non-official domain for {sid}: {host}')
            dom = (src.get('official_domain') or '').lower().strip()
            if not dom or not (host == dom or host.endswith(f'.{dom}')):
                raise ValueError(f'official_domain mismatch for {sid}: {dom} vs {host}')
            ev = src.get('verification_evidence')
            if not isinstance(ev, list) or not ev:
                raise ValueError(f'missing verification_evidence for {sid}')

    if states != 28 or uts != 8:
        raise ValueError(f'expected 28 states and 8 UTs, got {states} states and {uts} UTs')
    return {'states': states, 'union_territories': uts, 'sources': total_sources}


def validate_social_accounts(path: Path) -> int:
    doc = yaml.safe_load(path.read_text(encoding='utf-8'))
    if not isinstance(doc, dict) or doc.get('directory_policy') != 'fail_closed':
        raise ValueError('official_social_accounts must declare directory_policy: fail_closed')
    if doc.get('auto_publish_allowed') is not False:
        raise ValueError('social directory must set auto_publish_allowed: false')
    accounts = doc.get('accounts') or []
    seen: set[str] = set()
    for acc in accounts:
        aid = acc.get('id')
        if not aid or aid in seen:
            raise ValueError(f'duplicate or missing social account id: {aid}')
        seen.add(aid)
        if acc.get('auto_publish_allowed') is not False:
            raise ValueError(f'social account {aid} cannot enable auto_publish_allowed')
        if acc.get('authorization_status') != 'unverified':
            raise ValueError(f'social account {aid} must start unverified')
        fb_host = _host_of(acc.get('fallback_official_website', ''))
        if not is_official_government_domain(fb_host):
            raise ValueError(f'social account {aid} fallback must be official government portal: {fb_host}')
        _host_of(acc.get('official_url', ''))
    return len(seen)


def validate_court_sources(path: Path) -> int:
    doc = yaml.safe_load(path.read_text(encoding='utf-8'))
    if not isinstance(doc, dict) or doc.get('directory_policy') != 'fail_closed':
        raise ValueError('court_legal_sources must declare directory_policy: fail_closed')
    if doc.get('distinguish_pending_vs_order') is not True:
        raise ValueError('court_legal_sources must enforce distinguish_pending_vs_order: true')
    courts = doc.get('court_sources') or []
    seen: set[str] = set()
    for c in courts:
        cid = c.get('id')
        if not cid or cid in seen:
            raise ValueError(f'duplicate or missing court source id: {cid}')
        seen.add(cid)
        if c.get('enabled') is not False or c.get('authorization_status') != 'unverified':
            raise ValueError(f'court source {cid} must be fail-closed')
        host = _host_of(c.get('official_url', ''))
        if not is_official_government_domain(host):
            raise ValueError(f'non-official court domain for {cid}: {host}')
        _host_of(c.get('orders_section_url', ''))
    return len(seen)


def main() -> int:
    stats = validate_states_and_uts(NATIONAL_DIR / 'states_and_uts.yaml')
    social_count = validate_social_accounts(NATIONAL_DIR / 'official_social_accounts.yaml')
    court_count = validate_court_sources(NATIONAL_DIR / 'court_legal_sources.yaml')
    print(
        f"PASS: national directory validated — {stats['states']} states, "
        f"{stats['union_territories']} UTs ({stats['sources']} portals), "
        f"{social_count} official social accounts, {court_count} court/legal sources (all fail-closed)."
    )
    return 0


if __name__ == '__main__':
    sys.exit(main())
