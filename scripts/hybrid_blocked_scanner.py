#!/usr/bin/env python3
"""Layer-2 Hybrid Exam Portal Scanner (Playwright JS/SPA + Cloudflare-Blocked Portals).

Complements the 1-minute Cloudflare Worker radar by scanning:
1. JS-rendered / SPA portals (IBPS + CRP subpages, SSC, SBI, RBI, FCI, MPSC, TGPSC)
   via headless Chromium (Playwright) so dynamic notice boards & tickers are fully extracted.
2. Indian government portals that block Cloudflare datacenter IPs (RRB, BPSC, NABARD,
   EPFO, UPSSSC, RPSC, MPPSC, UKPSC, HPSC, GPSC, India Post, ASRB).

Key Guarantees:
- Shared Cloudflare D1 deduplication via `/api/internal/hybrid-sync` (ZERO resends).
- AI Borderline Safety Gate: filtered-out non-navigation links are reviewed in batch
  by Gemini/Groq so NO student-important notice is ever silently dropped.
- PDF notices publish with HD Front-Page image via `scripts/publish_pdf_notice.py`.
- Non-PDF notices publish with crisp Hindi headline + 2-3 factual bullets + blockquote footer.
"""
from __future__ import annotations

import contextlib
import gzip
import html
import json
import os
import random
import re
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import UTC, datetime, timedelta

from scripts.live_exam_monitor import build_allowed_hosts, is_official, load_all_portals
from scripts.publish_pdf_notice import (
    extract_listing_date_iso,
    is_listing_date_fresh,
    is_stale_pre_today,
)

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
WORKER_SYNC_URL = 'https://exam-update-hub-prod-worker.ahs864260.workers.dev/api/internal/hybrid-sync'
DEFAULT_GROUP_CHAT = '-1005639528588'

GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-2.5-flash', 'gemini-3.8-flash']
GROQ_MODELS = ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b']

NOISE_RE = re.compile(
    r'\b(?:tender|e-?tender|niq|nit\s+no|quotation|rfp|eoi|auction|geM\s+bid|'
    r'transfer\s+order|annual\s+transfer|deputation\s+order|pension\s+order|'
    r'about\s+department|previous\s+exam\s+details|national\s+informatics\s+centre)\b|'
    r'निविदा|टेंडर|ई-निविदा|राष्ट्रीय\s+सूचना\s+विज्ञान\s+केंद्र|प्रचलित\s+भर्ती|शीर्ष\s+सूचनाएं|'
    r'^(?:answer\s*keys?|public\s+notices?|tenders?\s*/?\s*notices?|interviews?|advertisements?|general\s+notices?|'
    r'recruitment\s+gos?|no\s+notification|waiting\s+list|career\s+notices?|vacanc(?:y|ies)|'
    r'admit\s+cards?|notification\s+english|check\s+eligibility|vacancy\s+position|'
    r'tribunal\s+vacanc(?:y|ies)|welcome\s+to\s+the\s+new\s+website\.{0,3}|'
    r'empanel{1,2}ed\s+hospitals?|one\s+time\s+registration(?:\s*\(?otr\)?)?)$',
    re.IGNORECASE,
)
NAV_GARBAGE_RE = re.compile(
    r'^(?:home|about(?:\s+us)?|contact(?:\s+us)?|privacy\s*policy|terms(?:\s+and\s+conditions)?|'
    r'disclaimer|sitemap|site\s*map|faq|help|feedback|gallery|photo\s*gallery|video\s*gallery|'
    r'rti|right\s+to\s+information|citizen\s+charter|screen\s+reader|skip\s+to\s+main|archive|'
    r'login|sign\s*in|logout|register|downloads?|links?|important\s+links?|useful\s+links?|'
    r'copyright|web\s+information\s+manager|accessibility|hyperlinking\s+policy|'
    r'click\s+here|view(?:\s+more|\s+notice|\s+pdf)?|read\s+more|more)$',
    re.IGNORECASE,
)
EXAM_RE = re.compile(
    r'\b(?:recruit\w*|vacanc\w*|advt\.?|advertisement\w*|notification\w*|notice\w*|'
    r'admit\s*card\w*|hall\s*ticket\w*|call\s*letter\w*|intimation\s*slip\w*|city\s+intimation|'
    r'score\s*card\w*|scorecard\w*|scores?|marks?|result\w*|merit\s*list|cut-?off\w*|cutoff\w*|'
    r'answer\s*key\w*|response\s*sheet\w*|objection\w*|exam(?:ination)?s?|prelims?|mains?|'
    r'interview\w*|viva|allot\w*|provisional\w*|shortlist\w*|document\s+verification|dv\b|'
    r'typing\s*test|skill\s*test|stenography|trade\s*test|pet\b|pst\b|physical\s+test|'
    r'medical\s+(?:exam|test|board)|joining\w*|appointment\s*letter\w*|offer\s+of\s+appointment|'
    r'posting\s+order\w*|counsell?ing\w*|panel\w*|waitlist\w*|waiting\s+list|select\w*|qualif\w*|'
    r'roll\s*no\.?|schedule\w*|calendar\w*|syllabus\w*|exam\s+pattern|corrigend\w*|addend\w*|'
    r'amendment\w*|errata|postpon\w*|reschedul\w*|revis\w*|cancel\w*|re-?exam\w*|'
    r'crp|apply\s*online|registration\w*|application\s+form|correction\s+window|'
    r'date\s+exten\w*|last\s+date|fee\s+payment|district\s+information\s+slip|walk-?in|apprentice\w*)\b|'
    r'भर्ती|विज्ञापन|अधिसूचना|प्रवेश\s*पत्र|परिणाम|रिजल्ट|स्कोर\s*कार्ड|अंक\s*पत्र|साक्षात्कार|'
    r'उत्तर\s*कुंजी|आपत्ति|परीक्षा|शुद्धिपत्र|संशोधन|सूचना|चयन|दस्तावेज\s*सत्यापन|कट\s*ऑफ|'
    r'नियुक्ति\s*पत्र|नियुक्ति|चयनित|वितरण|अभिलेख|जॉइनिंग|योगदान|आवंटन|काउंसलिंग|प्रतीक्षा\s*सूची|'
    r'स्थगित|संशोधित|पाठ्यक्रम|आवेदन|ऑनलाइन\s*आवेदन|अंतिम\s*तिथि|टंकण|कौशल\s*परीक्षा|शारीरिक\s*परीक्षा',
    re.IGNORECASE,
)
PDF_URL_RE = re.compile(r'\.pdf(?:$|[?#])|open_pdf|viewpdf|downloadpdf|getpdf|noticepdf', re.IGNORECASE)
LINK_RE = re.compile(r'<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|\'([^\']+)\'|([^\s"\'<>`]+))[^>]*>([\s\S]*?)</a>', re.IGNORECASE)

# Portals covered by Layer-2 Hybrid Scanner:
# js=True -> rendered via Playwright Chromium; extra_urls -> sub-pages merged into same portal
SECTION_LINK_RE = re.compile(
    r'\b(?:notice\s*board|latest\s*news|what\'?s\s*new|result|admit\s*card|hall\s*ticket|'
    r'answer\s*key|model\s*answer|recruit|vacanc|advertisement|notification|press\s*(?:note|release)|announcement)\b|'
    r'सूचना|परिणाम|प्रवेश\s*पत्र|उत्तर\s*कुंजी|विज्ञापन|भर्ती',
    re.IGNORECASE,
)

