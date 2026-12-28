#!/usr/bin/env python3
"""Unified HD Visual Notice Publisher (PDF Front-Page + Webpage HD Screenshot).

For EVERY official exam update (whether PDF or Webpage):
1. If URL is a PDF (or webpage embeds a direct official PDF): downloads the PDF,
   renders its crisp HD Front Page PNG (180 DPI via PyMuPDF), reads text + Gemini Vision,
   and publishes via Telegram `sendPhoto` with the direct official PDF link.
2. If URL is a webpage notice (non-PDF): opens the exact notice URL in headless
   Chromium (Playwright, 1280x900 @2x HD), captures a clean HD screenshot + visible
   rendered text, reads it with Gemini Vision to extract real factual Hindi bullets,
   and publishes via Telegram `sendPhoto` with the exact direct notice link.

Zero text-only posts, zero vague generic bullets, zero resends.
"""
from __future__ import annotations

import argparse
import gzip
import html
import json
import os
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
from email.utils import parsedate_to_datetime
from pathlib import Path

from scripts.collectors.pdf_renderer import render_pdf_first_page
from scripts.collectors.telegram_sender import send_telegram_document
from scripts.live_exam_monitor import (
    build_allowed_hosts,
    classify,
    is_official,
    load_all_portals,
)
from scripts.notice_summarizer import (
    NoticeSummary,
    extract_pdf_text,
    summarize_notice,
)

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
PDF_HREF_RE = re.compile(r'\.pdf(?:$|[?#])|open_pdf|viewpdf|downloadpdf|getpdf|noticepdf', re.IGNORECASE)


_MONTH_NUM = {
    'jan': 1, 'january': 1, 'जनवरी': 1,
    'feb': 2, 'february': 2, 'फरवरी': 2, 'फ़रवरी': 2,
    'mar': 3, 'march': 3, 'मार्च': 3,
    'apr': 4, 'april': 4, 'अप्रैल': 4,
    'may': 5, 'मई': 5,
    'jun': 6, 'june': 6, 'जून': 6,
    'jul': 7, 'july': 7, 'जुलाई': 7,
    'aug': 8, 'august': 8, 'अगस्त': 8,
    'sep': 9, 'sept': 9, 'september': 9, 'सितंबर': 9, 'सितम्बर': 9,
    'oct': 10, 'october': 10, 'अक्टूबर': 10, 'अक्तूबर': 10,
    'nov': 11, 'november': 11, 'नवंबर': 11, 'नवम्बर': 11,
    'dec': 12, 'december': 12, 'दिसंबर': 12, 'दिसम्बर': 12,
}
_DEVANAGARI_DIGITS = str.maketrans('०१२३४५६७८९', '0123456789')
_HINDI_MONTH_PAT = 'जनवरी|फरवरी|फ़रवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|सितम्बर|अक्टूबर|अक्तूबर|नवंबर|नवम्बर|दिसंबर|दिसम्बर'


