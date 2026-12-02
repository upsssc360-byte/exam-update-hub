#!/usr/bin/env python3
"""Validate disabled, unverified planning profiles without fetching websites or values."""
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

from validate_environments import parse_example

ROOT = Path(__file__).resolve().parents[1]
REGISTRY = ROOT / 'config' / 'source_registry'
INTELLIGENCE_DIR = ROOT / 'config' / 'source_intelligence'
GROUPS = {
    'central': {'ssc', 'upsc', 'rrb', 'ibps', 'sbi_careers', 'nabard', 'fci', 'icar', 'asrb',
                'iari', 'nta', 'epfo', 'esic', 'india_post', 'employment_news', 'iffco'},
    'uttar_pradesh': {'uppsc', 'upsssc', 'upprpb', 'up_police', 'up_hesc'},
    'bihar': {'bpsc', 'bpssc', 'csbc', 'bssc', 'btsc'},
    'future_states': {'mppsc', 'rpsc', 'ukpsc', 'hpsc', 'jpsc', 'cgpsc', 'opsc', 'gpsc', 'mpsc',
                      'wbpsc', 'tnpsc', 'kerala_psc', 'appsc', 'tspsc'},
}
INTELLIGENCE_GROUPS = {
    'central': {'ssc', 'upsc', 'rrb', 'ibps', 'sbi_careers', 'nabard', 'fci', 'icar', 'asrb',
                'iari', 'nta', 'epfo', 'esic', 'india_post', 'employment_news'},
    'uttar_pradesh': {'uppsc', 'upsssc', 'upprpb', 'up_police'},
    'bihar': {'bpsc', 'bpssc', 'csbc', 'bssc', 'btsc'},
    'other_states': {'mppsc', 'rpsc', 'ukpsc', 'hpsc', 'jpsc', 'cgpsc', 'opsc', 'gpsc', 'mpsc',
                     'wbpsc', 'tnpsc', 'kerala_psc', 'appsc', 'tspsc'},
}
INTELLIGENCE_SECTIONS = {
    'recruitment', 'latest_notices', 'admit_card', 'exam_city', 'exam_calendar',
    'answer_key', 'result', 'merit_list', 'document_verification', 'corrigendum',
}
FIELDS = {'id', 'organization', 'jurisdiction', 'enabled', 'official_domain', 'homepage_url',
          'section_urls', 'official_pdf_patterns', 'extraction_method', 'verified_at',
          'verification_evidence', 'monitoring_frequency', 'failure_policy',
          'official_x_accounts', 'notes'}
SECTIONS = {'recruitment', 'notification', 'admit_card', 'exam_city', 'answer_key',
            'result', 'calendar', 'corrigendum'}


def validate_registry(documents):
    """Validate this milestone's disabled inventory, not a source's official ownership."""
    if not isinstance(documents, dict) or set(documents) != set(GROUPS):
        raise ValueError('invalid registry groups')
    ids = set()
    for group, document in documents.items():
        if not isinstance(document, dict) or set(document) != {'version', 'sources'}:
            raise ValueError('invalid registry document')
        if type(document['version']) is not int or document['version'] != 1:
            raise ValueError('invalid registry version')
        if not isinstance(document['sources'], list):
            raise TypeError('invalid source list')
        group_ids = set()
        for source in document['sources']:
            if not isinstance(source, dict) or set(source) != FIELDS:
                raise ValueError('invalid source fields')
            ident = source['id']
            if not isinstance(ident, str) or not re.fullmatch(r'[a-z][a-z0-9_]{1,63}', ident):
                raise ValueError('invalid source identifier')
            if ident in ids:
                raise ValueError('duplicate source identifier')
            ids.add(ident)
            group_ids.add(ident)
            if source['jurisdiction'] != group or source['enabled'] is not False:
                raise ValueError('invalid source group or enabled source')
            if not isinstance(source['organization'], str) or not source['organization'].strip():
                raise ValueError('missing organization')
            if not isinstance(source['notes'], str) or not 1 <= len(source['notes']) <= 500:
                raise ValueError('invalid source notes')
            if (source['official_domain'] is not None or source['homepage_url'] is not None or
                source['verified_at'] is not None or source['monitoring_frequency'] is not None):
                raise ValueError('unverified source metadata must remain unset')
            if (source['official_pdf_patterns'] != [] or source['verification_evidence'] != [] or
                source['official_x_accounts'] != [] or source['extraction_method'] != 'unselected' or
                source['failure_policy'] != 'disable_and_reverify'):
                raise ValueError('unverified source capabilities must remain disabled')
            section_urls = source['section_urls']
            if (not isinstance(section_urls, dict) or set(section_urls) != SECTIONS or
                any(value is not None for value in section_urls.values())):
                raise ValueError('unverified section URLs must remain unset')
        if group_ids != GROUPS[group]:
            raise ValueError('missing, misplaced or unexpected source entries')
    return len(ids)


