"""Authorized news, PIB RSS, and exam court-update collectors (Mode B compliant)."""
from __future__ import annotations

import hashlib
import http.client
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass

from scripts.collectors import authorization, egress, network_hold

USER_AGENT = 'ExamUpdateHubCollector/1.0'

STUDENT_SECTION_RULES = (
    ('SPORTS / खेल', ('cricket', 'hockey', 'olympic', 'chess', 'medal', 'cup', 'tournament', 'badminton', 'athletic', 'खेल', 'पदक', 'क्रिकेट')),
    ('ECONOMY / आर्थिक', ('rbi', 'gdp', 'inflation', 'bank', 'rupee', 'export', 'budget', 'trade', 'sebi', 'tax', 'बैंक', 'अर्थ', 'आरबीआई')),
    ('SCIENCE & TECH / विज्ञान', ('isro', 'space', 'ai', 'satellite', 'nuclear', 'quantum', 'tech', 'research', 'अंतरिक्ष', 'एआई', 'विज्ञान')),
    ('COURT & EXAMS / कोर्ट व परीक्षा', ('high court', 'supreme court', 'ssc', 'upsc', 'uppsc', 'upsssc', 'neet', 'exam', 'recruitment', 'परीक्षा', 'भर्ती', 'न्यायालय')),
)

POLITICAL_NOISE = ('slam', 'taunt', 'traitor', 'rally', 'bjp vs', 'congress slams', 'actor ', 'celebrity', 'box office')

OFFICIAL_DOMAIN_SUFFIXES = ('.gov.in', '.nic.in', '.res.in', '.ac.in', '.org.in')
OFFICIAL_EXACT_DOMAINS = ('ibps.in', 'sbi.co.in', 'sbi.bank.in', 'nabard.org', 'allahabadhighcourt.in')
BLOCKED_AGGREGATORS = (
    'careers360.com', 'shiksha.com', 'testbook.com',
    'adda247.com', 'freejobalert.com', 'collegedunia.com',
    'embibe.com', 'prepp.in', 'byjus.com', 'toppr.com',
)
OFFICIAL_X_HANDLES = (
    'pib_india', 'railminindia', 'upsc_official', 'sscorg_in',
    'uppolice', 'upprpb', 'isro', 'rbi', 'nta_exams', 'indiapostoffice',
)
SKIP_NAV_TITLES = {'login to your account', 'home', 'notice boards', 'skip to main content'}


def _host_matches(host: str, domain: str) -> bool:
    return host == domain or host.endswith(f'.{domain}')


def is_official_exam_url(url: str) -> bool:
    """Allow ONLY official Indian government, court, and verified exam authority domains."""
    parsed = urllib.parse.urlparse((url or '').strip())
    host = (parsed.hostname or '').lower().rstrip('.')
    if parsed.scheme not in {'http', 'https'} or not host:
        return False
    if any(_host_matches(host, blocked) for blocked in BLOCKED_AGGREGATORS):
        return False
    return host.endswith(OFFICIAL_DOMAIN_SUFFIXES) or any(_host_matches(host, dom) for dom in OFFICIAL_EXACT_DOMAINS)


def is_official_x_url(url: str) -> bool:
    """Allow ONLY status/profile URLs from verified official government X/Twitter handles."""
    parsed = urllib.parse.urlparse((url or '').strip())
    host = (parsed.hostname or '').lower().rstrip('.')
    if parsed.scheme != 'https' or not (_host_matches(host, 'x.com') or _host_matches(host, 'twitter.com')):
        return False
    parts = [p.lower() for p in parsed.path.split('/') if p]
    return bool(parts) and parts[0] in OFFICIAL_X_HANDLES


def is_approved_source_url(url: str) -> bool:
    """Allow official govt/court portals or verified official govt X/Twitter announcements."""
    return is_official_exam_url(url) or is_official_x_url(url)


@dataclass(frozen=True)
class NewsDigestItem:
    """Single authorized summary item for student Mode B morning digest or court tracker."""

    section: str
    language: str
    headline: str
    summary: str
    source_name: str
    source_url: str
    published_at: str
    content_hash: str


