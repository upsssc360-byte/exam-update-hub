#!/usr/bin/env python3
"""Official Indian Exam Portal Monitor (59 portals) -> @examindiano1."""
from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import html
import http.client
import json
import os
import random
import re
import ssl
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import yaml

from scripts.collectors.pdf_renderer import render_pdf_first_page
from scripts.notice_summarizer import (
    NoticeSummary,
    canonical_topic_key,
    extract_html_text,
    extract_pdf_text,
    is_generic_anchor,
    summarize_notice,
)

UA = 'Mozilla/5.0 (compatible; ExamUpdateHub/1.0; +https://t.me/examindiano1)'
OFFICIAL_SUFFIXES = ('.gov.in', '.nic.in', '.ac.in', '.org.in')
REPO_ROOT = Path(__file__).resolve().parents[1]

CENTRAL_PORTALS: tuple[tuple[str, str, str], ...] = (
    ('upsc', 'UPSC', 'https://www.upsc.gov.in/whats-new'),
    ('ssc', 'SSC', 'https://ssc.gov.in/home/notice-board'),
    ('nta', 'NTA', 'https://nta.ac.in/'),
    ('rrb', 'RRB', 'https://www.rrbcdg.gov.in/'),
    ('ibps', 'IBPS', 'https://www.ibps.in/'),
    ('sbi', 'SBI', 'https://sbi.co.in/web/careers/current-openings'),
    ('rbi', 'RBI', 'https://opportunities.rbi.org.in/Scripts/Vacancies.aspx'),
    ('nabard', 'NABARD', 'https://www.nabard.org/careers-notices1.aspx?cid=693&id=26'),
    ('fci', 'FCI', 'https://fci.gov.in/'),
    ('ctet', 'CTET', 'https://ctet.nic.in/'),
    ('epfo', 'EPFO', 'https://www.epfindia.gov.in/site_en/Recruitments.php'),
    ('icar', 'ICAR', 'https://icar.org.in/'),
    ('asrb', 'ASRB', 'https://www.asrb.org.in/'),
    ('india_post', 'India Post', 'https://www.indiapost.gov.in/'),
)

TIER1_IDS = frozenset({
    'upsc', 'ssc', 'nta', 'rrb', 'ibps', 'sbi', 'rbi', 'nabard', 'fci', 'ctet',
    'up_psc', 'up_sssc', 'up_prpb', 'up_deled',
})

TIER2_IDS = frozenset({
    'br_bpsc', 'mp_psc', 'rj_psc', 'hr_psc', 'uk_psc', 'dl_dsssb', 'jh_psc',
    'cg_psc', 'mh_psc', 'gj_psc', 'wb_psc', 'tn_psc', 'ka_psc', 'kl_psc',
    'epfo', 'icar', 'asrb', 'india_post',
    'supreme_court_india', 'allahabad_high_court', 'patna_high_court',
    'delhi_high_court', 'central_administrative_tribunal',
})

NOISE_RE = re.compile(
    r'\b(?:tender|niq|nit\s+no|quotation|rfp|transfer\s+order|'
    r'posting\s+order|pension)\b|निविदा|टेंडर',
    re.IGNORECASE,
)
EXAM_RE = re.compile(
    r'\b(?:recruit|vacanc|advt|admit\s*card|hall\s*ticket|result|merit|cut-?off|'
    r'answer\s*key|exam|schedule|calendar|syllabus|corrigendum|court|notice|'
    r'selection|district\s+information\s+slip)\b|'
    r'भर्ती|विज्ञापन|प्रवेश\s+पत्र|परिणाम|उत्तर\s+कुंजी|परीक्षा|शुद्धिपत्र|सूचना',
    re.IGNORECASE,
)
LINK_RE = re.compile(r'<a\b[^>]*href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', re.IGNORECASE | re.DOTALL)


