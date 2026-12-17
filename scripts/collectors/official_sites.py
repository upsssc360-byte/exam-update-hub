"""Controlled live collectors for verified Indian government exam portals."""
from __future__ import annotations

import hashlib
import http.client
import re
import ssl
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

from scripts.collectors import authorization, egress, network_hold

USER_AGENT = (
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
    'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
)

KEYWORDS = (
    'exam', 'recruit', 'advt', 'advertisement', 'result', 'admit',
    'notice', 'notification', 'vacancy', 'combined', 'civil', 'interview',
    'answer', 'schedule', 'calendar', 'crp', 'rrb', 'judicial',
    'प्रवेश', 'विज्ञापन', 'परीक्षा', 'परिणाम', 'भर्ती', 'चयन',
)


@dataclass(frozen=True)
class CollectedNotice:
    """Normalized exam notification discovered from an official source."""

    source_id: str
    organization: str
    category: str
    title: str
    source_url: str
    deadline: str | None
    advt_no: str | None
    content_hash: str


def _make_hash(source_id: str, title: str, source_url: str) -> str:
    norm = re.sub(r'\s+', ' ', f'{source_id}|{title.lower().strip()}|{source_url.strip()}')
    return hashlib.sha256(norm.encode('utf-8')).hexdigest()


def _ssl_context(legacy_tls: bool = False) -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    if legacy_tls:
        ctx.options |= getattr(ssl, 'OP_LEGACY_SERVER_CONNECT', 0x4)
    return ctx


def fetch_html(url: str, *, legacy_tls: bool = False, timeout: int = 20) -> str:
    """Fetch static/server-rendered HTML from an official portal."""
    network_hold.require_source_collection_ready()
    authorization.require_collection_authorized(url=url, method='https_fetch')
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with egress.urlopen(req, timeout=timeout, context=_ssl_context(legacy_tls)) as resp:
        return resp.read(600_000).decode('utf-8', errors='ignore')


def parse_uppsc_notifications(html: str, base_url: str = 'https://uppsc.up.nic.in/CandidatePages/Notifications.aspx') -> list[CollectedNotice]:
    """Extract live recruitment table entries from UPPSC Notifications.aspx."""
    results: list[CollectedNotice] = []
    for row in re.findall(r'<tr[^>]*>(.*?)</tr>', html, re.IGNORECASE | re.DOTALL):
        cells = [
            re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', c)).strip()
            for c in re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', row, re.IGNORECASE | re.DOTALL)
        ]
        if len(cells) < 6 or 'Examination Name' in ' '.join(cells):
            continue
        exam_name = cells[1].strip()
        advt_col = cells[2].strip() if len(cells) > 2 else ''
        last_date = cells[4].strip() if len(cells) > 4 else ''
        if not exam_name or len(exam_name) < 5:
            continue
        advt_match = re.search(r'[A-Z]-\d+/[A-Z]-\d+/\d{4}', advt_col)
        advt_no = advt_match.group(0) if advt_match else None
        title = f'{exam_name} ({advt_no})' if advt_no else exam_name
        results.append(CollectedNotice(
            source_id='uppsc',
            organization='UPPSC',
            category='recruitment_announcement',
            title=title,
            source_url=base_url,
            deadline=last_date or None,
            advt_no=advt_no,
            content_hash=_make_hash('uppsc', title, base_url),
        ))
    return results


def parse_anchor_notices(
    html: str,
    *,
    source_id: str,
    organization: str,
    base_url: str,
    limit: int = 6,
) -> list[CollectedNotice]:
    """Extract candidate exam notice links from server-rendered HTML."""
    results: list[CollectedNotice] = []
    seen: set[str] = set()
    skip = {'active examinations', 'examinations', 'all notifications', 'recruitment', 'exam calendar', 'skip to main content'}
    for href, raw_text in re.findall(r'<a\b[^>]*href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', html, re.IGNORECASE | re.DOTALL):
        clean = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', raw_text)).strip()
        low = clean.lower()
        if len(clean) < 22 or low in skip or clean in seen:
            continue
        if href.lower().startswith('javascript:') or href.startswith('#'):
            continue
        if not any(k in low for k in KEYWORDS):
            continue
        seen.add(clean)
        abs_url = urllib.parse.urljoin(base_url, href)
        cat = 'admit_card' if ('admit' in low or 'call letter' in low) else (
            'result' if ('result' in low or 'score' in low) else 'recruitment_announcement'
        )
        results.append(CollectedNotice(
            source_id=source_id,
            organization=organization,
            category=cat,
            title=clean[:180],
            source_url=abs_url,
            deadline=None,
            advt_no=None,
            content_hash=_make_hash(source_id, clean[:180], abs_url),
        ))
        if len(results) >= limit:
            break
    return results