def _hash_item(source_name: str, headline: str) -> str:
    raw = re.sub(r'\s+', ' ', f'{source_name.lower()}|{headline.lower().strip()}')
    return hashlib.sha256(raw.encode('utf-8')).hexdigest()


def classify_student_section(text: str) -> str:
    """Map an authorized headline into a student-oriented section label."""
    low = text.lower()
    for label, keys in STUDENT_SECTION_RULES:
        if any(k in low for k in keys):
            return label
    return 'NATIONAL / राष्ट्रीय'


def is_exam_relevant_news(text: str) -> bool:
    """Filter out political rhetoric or celebrity gossip."""
    low = text.lower()
    return not any(noise in low for noise in POLITICAL_NOISE)


def fetch_pib_rss(lang: str = 'hi', limit: int = 8) -> list[NewsDigestItem]:
    """Fetch official Government of India PIB RSS items (public domain attribution)."""
    lang_code = '2' if lang == 'hi' else '1'
    url = f'https://pib.gov.in/RssMain.aspx?ModId=6&Lang={lang_code}&Regid=3'
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    network_hold.require_source_collection_ready()
    authorization.require_collection_authorized(source_id='pib_rss', url=url, method='https_fetch')
    with egress.urlopen(req, timeout=15) as resp:
        root = ET.fromstring(resp.read().decode('utf-8', errors='ignore'))
    items: list[NewsDigestItem] = []
    for node in root.findall('.//item')[:limit]:
        title = (node.findtext('title') or '').strip()
        link = (node.findtext('link') or 'https://pib.gov.in/').strip()
        pub = (node.findtext('pubDate') or '').strip()
        if not title:
            continue
        items.append(NewsDigestItem(
            section=classify_student_section(title),
            language=lang,
            headline=title[:180],
            summary=title[:260],
            source_name='PIB India (Official)',
            source_url=link,
            published_at=pub,
            content_hash=_hash_item('PIB', title),
        ))
    return items


# A provider 429 suspends further GNews requests for the current process.
_GNEWS_RATE_LIMITED = False


def fetch_gnews_student_items(api_key: str | None = None, *, lang: str = 'en', query: str | None = None, limit: int = 8) -> list[NewsDigestItem]:
    """Fetch authorized GNews headlines filtered for student exam relevance."""
    global _GNEWS_RATE_LIMITED  # Per-run circuit breaker; not a persistent budget control.
    key = (api_key or os.environ.get('GNEWS_API_KEY') or '').strip()
    if not key or _GNEWS_RATE_LIMITED:
        return []
    if query:
        q = urllib.parse.quote_plus(query)
        url = f'https://gnews.io/api/v4/search?q={q}&country=in&lang={lang}&max={limit}&apikey={key}'
    else:
        url = f'https://gnews.io/api/v4/top-headlines?country=in&lang={lang}&max={limit}&apikey={key}'
    network_hold.require_source_collection_ready()
    authorization.require_collection_authorized(source_id='gnews', url=url, method='https_fetch')
    try:
        with egress.urlopen(url, timeout=15) as resp:
            data = json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            _GNEWS_RATE_LIMITED = True
            print('WARN: GNews rate limited; disabled for this run.')
        else:
            print(f'WARN: GNews unavailable (HTTP {exc.code}); optional provider skipped.')
        return []
    except (OSError, http.client.HTTPException, json.JSONDecodeError, ValueError):
        print('WARN: GNews unavailable; optional provider skipped.')
        return []
    if not isinstance(data, dict) or not isinstance(data.get('articles', []), list):
        print('WARN: GNews returned an invalid response; optional provider skipped.')
        return []
    out: list[NewsDigestItem] = []
    for art in data.get('articles', []):
        if not isinstance(art, dict):
            continue
        title = (art.get('title') or '').strip()
        desc = (art.get('description') or title).strip()
        src = ((art.get('source') or {}).get('name') or 'GNews').strip()
        link = (art.get('url') or '').strip()
        pub = (art.get('publishedAt') or '').strip()
        if not title or not link or not is_exam_relevant_news(f'{title} {desc}'):
            continue
        parsed_host = (urllib.parse.urlparse(link).hostname or '').lower().rstrip('.')
        if any(_host_matches(parsed_host, blocked) for blocked in BLOCKED_AGGREGATORS):
            continue
        out.append(NewsDigestItem(
            section=classify_student_section(f'{title} {desc}'),
            language=lang,
            headline=title[:180],
            summary=desc[:260],
            source_name=src,
            source_url=link,
            published_at=pub,
            content_hash=_hash_item(src, title),
        ))
    return out