def _is_official_url(url, official_domain, allowed_subdomains):
    if not isinstance(url, str) or not official_domain:
        return False
    parsed = urlsplit(url)
    if parsed.scheme not in {'http', 'https'} or parsed.username or parsed.password:
        return False
    host = (parsed.hostname or '').lower()
    if not host or ':' in host or re.fullmatch(r'\d{1,3}(?:\.\d{1,3}){3}', host):
        return False
    domains = [official_domain, *(allowed_subdomains or [])]
    for dom in domains:
        clean = dom.strip().lower().removeprefix('www.').rstrip('.')
        if host == clean or host == f'www.{clean}' or host.endswith(f'.{clean}'):
            return True
    return False


def validate_source_intelligence(documents):
    """Validate Phase 2B source intelligence profiles and URL/evidence integrity."""
    if not isinstance(documents, dict) or set(documents) != set(INTELLIGENCE_GROUPS):
        raise ValueError('invalid source intelligence groups')
    total = 0
    for group, doc in documents.items():
        expected_jur = 'other_state' if group == 'other_states' else group
        if not isinstance(doc, dict) or doc.get('jurisdiction') != expected_jur or doc.get('version') != 1:
            raise ValueError('invalid source intelligence header')
        sources = doc.get('sources')
        if not isinstance(sources, list):
            raise TypeError('invalid source intelligence list')
        seen = set()
        for src in sources:
            if not isinstance(src, dict):
                raise TypeError('invalid source intelligence entry')
            ident = src.get('id')
            if not isinstance(ident, str) or ident in seen:
                raise ValueError('duplicate or invalid source id')
            seen.add(ident)
            total += 1
            if group == 'other_states':
                if (src.get('verification_status') != 'UNVERIFIED' or
                        src.get('official_domain') is not None or src.get('enabled') is not False):
                    raise ValueError('other_states profiles must remain UNVERIFIED and disabled')
                continue
            status = src.get('verification_status')
            if status not in {'VERIFIED', 'PARTIAL', 'UNVERIFIED', 'DEGRADED', 'PENDING_ACCESS'}:
                raise ValueError('invalid verification_status')
            domain = src.get('official_domain')
            allowed = src.get('allowed_subdomains') or []
            if not isinstance(domain, str) or not domain.strip():
                raise ValueError('missing official_domain')
            homepage = src.get('official_homepage')
            if not _is_official_url(homepage, domain, allowed):
                raise ValueError('invalid official_homepage')
            evidence = src.get('evidence')
            if not isinstance(evidence, list) or not evidence:
                raise ValueError('missing verification evidence')
            sections = src.get('sections')
            if not isinstance(sections, dict) or set(sections) != INTELLIGENCE_SECTIONS:
                raise ValueError('invalid section map')
            if status in {'PARTIAL', 'VERIFIED'} and not src.get('last_verified_at'):
                raise ValueError('verified/partial source requires last_verified_at')
            if status == 'PENDING_ACCESS' and src.get('last_verified_at') is not None:
                raise ValueError('pending source must not claim last_verified_at')
            for sec_name, sec in sections.items():
                if not isinstance(sec, dict):
                    raise ValueError(f'invalid section {sec_name}')
                sec_status = sec.get('status')
                sec_url = sec.get('url')
                if sec_status == 'VERIFIED':
                    if not _is_official_url(sec_url, domain, allowed):
                        raise ValueError(f'verified section {sec_name} URL outside official domain')
                elif sec_status in {'UNKNOWN', 'UNVERIFIED', 'DEGRADED'}:
                    if sec_url is not None:
                        raise ValueError(f'{sec_status} section {sec_name} must have null url')
                else:
                    raise ValueError(f'invalid section status {sec_status}')
                if status == 'PENDING_ACCESS' and sec_status == 'VERIFIED':
                    raise ValueError('PENDING_ACCESS source cannot mark sections VERIFIED')
        if seen != INTELLIGENCE_GROUPS[group]:
            raise ValueError('missing or unexpected source intelligence entries')
    return total


def main():
    try:
        paths = set(REGISTRY.glob('*.yaml'))
        expected = {REGISTRY / f'{group}.yaml' for group in GROUPS}
        if paths != expected:
            raise ValueError('unexpected or missing registry file')
        docs = {group: parse_example((REGISTRY / f'{group}.yaml').read_text(encoding='utf-8'))
                for group in GROUPS}
        count = validate_registry(docs)

        intel_paths = set(INTELLIGENCE_DIR.glob('*.yaml'))
        expected_intel = {INTELLIGENCE_DIR / f'{group}.yaml' for group in INTELLIGENCE_GROUPS}
        if intel_paths != expected_intel:
            raise ValueError('unexpected or missing source intelligence file')
        intel_docs = {group: parse_example((INTELLIGENCE_DIR / f'{group}.yaml').read_text(encoding='utf-8'))
                      for group in INTELLIGENCE_GROUPS}
        intel_count = validate_source_intelligence(intel_docs)
    except (OSError, ValueError, TypeError):
        print('FAIL: source inventory invalid; details redacted.', file=sys.stderr)
        return 1
    print(f'PASS: {count} disabled source profiles; {intel_count} Phase 2B intelligence profiles validated.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