def _extract_past_or_today_dates(text: str, today_iso: str) -> list[str]:
    text = (text or '').translate(_DEVANAGARI_DIGITS)
    found: list[str] = []

    def _add(y: int, m: int, d: int) -> None:
        if 2010 <= y <= 2035 and 1 <= m <= 12 and 1 <= d <= 31:
            try:
                datetime(y, m, d)
            except ValueError:
                return
            iso = f'{y:04d}-{m:02d}-{d:02d}'
            if iso <= today_iso:
                found.append(iso)

    for m in re.finditer(r'\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b', text):
        _add(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    for m in re.finditer(r'\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b', text):
        _add(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    for m in re.finditer(
        r'\b(\d{1,2})\s*(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[,.]?\s+(20\d{2}|\d{2})\b',
        text,
        re.IGNORECASE,
    ):
        mon = _MONTH_NUM.get(m.group(2).lower())
        if mon:
            yr = 2000 + int(m.group(3)) if len(m.group(3)) == 2 else int(m.group(3))
            _add(yr, mon, int(m.group(1)))
    for m in re.finditer(
        r'\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?[,.]?\s+(20\d{2})\b',
        text,
        re.IGNORECASE,
    ):
        mon = _MONTH_NUM.get(m.group(1).lower())
        if mon:
            _add(int(m.group(3)), mon, int(m.group(2)))
    for m in re.finditer(r'(?:^|[^\d])(\d{2})(\d{2})(20\d{2})(?:$|[^\d])', text):
        _add(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    for m in re.finditer(r'(?:^|[^\d])(20\d{2})(\d{2})(\d{2})(?:$|[^\d])', text):
        _add(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    for m in re.finditer(rf'\b(\d{{1,2}})\s+({_HINDI_MONTH_PAT})[,.]?\s+(20\d{{2}})\b', text):
        mon = _MONTH_NUM.get(m.group(2))
        if mon:
            _add(int(m.group(3)), mon, int(m.group(1)))
    return found



def extract_listing_date_iso(row_text: str) -> str:
    """Extract the most recent valid publication date (YYYY-MM-DD, <= today IST) from a website listing row."""
    now_ist = datetime.now(UTC) + timedelta(hours=5, minutes=30)
    today_iso = now_ist.strftime('%Y-%m-%d')
    dates = _extract_past_or_today_dates(row_text or '', today_iso)
    return max(dates) if dates else ''


def is_listing_date_fresh(listed_date_iso: str, reference: datetime | None = None) -> bool:
    """Return True iff listed_date_iso is Today or Yesterday (IST)."""
    if not listed_date_iso or not re.match(r'^\d{4}-\d{2}-\d{2}$', listed_date_iso):
        return False
    now_ist = (reference or datetime.now(UTC)) + timedelta(hours=5, minutes=30)
    today_iso = now_ist.strftime('%Y-%m-%d')
    min_fresh_iso = (now_ist - timedelta(days=1)).strftime('%Y-%m-%d')
    return min_fresh_iso <= listed_date_iso <= today_iso


def is_stale_pre_today(title: str, url: str, body_text: str = '', reference: datetime | None = None) -> tuple[bool, str]:
    """Return (True, detected_date_or_year) if notice is explicitly dated before today (IST)."""
    now_ist = (reference or datetime.now(UTC)) + timedelta(hours=5, minutes=30)
    today_iso = now_ist.strftime('%Y-%m-%d')
    min_fresh_iso = (now_ist - timedelta(days=1)).strftime('%Y-%m-%d')
    current_year = int(today_iso[:4])
    meta = f'{title} {url}'
    dates = _extract_past_or_today_dates(meta, today_iso)
    if body_text:
        header = body_text[:1500]
        for m in re.finditer(
            r'(?:dated|date|दिनांक|published\s*on|upload\s*date)\s*[:\-]?\s*([^\n]{6,45})',
            header,
            re.IGNORECASE,
        ):
            dates.extend(_extract_past_or_today_dates(m.group(1), today_iso))
    if dates:
        latest = max(dates)
        return (latest < min_fresh_iso, latest)
    # Do NOT reject based on bare recruitment/advt year (e.g. 2016/2020/2022/2025);
    # only explicit full publication dates determine staleness!
    _ = current_year
    return (False, '')


def _is_last_modified_stale(last_mod: str | None) -> tuple[bool, str]:
    if not last_mod:
        return False, ''
    try:
        dt = parsedate_to_datetime(last_mod)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        lm_ist = dt.astimezone(UTC) + timedelta(hours=5, minutes=30)
        now_ist = datetime.now(UTC) + timedelta(hours=5, minutes=30)
        min_fresh_iso = (now_ist - timedelta(days=1)).strftime('%Y-%m-%d')
        lm_iso = lm_ist.strftime('%Y-%m-%d')
        if lm_iso < min_fresh_iso:
            return True, lm_iso
    except (TypeError, ValueError, OverflowError):
        pass
    return False, ''


WORKER_OFFICIAL_FETCH_URL = (
    'https://exam-update-hub-prod-worker.ahs864260.workers.dev/api/internal/official-fetch'
)

# Hard cap for official PDF bytes. Read one byte past the cap to detect truncation.
OFFICIAL_PDF_MAX_BYTES = 15 * 1024 * 1024

# Extract direct PDF links from HTML/JS payloads (href/src, JSON fileUrl fields,
# and escaped-slash URLs). Bounded output is validated with is_official().
_PDF_ATTR_RE = re.compile(
    r'''(?:href|src|fileUrl|file_url|fileurl|pdfUrl|pdf_url|downloadUrl)\s*[=:]\s*["']([^"'\s<>]{4,500})["']''',
    re.IGNORECASE,
)
_PDF_ABS_RE = re.compile(r'''https?://[^\s"'<>\\]+?\.pdf(?:\?[^\s"'<>\\]*)?''', re.IGNORECASE)


def _extract_embedded_pdf_urls(
    html_body: str,
    base_url: str,
    allowed_hosts: frozenset[str],
    limit: int = 5,
) -> list[str]:
    """Return up to `limit` official PDF URLs referenced inside a notice page."""
    if not html_body:
        return []
    sample = html_body[:3_000_000].replace('\\/', '/')
    found: list[str] = []
    seen: set[str] = set()

    def _add(raw: str) -> None:
        if len(found) >= limit:
            return
        raw = raw.strip().replace('&amp;', '&')
        if not raw or len(raw) > 2048:
            return
        try:
            abs_u = urllib.parse.urljoin(base_url, raw)
            parts = urllib.parse.urlsplit(abs_u)
        except ValueError:
            return
        if parts.scheme not in ('http', 'https') or not parts.hostname:
            return
        if parts.username or parts.password:
            return
        if not PDF_HREF_RE.search(abs_u) or not is_official(abs_u, allowed_hosts):
            return
        if abs_u not in seen:
            seen.add(abs_u)
            found.append(abs_u)

    for m in _PDF_ATTR_RE.finditer(sample):
        _add(m.group(1))
    for m in _PDF_ABS_RE.finditer(sample):
        _add(m.group(0))
    return found


def _fetch_via_worker_official_raw(
    url: str,
    allowed_hosts: frozenset[str],
    timeout: int = 30,
    *,
    check_stale_lm: bool = True,
) -> tuple[bytes | None, str, str]:
    """Return (payload, stale_lm_date, content_type) from Worker official-fetch."""
    token = (os.environ.get('ADMIN_API_TOKEN') or '').strip()
    endpoint = (os.environ.get('WORKER_OFFICIAL_FETCH_URL') or WORKER_OFFICIAL_FETCH_URL).strip().rstrip('/')
    if not token or not endpoint or not is_official(url, allowed_hosts):
        return None, '', ''
    host = (urllib.parse.urlsplit(url).hostname or '').lower()
    try:
        w_req = urllib.request.Request(
            f'{endpoint}?url={urllib.parse.quote(url, safe="")}',
            headers={'Authorization': f'Bearer {token}', 'User-Agent': UA},
        )
        with urllib.request.urlopen(w_req, timeout=timeout) as w_resp:
            final_u = (w_resp.headers.get('X-Final-URL') or '').strip()
            if not final_u or not is_official(final_u, allowed_hosts):
                print(f'WORKER_FETCH_REJECT host={host} reason=offsite_or_missing_final', file=sys.stderr)
                return None, '', ''
            if check_stale_lm:
                stale_lm, lm_iso = _is_last_modified_stale(w_resp.headers.get('Last-Modified'))
                if stale_lm:
                    return None, lm_iso, ''
            raw = w_resp.read(OFFICIAL_PDF_MAX_BYTES + 1)
            if len(raw) > OFFICIAL_PDF_MAX_BYTES:
                print(f'WORKER_FETCH_REJECT host={host} reason=too_large', file=sys.stderr)
                return None, '', ''
            if 'gzip' in (w_resp.headers.get('Content-Encoding') or '').lower() or raw[:2] == b'\x1f\x8b':
                try:
                    raw = gzip.decompress(raw)
                except (OSError, EOFError):
                    print(f'WORKER_FETCH_REJECT host={host} reason=bad_gzip', file=sys.stderr)
                    return None, '', ''
                if len(raw) > OFFICIAL_PDF_MAX_BYTES:
                    print(f'WORKER_FETCH_REJECT host={host} reason=too_large_after_gzip', file=sys.stderr)
                    return None, '', ''
            return raw, '', (w_resp.headers.get('Content-Type') or '').lower()
    except urllib.error.HTTPError as e:
        print(f'WORKER_FETCH_FAIL host={host} status={e.code}', file=sys.stderr)
        return None, '', ''
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
        print(f'WORKER_FETCH_FAIL host={host} err={type(e).__name__}', file=sys.stderr)
        return None, '', ''


def _fetch_via_worker_official(
    url: str,
    allowed_hosts: frozenset[str],
    timeout: int = 30,
) -> tuple[bytes | None, str]:
    """Authenticated Worker egress fallback for official hosts blocked on GitHub runners."""
    raw, stale_iso, _ctype = _fetch_via_worker_official_raw(url, allowed_hosts, timeout)
    if raw is None:
        return None, stale_iso
    return (raw if raw.startswith(b'%PDF') else None), ''


def _download_official_pdf(
    url: str,
    allowed_hosts: frozenset[str],
    timeout: int = 25,
) -> tuple[bytes | None, str]:
    """Return (pdf_bytes, stale_lm_date). If stale_lm_date is non-empty, caller must skip as stale.

    Resolution order for the requested URL: direct -> India relay -> Worker official-fetch.
    Any 200 HTML response is parsed for embedded official PDF links (href/src/JSON fileUrl),
    because many portals (e.g. UPSC recruitment-test pages) render PDF links via JS/JSON.
    """
    if not is_official(url, allowed_hosts):
        return None, ''
    ctx = ssl.create_default_context()
    # Compatibility for official portals still using legacy TLS renegotiation.
    # Certificate & hostname verification stay strict unless the host is
    # explicitly opted in via ALLOW_INSECURE_GOV_HOSTS for a known broken chain.
    if hasattr(ssl, 'OP_LEGACY_SERVER_CONNECT'):
        ctx.options |= ssl.OP_LEGACY_SERVER_CONNECT
    insecure_hosts = {h.strip().lower() for h in os.environ.get('ALLOW_INSECURE_GOV_HOSTS', '').split(',') if h.strip()}
    target_host = (urllib.parse.urlsplit(url).hostname or '').lower()
    if target_host in insecure_hosts:
        print(f'TLS_EXCEPTION host={target_host}', file=sys.stderr)
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE

    relay_base = (os.environ.get('INDIA_RELAY_URL') or 'https://test-8182.onvoroa.com').strip().rstrip('/')
    relay_tok = (os.environ.get('INDIA_RELAY_TOKEN') or os.environ.get('ADMIN_API_TOKEN') or '').strip()

    def _fetch_direct(u: str, *, check_stale_lm: bool) -> tuple[bytes | None, str, bytes | None]:
        host = (urllib.parse.urlsplit(u).hostname or '').lower()
        req = urllib.request.Request(u, headers={'User-Agent': UA})
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                if not is_official(resp.geturl(), allowed_hosts):
                    return None, '', None
                if check_stale_lm:
                    stale_lm, lm_iso = _is_last_modified_stale(resp.headers.get('Last-Modified'))
                    if stale_lm:
                        return None, lm_iso, None
                data = resp.read(OFFICIAL_PDF_MAX_BYTES + 1)
                if len(data) > OFFICIAL_PDF_MAX_BYTES:
                    return None, '', None
                if data.startswith(b'%PDF'):
                    return data, '', None
                print(f'DIRECT_NON_PDF host={host} bytes={len(data)} -> relay/worker fallback', file=sys.stderr)
                return None, '', data
        except urllib.error.HTTPError as e:
            print(f'DIRECT_FAIL host={host} status={e.code}', file=sys.stderr)
        except (urllib.error.URLError, TimeoutError, OSError, ssl.SSLError) as e:
            print(f'DIRECT_FAIL host={host} err={type(e).__name__}', file=sys.stderr)
        return None, '', None

    def _fetch_relay(u: str, *, check_stale_lm: bool) -> tuple[bytes | None, str, bytes | None]:
        if not relay_base or not relay_tok:
            return None, '', None
        host = (urllib.parse.urlsplit(u).hostname or '').lower()
        try:
            r_req = urllib.request.Request(
                f'{relay_base}/fetch?url={urllib.parse.quote(u, safe="")}&raw=1',
                headers={'Authorization': f'Bearer {relay_tok}', 'Accept-Encoding': 'gzip', 'User-Agent': UA},
            )
            with urllib.request.urlopen(r_req, timeout=25) as r_resp:
                final_u = r_resp.headers.get('X-Final-URL') or u
                if not is_official(final_u, allowed_hosts):
                    return None, '', None
                if check_stale_lm:
                    stale_lm, lm_iso = _is_last_modified_stale(r_resp.headers.get('Last-Modified'))
                    if stale_lm:
                        return None, lm_iso, None
                raw = r_resp.read(OFFICIAL_PDF_MAX_BYTES + 1)
                if len(raw) > OFFICIAL_PDF_MAX_BYTES:
                    return None, '', None
                if 'gzip' in (r_resp.headers.get('Content-Encoding') or '').lower() or raw[:2] == b'\x1f\x8b':
                    try:
                        raw = gzip.decompress(raw)
                    except (OSError, EOFError):
                        return None, '', None
                    if len(raw) > OFFICIAL_PDF_MAX_BYTES:
                        return None, '', None
                if raw.startswith(b'%PDF'):
                    return raw, '', None
                print(f'RELAY_NON_PDF host={host} bytes={len(raw)}', file=sys.stderr)
                return None, '', raw
        except urllib.error.HTTPError as e:
            print(f'RELAY_FETCH_FAIL host={host} status={e.code}', file=sys.stderr)
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            print(f'RELAY_FETCH_FAIL host={host} err={type(e).__name__}', file=sys.stderr)
        return None, '', None

    def _fetch_worker(u: str, *, check_stale_lm: bool) -> tuple[bytes | None, str, bytes | None]:
        raw, lm_iso, _ctype = _fetch_via_worker_official_raw(
            u, allowed_hosts, check_stale_lm=check_stale_lm
        )
        if raw is None:
            return None, lm_iso, None
        if raw.startswith(b'%PDF'):
            return raw, '', None
        host = (urllib.parse.urlsplit(u).hostname or '').lower()
        print(f'WORKER_NON_PDF host={host} bytes={len(raw)}', file=sys.stderr)
        return None, '', raw

    embedded: list[str] = []
    stale_seen = ''

    def _collect_embedded(html_bytes: bytes | None, base_u: str) -> None:
        if not html_bytes or len(embedded) >= 5:
            return
        text = html_bytes[:3_000_000].decode('utf-8', errors='replace')
        for cand in _extract_embedded_pdf_urls(text, base_u, allowed_hosts, limit=5):
            if cand not in embedded and cand not in (url,):
                embedded.append(cand)
        if embedded:
            print(f'EMBEDDED_PDF_FOUND host={(urllib.parse.urlsplit(base_u).hostname or "").lower()} count={len(embedded)}', file=sys.stderr)

    # 1. Direct fetch for the requested URL.
    pdf, stale, html_bytes = _fetch_direct(url, check_stale_lm=True)
    if pdf:
        return pdf, ''
    if stale:
        return None, stale
    _collect_embedded(html_bytes, url)

    # 2. India relay fallback.
    pdf, stale, html_bytes = _fetch_relay(url, check_stale_lm=True)
    if pdf:
        return pdf, ''
    if stale:
        stale_seen = stale_seen or stale
    _collect_embedded(html_bytes, url)

    # 3. Worker official-fetch fallback (Cloudflare egress).
    pdf, stale, html_bytes = _fetch_worker(url, check_stale_lm=True)
    if pdf:
        return pdf, ''
    if stale:
        stale_seen = stale_seen or stale
    _collect_embedded(html_bytes, url)

    # 4. Embedded official PDFs discovered on HTML notice pages.
    for cand in embedded[:5]:
        for fetcher in (_fetch_direct, _fetch_worker, _fetch_relay):
            pdf, _stale, _html = fetcher(cand, check_stale_lm=False)
            if pdf:
                return pdf, ''
    return None, stale_seen


def _capture_webpage_screenshot(
    url: str,
    out_png: Path,
    allowed_hosts: frozenset[str],
) -> tuple[bool, str, str, str | None]:
    """Open notice URL in Playwright Chromium -> return (ok, final_url, visible_text, embedded_pdf_url)."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return False, url, '', None

    insecure_hosts = {
        h.strip().lower()
        for h in os.environ.get('ALLOW_INSECURE_GOV_HOSTS', '').split(',')
        if h.strip()
    }
    target_host = (urllib.parse.urlsplit(url).hostname or '').lower()
    if not is_official(url, allowed_hosts):
        print(f'SCREENSHOT_FAIL host={target_host} reason=unofficial_url', file=sys.stderr)
        return False, url, '', None
    allow_insecure_https = target_host in insecure_hosts
    if allow_insecure_https:
        print(f'PLAYWRIGHT_TLS_INSECURE_OPT_IN host={target_host}', file=sys.stderr)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            context = browser.new_context(
                viewport={'width': 1280, 'height': 900},
                device_scale_factor=2,
                user_agent=UA,
                # Strict by default; insecure browser HTTPS only for explicit opt-in hosts.
                ignore_https_errors=allow_insecure_https,
            )
            page = context.new_page()
            resp = page.goto(url, wait_until='domcontentloaded', timeout=22000)
            page.wait_for_timeout(3000)
            final_url = page.url or url
            if not is_official(final_url, allowed_hosts):
                print(f'SCREENSHOT_FAIL host={target_host} reason=offsite_redirect', file=sys.stderr)
                return False, final_url, '', None
            if resp and resp.status >= 400:
                print(f'SCREENSHOT_FAIL host={target_host} reason=http_status status={resp.status}', file=sys.stderr)
                return False, final_url, '', None

            visible_text = (page.evaluate('() => (document.body && document.body.innerText) ? document.body.innerText : ""') or '').strip()
            visible_text = re.sub(r'\s+', ' ', visible_text)[:4000]

            # Check for a direct official PDF link embedded on the opened notice page
            embedded_pdf: str | None = None
            hrefs = page.eval_on_selector_all(
                'a[href], iframe[src], embed[src]',
                'els => els.map(e => e.href || e.src || "").filter(Boolean)',
            )
            for h in hrefs[:40]:
                abs_h = urllib.parse.urljoin(final_url, str(h).strip())
                if PDF_HREF_RE.search(abs_h) and is_official(abs_h, allowed_hosts):
                    embedded_pdf = abs_h
                    break

            if re.search(r'just a moment|attention required!|access denied|403 forbidden|404 not found|cloudflare', visible_text[:400], re.IGNORECASE):
                print(f'SCREENSHOT_FAIL host={target_host} reason=challenge_or_blocked_page', file=sys.stderr)
                return False, final_url, '', None
            page.screenshot(path=str(out_png), type='png', full_page=False)
            ok = out_png.exists() and out_png.stat().st_size > 12000 and len(visible_text) >= 40
            if not ok:
                size = out_png.stat().st_size if out_png.exists() else 0
                print(f'SCREENSHOT_FAIL host={target_host} reason=too_small_or_short size={size} text_len={len(visible_text)}', file=sys.stderr)
            return ok, final_url, visible_text, embedded_pdf
        except Exception as e:  # noqa: BLE001
            print(f'Playwright screenshot failed for {url}: {e}', file=sys.stderr)
            return False, url, '', None
        finally:
            browser.close()


def _pick_natural_emojis(raw_title: str, url: str) -> tuple[str, str, str]:
    """Pick varied, human-like headline, bullet, and link emojis per notice so posts never look robotic."""
    low = raw_title.lower()
    seed = sum(ord(ch) for ch in f'{raw_title}|{url}')
    if re.search(r'admit\s*card|hall\s*ticket|call\s*letter|प्रवेश\s+पत्र', low):
        head_pool = ('🎫', '🪪', '📄', '📢', '📌')
    elif re.search(r'result|merit|score\s*card|scorecard|marks|cut-?off|परिणाम|स्कोरकार्ड', low):
        head_pool = ('🏆', '🎉', '📊', '✅', '🎯')
    elif re.search(r'answer\s*key|objection|response\s*sheet|उत्तर\s+कुंजी', low):
        head_pool = ('📝', '📋', '🔍', '✏️', '📌')
    elif re.search(r'calendar|schedule|time\s*table|exam\s*date|postpone|परीक्षा\s+तिथि', low):
        head_pool = ('📅', '🗓️', '⏰', '📢', '🔔')
    elif re.search(r'advt|recruit|vacanc|apply|भर्ती|विज्ञापन', low):
        head_pool = ('🔥', '🚨', '📣', '🆕', '💼')
    else:
        head_pool = ('📢', '📌', '🔔', '📰', '⚡', '🗞️')
    bullet_pool = ('▪️', '🔹', '👉', '✔️', '🔸', '•')
    link_pool = ('🔗', '📥', '🌐', '📎', '👉')
    return (
        head_pool[seed % len(head_pool)],
        bullet_pool[(seed // 7) % len(bullet_pool)],
        link_pool[(seed // 13) % len(link_pool)],
    )


def build_frontpage_caption(
    org: str,
    raw_title: str,
    url: str,
    summary: NoticeSummary,
    is_pdf: bool = True,
) -> str:
    """Format caption with varied human-like emojis, factual bullets, direct link, and blockquote (HTML-safe <= 1024)."""
    head_emoji, bullet_emoji, link_emoji = _pick_natural_emojis(raw_title, url)
    headline = (summary.headline or raw_title).strip()[:180]
    link_label = f'आधिकारिक PDF देखें ({html.escape(org)})' if is_pdf else f'आधिकारिक नोटिस लिंक ({html.escape(org)})'
    footer_lines = [
        '',
        f'{link_emoji} <a href="{html.escape(url, quote=True)}">{link_label}</a>',
        '<blockquote>https://t.me/examindiano1</blockquote>',
    ]
    bullets = [b.strip()[:210] for b in summary.bullets[:3] if b.strip()]
    while True:
        lines = [f'{head_emoji} <b>{html.escape(headline)}</b>']
        if bullets:
            lines.append('')
            for b in bullets:
                lines.append(f'{bullet_emoji} {html.escape(b)}')
        lines.extend(footer_lines)
        candidate = '\n'.join(lines)
        if len(candidate) <= 1024:
            return candidate
        if bullets:
            bullets.pop()
        elif len(headline) > 25:
            headline = headline[: max(20, len(headline) - 20)].rstrip() + '…'
        else:
            safe_head = html.escape(headline[:80])
            return f'{head_emoji} <b>{safe_head}</b>\n\n👉 <b>Join Now:</b> @examindiano1'[:1024]


def _strip_html_tags(text: str) -> str:
    return re.sub(r'<[^>]+>', '', text)


def send_photo(
    token: str,
    chat_id: str,
    png: Path,
    caption: str,
    fname: str,
    out_meta: dict[str, str] | None = None,
) -> bool:
    png_bytes = png.read_bytes()
    use_html = True
    for attempt in range(3):
        boundary = f'----Hub{uuid.uuid4().hex}'
        fields: list[tuple[str, str]] = [
            ('chat_id', chat_id),
            ('caption', caption if use_html else _strip_html_tags(caption)[:1024]),
        ]
        if use_html:
            fields.append(('parse_mode', 'HTML'))
        parts = [
            f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
            for k, v in fields
        ]
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="photo"; filename="{fname}"\r\n'
            f'Content-Type: image/png\r\n\r\n'.encode()
            + png_bytes
            + b'\r\n'
        )
        parts.append(f'--{boundary}--\r\n'.encode())
        req = urllib.request.Request(
            f'https://api.telegram.org/bot{token}/sendPhoto',
            data=b''.join(parts),
            headers={'Content-Type': f'multipart/form-data; boundary={boundary}', 'User-Agent': UA},
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                payload = json.loads(r.read().decode())
                if payload.get('ok'):
                    msg_id = str((payload.get('result') or {}).get('message_id') or '')
                    if out_meta is not None and msg_id:
                        out_meta['message_id'] = msg_id
                    return True
                return False
        except urllib.error.HTTPError as e:
            err_body = e.read().decode('utf-8', errors='replace')[:250]
            if e.code == 400 and use_html and "can't parse entities" in err_body.lower():
                use_html = False
                continue
            if e.code == 429 and attempt < 2:
                m_retry = re.search(r'"retry_after"\s*:\s*(\d+)', err_body)
                wait_s = min(int(m_retry.group(1)) + 1, 25) if m_retry else 5
                print(f'Telegram sendPhoto HTTP 429 attempt={attempt + 1} wait={wait_s}s', file=sys.stderr)
                time.sleep(wait_s)
                continue
            if e.code in (500, 502, 503, 504) and attempt < 2:
                wait_s = 2 * (attempt + 1)
                print(f'Telegram sendPhoto HTTP {e.code} attempt={attempt + 1} retry_in={wait_s}s', file=sys.stderr)
                time.sleep(wait_s)
                continue
            print(f'Telegram sendPhoto HTTP {e.code}: {err_body}', file=sys.stderr)
            return False
        except TimeoutError as e:
            if out_meta is not None:
                out_meta['outcome'] = 'ambiguous_timeout'
            print(f'TELEGRAM_AMBIGUOUS_TIMEOUT sendPhoto attempt={attempt + 1}: {e}', file=sys.stderr)
            return False
        except (urllib.error.URLError, OSError, json.JSONDecodeError) as e:
            if isinstance(getattr(e, 'reason', None), TimeoutError):
                if out_meta is not None:
                    out_meta['outcome'] = 'ambiguous_timeout'
                print(f'TELEGRAM_AMBIGUOUS_TIMEOUT sendPhoto attempt={attempt + 1}: {e}', file=sys.stderr)
                return False
            print(f'Telegram sendPhoto error attempt={attempt + 1}: {e}', file=sys.stderr)
            return False
    return False



WORKER_SYNC_URL = 'https://exam-update-hub-prod-worker.ahs864260.workers.dev/api/internal/hybrid-sync'
LAST_DATE_RE = re.compile(
    r'(?:last\s+date|closing\s+date|अंतिम\s+तिथि)[^\n]{0,45}?(\d{1,2}[./-]\d{1,2}[./-]202\d)',
    re.IGNORECASE,
)


def _is_pdf_metadata_stale(pdf_path: Path) -> tuple[bool, str]:
    """Check PDF CreationDate/ModDate metadata (e.g. D:20160412...) to block old scanned archive PDFs."""
    try:
        import fitz
        now_ist = datetime.now(UTC) + timedelta(hours=5, minutes=30)
        min_fresh_iso = (now_ist - timedelta(days=1)).strftime('%Y-%m-%d')
        today_iso = now_ist.strftime('%Y-%m-%d')
        with fitz.open(str(pdf_path)) as doc:
            meta = doc.metadata or {}
            dates: list[str] = []
            for k in ('modDate', 'creationDate'):
                raw = str(meta.get(k) or '')
                m = re.search(r'D:(\d{4})(\d{2})(\d{2})', raw)
                if m:
                    yr, mo, dy = int(m.group(1)), int(m.group(2)), int(m.group(3))
                    try:
                        datetime(yr, mo, dy)
                    except ValueError:
                        continue
                    iso = f'{yr:04d}-{mo:02d}-{dy:02d}'
                    if iso <= today_iso:
                        dates.append(iso)
            if dates and max(dates) < min_fresh_iso:
                return True, max(dates)
    except (ImportError, OSError, RuntimeError, ValueError):
        return False, ''
    return False, ''


def _extract_last_date_iso(text: str) -> str:
    m = LAST_DATE_RE.search(text or '')
    if not m:
        return ''
    parts = re.split(r'[./-]', m.group(1))
    if len(parts) != 3:
        return ''
    d, mo, y = int(parts[0]), int(parts[1]), int(parts[2])
    if 1 <= d <= 31 and 1 <= mo <= 12 and 2026 <= y <= 2028:
        return f'{y:04d}-{mo:02d}-{d:02d}'
    return ''


def _notify_worker_published(org: str, notice_id: str = '', telegram_message_id: str = '') -> bool:
    admin_token = os.environ.get('ADMIN_API_TOKEN', '').strip()
    if not admin_token:
        print('CALLBACK_SKIPPED missing ADMIN_API_TOKEN', file=sys.stderr)
        return False
    payload: dict[str, str] = {'action': 'mark_published', 'org': org}
    if notice_id:
        payload['notice_id'] = notice_id
    if telegram_message_id:
        payload['telegram_message_id'] = telegram_message_id
    body = json.dumps(payload).encode('utf-8')
    for attempt in range(3):
        req = urllib.request.Request(
            WORKER_SYNC_URL,
            data=body,
            headers={'Authorization': f'Bearer {admin_token}', 'Content-Type': 'application/json', 'User-Agent': UA},
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                resp.read()
                print(f'CALLBACK_OK action=mark_published org={org} notice_id={notice_id} status={resp.status} attempt={attempt + 1}')
                return True
        except urllib.error.HTTPError as e:
            print(f'CALLBACK_HTTP_ERR action=mark_published status={e.code} attempt={attempt + 1}', file=sys.stderr)
            if e.code not in (429, 500, 502, 503, 504):
                return False
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            print(f'CALLBACK_NET_ERR action=mark_published attempt={attempt + 1} err={e}', file=sys.stderr)
        if attempt < 2:
            time.sleep(2 * (attempt + 1))
    print(f'CALLBACK_FAILED action=mark_published org={org} notice_id={notice_id} attempts=3', file=sys.stderr)
    return False


def _notify_worker_skipped(org: str, reason: str, notice_id: str = '') -> bool:
    """Mark a publisher-skipped (stale/noise/AI-filtered) notice terminal so its D1 lease does not expire and retry."""
    admin_token = os.environ.get('ADMIN_API_TOKEN', '').strip()
    if not admin_token:
        print('CALLBACK_SKIPPED missing ADMIN_API_TOKEN', file=sys.stderr)
        return False
    payload: dict[str, str] = {'action': 'mark_skipped', 'org': org, 'reason': reason}
    if notice_id:
        payload['notice_id'] = notice_id
    body = json.dumps(payload).encode('utf-8')
    for attempt in range(3):
        req = urllib.request.Request(
            WORKER_SYNC_URL,
            data=body,
            headers={'Authorization': f'Bearer {admin_token}', 'Content-Type': 'application/json', 'User-Agent': UA},
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                resp.read()
                print(f'CALLBACK_OK action=mark_skipped org={org} notice_id={notice_id} reason={reason} status={resp.status} attempt={attempt + 1}')
                return True
        except urllib.error.HTTPError as e:
            print(f'CALLBACK_HTTP_ERR action=mark_skipped status={e.code} attempt={attempt + 1}', file=sys.stderr)
            if e.code not in (429, 500, 502, 503, 504):
                return False
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            print(f'CALLBACK_NET_ERR action=mark_skipped attempt={attempt + 1} err={e}', file=sys.stderr)
        if attempt < 2:
            time.sleep(2 * (attempt + 1))
    print(f'CALLBACK_FAILED action=mark_skipped org={org} notice_id={notice_id} attempts=3', file=sys.stderr)
    return False


def _save_deadline_to_d1(org: str, title: str, url: str, last_date: str) -> None:
    admin_token = os.environ.get('ADMIN_API_TOKEN', '').strip()
    if not admin_token or not last_date:
        return
    req = urllib.request.Request(
        WORKER_SYNC_URL,
        data=json.dumps({
            'action': 'save_deadline',
            'org': org,
            'title': title[:220],
            'url': url,
            'last_date': last_date,
        }).encode('utf-8'),
        headers={'Authorization': f'Bearer {admin_token}', 'Content-Type': 'application/json', 'User-Agent': UA},
        method='POST',
    )
    try:
        urllib.request.urlopen(req, timeout=10).read()
    except (urllib.error.URLError, TimeoutError, OSError):
        pass


def send_pdf_album(
    token: str,
    chat_id: str,
    pdf_items: list[tuple[str, bytes]],
    caption: str,
    out_meta: dict[str, str] | None = None,
) -> bool:
    """Bundle 2-10 official PDFs into ONE compact Telegram Album (sendMediaGroup)."""
    if not pdf_items:
        return False
    use_html = True
    for attempt in range(3):
        boundary = f'----HubAlbum{uuid.uuid4().hex}'
        media_meta = []
        parts: list[bytes] = [
            f'--{boundary}\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n{chat_id}\r\n'.encode(),
        ]
        for idx, (fname, data) in enumerate(pdf_items[:10]):
            attach_key = f'doc{idx}'
            entry: dict[str, str] = {'type': 'document', 'media': f'attach://{attach_key}'}
            if idx == len(pdf_items[:10]) - 1:
                entry['caption'] = caption if use_html else _strip_html_tags(caption)[:1024]
                if use_html:
                    entry['parse_mode'] = 'HTML'
            media_meta.append(entry)
            parts.append(
                f'--{boundary}\r\nContent-Disposition: form-data; name="{attach_key}"; filename="{fname}"\r\n'
                f'Content-Type: application/pdf\r\n\r\n'.encode()
                + data
                + b'\r\n',
            )
        parts.insert(
            1,
            f'--{boundary}\r\nContent-Disposition: form-data; name="media"\r\n\r\n{json.dumps(media_meta)}\r\n'.encode(),
        )
        parts.append(f'--{boundary}--\r\n'.encode())
        req = urllib.request.Request(
            f'https://api.telegram.org/bot{token}/sendMediaGroup',
            data=b''.join(parts),
            headers={'Content-Type': f'multipart/form-data; boundary={boundary}', 'User-Agent': UA},
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=45) as r:
                payload = json.loads(r.read().decode())
                if payload.get('ok'):
                    res_list = payload.get('result') or []
                    if out_meta is not None and isinstance(res_list, list) and res_list:
                        msg_id = str((res_list[0] or {}).get('message_id') or '')
                        if msg_id:
                            out_meta['message_id'] = msg_id
                    return True
                return False
        except urllib.error.HTTPError as e:
            err_body = e.read().decode('utf-8', errors='replace')[:250]
            if e.code == 400 and use_html and "can't parse entities" in err_body.lower():
                use_html = False
                continue
            if e.code == 429 and attempt < 2:
                m_retry = re.search(r'"retry_after"\s*:\s*(\d+)', err_body)
                time.sleep(min(int(m_retry.group(1)) + 1, 25) if m_retry else 5)
                continue
            if e.code in (500, 502, 503, 504) and attempt < 2:
                time.sleep(2 * (attempt + 1))
                continue
            print(f'Telegram sendMediaGroup HTTP {e.code}: {err_body}', file=sys.stderr)
            return False
        except TimeoutError as e:
            if out_meta is not None:
                out_meta['outcome'] = 'ambiguous_timeout'
            print(f'TELEGRAM_AMBIGUOUS_TIMEOUT sendMediaGroup attempt={attempt + 1}: {e}', file=sys.stderr)
            return False
        except (urllib.error.URLError, OSError, json.JSONDecodeError) as e:
            if isinstance(getattr(e, 'reason', None), TimeoutError):
                if out_meta is not None:
                    out_meta['outcome'] = 'ambiguous_timeout'
                print(f'TELEGRAM_AMBIGUOUS_TIMEOUT sendMediaGroup attempt={attempt + 1}: {e}', file=sys.stderr)
                return False
            print(f'Telegram sendMediaGroup error attempt={attempt + 1}: {e}', file=sys.stderr)
            return False
    return False


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--org', required=True)
    ap.add_argument('--title', required=True)
    ap.add_argument('--pdf-url', '--url', dest='notice_url', required=True)
    ap.add_argument('--album-urls', default='', help='Optional JSON list of 2-10 official PDF URLs to bundle as one Telegram Album')
    ap.add_argument('--listed-date', default='', help='Optional YYYY-MM-DD publish date read from the website listing row')
    ap.add_argument('--notice-id', default='', help='Optional durable D1 notice ID for idempotent mark_published callback')
    ap.add_argument('--observed-at', default='', help='Original queue discovery timestamp')
    args = ap.parse_args()
    reference = None
    if args.notice_id and args.observed_at:
        try:
            observed = datetime.fromisoformat(args.observed_at)
            if observed.tzinfo is not None and observed <= datetime.now(UTC):
                reference = observed.astimezone(UTC)
        except ValueError:
            pass

    token = os.environ.get('TELEGRAM_EXAM_ALERT_BOT_TOKEN', '').strip()
    chat_id = os.environ.get('TELEGRAM_EXAM_CHAT_ID', '-1005639528588').strip()
    if not token:
        print('Missing TELEGRAM_EXAM_ALERT_BOT_TOKEN', file=sys.stderr)
        return 1

    def _skip(reason: str, message: str) -> int:
        _notify_worker_skipped(args.org, reason, notice_id=args.notice_id)
        print(message)
        return 0

    allowed_hosts = build_allowed_hosts(load_all_portals())
    target_url = args.notice_url.strip()

    # Fail closed: never fetch, screenshot, or publish a non-official URL even if
    # an upstream scanner or queue row was poisoned with an external link.
    if not is_official(target_url, allowed_hosts):
        return _skip(
            'unofficial_url',
            f'SKIPPED_UNOFFICIAL_URL org={args.org} url={target_url[:100]}',
        )

    if re.search(r'\{\{|\}\}|\|\s*translate|\bsetting_hm\b', args.title, re.IGNORECASE) or re.search(
        r'#(?:sitesettings|main|content|skip|top|nav|footer|header)\b', target_url, re.IGNORECASE
    ):
        return _skip(
            'template_or_ui_garbage',
            f'SKIPPED_TEMPLATE_OR_UI_GARBAGE org={args.org} title={args.title[:70]} url={target_url[:80]}',
        )

    website_date_verified = is_listing_date_fresh(args.listed_date.strip(), reference)
    if args.listed_date.strip() and not website_date_verified:
        return _skip(
            'stale_website_date',
            f'SKIPPED_STALE_WEBSITE_DATE org={args.org} date={args.listed_date.strip()} title={args.title[:70]}',
        )
    if not website_date_verified:
        stale_meta, stale_meta_ref = is_stale_pre_today(args.title, target_url, reference=reference)
        if stale_meta:
            return _skip(
                'stale_pre_today',
                f'SKIPPED_STALE_PRE_TODAY org={args.org} date={stale_meta_ref} title={args.title[:70]}',
            )

    # Multi-PDF Album mode (2-10 related PDFs bundled into ONE single compact Telegram message!)
    if args.album_urls.strip():
        try:
            raw_list = json.loads(args.album_urls)
            album_urls = [str(u).strip() for u in raw_list if str(u).strip()][:10]
        except json.JSONDecodeError:
            album_urls = [u.strip() for u in args.album_urls.split(',') if u.strip()][:10]
        if len(album_urls) >= 2:
            downloaded: list[tuple[str, bytes]] = []
            for idx, u in enumerate(album_urls):
                b, lm_stale = _download_official_pdf(u, allowed_hosts)
                if lm_stale:
                    print(f'SKIPPED_STALE_LAST_MODIFIED album={args.org} date={lm_stale} url={u[:80]}')
                    continue
                if b:
                    base = Path(urllib.parse.urlsplit(u).path).name or f'{args.org}_List_{idx + 1}.pdf'
                    if not base.lower().endswith('.pdf'):
                        base = f'{base}.pdf'
                    downloaded.append((base[:64], b))
            if len(downloaded) >= 2:
                with tempfile.TemporaryDirectory() as td:
                    first_pdf = Path(td) / 'first.pdf'
                    first_pdf.write_bytes(downloaded[0][1])
                    pdf_text = extract_pdf_text(first_pdf)
                    stale, stale_ref = is_stale_pre_today(args.title, album_urls[0], pdf_text, reference)
                    if stale:
                        return _skip(
                            'stale_pre_today_album',
                            f'SKIPPED_STALE_PRE_TODAY album={args.org} date={stale_ref}',
                        )
                    _, label, _ = classify(args.title)
                    summary = summarize_notice(args.org, args.title[:220], album_urls[0], label, extracted_text=pdf_text)
                    caption = build_frontpage_caption(args.org, args.title[:220], album_urls[0], summary, is_pdf=True)
                    album_meta: dict[str, str] = {}
                    ok = send_pdf_album(token, chat_id, downloaded, caption, out_meta=album_meta)
                    if ok:
                        _notify_worker_published(args.org, notice_id=args.notice_id, telegram_message_id=album_meta.get('message_id', ''))
                    _save_deadline_to_d1(args.org, summary.headline or args.title, album_urls[0], _extract_last_date_iso(pdf_text))
                    print(f'PUBLISHED_VISUAL ok={ok} album_count={len(downloaded)} headline={summary.headline[:80]}')
                    return 0 if ok else 1

    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        png_path: Path | None = None
        extracted_text = ''
        is_pdf = False

        # 1. Try direct official PDF download first
        pdf_bytes, lm_stale_date = _download_official_pdf(target_url, allowed_hosts)
        if lm_stale_date and not website_date_verified:
            return _skip(
                'stale_last_modified',
                f'SKIPPED_STALE_LAST_MODIFIED org={args.org} date={lm_stale_date} url={target_url[:80]}',
            )
        if pdf_bytes:
            is_pdf = True
            pdf_path = tmp / 'notice.pdf'
            pdf_path.write_bytes(pdf_bytes)
            stale_pdf_meta, stale_pdf_date = _is_pdf_metadata_stale(pdf_path)
            if stale_pdf_meta and not website_date_verified:
                return _skip(
                    'stale_pdf_metadata',
                    f'SKIPPED_STALE_PDF_METADATA org={args.org} date={stale_pdf_date} url={target_url[:80]}',
                )
            extracted_text = extract_pdf_text(pdf_path)
            png_path = render_pdf_first_page(
                pdf_path,
                tmp / 'front_page.png',
                dpi=180,
                watermark_text='Join Now: @examindiano1',
            )
        else:
            # 2. Open webpage in headless Chromium -> check embedded PDF or capture HD screenshot
            shot_path = tmp / 'webpage_shot.png'
            ok_shot, final_url, visible_text, embedded_pdf = _capture_webpage_screenshot(
                target_url,
                shot_path,
                allowed_hosts,
            )
            emb_stale, _ = is_stale_pre_today('', embedded_pdf, reference=reference) if embedded_pdf else (False, '')
            if embedded_pdf and not emb_stale:
                emb_bytes, emb_lm_stale = _download_official_pdf(embedded_pdf, allowed_hosts)
                if emb_lm_stale and not website_date_verified:
                    return _skip(
                        'stale_last_modified',
                        f'SKIPPED_STALE_LAST_MODIFIED org={args.org} date={emb_lm_stale} url={embedded_pdf[:80]}',
                    )
                if emb_bytes:
                    is_pdf = True
                    target_url = embedded_pdf
                    pdf_path = tmp / 'embedded.pdf'
                    pdf_path.write_bytes(emb_bytes)
                    stale_pdf_meta, stale_pdf_date = _is_pdf_metadata_stale(pdf_path)
                    if stale_pdf_meta and not website_date_verified:
                        return _skip(
                            'stale_pdf_metadata',
                            f'SKIPPED_STALE_PDF_METADATA org={args.org} date={stale_pdf_date} url={target_url[:80]}',
                        )
                    extracted_text = extract_pdf_text(pdf_path)
                    png_path = render_pdf_first_page(
                        pdf_path,
                        tmp / 'front_page.png',
                        dpi=180,
                        watermark_text='Join Now: @examindiano1',
                    )
            if png_path is None and ok_shot:
                png_path = shot_path
                target_url = final_url
                extracted_text = visible_text

        if not is_pdf and (not png_path or not png_path.exists()):
            return _skip(
                'render_failed',
                f'SKIPPED_RENDER_FAILED org={args.org} url={target_url[:100]}',
            )

        if not website_date_verified:
            stale_body, stale_body_ref = is_stale_pre_today(args.title, target_url, extracted_text, reference)
            if stale_body:
                return _skip(
                    'stale_pre_today',
                    f'SKIPPED_STALE_PRE_TODAY org={args.org} date={stale_body_ref} url={target_url[:80]}',
                )

        _, label, _ = classify(args.title)
        summary = summarize_notice(
            args.org,
            args.title[:220],
            target_url,
            label,
            extracted_text=extracted_text,
            image_path=png_path,
        )
        if summary.skip:
            return _skip('ai_filter', f'SKIPPED (AI filter): {args.org} -> {args.title[:80]}')

        # If website listing row date wasn't available, fall back to Vision-read full date
        if not website_date_verified and summary.notice_date and not is_listing_date_fresh(summary.notice_date, reference):
            return _skip(
                'stale_vision_date',
                f'SKIPPED_STALE_VISION_DATE org={args.org} date={summary.notice_date} headline={summary.headline[:70]}',
            )

        caption = build_frontpage_caption(args.org, args.title[:220], target_url, summary, is_pdf=is_pdf)
        fname = f'{args.org}_{"PDF" if is_pdf else "Notice"}_@examindiano1.png'
        send_meta: dict[str, str] = {}
        if is_pdf:
            # Attach the original document when it was downloaded. A screenshot
            # remains the fallback for notices that have no PDF attachment.
            response = send_telegram_document(token, chat_id, pdf_path, caption)
            ok = bool(response.get('ok'))
            if ok:
                message_id = (response.get('result') or {}).get('message_id')
                if message_id is not None:
                    send_meta['message_id'] = str(message_id)
        else:
            ok = send_photo(token, chat_id, png_path, caption, fname, out_meta=send_meta)
        if ok:
            _notify_worker_published(args.org, notice_id=args.notice_id, telegram_message_id=send_meta.get('message_id', ''))
            _save_deadline_to_d1(args.org, summary.headline or args.title, target_url, _extract_last_date_iso(extracted_text))
        print(f'PUBLISHED_VISUAL ok={ok} is_pdf={is_pdf} ai={summary.used_ai} headline={summary.headline[:80]}')
        return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
