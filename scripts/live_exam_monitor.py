#!/usr/bin/env python3
"""10-min official exam portal monitor -> PDF Page 1 image + @examupdatehub1."""
from __future__ import annotations

import argparse
import hashlib
import html
import http.client
import json
import os
import re
import ssl
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from scripts.collectors.pdf_renderer import DEFAULT_WATERMARK_TEXT, render_pdf_first_page

UA = 'Mozilla/5.0 (compatible; ExamUpdateHub/1.0; +https://t.me/examupdatehub1)'
OFFICIAL_SUFFIXES = ('.gov.in', '.nic.in', '.ac.in')

PORTALS = (
    ('upsc', 'UPSC', 'https://www.upsc.gov.in/'),
    ('uppsc', 'UPPSC', 'https://uppsc.up.nic.in/'),
    ('upsssc', 'UPSSSC', 'https://upsssc.gov.in/'),
    ('ssc', 'SSC', 'https://ssc.gov.in/'),
    ('nta', 'NTA', 'https://www.nta.ac.in/'),
    ('rrb', 'RRB', 'https://www.rrbcdg.gov.in/'),
    ('upprpb', 'UPPRPB', 'https://uppbpb.gov.in/'),
)

NOISE_RE = re.compile(r'\b(?:tender|niq|nit\s+no|quotation|rfp|transfer\s+order|posting\s+order|pension)\b|निविदा|टेंडर', re.I)
EXAM_RE = re.compile(
    r'\b(?:recruit|vacanc|advt|admit\s*card|hall\s*ticket|result|merit|cut-?off|answer\s*key|'
    r'exam|schedule|calendar|syllabus|corrigendum|court|notice|selection|district\s+information\s+slip)\b|'
    r'भर्ती|विज्ञापन|प्रवेश\s+पत्र|परिणाम|उत्तर\s+कुंजी|परीक्षा|शुद्धिपत्र|सूचना',
    re.I,
)


def is_official(url: str) -> bool:
    p = urllib.parse.urlsplit(url.strip())
    return p.scheme in {'http', 'https'} and bool(p.hostname) and p.hostname.lower().rstrip('.').endswith(OFFICIAL_SUFFIXES)


def is_sleep_hours_ist() -> bool:
    ist = datetime.now(UTC) + timedelta(hours=5, minutes=30)
    return ist.hour >= 23 or ist.hour < 5


def fetch_bytes(url: str, timeout: int = 18) -> bytes | None:
    if not is_official(url):
        return None
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ssl.create_default_context()) as r:
            return r.read(12 * 1024 * 1024) if is_official(r.geturl()) else None
    except http.client.IncompleteRead as exc:
        return exc.partial
    except (urllib.error.URLError, TimeoutError, OSError, ssl.SSLError):
        return None


def classify(title: str) -> tuple[str, str, str]:
    low = title.lower()
    if any(k in low for k in ('admit card', 'hall ticket', 'district information slip', 'प्रवेश पत्र')):
        return '🎫', 'एडमिट कार्ड अपडेट', '#AdmitCard'
    if any(k in low for k in ('result', 'merit', 'selected', 'परिणाम')):
        return '🏆', 'परीक्षा परिणाम अपडेट', '#Result'
    if any(k in low for k in ('answer key', 'उत्तर कुंजी')):
        return '📝', 'उत्तर कुंजी (Answer Key)', '#AnswerKey'
    if any(k in low for k in ('calendar', 'schedule', 'time table', 'परीक्षा')):
        return '📅', 'परीक्षा कार्यक्रम', '#ExamSchedule'
    if any(k in low for k in ('advt', 'recruit', 'vacanc', 'भर्ती', 'विज्ञापन')):
        return '🔥', 'नई भर्ती सूचना', '#Recruitment'
    return '📢', 'आधिकारिक परीक्षा सूचना', '#OfficialNotice'


def build_caption(org: str, title: str, url: str, has_img: bool) -> str:
    emoji, label, tag = classify(title)
    now_ist = (datetime.now(UTC) + timedelta(hours=5, minutes=30)).strftime('%d %b %Y, %I:%M %p IST')
    doc_line = '📄 <i>आधिकारिक PDF का 1st Page ऊपर देखें</i>' if has_img else '🌐 <i>आधिकारिक पोर्टल सूचना</i>'
    return (
        f'{emoji} <b>{html.escape(org)} | {label}</b> ✔️\n\n'
        f'<b>{html.escape(title)}</b>\n\n'
        f'{doc_line}\n'
        f'📅 <b>अपडेट समय:</b> <i>{now_ist}</i>\n'
        f'🔗 <a href="{html.escape(url)}">आधिकारिक नोटिस / PDF देखें ({html.escape(org)})</a>\n\n'
        f'⚠️ <i>कृपया आधिकारिक वेबसाइट पर विवरण अवश्य सत्यापित करें।</i>\n\n'
        f'#{re.sub(r"[^A-Za-z0-9]", "", org)} {tag} #ExamUpdateHub\n'
        f'📢 <b>Join Now:</b> @examupdatehub1 | https://t.me/examupdatehub1'
    )[:1024]