def _short_org_label(full_name: str, fallback: str) -> str:
    m = re.search(r'\(([A-Za-z0-9 .&-]{2,18})\)', full_name)
    if m:
        return m.group(1).strip()
    cleaned = full_name.strip()
    return cleaned if len(cleaned) <= 28 else fallback.upper()


def load_all_portals() -> list[tuple[str, str, str]]:
    """Load Central + 39 State/UT + 6 Court official portals."""
    portals: list[tuple[str, str, str]] = list(CENTRAL_PORTALS)
    seen_ids = {pid for pid, _, _ in portals}
    nd_dir = REPO_ROOT / 'config' / 'national_directory'

    states_yaml = nd_dir / 'states_and_uts.yaml'
    if states_yaml.exists():
        data = yaml.safe_load(states_yaml.read_text(encoding='utf-8')) or {}
        for jur in data.get('jurisdictions', []):
            jname = str(jur.get('name', '')).strip()
            for src in jur.get('sources', []):
                sid = str(src.get('id', '')).strip()
                url = str(src.get('official_url', '')).strip()
                if not sid or not url or sid in seen_ids:
                    continue
                org_raw = str(
                    src.get('organization') or src.get('board_name') or jname
                ).strip()
                portals.append((sid, _short_org_label(org_raw, sid), url))
                seen_ids.add(sid)

    courts_yaml = nd_dir / 'court_legal_sources.yaml'
    if courts_yaml.exists():
        data = yaml.safe_load(courts_yaml.read_text(encoding='utf-8')) or {}
        for src in data.get('court_sources', []):
            sid = str(src.get('id', '')).strip()
            url = str(
                src.get('orders_section_url') or src.get('official_url') or ''
            ).strip()
            if not sid or not url or sid in seen_ids:
                continue
            cname = str(src.get('court_name', sid)).strip()
            portals.append((sid, _short_org_label(cname, sid), url))
            seen_ids.add(sid)

    return portals


def build_allowed_hosts(portals: list[tuple[str, str, str]]) -> frozenset[str]:
    hosts: set[str] = set()
    for _, _, url in portals:
        host = (urllib.parse.urlsplit(url).hostname or '').lower().rstrip('.')
        if host:
            hosts.add(host)
            if host.startswith('www.'):
                hosts.add(host[4:])
    return frozenset(hosts)


def select_due_portals(
    portals: list[tuple[str, str, str]],
    now_ist: datetime,
    all_portals: bool = False,
) -> list[tuple[str, str, str]]:
    """Select portals due in this 10-min slot (5:00-5:15 AM IST sweeps all)."""
    if all_portals or (now_ist.hour == 5 and now_ist.minute < 15):
        return portals
    slot = (now_ist.hour * 60 + now_ist.minute) // 10
    include_t2 = (slot % 4) == 0
    include_t3 = (slot % 8) == 0
    selected: list[tuple[str, str, str]] = []
    for item in portals:
        sid = item[0]
        if sid in TIER1_IDS:
            selected.append(item)
        elif sid in TIER2_IDS:
            if include_t2:
                selected.append(item)
        elif include_t3:
            selected.append(item)
    return selected


def is_official(url: str, allowed_hosts: frozenset[str] = frozenset()) -> bool:
    p = urllib.parse.urlsplit(url.strip())
    if p.scheme not in {'http', 'https'} or not p.hostname:
        return False
    host = p.hostname.lower().rstrip('.')
    if host.endswith(OFFICIAL_SUFFIXES):
        return True
    return host in allowed_hosts or any(host.endswith(f'.{h}') for h in allowed_hosts)


def is_sleep_hours_ist(now_ist: datetime | None = None) -> bool:
    ist = now_ist or (datetime.now(UTC) + timedelta(hours=5, minutes=30))
    return ist.hour >= 23 or ist.hour < 5