def _is_valid_official_title(title: str) -> bool:
    low = title.lower()
    if not title or len(title) < 22:
        return False
    return not (any(bad in low for bad in SKIP_NAV_TITLES) or low.startswith(('home |', 'notice boards |')))


def _serper_search(query: str, *, api_key: str | None = None, num: int = 6, tbs: str = 'qdr:w') -> list[dict]:
    """Execute a bounded Google India Search API query via Serper.dev."""
    key = (api_key or os.environ.get('SERPER_API_KEY') or '').strip()
    if not key:
        return []
    payload = json.dumps({'q': query, 'gl': 'in', 'num': num, 'tbs': tbs}).encode('utf-8')
    req = urllib.request.Request(
        'https://google.serper.dev/search',
        data=payload,
        headers={'X-API-KEY': key, 'Content-Type': 'application/json', 'User-Agent': USER_AGENT},
        method='POST',
    )
    network_hold.require_source_collection_ready()
    authorization.require_collection_authorized(source_id='serper', url='https://google.serper.dev/search', method='https_fetch')
    try:
        with egress.urlopen(req, timeout=15) as resp:
            return list(json.loads(resp.read().decode('utf-8')).get('organic', []))
    except (OSError, urllib.error.URLError, http.client.HTTPException, json.JSONDecodeError, ValueError):
        return []


def fetch_serper_court_and_exam_updates(api_key: str | None = None, limit: int = 6) -> list[NewsDigestItem]:
    """Query Serper.dev ONLY on official Indian court and government domains."""
    results = _serper_search(
        '(site:gov.in OR site:nic.in OR site:sci.gov.in OR site:ecourts.gov.in '
        'OR site:allahabadhighcourt.in OR site:patnahighcourt.gov.in) '
        '(UPPSC OR UPSSSC OR SSC OR UPSC OR "UP Police" OR NTA) '
        '("High Court" OR "Supreme Court" OR recruitment OR notification)',
        api_key=api_key,
        num=limit,
        tbs='qdr:w',
    )
    out: list[NewsDigestItem] = []
    for art in results:
        title = (art.get('title') or '').strip()
        snippet = (art.get('snippet') or title).strip()
        link = (art.get('link') or '').strip()
        pub = (art.get('date') or '').strip()
        if not _is_valid_official_title(title) or not is_official_exam_url(link):
            continue
        host = (urllib.parse.urlparse(link).hostname or 'Official').lower()
        out.append(NewsDigestItem(
            section='COURT & EXAMS / कोर्ट व परीक्षा',
            language='hi' if re.search(r'[\u0900-\u097F]', title) else 'en',
            headline=title[:180],
            summary=snippet[:260],
            source_name=host,
            source_url=link,
            published_at=pub,
            content_hash=_hash_item(host, title),
        ))
    return out