def send_photo(token: str, chat_id: str, png: Path, caption: str, fname: str) -> bool:
    b = f'----Hub{uuid.uuid4().hex}'
    parts = [
        f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        for k, v in (('chat_id', chat_id), ('caption', caption), ('parse_mode', 'HTML'))
    ]
    parts.append(
        f'--{b}\r\nContent-Disposition: form-data; name="photo"; filename="{fname}"\r\nContent-Type: image/png\r\n\r\n'.encode()
        + png.read_bytes() + b'\r\n'
    )
    parts.append(f'--{b}--\r\n'.encode())
    req = urllib.request.Request(
        f'https://api.telegram.org/bot{token}/sendPhoto',
        data=b''.join(parts),
        headers={'Content-Type': f'multipart/form-data; boundary={b}', 'User-Agent': UA},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=25) as r:
        return bool(json.loads(r.read().decode()).get('ok'))


def send_text(token: str, chat_id: str, text: str) -> bool:
    data = json.dumps({'chat_id': chat_id, 'text': text, 'parse_mode': 'HTML'}).encode()
    req = urllib.request.Request(
        f'https://api.telegram.org/bot{token}/sendMessage',
        data=data, headers={'Content-Type': 'application/json', 'User-Agent': UA}, method='POST',
    )
    with urllib.request.urlopen(req, timeout=25) as r:
        return bool(json.loads(r.read().decode()).get('ok'))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--state-file', default='state/published_hashes.json')
    ap.add_argument('--max-posts', type=int, default=2)
    ap.add_argument('--ignore-quiet-hours', action='store_true')
    args = ap.parse_args()

    if not args.ignore_quiet_hours and is_sleep_hours_ist():
        print('SLEEP: 11 PM - 5 AM IST quiet window.')
        return 0

    token = os.environ.get('TELEGRAM_EXAM_ALERT_BOT_TOKEN', '').strip()
    chat_id = os.environ.get('TELEGRAM_EXAM_CHAT_ID', '@examupdatehub1').strip()
    if not token:
        print('Missing bot token')
        return 0

    state_path = Path(args.state_file)
    known = set(json.loads(state_path.read_text()).get('hashes', [])) if state_path.exists() else set()
    first_run = len(known) == 0
    sent = 0

    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        for sid, org, base_url in PORTALS:
            raw = fetch_bytes(base_url, timeout=15)
            if not raw:
                continue
            page = raw.decode('utf-8', errors='replace')
            seen_u: set[str] = set()
            for m in re.finditer(r'<a\b[^>]*href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', page, re.I | re.S):
                href = html.unescape(m.group(1)).strip()
                title = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', html.unescape(m.group(2)))).strip()
                abs_url = urllib.parse.urljoin(base_url, href)
                if not is_official(abs_url) or abs_url in seen_u or len(title) < 12:
                    continue
                if NOISE_RE.search(title) or ('.pdf' not in abs_url.lower() and not EXAM_RE.search(title)):
                    continue
                seen_u.add(abs_url)
                h = hashlib.sha256(f'{org}|{abs_url}'.encode()).hexdigest()
                if h in known:
                    continue
                if sent >= args.max_posts:
                    if first_run:
                        known.add(h)
                    continue
                png_path = None
                if '.pdf' in abs_url.lower():
                    pdf_raw = fetch_bytes(abs_url, timeout=20)
                    if pdf_raw and pdf_raw[:4] == b'%PDF':
                        pdf_f = tmp / f'{sid}_{sent}.pdf'
                        pdf_f.write_bytes(pdf_raw)
                        png_path = render_pdf_first_page(pdf_f, tmp / f'{sid}_{sent}.png', dpi=170, watermark_text=DEFAULT_WATERMARK_TEXT)
                cap = build_caption(org, title[:220], abs_url, bool(png_path))
                ok = send_photo(token, chat_id, png_path, cap, f'{org}_@examupdatehub1.png') if png_path else send_text(token, chat_id, cap)
                if ok:
                    known.add(h)
                    sent += 1
                    print(f'PUBLISHED: {org} -> {title[:80]}')

    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(json.dumps({'hashes': sorted(known)[-5000:]}))
    print(f'DONE: sent={sent}, tracked={len(known)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