def fetch_bytes(
    url: str, allowed_hosts: frozenset[str], timeout: int = 12
) -> bytes | None:
    if not is_official(url, allowed_hosts):
        return None
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    ctx = ssl.create_default_context()
    # Protocol compatibility only; certificate/hostname verification stays strict.
    if hasattr(ssl, 'OP_LEGACY_SERVER_CONNECT'):
        ctx.options |= ssl.OP_LEGACY_SERVER_CONNECT
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
            if is_official(r.geturl(), allowed_hosts):
                return r.read(12 * 1024 * 1024)
            return None
    except http.client.IncompleteRead as exc:
        return exc.partial
    except (urllib.error.URLError, TimeoutError, OSError, ssl.SSLError):
        return None


def classify(title: str) -> tuple[str, str, str]:
    low = title.lower()
    admit_keys = (
        'admit card', 'hall ticket', 'district information slip', 'प्रवेश पत्र'
    )
    if any(k in low for k in admit_keys):
        return '🎫', 'एडमिट कार्ड अपडेट', '#AdmitCard'
    if any(k in low for k in ('result', 'merit', 'selected', 'परिणाम')):
        return '🏆', 'परीक्षा परिणाम अपडेट', '#Result'
    if any(k in low for k in ('answer key', 'उत्तर कुंजी')):
        return '📝', 'उत्तर कुंजी (Answer Key)', '#AnswerKey'
    if any(k in low for k in ('calendar', 'schedule', 'time table', 'परीक्षा')):
        return '📅', 'परीक्षा कार्यक्रम', '#ExamSchedule'
    if any(k in low for k in ('advt', 'recruit', 'vacanc', 'भर्ती', 'विज्ञापन')):
        return '🔥', 'नई भर्ती सूचना', '#Recruitment'
    return '🌀', 'आधिकारिक परीक्षा सूचना', '#OfficialNotice'


def find_embedded_pdf_url(
    raw_html: bytes, page_url: str, allowed_hosts: frozenset[str]
) -> str | None:
    """Find a direct official PDF link embedded inside an HTML notice page."""
    text = raw_html.decode('utf-8', errors='replace')
    for m in LINK_RE.finditer(text):
        href = html.unescape(m.group(1) or m.group(2) or m.group(3) or '').strip()
        if not any(k in href.lower() for k in ('.pdf', 'open_pdf', 'viewpdf', 'downloadpdf')):
            continue
        candidate = urllib.parse.urljoin(page_url, href)
        if is_official(candidate, allowed_hosts):
            return candidate
    return None


def build_caption(
    org: str,
    title: str,
    url: str,
    has_img: bool,
    summary: NoticeSummary | None = None,
) -> str:
    """Build a crisp, human-admin Hindi Telegram caption with key bullet points."""
    emoji, _, _ = classify(title)
    link_label = (
        f'आधिकारिक PDF देखें ({html.escape(org)})'
        if has_img
        else f'आधिकारिक लिंक देखें ({html.escape(org)})'
    )
    headline = summary.headline if (summary and summary.headline) else title
    bullets = summary.bullets if summary else ()

    safe_head = headline[:180]
    safe_bullets = [b[:210] for b in bullets[:3]]
    footer = [
        '',
        f'🔗 <a href="{html.escape(url, quote=True)}">{link_label}</a>',
        '<blockquote>https://t.me/examindiano1</blockquote>',
    ]
    while True:
        lines = [f'{emoji} <b>{html.escape(safe_head)}</b>']
        if safe_bullets:
            lines.append('')
            for b in safe_bullets:
                lines.append(f'■ {html.escape(b)}')
        lines.extend(footer)
        candidate = '\n'.join(lines)
        if len(candidate) <= 1024:
            return candidate
        if safe_bullets:
            safe_bullets.pop()
        else:
            return candidate[:1024]