def fetch_spa_portal_updates_via_serper(api_key: str | None = None, limit: int = 5) -> list[NewsDigestItem]:
    """Fallback index check for JS-SPA official exam portals (ssc.gov.in, sbi.bank.in) via Serper."""
    results = _serper_search(
        '(site:ssc.gov.in OR site:sbi.bank.in/web/careers OR site:sbi.co.in/web/careers) '
        '(notice OR result OR admit OR recruitment OR advertisement)',
        api_key=api_key,
        num=limit,
        tbs='qdr:w',
    )
    out: list[NewsDigestItem] = []
    for item in results:
        title = (item.get('title') or '').strip()
        snippet = (item.get('snippet') or title).strip()
        link = (item.get('link') or '').strip()
        if not _is_valid_official_title(title) or not is_official_exam_url(link):
            continue
        out.append(NewsDigestItem(
            section='CENTRAL EXAMS (SSC/SBI)',
            language='en',
            headline=title[:180],
            summary=snippet[:260],
            source_name='Official Portal (SSC/SBI)',
            source_url=link,
            published_at='',
            content_hash=_hash_item('SPA_INDEX', title),
        ))
    return out


def fetch_geoblocked_portal_updates_via_serper(api_key: str | None = None, limit: int = 8) -> list[NewsDigestItem]:
    """Fallback Google India (gl=in) search for .gov.in portals that block non-India CI runner IPs."""
    results = _serper_search(
        '(site:upsssc.gov.in OR site:ibps.in OR site:epfindia.gov.in OR site:esic.gov.in '
        'OR site:asrb.gov.in OR site:bpssc.bihar.gov.in OR site:bssc.bihar.gov.in OR site:rrbcdg.gov.in) '
        '(notice OR recruitment OR admit OR result OR advertisement)',
        api_key=api_key,
        num=limit,
        tbs='qdr:w',
    )
    out: list[NewsDigestItem] = []
    for item in results:
        title = (item.get('title') or '').strip()
        snippet = (item.get('snippet') or title).strip()
        link = (item.get('link') or '').strip()
        if not _is_valid_official_title(title) or not is_official_exam_url(link):
            continue
        host = (urllib.parse.urlparse(link).hostname or 'Official').lower()
        out.append(NewsDigestItem(
            section='GOVT EXAMS / आधिकारिक सूचना',
            language='hi' if re.search(r'[\u0900-\u097F]', title) else 'en',
            headline=title[:180],
            summary=snippet[:260],
            source_name=host,
            source_url=link,
            published_at='',
            content_hash=_hash_item(host, title),
        ))
    return out


def fetch_official_x_updates_via_serper(api_key: str | None = None, limit: int = 6) -> list[NewsDigestItem]:
    """Fetch recent posts ONLY from verified official government X/Twitter handles."""
    sites = ' OR '.join(f'site:x.com/{h}' for h in OFFICIAL_X_HANDLES)
    results = _serper_search(
        f'({sites}) (exam OR vacancy OR recruitment OR admit OR result OR notification OR परीक्षा OR भर्ती)',
        api_key=api_key,
        num=limit,
        tbs='qdr:d',
    )
    out: list[NewsDigestItem] = []
    for item in results:
        title = (item.get('title') or '').strip()
        snippet = (item.get('snippet') or title).strip()
        link = (item.get('link') or '').strip()
        if not title or len(title) < 18 or not is_official_x_url(link):
            continue
        handle = urllib.parse.urlparse(link).path.strip('/').split('/')[0]
        text_body = snippet if len(snippet) > len(title) else title
        out.append(NewsDigestItem(
            section='OFFICIAL X / ट्विटर अपडेट',
            language='hi' if re.search(r'[\u0900-\u097F]', text_body) else 'en',
            headline=title[:180],
            summary=snippet[:260],
            source_name=f'@{handle} (Official X)',
            source_url=link,
            published_at=str(item.get('date') or ''),
            content_hash=_hash_item(f'x:{handle}', text_body[:140]),
        ))
    return out