HYBRID_PORTALS: list[dict] = [
    {
        'id': 'ibps',
        'org': 'IBPS',
        'url': 'https://www.ibps.in/index.php/crp-updates/',
        'extra_urls': [
            'https://www.ibps.in/',
            'https://www.ibps.in/index.php/rural-bank-xv/',
            'https://www.ibps.in/index.php/crp-clerical-cadre-xvi/',
            'https://www.ibps.in/index.php/crp-po-mt-xvi/',
            'https://www.ibps.in/index.php/crp-specialist-officers-xvi/',
        ],
        'js': True,
    },
    {
        'id': 'ssc',
        'org': 'SSC',
        'url': 'https://ssc.gov.in/home/notice-board',
        'extra_urls': [
            'https://ssc.gov.in/home/result',
            'https://ssc.gov.in/home/answer-key',
            'https://ssc.gov.in/home',
        ],
        'js': True,
    },
    {'id': 'fci', 'org': 'FCI', 'url': 'https://fci.gov.in/', 'js': True},
    {
        'id': 'rrb',
        'org': 'RRB',
        'url': 'https://www.rrbcdg.gov.in/',
        'extra_urls': [
            'https://rrb.indianrailways.gov.in/',
            'https://www.rrbpatna.gov.in/',
            'https://www.rrbbnc.gov.in/',
            'https://www.rrbsecunderabad.gov.in/',
            'https://www.rrbkolkata.gov.in/',
            'https://www.rrcb.gov.in/',
        ],
        'js': False,
    },
    {
        'id': 'br_bpsc',
        'org': 'BPSC',
        'url': 'https://bpsc.bihar.gov.in/',
        'extra_urls': ['https://bpsc.bihar.gov.in/hi/advertisement-2/'],
        'js': False,
    },
    {'id': 'nabard', 'org': 'NABARD', 'url': 'https://www.nabard.org/careers-notices1.aspx?cid=693&id=26', 'js': False},
    {'id': 'epfo', 'org': 'EPFO', 'url': 'https://pmvbry.epfindia.gov.in/archive-recruitments/', 'js': False},
    {
        'id': 'up_sssc',
        'org': 'UPSSSC',
        'url': 'https://upsssc.gov.in/Default.aspx',
        'extra_urls': ['https://upsssc.gov.in/AllNotifications.aspx', 'https://upsssc.gov.in/'],
        'js': False,
    },
    {
        'id': 'up_psc',
        'org': 'UPPSC',
        'url': 'https://uppsc.up.nic.in/',
        'extra_urls': [
            'https://uppsc.up.nic.in/OuterPages/NoticeAlert.aspx',
            'https://uppsc.up.nic.in/CandidatePages/Notifications.aspx',
            'https://uppsc.up.nic.in/CandidatePages/Result/Results.aspx',
        ],
        'js': False,
    },
    {
        'id': 'up_prpb',
        'org': 'UPPRPB',
        'url': 'https://uppbpb.gov.in/home/notice',
        'extra_urls': ['https://uppbpb.gov.in/'],
        'js': False,
    },
    {
        'id': 'up_deled',
        'org': 'UP D.El.Ed',
        'url': 'https://updeled.gov.in/DefaultDELED.aspx',
        'extra_urls': ['https://updeled.gov.in/'],
        'js': False,
    },
    {
        'id': 'up_essc',
        'org': 'UPESSC',
        'url': 'https://apply.upessc.org/',
        'extra_urls': ['https://apply.upessc.org/admit-card', 'https://upessc.up.gov.in/'],
        'js': True,
    },
    {'id': 'rj_psc', 'org': 'RPSC', 'url': 'https://rpsc.rajasthan.gov.in/', 'js': False},
    {'id': 'mp_psc', 'org': 'MPPSC', 'url': 'https://mppsc.mp.gov.in/', 'js': False},
    {'id': 'uk_psc', 'org': 'UKPSC', 'url': 'https://psc.uk.gov.in/', 'js': False},
    {
        'id': 'hr_psc',
        'org': 'HPSC',
        'url': 'https://hpsc.gov.in/',
        'extra_urls': [
            'https://hpsc.gov.in/en-us/Examination/Results',
            'https://hpsc.gov.in/en-us/Instructions/Announcements',
        ],
        'js': False,
    },
    {'id': 'hr_sssc', 'org': 'HSSC', 'url': 'https://hssc.gov.in/', 'js': False},
    {
        'id': 'asrb',
        'org': 'ASRB',
        'url': 'https://www.asrb.org.in/',
        'extra_urls': [
            'https://www.asrb.org.in/vacancy',
            'https://www.asrb.org.in/result',
        ],
        'js': False,
    },
    {'id': 'cg_psc', 'org': 'CGPSC', 'url': 'https://psc.cg.gov.in/', 'js': False},
    {'id': 'hp_psc', 'org': 'HPPSC', 'url': 'https://hppsc.hp.gov.in/', 'js': False},
    {'id': 'patna_high_court', 'org': 'Patna High Court', 'url': 'https://patnahighcourt.gov.in/', 'js': False},
    # Verified National Expansion Portals (exact notice-board & careers sections)
    {'id': 'bssc', 'org': 'BSSC', 'url': 'https://bssc.bihar.gov.in/NoticeBoard.htm', 'extra_urls': ['https://bssc.bihar.gov.in/'], 'js': False},
    {'id': 'mpesb', 'org': 'MPESB', 'url': 'https://esb.mp.gov.in/e_default.html', 'extra_urls': ['https://esb.mp.gov.in/advertisement/Important_message_candidate.htm'], 'js': True},
    {'id': 'rssb', 'org': 'RSMSSB', 'url': 'https://rsmssb.rajasthan.gov.in/page?menuName=Home', 'extra_urls': ['https://rsmssb.rajasthan.gov.in/page?menuName=xSUMQBu0V74='], 'js': True},
    {'id': 'jkssb', 'org': 'JKSSB', 'url': 'https://jkssb.nic.in/WhatsNew.html', 'js': False},
    {'id': 'wbpsc', 'org': 'WBPSC', 'url': 'https://psc.wb.gov.in/notification_announcement.jsp', 'extra_urls': ['https://psc.wb.gov.in/advertisement.jsp', 'https://psc.wb.gov.in/results.jsp'], 'js': False},
    {'id': 'psssb', 'org': 'PSSSB', 'url': 'https://sssb.punjab.gov.in/rules-notifications/', 'extra_urls': ['https://sssb.punjab.gov.in/previous-results/'], 'js': False},
    {'id': 'ossc', 'org': 'OSSC', 'url': 'https://www.ossc.gov.in/Public/OSSC/Default.aspx', 'js': False},
    {'id': 'osssc', 'org': 'OSSSC', 'url': 'https://osssc.gov.in/Public/OSSSC/Default.aspx', 'js': False},
    {'id': 'rbi', 'org': 'RBI Opportunities', 'url': 'https://opportunities.rbi.org.in/Scripts/Vacancies.aspx', 'js': True},
    {'id': 'lic', 'org': 'LIC Careers', 'url': 'https://licindia.in/careers', 'extra_urls': ['https://licindia.in/web/guest/notices'], 'js': True},
    {'id': 'aai', 'org': 'AAI', 'url': 'https://aai.aero.in/en/careers/recruitment', 'js': True},
    {'id': 'fssai', 'org': 'FSSAI', 'url': 'https://www.fssai.gov.in/jobs@fssai.php', 'js': True},
    {'id': 'drdo_rac', 'org': 'DRDO RAC', 'url': 'https://rac.gov.in/content.php?lang=en&id=39', 'extra_urls': ['https://rac.gov.in/content.php?lang=en&id=62'], 'js': False},
    {'id': 'nvs', 'org': 'NVS', 'url': 'https://navodaya.gov.in/nvs/en/Recruitment/Notification-Vacancies/', 'js': True},
]

