#!/usr/bin/env python3
"""On-demand HD Front-Page PDF publisher triggered by Cloudflare 1-min radar.

Downloads one official exam PDF, renders its crisp Page 1 image (via PyMuPDF),
summarizes the notice in Hindi (text or Gemini Vision for scanned PDFs), and
publishes the Front-Page Photo + ``■`` bullets + blockquote channel link to
``@examupdatehubindia``.
"""
from __future__ import annotations

import argparse
import html
import json
import os
import ssl
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

from scripts.collectors.pdf_renderer import (
    
    render_pdf_first_page,
)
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


def _download_official_pdf(url: str, allowed_hosts: frozenset[str], timeout: int = 25) -> bytes | None:
    if not is_official(url, allowed_hosts):
        return None
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            if not is_official(resp.geturl(), allowed_hosts):
                return None
            data = resp.read(15 * 1024 * 1024)
            return data if data.startswith(b'%PDF') else None
    except (urllib.error.URLError, TimeoutError, OSError, ssl.SSLError):
        return None


def build_frontpage_caption(
    org: str,
    raw_title: str,
    url: str,
    summary: NoticeSummary,
) -> str:
    """Format caption matching the target channel style: headline + ■ bullets + blockquote link."""
    emoji, _, _ = classify(raw_title)
    headline = summary.headline or raw_title
    lines = [f'{emoji} <b>{html.escape(headline)}</b>']
    if summary.bullets:
        lines.append('')
        for b in summary.bullets[:3]:
            lines.append(f'■ {html.escape(b)}')
    lines.extend([
        '',
        f'🔗 <a href="{html.escape(url)}">आधिकारिक PDF देखें ({html.escape(org)})</a>',
        '<blockquote>https://t.me/examupdatehubindia</blockquote>',
    ])
    return '\n'.join(lines)[:1024]


def send_photo(token: str, chat_id: str, png: Path, caption: str, fname: str) -> bool:
    boundary = f'----Hub{uuid.uuid4().hex}'
    parts = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        for k, v in (('chat_id', chat_id), ('caption', caption), ('parse_mode', 'HTML'))
    ]
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="photo"; filename="{fname}"\r\n'
        f'Content-Type: image/png\r\n\r\n'.encode()
        + png.read_bytes()
        + b'\r\n'
    )
    parts.append(f'--{boundary}--\r\n'.encode())
    req = urllib.request.Request(
        f'https://api.telegram.org/bot{token}/sendPhoto',
        data=b''.join(parts),
        headers={'Content-Type': f'multipart/form-data; boundary={boundary}', 'User-Agent': UA},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return bool(json.loads(r.read().decode()).get('ok'))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--org', required=True)
    ap.add_argument('--title', required=True)
    ap.add_argument('--pdf-url', required=True)
    args = ap.parse_args()

    token = os.environ.get('TELEGRAM_EXAM_ALERT_BOT_TOKEN', '').strip()
    chat_id = os.environ.get('TELEGRAM_EXAM_CHAT_ID', '-1005651900575').strip()
    if not token:
        print('Missing TELEGRAM_EXAM_ALERT_BOT_TOKEN', file=sys.stderr)
        return 1

    allowed_hosts = build_allowed_hosts(load_all_portals())
    pdf_bytes = _download_official_pdf(args.pdf_url, allowed_hosts)
    if not pdf_bytes:
        print(f'SKIP: Could not download official PDF from {args.pdf_url}')
        return 0

    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        pdf_path = tmp / 'notice.pdf'
        pdf_path.write_bytes(pdf_bytes)
        png_path = render_pdf_first_page(
            pdf_path,
            tmp / 'front_page.png',
            dpi=180,
            watermark_text='Join Now: @examupdatehubindia',
        )
        if not png_path or not png_path.exists():
            print('ERROR: Failed to render PDF front page', file=sys.stderr)
            return 1

        pdf_text = extract_pdf_text(pdf_path)
        _, label, _ = classify(args.title)
        summary = summarize_notice(
            args.org,
            args.title[:220],
            args.pdf_url,
            label,
            extracted_text=pdf_text,
            image_path=png_path,
        )
        if summary.skip:
            print(f'SKIPPED (AI filter): {args.org} -> {args.title[:80]}')
            return 0

        caption = build_frontpage_caption(args.org, args.title[:220], args.pdf_url, summary)
        fname = f'{args.org}_FrontPage_@examupdatehubindia.png'
        ok = send_photo(token, chat_id, png_path, caption, fname)
        print(f'PUBLISHED_FRONTPAGE ok={ok} ai={summary.used_ai} headline={summary.headline[:80]}')
        return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