def fetch_jagranjosh_student_news(api_key: str | None = None, limit: int = 6) -> list[NewsDigestItem]:
    """Fetch authorized exam/current-affairs news from jagranjosh.com for morning digest."""
    results = _serper_search(
        '(site:jagranjosh.com/current-affairs OR site:jagranjosh.com/articles) (India OR UPSC OR SSC OR RBI OR sports OR schemes)',
        api_key=api_key,
        num=limit,
        tbs='qdr:d',
    )
    out: list[NewsDigestItem] = []
    for item in results:
        title = (item.get('title') or '').strip()
        snippet = (item.get('snippet') or title).strip()
        link = (item.get('link') or '').strip()
        host = (urllib.parse.urlparse(link).hostname or '').lower()
        if not title or len(title) < 20 or not _host_matches(host, 'jagranjosh.com'):
            continue
        if not is_exam_relevant_news(f'{title} {snippet}'):
            continue
        out.append(NewsDigestItem(
            section=classify_student_section(f'{title} {snippet}'),
            language='hi' if re.search(r'[\u0900-\u097F]', title) else 'en',
            headline=title[:180],
            summary=snippet[:260],
            source_name='Jagran Josh (Exam News)',
            source_url=link,
            published_at=str(item.get('date') or ''),
            content_hash=_hash_item('jagranjosh', title),
        ))
    return out


def _extract_official_link_from_page(detail_url: str) -> str | None:
    """Fetch a public SarkariResult listing page and extract a verified official .gov.in/.nic.in link."""
    parsed = urllib.parse.urlparse(detail_url)
    host = (parsed.hostname or '').lower()
    if parsed.scheme not in {'http', 'https'} or not _host_matches(host, 'sarkariresult.com'):
        return None
    req = urllib.request.Request(detail_url, headers={'User-Agent': USER_AGENT})
    network_hold.require_source_collection_ready()
    authorization.require_collection_authorized(source_id='sarkariresult', url=detail_url, method='https_fetch')
    try:
        with egress.urlopen(req, timeout=8) as resp:
            html_body = resp.read(250_000).decode('utf-8', errors='ignore')
    except (OSError, urllib.error.URLError, http.client.HTTPException, ValueError):
        return None
    if 'cf-turnstile' in html_body.lower() or 'just a moment' in html_body.lower():
        return None
    links = re.findall(r'<a\b[^>]*href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', html_body, re.IGNORECASE | re.DOTALL)
    # Prefer direct official PDF links first, then official portal links
    pdf_match: str | None = None
    portal_match: str | None = None
    for href, label in links:
        abs_url = urllib.parse.urljoin(detail_url, href.strip())
        if not is_official_exam_url(abs_url):
            continue
        low_label = re.sub(r'\s+', ' ', label).lower()
        if '.pdf' in abs_url.lower() and ('notification' in low_label or 'advt' in low_label or not pdf_match):
            pdf_match = abs_url
        elif not portal_match:
            portal_match = abs_url
    return pdf_match or portal_match


def fetch_sarkariresult_verified_updates(api_key: str | None = None, limit: int = 5) -> list[NewsDigestItem]:
    """Use sarkariresult.com ONLY as a trigger index; emit ONLY items with verified .gov.in/.nic.in target URLs."""
    results = _serper_search(
        'site:sarkariresult.com (latest job OR admit card OR result OR answer key) (UPPSC OR UPSSSC OR SSC OR UPSC OR IBPS OR RRB OR Police OR Bihar)',
        api_key=api_key,
        num=limit,
        tbs='qdr:d',
    )
    out: list[NewsDigestItem] = []
    for item in results:
        title = (item.get('title') or '').strip()
        snippet = (item.get('snippet') or title).strip()
        detail_link = (item.get('link') or '').strip()
        if not title or len(title) < 18:
            continue
        official_url = _extract_official_link_from_page(detail_link)
        if not official_url or not is_official_exam_url(official_url):
            continue
        clean_title = re.sub(r'\s*[-|]\s*Sarkari\s*Result.*$', '', title, flags=re.IGNORECASE).strip()
        host = (urllib.parse.urlparse(official_url).hostname or 'Official').lower()
        out.append(NewsDigestItem(
            section='FAST DISCOVERY / आधिकारिक लिंक सत्यापित',
            language='en',
            headline=clean_title[:180],
            summary=snippet[:260],
            source_name=f'{host} (via SarkariResult Index)',
            source_url=official_url,
            published_at=str(item.get('date') or ''),
            content_hash=_hash_item(host, clean_title),
        ))
    return out