LIVE_PORTAL_SPECS = [
    # Uttar Pradesh
    ('uppsc', 'UPPSC', 'https://uppsc.up.nic.in/CandidatePages/Notifications.aspx', True, 'uppsc_table'),
    ('upsssc', 'UPSSSC', 'https://upsssc.gov.in/Default.aspx', True, 'anchors'),
    ('upprpb', 'UPPRPB (UP Police)', 'https://uppbpb.gov.in/Home/Notice', False, 'anchors'),
    # Central & National
    ('upsc', 'UPSC', 'https://www.upsc.gov.in/active-examinations/', False, 'anchors'),
    ('upsc_advt', 'UPSC Advt', 'https://www.upsc.gov.in/advertisements/', False, 'anchors'),
    ('ibps', 'IBPS', 'https://www.ibps.in/', False, 'anchors'),
    ('rrb', 'RRB (Indian Railways)', 'https://indianrailways.gov.in/whatsnew/whatsnewviewmore', False, 'anchors'),
    ('nta', 'NTA', 'https://nta.ac.in/', False, 'anchors'),
    ('epfo', 'EPFO', 'https://www.epfo.gov.in/recruitments/', False, 'anchors'),
    ('esic', 'ESIC', 'https://esic.gov.in/recruitments', False, 'anchors'),
    ('india_post', 'India Post', 'https://www.indiapost.gov.in/vacancies', False, 'anchors'),
    ('fci', 'FCI', 'https://fci.gov.in/whatsnewdetails', False, 'anchors'),
    ('asrb', 'ASRB', 'https://asrb.gov.in/vacancy', False, 'anchors'),
    # Bihar
    ('bpsc', 'BPSC', 'https://bpsc.bihar.gov.in/', False, 'anchors'),
    ('bpssc', 'BPSSC', 'https://bpssc.bihar.gov.in/Notices.htm', False, 'anchors'),
    ('csbc', 'CSBC', 'https://csbc.bihar.gov.in/Notices.htm', False, 'anchors'),
    ('bssc', 'BSSC', 'https://bssc.bihar.gov.in/NoticeBoard.htm', False, 'anchors'),
    ('btsc', 'BTSC', 'https://btsc.bihar.gov.in/important-notices', False, 'anchors'),
]


def _collect_one(spec: tuple[str, str, str, bool, str]) -> tuple[list[CollectedNotice], str | None]:
    source_id, org, url, legacy_tls, parser_kind = spec
    try:
        html = fetch_html(url, legacy_tls=legacy_tls, timeout=12)
        if parser_kind == 'uppsc_table':
            return parse_uppsc_notifications(html, url), None
        return parse_anchor_notices(html, source_id=source_id, organization=org, base_url=url), None
    except (OSError, http.client.HTTPException, ValueError) as exc:
        return [], f'{source_id}: {type(exc).__name__}'


def collect_official_portals(specs=LIVE_PORTAL_SPECS) -> tuple[list[CollectedNotice], list[str]]:
    """Poll configured verified official portals concurrently with bounded per-portal timeouts."""
    all_notices: list[CollectedNotice] = []
    errors: list[str] = []
    if not specs:
        return all_notices, errors
    with ThreadPoolExecutor(max_workers=min(8, len(specs))) as pool:
        for parsed, err in pool.map(_collect_one, specs):
            all_notices.extend(parsed)
            if err:
                errors.append(err)
    return all_notices, errors