# The five owner-approved UP exam portals must always be scanned first in
# deterministic order so the 1080s hybrid budget can never skip them.
PRIORITY_PORTAL_IDS: tuple[str, ...] = (
    'up_essc',
    'up_sssc',
    'up_psc',
    'up_prpb',
    'up_deled',
)


def order_portals_for_scan(portals: list[dict]) -> list[dict]:
    """Return priority UP portals first (deterministic), then the rest shuffled."""
    by_id = {p['id']: p for p in portals}
    priority = [by_id[pid] for pid in PRIORITY_PORTAL_IDS if pid in by_id]
    rest = [p for p in portals if p['id'] not in PRIORITY_PORTAL_IDS]
    random.shuffle(rest)
    return priority + rest


def is_sleep_hours_ist() -> bool:
    ist_hour = (datetime.now(UTC) + timedelta(hours=5, minutes=30)).hour
    return ist_hour >= 23 or ist_hour < 5


def parse_json_obj(raw: str) -> dict | None:
    if not raw:
        return None
    cleaned = raw.strip()
    m = re.search(r'```(?:json)?\s*(\{[\s\S]*?\})\s*```', cleaned)
    if m:
        cleaned = m.group(1)
    else:
        m2 = re.search(r'\{[\s\S]*\}', cleaned)
        if m2:
            cleaned = m2.group(0)
    try:
        obj = json.loads(cleaned)
        return obj if isinstance(obj, dict) else None
    except json.JSONDecodeError:
        return None


def call_llm_json(system_prompt: str, user_prompt: str) -> dict | None:
    gemini_keys = [
        k.strip()
        for k in (
            os.environ.get('GEMINI_API_KEY', ''),
            os.environ.get('GEMINI_API_KEY_1', ''),
            os.environ.get('GEMINI_API_KEY_2', ''),
        )
        if k.strip()
    ]
    for key in dict.fromkeys(gemini_keys):
        for model in GEMINI_MODELS[:2]:
            try:
                req = urllib.request.Request(
                    f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}',
                    data=json.dumps({
                        'systemInstruction': {'parts': [{'text': system_prompt}]},
                        'contents': [{'role': 'user', 'parts': [{'text': user_prompt}]}],
                        'generationConfig': {'temperature': 0.15, 'maxOutputTokens': 500, 'responseMimeType': 'application/json'},
                    }).encode('utf-8'),
                    headers={'Content-Type': 'application/json', 'User-Agent': UA},
                    method='POST',
                )
                with urllib.request.urlopen(req, timeout=15) as resp:
                    body = json.loads(resp.read().decode('utf-8', errors='replace'))
                txt = ''.join(p.get('text', '') for p in body.get('candidates', [{}])[0].get('content', {}).get('parts', []))
                parsed = parse_json_obj(txt)
                if parsed:
                    return parsed
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
                continue

    groq_keys = [k.strip() for k in (os.environ.get('GROQ_API_KEY', ''), os.environ.get('GROQ_API_KEY_2', '')) if k.strip()]
    for key in dict.fromkeys(groq_keys):
        for model in GROQ_MODELS[:2]:
            try:
                req = urllib.request.Request(
                    'https://api.groq.com/openai/v1/chat/completions',
                    data=json.dumps({
                        'model': model,
                        'temperature': 0.15,
                        'max_tokens': 500,
                        'response_format': {'type': 'json_object'},
                        'messages': [
                            {'role': 'system', 'content': system_prompt},
                            {'role': 'user', 'content': user_prompt},
                        ],
                    }).encode('utf-8'),
                    headers={'Content-Type': 'application/json', 'Authorization': f'Bearer {key}', 'User-Agent': UA},
                    method='POST',
                )
                with urllib.request.urlopen(req, timeout=15) as resp:
                    body = json.loads(resp.read().decode('utf-8', errors='replace'))
                txt = body.get('choices', [{}])[0].get('message', {}).get('content', '')
                parsed = parse_json_obj(txt)
                if parsed:
                    return parsed
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
                continue
    return None


