"""Authorized news, PIB RSS, and exam court-update collectors (Mode B compliant)."""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import os
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

USER_AGENT = 'ExamUpdateHubCollector/1.0'

STUDENT_SECTION_RULES = (
    ('SPORTS / खेल', ('cricket', 'hockey', 'olympic', 'chess', 'medal', 'cup', 'tournament', 'badminton', 'athletic', 'खेल', 'पदक', 'क्रिकेट')),
    ('ECONOMY / आर्थिक', ('rbi', 'gdp', 'inflation', 'bank', 'rupee', 'export', 'budget', 'trade', 'sebi', 'tax', 'बैंक', 'अर्थ', 'आरबीआई')),
    ('SCIENCE & TECH / विज्ञान', ('isro', 'space', 'ai', 'satellite', 'nuclear', 'quantum', 'tech', 'research', 'अंतरिक्ष', 'एआई', 'विज्ञान')),
    ('COURT & EXAMS / कोर्ट व परीक्षा', ('high court', 'supreme court', 'ssc', 'upsc', 'uppsc', 'upsssc', 'neet', 'exam', 'recruitment', 'परीक्षा', 'भर्ती', 'न्यायालय')),
)

POLITICAL_NOISE = ('slam', 'taunt', 'traitor', 'rally', 'bjp vs', 'congress slams', 'actor ', 'celebrity', 'box office')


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
    return hashlib.sha256(raw.encode('utf-8')).hexdigest()[:24]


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
    with urllib.request.urlopen(req, timeout=15) as resp:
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


def fetch_gnews_student_items(api_key: str | None = None, *, lang: str = 'en', query: str | None = None, limit: int = 8) -> list[NewsDigestItem]:
    """Fetch authorized GNews headlines filtered for student exam relevance."""
    key = (api_key or os.environ.get('GNEWS_API_KEY') or '').strip()
    if not key:
        return []
    if query:
        q = urllib.parse.quote_plus(query)
        url = f'https://gnews.io/api/v4/search?q={q}&country=in&lang={lang}&max={limit}&apikey={key}'
    else:
        url = f'https://gnews.io/api/v4/top-headlines?country=in&lang={lang}&max={limit}&apikey={key}'
    with urllib.request.urlopen(url, timeout=15) as resp:
        data = json.loads(resp.read().decode('utf-8'))
    out: list[NewsDigestItem] = []
    for art in data.get('articles', []):
        title = (art.get('title') or '').strip()
        desc = (art.get('description') or title).strip()
        src = ((art.get('source') or {}).get('name') or 'GNews').strip()
        link = (art.get('url') or '').strip()
        pub = (art.get('publishedAt') or '').strip()
        if not title or not link or not is_exam_relevant_news(f'{title} {desc}'):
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


def fetch_serper_court_and_exam_updates(api_key: str | None = None, limit: int = 6) -> list[NewsDigestItem]:
    """Query Serper.dev for Indian High Court / Supreme Court recruitment & exam updates."""
    key = (api_key or os.environ.get('SERPER_API_KEY') or '').strip()
    if not key:
        return []
    payload = json.dumps({
        'q': '(UPPSC OR UPSSSC OR SSC OR "UP Police" OR UPSC OR NTA) ("High Court" OR "Supreme Court" OR notification OR admit card) India',
        'gl': 'in',
        'num': limit,
        'tbs': 'qdr:d',
    }).encode('utf-8')
    req = urllib.request.Request(
        'https://google.serper.dev/news',
        data=payload,
        headers={'X-API-KEY': key, 'Content-Type': 'application/json', 'User-Agent': USER_AGENT},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode('utf-8'))
    out: list[NewsDigestItem] = []
    for art in data.get('news', []):
        title = (art.get('title') or '').strip()
        snippet = (art.get('snippet') or title).strip()
        src = (art.get('source') or 'News').strip()
        link = (art.get('link') or '').strip()
        pub = (art.get('date') or '').strip()
        if not title or not link:
            continue
        out.append(NewsDigestItem(
            section='COURT & EXAMS / कोर्ट व परीक्षा',
            language='hi' if re.search(r'[\u0900-\u097F]', title) else 'en',
            headline=title[:180],
            summary=snippet[:260],
            source_name=src,
            source_url=link,
            published_at=pub,
            content_hash=_hash_item(src, title),
        ))
    return out


def fetch_spa_portal_updates_via_serper(api_key: str | None = None, limit: int = 5) -> list[NewsDigestItem]:
    """Fallback index check for JS-SPA exam portals (ssc.gov.in, sbi.bank.in) via Serper."""
    key = (api_key or os.environ.get('SERPER_API_KEY') or '').strip()
    if not key:
        return []
    payload = json.dumps({
        'q': '(site:ssc.gov.in OR site:sbi.bank.in/web/careers) (notice OR result OR admit OR recruitment)',
        'gl': 'in',
        'num': limit,
        'tbs': 'qdr:w',
    }).encode('utf-8')
    req = urllib.request.Request(
        'https://google.serper.dev/search',
        data=payload,
        headers={'X-API-KEY': key, 'Content-Type': 'application/json', 'User-Agent': USER_AGENT},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode('utf-8'))
    out: list[NewsDigestItem] = []
    for item in data.get('organic', []):
        title = (item.get('title') or '').strip()
        snippet = (item.get('snippet') or title).strip()
        link = (item.get('link') or '').strip()
        if not title or not link:
            continue
        out.append(NewsDigestItem(
            section='CENTRAL EXAMS (SSC/SBI)',
            language='en',
            headline=title[:180],
            summary=snippet[:260],
            source_name='Official Portal Index',
            source_url=link,
            published_at='',
            content_hash=_hash_item('SPA_INDEX', title),
        ))
    return out