def send_photo(token: str, chat_id: str, png: Path, caption: str, fname: str) -> bool:
    b = f'----Hub{uuid.uuid4().hex}'
    parts = [
        f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        for k, v in (('chat_id', chat_id), ('caption', caption), ('parse_mode', 'HTML'))
    ]
    parts.append(
        f'--{b}\r\nContent-Disposition: form-data; name="photo"; filename="{fname}"\r\n'
        f'Content-Type: image/png\r\n\r\n'.encode()
        + png.read_bytes()
        + b'\r\n'
    )
    parts.append(f'--{b}--\r\n'.encode())
    headers = {
        'Content-Type': f'multipart/form-data; boundary={b}',
        'User-Agent': UA,
    }
    req = urllib.request.Request(
        f'https://api.telegram.org/bot{token}/sendPhoto',
        data=b''.join(parts),
        headers=headers,
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=25) as r:
        return bool(json.loads(r.read().decode()).get('ok'))


def send_text(token: str, chat_id: str, text: str) -> bool:
    payload = {'chat_id': chat_id, 'text': text, 'parse_mode': 'HTML'}
    data = json.dumps(payload).encode()
    req = urllib.request.Request(
        f'https://api.telegram.org/bot{token}/sendMessage',
        data=data,
        headers={'Content-Type': 'application/json', 'User-Agent': UA},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=25) as r:
        return bool(json.loads(r.read().decode()).get('ok'))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--state-file', default='state/published_hashes.json')
    ap.add_argument('--max-posts', type=int, default=0, help='0 = unlimited on normal runs')
    ap.add_argument('--ignore-quiet-hours', action='store_true')
    ap.add_argument('--all-portals', action='store_true')
    args = ap.parse_args()

    now_ist = datetime.now(UTC) + timedelta(hours=5, minutes=30)
    if not args.ignore_quiet_hours and is_sleep_hours_ist(now_ist):
        print('SLEEP: 11 PM - 5 AM IST quiet window.')
        return 0

    token = os.environ.get('TELEGRAM_EXAM_ALERT_BOT_TOKEN', '').strip()
    chat_id = os.environ.get('TELEGRAM_EXAM_CHAT_ID', '-1005639528588').strip()
    if not token:
        print('Missing bot token')
        return 0

    all_portals = load_all_portals()
    allowed_hosts = build_allowed_hosts(all_portals)
    due_portals = select_due_portals(all_portals, now_ist, all_portals=args.all_portals)
    print(f'PORTALS: total={len(all_portals)}, checking={len(due_portals)}')

    state_path = Path(args.state_file)
    known = (
        set(json.loads(state_path.read_text()).get('hashes', []))
        if state_path.exists()
        else set()
    )
    first_run = len(known) == 0
    sent = 0

    def _fetch_one(item: tuple[str, str, str]) -> tuple[str, str, str, bytes | None]:
        sid, org, base_url = item
        return sid, org, base_url, fetch_bytes(base_url, allowed_hosts, timeout=12)

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        fetched = list(pool.map(_fetch_one, due_portals))

    try:
      with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        for sid, org, base_url, raw in fetched:
            if not raw:
                continue
            page = raw.decode('utf-8', errors='replace')
            seen_u: set[str] = set()
            seen_topics: set[str] = set()
            for m in LINK_RE.finditer(page):
                href = html.unescape(m.group(1) or m.group(2) or m.group(3) or '').strip()
                raw_txt = re.sub(r'<[^>]+>', ' ', html.unescape(m.group(4)))
                title = re.sub(r'\s+', ' ', raw_txt).strip()
                abs_url = urllib.parse.urljoin(base_url, href)
                if (
                    not is_official(abs_url, allowed_hosts)
                    or abs_url in seen_u
                    or is_generic_anchor(title)
                ):
                    continue
                is_pdf = any(k in abs_url.lower() for k in ('.pdf', 'open_pdf', 'viewpdf', 'downloadpdf', 'getpdf'))
                if NOISE_RE.search(title) or (not is_pdf and not EXAM_RE.search(title)):
                    continue
                topic_key = canonical_topic_key(org, title)
                if topic_key in seen_topics:
                    continue
                seen_u.add(abs_url)
                seen_topics.add(topic_key)

                url_hash = hashlib.sha256(f'{org}|{abs_url}'.encode()).hexdigest()
                topic_hash = hashlib.sha256(f'topic|{topic_key}'.encode()).hexdigest()
                if url_hash in known or topic_hash in known:
                    continue
                effective_limit = (
                    args.max_posts if args.max_posts > 0 else (3 if first_run else 10**9)
                )
                if sent >= effective_limit:
                    if first_run:
                        known.add(url_hash)
                        known.add(topic_hash)
                    continue

                png_path: Path | None = None
                extracted_text = ''
                target_url = abs_url

                if is_pdf:
                    pdf_raw = fetch_bytes(abs_url, allowed_hosts, timeout=18)
                    if pdf_raw and pdf_raw[:4] == b'%PDF':
                        pdf_f = tmp / f'{sid}_{sent}.pdf'
                        pdf_f.write_bytes(pdf_raw)
                        extracted_text = extract_pdf_text(pdf_f)
                        png_path = render_pdf_first_page(
                            pdf_f,
                            tmp / f'{sid}_{sent}.png',
                            dpi=170,
                            watermark_text='Join Now: @examindiano1',
                        )
                else:
                    dest_raw = fetch_bytes(abs_url, allowed_hosts, timeout=12)
                    if dest_raw:
                        if dest_raw[:4] == b'%PDF':
                            pdf_f = tmp / f'{sid}_{sent}.pdf'
                            pdf_f.write_bytes(dest_raw)
                            extracted_text = extract_pdf_text(pdf_f)
                            png_path = render_pdf_first_page(
                                pdf_f,
                                tmp / f'{sid}_{sent}.png',
                                dpi=170,
                                watermark_text='Join Now: @examindiano1',
                            )
                        else:
                            extracted_text = extract_html_text(dest_raw)
                            emb_pdf = find_embedded_pdf_url(dest_raw, abs_url, allowed_hosts)
                            if emb_pdf:
                                pdf_raw = fetch_bytes(emb_pdf, allowed_hosts, timeout=18)
                                if pdf_raw and pdf_raw[:4] == b'%PDF':
                                    pdf_f = tmp / f'{sid}_{sent}.pdf'
                                    pdf_f.write_bytes(pdf_raw)
                                    pdf_txt = extract_pdf_text(pdf_f)
                                    if len(pdf_txt) > len(extracted_text):
                                        extracted_text = pdf_txt
                                    png_path = render_pdf_first_page(
                                        pdf_f,
                                        tmp / f'{sid}_{sent}.png',
                                        dpi=170,
                                        watermark_text='Join Now: @examindiano1',
                                    )
                                    target_url = emb_pdf

                _, label, _ = classify(title)
                summary = summarize_notice(
                    org,
                    title[:220],
                    target_url,
                    label,
                    extracted_text=extracted_text,
                    image_path=png_path,
                )
                if summary.skip:
                    known.add(url_hash)
                    known.add(topic_hash)
                    print(f'SKIPPED (AI filter): {org} -> {title[:80]}')
                    continue

                cap = build_caption(org, title[:220], target_url, bool(png_path), summary=summary)
                fname = f'{org}_@examindiano1.png'
                ok = (
                    send_photo(token, chat_id, png_path, cap, fname)
                    if png_path
                    else send_text(token, chat_id, cap)
                )
                if ok:
                    known.add(url_hash)
                    known.add(topic_hash)
                    sent += 1
                    print(f'PUBLISHED (ai={summary.used_ai}): {org} -> {summary.headline[:80]}')
                    time.sleep(random.uniform(65.0, 95.0))

    finally:
        state_path.parent.mkdir(parents=True, exist_ok=True)
        state_path.write_text(json.dumps({'hashes': sorted(known)[-10000:]}))
    print(f'DONE: sent={sent}, tracked={len(known)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