def sync_api(admin_token: str, payload: dict) -> dict | None:
    req = urllib.request.Request(
        WORKER_SYNC_URL,
        data=json.dumps(payload).encode('utf-8'),
        headers={
            'Authorization': f'Bearer {admin_token}',
            'Content-Type': 'application/json',
            'User-Agent': UA,
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode('utf-8', errors='replace'))
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as e:
        print(f'Sync API error: {e}')
        return None


MAX_PAGINATION_PAGES = 3
PAGINATION_TEXT_RE = re.compile(r'^(?:next|next\s*page|older|more\s+notices|»|›|>>|2|3)$', re.IGNORECASE)
PAGINATION_HREF_RE = re.compile(r'(?:[?&](?:page|p|pg|pageno|pageindex|offset)=\d+|/page/[23]/?(?:$|[?#]))', re.IGNORECASE)


def _is_insecure_tls_allowed(url: str) -> bool:
    raw = os.environ.get('ALLOW_INSECURE_GOV_HOSTS', '').strip()
    if not raw:
        return False
    host = (urllib.parse.urlsplit(url).hostname or '').lower().removeprefix('www.')
    allowed = {h.strip().lower().removeprefix('www.') for h in raw.split(',') if h.strip()}
    return bool(host and (host in allowed or any(host.endswith(f'.{a}') for a in allowed)))


def _build_ssl_context(url: str) -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    # Compatibility with official portals still using legacy TLS renegotiation.
    # Certificate & hostname verification stay fully enforced unless the host is
    # explicitly opted in via ALLOW_INSECURE_GOV_HOSTS for a known broken chain.
    if hasattr(ssl, 'OP_LEGACY_SERVER_CONNECT'):
        ctx.options |= ssl.OP_LEGACY_SERVER_CONNECT
    if _is_insecure_tls_allowed(url):
        print(f'TLS_INSECURE_OPT_IN host={urllib.parse.urlsplit(url).hostname}')
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    return ctx


_BAD_HREF_RE = re.compile(r'[\s\x00-\x1f\x7f]')


def _is_usable_href(href: str) -> bool:
    if not href or href.startswith(('#', 'javascript:', 'mailto:', 'tel:', 'data:')):
        return False
    return not _BAD_HREF_RE.search(href)


def _resolve_official_link(base_url: str, href: str) -> str:
    """Resolve an href safely, rejecting whitespace/control chars, credentials and non-http(s)."""
    if not _is_usable_href(href):
        return ''
    try:
        abs_url = urllib.parse.urljoin(base_url, href)
        parts = urllib.parse.urlsplit(abs_url)
    except ValueError:
        return ''
    if parts.scheme not in ('http', 'https') or not parts.hostname:
        return ''
    if parts.username or parts.password or _BAD_HREF_RE.search(abs_url):
        return ''
    return abs_url


def extract_next_page_urls(html_body: str, base_url: str, max_pages: int = MAX_PAGINATION_PAGES) -> list[str]:
    base_host = (urllib.parse.urlsplit(base_url).hostname or '').lower().removeprefix('www.')
    if not base_host or max_pages <= 1:
        return []
    seen = {base_url}
    out: list[str] = []
    for m in LINK_RE.finditer(html_body):
        if len(out) >= max_pages - 1:
            break
        href = html.unescape((m.group(1) or m.group(2) or m.group(3) or '').strip())
        if not _is_usable_href(href):
            continue
        text = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', m.group(4)))).strip()
        abs_url = _resolve_official_link(base_url, href)
        if not abs_url:
            continue
        l_host = (urllib.parse.urlsplit(abs_url).hostname or '').lower().removeprefix('www.')
        if l_host != base_host or abs_url in seen or PDF_URL_RE.search(abs_url):
            continue
        if PAGINATION_TEXT_RE.match(text) or PAGINATION_HREF_RE.search(abs_url):
            seen.add(abs_url)
            out.append(abs_url)
    return out


_RELAY_DOWN_BASE = ''
# Hosts that already returned a target-specific 503 via the relay in this run;
# skip further relay attempts for the same host so the scan budget is preserved.
_RELAY_TARGET_503_ORIGINS: set[str] = set()


def _fetch_via_relay(url: str) -> tuple[int, str]:
    global _RELAY_DOWN_BASE
    relay_base = os.environ.get('INDIA_RELAY_URL', '').strip().rstrip('/')
    relay_tok = (os.environ.get('INDIA_RELAY_TOKEN') or os.environ.get('ADMIN_API_TOKEN') or '').strip()
    if not relay_base or not relay_tok:
        return 0, ''
    if _RELAY_DOWN_BASE == relay_base:
        return 0, ''
    target_host = (urllib.parse.urlsplit(url).hostname or '').lower()
    if target_host and target_host in _RELAY_TARGET_503_ORIGINS:
        return 0, ''
    relay_url = f'{relay_base}/fetch?url={urllib.parse.quote(url, safe="")}'
    last_err = ''
    last_code = 0
    for attempt in range(2):
        try:
            r_req = urllib.request.Request(
                relay_url,
                headers={'Authorization': f'Bearer {relay_tok}', 'Accept-Encoding': 'gzip', 'User-Agent': UA},
            )
            with urllib.request.urlopen(r_req, timeout=22) as r_resp:
                raw_b = r_resp.read(1_500_000)
                if 'gzip' in (r_resp.headers.get('Content-Encoding') or '').lower() or raw_b[:2] == b'\x1f\x8b':
                    with contextlib.suppress(OSError):
                        raw_b = gzip.decompress(raw_b)
                return r_resp.status, raw_b.decode('utf-8', errors='replace')
        except urllib.error.HTTPError as r_err:
            last_code = r_err.code
            snippet = ''
            with contextlib.suppress(Exception):
                snippet = r_err.read(200).decode('utf-8', errors='replace').replace('\n', ' ').strip()
            last_err = f'{r_err} body={snippet[:200]}'
            if r_err.code < 500 or r_err.code == 501 or attempt == 1:
                break
            time.sleep(1.0)
        except (urllib.error.URLError, TimeoutError, OSError) as r_err:
            last_err = str(r_err)
            if attempt == 1:
                break
            time.sleep(1.0)
    print(f'RELAY_FAIL url={url} err={last_err}')
    if last_code == 503:
        # A 503 can be target-specific (the relay forwarded an upstream 503) or
        # mean the edge relay/tunnel itself is down. Only open the circuit when
        # the relay root is unhealthy too, so one blocked target cannot starve
        # relay fallback for every other portal in this run.
        if _relay_service_reachable(relay_base):
            if target_host:
                _RELAY_TARGET_503_ORIGINS.add(target_host)
            print(f'RELAY_TARGET_503 base={relay_base}; relay root healthy, continuing with other hosts.')
        else:
            _RELAY_DOWN_BASE = relay_base
            print(f'RELAY_CIRCUIT_OPEN base={relay_base} status=503; skipping relay for remainder of run.')
    return 0, ''


def _relay_service_reachable(relay_base: str) -> bool:
    try:
        root_req = urllib.request.Request(f'{relay_base}/', headers={'User-Agent': UA})
        with urllib.request.urlopen(root_req, timeout=8) as root_resp:
            body = root_resp.read(400).decode('utf-8', errors='replace')
            return root_resp.status == 200 and 'exam-hub-india-relay' in body
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return False


def _fetch_single_http_page(url: str) -> tuple[int, str]:
    ctx = _build_ssl_context(url)
    req = urllib.request.Request(
        url,
        headers={
            'User-Agent': UA,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
            'Accept-Encoding': 'gzip',
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=10, context=ctx) as resp:
            raw = resp.read(1_500_000)
            enc = (resp.headers.get('Content-Encoding') or '').lower()
            if 'gzip' in enc or raw[:2] == b'\x1f\x8b':
                try:
                    raw = gzip.decompress(raw)
                except OSError:
                    pass
            return resp.status, raw.decode('utf-8', errors='replace')
    except (urllib.error.URLError, TimeoutError, OSError, ssl.SSLError):
        return _fetch_via_relay(url)


def _extract_links_from_html(body: str, page_url: str) -> list[tuple[str, str, str]]:
    links: list[tuple[str, str, str]] = []
    for m in LINK_RE.finditer(body):
        href = html.unescape((m.group(1) or m.group(2) or m.group(3) or '').strip())
        abs_url = _resolve_official_link(page_url, href)
        if not abs_url:
            continue
        title = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', m.group(4)))).strip()
        ctx_start = max(0, m.start() - 260)
        ctx_end = min(len(body), m.end() + 260)
        row_text = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', body[ctx_start:ctx_end]))).strip()
        listed_date = extract_listing_date_iso(row_text)
        links.append((title, abs_url, listed_date))
    return links


def build_ssc_attachment_url(raw_path: str) -> str:
    normalized = (raw_path or '').strip().replace('\\', '/').lstrip('/')
    if not normalized or any(ord(ch) < 32 or ord(ch) == 127 for ch in normalized):
        return ''
    if any(seg == '..' for seg in normalized.split('/')):
        return ''
    candidate = normalized if re.match(r'^https?://', normalized, re.IGNORECASE) else f'https://ssc.gov.in/api/attachment/{normalized}'
    try:
        parts = urllib.parse.urlsplit(candidate)
    except ValueError:
        return ''
    if parts.scheme != 'https' or (parts.hostname or '').lower() != 'ssc.gov.in':
        return ''
    if parts.username or parts.password:
        return ''
    safe_path = urllib.parse.quote(parts.path, safe="/:@!$&'()*+,;=-._~%")
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, safe_path, parts.query, ''))


SSC_API_PARAMS = (
    'page=1&limit=20&key=createdAt&order=DESC&isPaginationRequired=false'
    '&isAttachment=true&language=english'
    '&attributes=id,headline,examId,contentType,startDate,endDate,language,createdAt'
)
SSC_API_ENDPOINTS = (
    f'https://ssc.gov.in/api/general-website/portal/notice-boards?{SSC_API_PARAMS}',
    f'https://ssc.gov.in/api/general-website/portal/records?{SSC_API_PARAMS}&contentType=results',
    f'https://ssc.gov.in/api/general-website/portal/records?{SSC_API_PARAMS}&contentType=answer-key',
    f'https://ssc.gov.in/api/general-website/portal/records?{SSC_API_PARAMS}&contentType=tentative-vacancy',
)


def _ist_date_from_iso(ts: str) -> str:
    if not ts:
        return ''
    try:
        dt = datetime.fromisoformat(str(ts))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return (dt.astimezone(UTC) + timedelta(hours=5, minutes=30)).date().isoformat()
    except (TypeError, ValueError):
        text = str(ts)
        return text[:10] if re.match(r'^\d{4}-\d{2}-\d{2}', text) else ''


def fetch_ssc_api_links() -> list[tuple[str, str, str]]:
    """Fetch verified SSC Angular JSON endpoints and map PDF attachments to official URLs."""
    out: list[tuple[str, str, str]] = []
    for api_url in SSC_API_ENDPOINTS:
        st, body = _fetch_single_http_page(api_url)
        if st != 200 or not body:
            continue
        try:
            payload = json.loads(body)
        except json.JSONDecodeError:
            continue
        items = payload if isinstance(payload, list) else (payload.get('data') if isinstance(payload, dict) else None)
        if not isinstance(items, list):
            continue
        for it in items[:30]:
            if not isinstance(it, dict):
                continue
            title = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', str(it.get('headline') or '')))).strip()
            if not title:
                continue
            listed_date = _ist_date_from_iso(str(it.get('createdAt') or ''))
            attachments = it.get('attachments')
            if not isinstance(attachments, list):
                continue
            for att in attachments:
                if not isinstance(att, dict):
                    continue
                abs_url = build_ssc_attachment_url(str(att.get('path') or att.get('url') or ''))
                if abs_url:
                    out.append((title, abs_url, listed_date))
    return out


UPSSSC_API_BASE = 'https://upsssc.gov.in/Default.aspx'
UPSSSC_HOST = 'upsssc.gov.in'
UPSSSC_API_METHODS: tuple[str, ...] = (
    'GetNotice',
    'GetAnnouncement',
    'GetImportantResultDeclaration',
    'GetLiveAdvertisements',
)


def _compact_yyyymmdd_to_iso(raw: str) -> str:
    """Convert UPSSSC API YYYYMMDD listing dates to validated YYYY-MM-DD."""
    text = str(raw or '').strip()
    if not re.fullmatch(r'\d{8}', text):
        return ''
    try:
        return datetime.strptime(text, '%Y%m%d').date().isoformat()
    except ValueError:
        return ''


def _post_upsssc_json(url: str, timeout: int = 15) -> tuple[int, str]:
    """POST {} to an official UPSSSC PageMethods JSON endpoint with strict TLS/host checks."""
    try:
        parts = urllib.parse.urlsplit(url)
    except ValueError:
        return 0, ''
    host = (parts.hostname or '').lower().rstrip('.')
    if (
        parts.scheme != 'https'
        or host != UPSSSC_HOST
        or parts.username
        or parts.password
        or not parts.path.startswith('/Default.aspx/')
    ):
        return 0, ''
    ctx = _build_ssl_context(url)
    req = urllib.request.Request(
        url,
        data=b'{}',
        headers={
            'User-Agent': UA,
            'Accept': 'application/json, text/plain, */*',
            'Content-Type': 'application/json; charset=utf-8',
            'X-Requested-With': 'XMLHttpRequest',
            'Referer': UPSSSC_API_BASE,
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            final_url = resp.geturl() if hasattr(resp, 'geturl') else url
            final_host = (urllib.parse.urlsplit(str(final_url or url)).hostname or '').lower().rstrip('.')
            if final_host != UPSSSC_HOST:
                return 0, ''
            raw = resp.read(1_500_000)
            enc = (resp.headers.get('Content-Encoding') or '').lower() if getattr(resp, 'headers', None) else ''
            if 'gzip' in enc or raw[:2] == b'\x1f\x8b':
                with contextlib.suppress(OSError):
                    raw = gzip.decompress(raw)
            return resp.status, raw.decode('utf-8', errors='replace')
    except (urllib.error.URLError, TimeoutError, OSError, ssl.SSLError):
        return 0, ''


def fetch_upsssc_api_links() -> list[tuple[str, str, str]]:
    """Fetch UPSSSC's real ASP.NET PageMethods JSON notices (POST {} endpoints)."""
    out: list[tuple[str, str, str]] = []
    for method in UPSSSC_API_METHODS:
        st, body = _post_upsssc_json(f'{UPSSSC_API_BASE}/{method}')
        if st != 200 or not body:
            continue
        try:
            payload = json.loads(body)
        except json.JSONDecodeError:
            continue
        d = payload.get('d') if isinstance(payload, dict) else None
        if not isinstance(d, dict) or d.get('status') is not True or not isinstance(d.get('data'), list):
            continue
        for it in d['data'][:30]:
            if not isinstance(it, dict):
                continue
            if method == 'GetLiveAdvertisements':
                name = str(it.get('exam_Name_Other') or it.get('name') or it.get('notice_Caption') or '').strip()
                adv_no = str(it.get('advertisement_number') or '').strip()
                adv_date = str(it.get('advertisement_Date') or '').strip()
                parts = [name]
                if adv_no:
                    parts.append(f'Advt No {adv_no}')
                if adv_date:
                    parts.append(f'({adv_date})')
                raw_title = ' '.join(p for p in parts if p)
            else:
                raw_title = str(it.get('notice_Caption') or it.get('notice_Description') or '').strip()
            title = re.sub(
                r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', raw_title))
            ).strip()[:220]
            href = str(it.get('href_URL') or it.get('pathurl') or '').strip()
            if not title or not href:
                continue
            abs_url = _resolve_official_link(UPSSSC_API_BASE, href)
            if not abs_url:
                continue
            host = (urllib.parse.urlsplit(abs_url).hostname or '').lower().rstrip('.')
            if host != UPSSSC_HOST:
                continue
            listed_date = (
                _compact_yyyymmdd_to_iso(str(it.get('entry_Date') or ''))
                or _compact_yyyymmdd_to_iso(str(it.get('advertisement_Date') or ''))
                or _compact_yyyymmdd_to_iso(str(it.get('display_FromDate') or ''))
                or extract_listing_date_iso(str(it.get('advertisement_Date') or ''))
            )
            out.append((title, abs_url, listed_date))
    return out


def fetch_http_links(url: str, *, follow_pagination: bool = True) -> tuple[int, list[tuple[str, str, str]]]:
    status, body = _fetch_single_http_page(url)
    if not body:
        return status, []
    links = _extract_links_from_html(body, url)
    if follow_pagination:
        for next_url in extract_next_page_urls(body, url, MAX_PAGINATION_PAGES):
            st2, body2 = _fetch_single_http_page(next_url)
            if st2 == 200 and body2:
                links.extend(_extract_links_from_html(body2, next_url))
    return status, links


def fetch_playwright_links(
    browser,
    url: str,
    timeout_ms: int = 12000,
    settle_ms: int = 2200,
) -> tuple[int, list[tuple[str, str, str]]]:
    allow_insecure = _is_insecure_tls_allowed(url)
    if allow_insecure:
        print(f'PLAYWRIGHT_TLS_INSECURE_OPT_IN host={urllib.parse.urlsplit(url).hostname}')
    page = browser.new_page(user_agent=UA, ignore_https_errors=allow_insecure)

    def _route_handler(route) -> None:
        # Page may close while an aborted/filtered request is still being routed.
        with contextlib.suppress(Exception):
            if route.request.resource_type in ('image', 'media', 'font'):
                route.abort()
            else:
                route.continue_()

    extract_js = r'''() => {
      const out = [];
      const rowText = (el) => {
        const row = el.closest("tr, li, article, .notice-item, .list-group-item, .card") || el.parentElement;
        return ((row && row.innerText) || "").replace(/\s+/g, " ").trim().slice(0, 400);
      };
      const labelText = (el) => (el.innerText || el.getAttribute("title") || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
      for (const a of document.querySelectorAll("a[href]")) {
        out.push({ text: labelText(a), href: a.getAttribute("href") || a.href || "", row: rowText(a) });
      }
      for (const el of document.querySelectorAll("[data-href], [data-url]")) {
        const href = el.getAttribute("data-href") || el.getAttribute("data-url") || "";
        if (href) out.push({ text: labelText(el), href, row: rowText(el) });
      }
      for (const el of document.querySelectorAll("[onclick]")) {
        const oc = el.getAttribute("onclick") || "";
        const m = oc.match(/(?:window\.open|location\.href\s*=|window\.location\s*=)\s*\(?\s*['"]([^'"]+)['"]/i);
        if (m && m[1]) out.push({ text: labelText(el), href: m[1], row: rowText(el) });
      }
      return out;
    }'''

    try:
        page.route('**/*', _route_handler)
        resp = page.goto(url, wait_until='domcontentloaded', timeout=timeout_ms)
        with contextlib.suppress(Exception):
            page.wait_for_load_state('networkidle', timeout=3500)
        page.wait_for_timeout(settle_ms)
        status = resp.status if resp else 200
        links: list[tuple[str, str, str]] = []
        seen_urls: set[str] = set()
        frames = list(getattr(page, 'frames', []) or []) or [page]
        for frame in frames:
            frame_url = getattr(frame, 'url', '') or url
            if frame_url.startswith('about:'):
                frame_url = url
            raw = None
            with contextlib.suppress(Exception):
                raw = frame.evaluate(extract_js)
            if not isinstance(raw, list):
                continue
            for it in raw:
                if not isinstance(it, dict):
                    continue
                raw_href = str(it.get('href', '')).strip()
                abs_url = _resolve_official_link(frame_url, raw_href) if raw_href else ''
                if not abs_url or abs_url in seen_urls:
                    continue
                seen_urls.add(abs_url)
                links.append((
                    str(it.get('text', '')).strip(),
                    abs_url,
                    extract_listing_date_iso(str(it.get('row', ''))),
                ))
        return status, links
    except Exception as e:  # noqa: BLE001
        print(f'Playwright fetch failed for {url}: {e}')
        return 0, []
    finally:
        page.close()


def ai_review_borderline(org: str, items: list[dict]) -> set[int]:
    if not items:
        return set()
    slice_items = items[:15]
    listing = '\n'.join(f'{i}: {it["title"]} ({it["url"]})' for i, it in enumerate(slice_items))
    sys_p = (
        'Tum Indian sarkari exam portal monitor (@examindiano1) ke AI Quality Reviewer ho. '
        'Check karo in filtered-out links me se KOI BHI link competitive exam students ke liye important hai kya '
        '(notification, vacancy, result, scorecard/marks, admit card/call letter, exam date, cutoff, interview, DV, allotment, corrigendum). '
        'Menu/about/contact/tender/transfer links ko ignore karo. '
        'Return STRICT JSON ONLY: {"important_indexes": [0, 2]}'
    )
    res = call_llm_json(sys_p, f'Portal: {org}\nFiltered-out links:\n{listing}')
    chosen: set[int] = set()
    if res and isinstance(res.get('important_indexes'), list):
        for v in res['important_indexes']:
            if isinstance(v, int) and 0 <= v < len(slice_items):
                chosen.add(v)
    return chosen


def publish_webpage_notice(tg_token: str, chat_id: str, org: str, title: str, url: str) -> bool:
    sys_p = (
        'आप @examindiano1 के अनुभवी हिंदी एडमिन हैं। दिए गए आधिकारिक परीक्षा अपडेट का सटीक हिंदी पोस्ट JSON में बनाएं: '
        '{"headline": "1 दमदार हिंदी शीर्षक", "bullets": ["मुख्य तथ्य 1", "मुख्य तथ्य 2"], "skip": false}. '
        'नियम: कोई तारीख/संख्या खुद न गढ़ें; ⚠️ या disclaimer न लिखें; अगर यह टेंडर/मेनू/गैर-परीक्षा पेज हो तो skip=true करें।'
    )
    ai = call_llm_json(sys_p, f'Board: {org}\nTitle: {title}\nURL: {url}')
    if ai and ai.get('skip') is True:
        return False
    headline = str((ai or {}).get('headline') or f'{org}: {title}').strip()[:180]
    bullets = [str(b).lstrip(' ■•-*').strip() for b in ((ai or {}).get('bullets') or []) if str(b).strip()][:3]
    if not bullets:
        bullets = [f'{org} की आधिकारिक वेबसाइट पर नया परीक्षा अपडेट जारी किया गया है।']

    lines = [f'🌀 <b>{html.escape(headline)}</b>', '']
    for b in bullets:
        lines.append(f'■ {html.escape(b)}')
    lines.extend(['', f'🔗 <a href="{html.escape(url)}">आधिकारिक लिंक देखें ({html.escape(org)})</a>', '<blockquote>https://t.me/examindiano1</blockquote>'])
    caption = '\n'.join(lines)[:1024]

    req = urllib.request.Request(
        f'https://api.telegram.org/bot{tg_token}/sendMessage',
        data=json.dumps({
            'chat_id': chat_id,
            'text': caption,
            'parse_mode': 'HTML',
            'disable_web_page_preview': True,
        }).encode('utf-8'),
        headers={'Content-Type': 'application/json', 'User-Agent': UA},
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read().decode()).get('ok') is True
    except (urllib.error.URLError, OSError, json.JSONDecodeError):
        return False



def discover_via_serper_india(portal_url: str) -> list[tuple[str, str]]:
    """Official-domain-only Google India (gl=in, past 24h) fallback for geo-blocked .gov.in portals."""
    api_key = os.environ.get('SERPER_API_KEY', '').strip()
    if not api_key:
        return []
    host = urllib.parse.urlsplit(portal_url).netloc.lower().removeprefix('www.')
    if not host:
        return []
    req = urllib.request.Request(
        'https://google.serper.dev/search',
        data=json.dumps({
            'q': f'site:{host} (notice OR notification OR result OR scorecard OR "admit card" OR recruitment OR pdf)',
            'gl': 'in',
            'hl': 'en',
            'tbs': 'qdr:d',
            'num': 12,
        }).encode('utf-8'),
        headers={'X-API-KEY': api_key, 'Content-Type': 'application/json', 'User-Agent': UA},
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode('utf-8', errors='replace'))
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
        return []
    out: list[tuple[str, str]] = []
    for item in data.get('organic', []) or []:
        link = str(item.get('link', '')).strip()
        title = str(item.get('title', '')).strip()
        link_host = urllib.parse.urlsplit(link).netloc.lower().removeprefix('www.')
        if link and title and (link_host == host or link_host.endswith(f'.{host}')):
            out.append((title, link))
    return out


def publish_album_via_script(org: str, title: str, pdf_urls: list[str], timeout: int = 240) -> bool:
    try:
        proc = subprocess.run(
            [
                sys.executable,
                '-m',
                'scripts.publish_pdf_notice',
                '--org',
                org,
                '--title',
                title,
                '--url',
                pdf_urls[0],
                '--album-urls',
                json.dumps(pdf_urls[:10]),
            ],
            check=False,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        print(f'Album publisher timed out after {timeout}s for {org}; deferring to next run.')
        return False
    if proc.returncode == 0 and 'PUBLISHED_VISUAL ok=True' in proc.stdout:
        return True
    if proc.returncode != 0:
        print(f'Album publisher failed for {org}: {proc.stderr[-300:]}')
    return False

def publish_visual_via_script(org: str, title: str, url: str, listed_date: str = '', timeout: int = 150) -> str:
    """Return 'published', 'skipped_stale', or 'failed'."""
    cmd = [sys.executable, '-m', 'scripts.publish_pdf_notice', '--org', org, '--title', title, '--url', url]
    if listed_date:
        cmd.extend(['--listed-date', listed_date])
    try:
        proc = subprocess.run(
            cmd,
            check=False,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        print(f'Visual publisher timed out after {timeout}s for {url}; deferring to next run.')
        return 'failed'
    out = proc.stdout or ''
    if proc.returncode == 0 and 'PUBLISHED_VISUAL ok=True' in out:
        return 'published'
    if proc.returncode == 0 and any(
        tag in out
        for tag in ('SKIPPED_STALE_', 'SKIPPED (AI filter)', 'SKIPPED_TEMPLATE_OR_UI_GARBAGE')
    ):
        return 'skipped_stale'
    if proc.returncode != 0:
        print(f'Visual publisher failed for {url}: {proc.stderr[-300:]}')
    return 'failed'


def main() -> int:
    force_run = os.environ.get('FORCE_RUN', 'false').lower() == 'true'
    if not force_run and is_sleep_hours_ist():
        print('IST sleep window (23:00-05:00); skipping.')
        return 0

    admin_token = os.environ.get('ADMIN_API_TOKEN', '').strip()
    tg_token = os.environ.get('TELEGRAM_EXAM_ALERT_BOT_TOKEN', '').strip()
    if not admin_token or not tg_token:
        print('Missing ADMIN_API_TOKEN or TELEGRAM_EXAM_ALERT_BOT_TOKEN.')
        return 1

    global _RELAY_DOWN_BASE
    _RELAY_DOWN_BASE = ''
    _RELAY_TARGET_503_ORIGINS.clear()
    allowed_hosts = build_allowed_hosts(load_all_portals())

    try:
        budget_seconds = int(os.environ.get('HYBRID_SCAN_BUDGET_SECONDS', '1080'))
    except ValueError:
        budget_seconds = 1080
    deadline = time.monotonic() + max(60, budget_seconds)

    from playwright.sync_api import sync_playwright

    total_enqueued = 0
    total_seeded = 0
    processed_portals = 0

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            portals_order = order_portals_for_scan(list(HYBRID_PORTALS))
            for portal in portals_order:
                if time.monotonic() >= deadline:
                    print(f'HYBRID_BUDGET_EXHAUSTED after {processed_portals} portals; deferring remaining to next run.')
                    break
                processed_portals += 1
                pid = portal['id']
                org = portal['org']
                urls = [portal['url'], *portal.get('extra_urls', [])]
                auto_sections: list[str] = []
                raw_links: list[tuple[str, ...]] = []
                best_status = 0
                is_js = bool(portal['js'])
                settle_ms = 1800 if pid == 'up_essc' else (1200 if pid in ('ssc', 'aai', 'fssai', 'nvs') else 900)

                for u in urls:
                    if time.monotonic() >= deadline:
                        break
                    if is_js:
                        st, links = fetch_playwright_links(browser, u, timeout_ms=12000, settle_ms=settle_ms)
                    else:
                        st, links = fetch_http_links(u)
                        # Only spend Playwright time when the server actually returned HTML
                        # with too few links (JS-rendered page); geo/WAF-blocked hosts (status 0)
                        # time out identically in Chromium and burn the scan budget.
                        if st == 200 and len(links) < 3 and time.monotonic() < deadline:
                            st2, links2 = fetch_playwright_links(browser, u, timeout_ms=10000, settle_ms=900)
                            if len(links2) > len(links):
                                st, links = st2, links2
                    if st == 200:
                        best_status = 200
                    elif best_status == 0:
                        best_status = st
                    raw_links.extend(links)

                # SSC Angular portal: verified JSON API returns direct PDF attachment paths even if SPA JS is slow.
                if pid == 'ssc' and time.monotonic() < deadline:
                    api_links = fetch_ssc_api_links()
                    if api_links:
                        raw_links.extend(api_links)
                        if best_status == 0:
                            best_status = 200

                # UPSSSC loads real notices via ASP.NET PageMethods JSON APIs (static HTML is nav-only).
                if pid == 'up_sssc' and time.monotonic() < deadline:
                    api_links = fetch_upsssc_api_links()
                    if api_links:
                        raw_links[:0] = api_links
                        best_status = 200
                        print(f'[{pid}] Official API links={len(api_links)}')

                if raw_links and not portal.get('extra_urls'):
                    base_host = urllib.parse.urlsplit(portal['url']).netloc.lower().removeprefix('www.')
                    seen_sec = {portal['url']}
                    for entry_sec in raw_links:
                        t, link_u = entry_sec[0], entry_sec[1]
                        if len(auto_sections) >= 2:
                            break
                        if not t or len(t) > 60 or not SECTION_LINK_RE.search(t) or PDF_URL_RE.search(link_u):
                            continue
                        l_host = urllib.parse.urlsplit(link_u).netloc.lower().removeprefix('www.')
                        if l_host == base_host and link_u not in seen_sec:
                            seen_sec.add(link_u)
                            auto_sections.append(link_u)
                    for sec_u in auto_sections:
                        if time.monotonic() >= deadline:
                            break
                        _, links_s = (
                            fetch_playwright_links(browser, sec_u, timeout_ms=10000, settle_ms=800)
                            if is_js
                            else fetch_http_links(sec_u)
                        )
                        if links_s:
                            raw_links.extend(links_s)

                if not raw_links and time.monotonic() < deadline:
                    seen_hosts: set[str] = set()
                    for cand_u in urls:
                        if time.monotonic() >= deadline:
                            break
                        h = urllib.parse.urlsplit(cand_u).netloc.lower().removeprefix('www.')
                        if not h or h in seen_hosts:
                            continue
                        seen_hosts.add(h)
                        serper_links = discover_via_serper_india(cand_u)
                        if serper_links:
                            raw_links.extend(serper_links)
                            best_status = 200
                    if raw_links:
                        print(f'[{pid}] Serper India official discovery found {len(raw_links)} links')

                if time.monotonic() >= deadline and not raw_links:
                    print(f'[{pid}] Budget exhausted before scan completed; deferring.')
                    continue

                if not raw_links:
                    sync_api(admin_token, {
                        'action': 'mark_seen',
                        'portal_id': pid,
                        'org': org,
                        'portal_url': portal['url'],
                        'http_status': best_status,
                        'links_found': 0,
                        'error': 'hybrid_timeout_or_blocked',
                        'records': [],
                    })
                    print(f'[{pid}] 0 links (status={best_status})')
                    continue

                seen_urls: set[str] = set()
                candidates: list[dict] = []
                borderline: list[dict] = []

                for entry_raw in raw_links:
                    title, abs_url = entry_raw[0], entry_raw[1]
                    listed_date = entry_raw[2] if len(entry_raw) >= 3 else ""
                    clean = re.sub(r'\s+', ' ', title).strip()
                    if len(clean) < 8 or abs_url in seen_urls:
                        continue
                    if not is_official(abs_url, allowed_hosts):
                        continue
                    if NOISE_RE.search(clean) or NAV_GARBAGE_RE.match(clean):
                        continue
                    seen_urls.add(abs_url)
                    is_pdf = bool(PDF_URL_RE.search(abs_url))
                    entry = {'title': clean[:220], 'url': abs_url, 'is_pdf': is_pdf, 'listed_date': listed_date}
                    if is_pdf or EXAM_RE.search(clean):
                        candidates.append(entry)
                    elif len(clean) >= 18:
                        borderline.append(entry)

                scanned_page_urls = list(dict.fromkeys([*urls, *auto_sections]))
                check = sync_api(admin_token, {
                    'action': 'check_unseen',
                    'portal_id': pid,
                    'org': org,
                    'page_urls': scanned_page_urls,
                    'items': [{'title': c['title'], 'url': c['url']} for c in candidates],
                })
                if not check or not check.get('ok'):
                    continue
                if not check.get('authorized', False):
                    print(f'[{pid}] HELD_UNAUTHORIZED ({check.get("authorization_status", "unverified")}); skipping publish.')
                    continue

                is_seeded = bool(check.get('is_seeded'))
                unseen_candidates = check.get('unseen', [])[:25]

                # AI Borderline Safety Gate for seeded portals
                ai_skipped_records: list[dict] = []
                if is_seeded and borderline:
                    b_check = sync_api(admin_token, {
                        'action': 'check_unseen',
                        'portal_id': pid,
                        'org': org,
                        'items': [{'title': b['title'], 'url': b['url']} for b in borderline[:15]],
                    })
                    unseen_borderline = (b_check or {}).get('unseen', [])[:15]
                    if unseen_borderline:
                        chosen = ai_review_borderline(org, unseen_borderline)
                        for idx, item in enumerate(unseen_borderline):
                            if idx in chosen:
                                unseen_candidates.append(item)
                            else:
                                ai_skipped_records.append({'title': item['title'], 'url': item['url'], 'kind': 'skipped_ai'})

                if not is_seeded:
                    seed_records = [
                        {'title': c['title'], 'url': c['url'], 'kind': 'url'} for c in candidates
                    ] + [
                        {'title': b['title'], 'url': b['url'], 'kind': 'seeded_borderline'} for b in borderline[:40]
                    ]
                    sync_api(admin_token, {
                        'action': 'mark_seen',
                        'portal_id': pid,
                        'org': org,
                        'portal_url': portal['url'],
                        'page_urls': scanned_page_urls,
                        'http_status': best_status or 200,
                        'links_found': len(candidates),
                        'error': '',
                        'set_baseline': True,
                        'records': seed_records,
                    })
                    total_seeded += 1
                    print(f'[{pid}] SEEDED {len(seed_records)} links silently into D1.')
                    continue

                # Discovery -> durable D1 queue -> paced Worker/GitHub publisher.
                # Never publish directly from the scanner: Worker queue enforces
                # 3-5 minute spacing, per-portal fairness, and skip/dead-letter callbacks.
                skipped_records: list[dict] = []
                fresh_unseen: list[dict] = []
                date_by_url = {c['url']: c.get('listed_date', '') for c in candidates + borderline}
                for it in unseen_candidates:
                    ld = date_by_url.get(it['url'], '')
                    it['listed_date'] = ld
                    if ld:
                        if not is_listing_date_fresh(ld):
                            print(f'[{pid}] Skipping old website date ({ld}): {it["title"][:60]}')
                            skipped_records.append({'title': it['title'], 'url': it['url'], 'kind': 'stale_old'})
                            continue
                    else:
                        stale, stale_ref = is_stale_pre_today(it['title'], it['url'])
                        if stale:
                            print(f'[{pid}] Skipping pre-today notice ({stale_ref}): {it["title"][:60]}')
                            skipped_records.append({'title': it['title'], 'url': it['url'], 'kind': 'stale_old'})
                            continue
                    fresh_unseen.append(it)

                enqueued_here = 0
                held_here = 0
                for chunk_start in range(0, len(fresh_unseen[:100]), 25):
                    chunk = fresh_unseen[chunk_start:chunk_start + 25]
                    enq = sync_api(admin_token, {
                        'action': 'enqueue_candidates',
                        'portal_id': pid,
                        'org': org,
                        'items': [
                            {'title': it['title'], 'url': it['url'], 'listed_date': it.get('listed_date', '')}
                            for it in chunk
                        ],
                    })
                    if enq and enq.get('ok'):
                        enqueued_here += int(enq.get('enqueued') or 0)
                        held_here += int(enq.get('held') or 0)
                    else:
                        print(f'[{pid}] enqueue_candidates failed for chunk {chunk_start // 25 + 1}; will retry next run.')
                total_enqueued += enqueued_here

                sync_api(admin_token, {
                    'action': 'mark_seen',
                    'portal_id': pid,
                    'org': org,
                    'portal_url': portal['url'],
                    'http_status': best_status or 200,
                    'links_found': len(candidates),
                    'error': '',
                    'records': skipped_records + ai_skipped_records,
                })
                print(
                    f'[{pid}] links={len(candidates)} unseen={len(unseen_candidates)} '
                    f'enqueued={enqueued_here} held={held_here} '
                    f'stale_or_ai_skipped={len(skipped_records) + len(ai_skipped_records)}'
                )
        finally:
            browser.close()

    print(f'HYBRID_DONE seeded={total_seeded} enqueued={total_enqueued}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
