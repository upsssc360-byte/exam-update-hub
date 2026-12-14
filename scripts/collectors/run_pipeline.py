"""Unified collector + Mode B morning digest runner with hash deduplication."""
from __future__ import annotations

import argparse
from datetime import UTC, datetime
import html
import json
import os
from pathlib import Path
import ssl
import time
import urllib.parse
import urllib.request

from scripts.collectors.card_renderer import render_morning_digest_pack, render_notice_card
from scripts.collectors.court_and_news import (
    NewsDigestItem,
    fetch_gnews_student_items,
    fetch_pib_rss,
    fetch_serper_court_and_exam_updates,
    fetch_spa_portal_updates_via_serper,
)
from scripts.collectors.official_sites import CollectedNotice, collect_official_portals
from scripts.collectors.telegram_sender import (
    send_telegram_document,
    send_telegram_media_group,
    send_telegram_photo,
)


def load_seen_hashes(state_path: Path) -> set[str]:
    """Load previously dispatched content hashes from disk."""
    if not state_path.exists():
        return set()
    try:
        data = json.loads(state_path.read_text(encoding='utf-8'))
        return set(data.get('seen_hashes', []))
    except Exception:
        return set()


def save_seen_hashes(state_path: Path, seen: set[str]) -> None:
    """Persist bounded deduplication hashes to disk."""
    state_path.parent.mkdir(parents=True, exist_ok=True)
    trimmed = sorted(seen)[-2000:]
    state_path.write_text(json.dumps({'seen_hashes': trimmed}, indent=2), encoding='utf-8')


def format_notice_caption(notice: CollectedNotice) -> str:
    """Format a concise HTML caption with shareable @examupdatehub1 channel tag."""
    title = html.escape(notice.title)
    org = html.escape(notice.organization)
    url = html.escape(notice.source_url)
    lines = [f'🌀 <b>{org}: {title}</b> ✔️', '']
    if notice.deadline:
        lines.append(f'📅 <b>अंतिम तिथि:</b> {html.escape(notice.deadline)}')
    lines.append(f'🔗 <a href="{url}">आधिकारिक सूचना देखें</a>')
    lines.append('')
    lines.append('📢 <b>Join:</b> https://t.me/examupdatehub1 | @examupdatehub1')
    return '\n'.join(lines)[:1024]


def format_digest_caption(date_str: str, hi_count: int, en_count: int) -> str:
    """Format the 10-card morning student digest album caption."""
    return (
        f'🗞️ <b>EXAM UPDATE HUB — मॉर्निंग स्टूडेंट न्यूज़ पैक ({html.escape(date_str)})</b>\n'
        f'📚 <b>{hi_count} हिंदी + {en_count} English Cards</b> (Front, Economy, Sports &amp; Schemes)\n\n'
        '📢 <b>Join Channel:</b> https://t.me/examupdatehub1 | @examupdatehub1'
    )[:1024]


def format_morning_card_caption(item: NewsDigestItem) -> str:
    """Format individual viral morning card caption matching 🔰 Headline ✔️ style."""
    head = html.escape(item.headline)
    return f'🔰 <b>{head}</b> ✔️\n\nhttps://t.me/examupdatehub1'[:1024]


def _try_download_official_pdf(url: str, dest_path: Path, max_bytes: int = 15 * 1024 * 1024) -> Path | None:
    """Safely download an official .pdf document if size and %PDF- header validate."""
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or '').lower()
    if parsed.scheme not in {'http', 'https'} or not (
        host.endswith('.gov.in') or host.endswith('.nic.in') or host.endswith('.res.in')
        or host.endswith('.ac.in') or host.endswith('.ibps.in') or host.endswith('.org.in')
    ):
        return None
    if '.pdf' not in parsed.path.lower():
        return None
    try:
        ctx = ssl.create_default_context()
        ctx.options |= getattr(ssl, 'OP_LEGACY_SERVER_CONNECT', 0x4)
        req = urllib.request.Request(url, headers={'User-Agent': 'ExamUpdateHubCollector/1.0'})
        with urllib.request.urlopen(req, timeout=25, context=ctx) as resp:
            data = resp.read(max_bytes + 1)
        if len(data) > max_bytes or not data.startswith(b'%PDF-'):
            return None
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        dest_path.write_bytes(data)
        return dest_path
    except Exception:
        return None


def _pad_items(primary: list[NewsDigestItem], fallback: list[NewsDigestItem], target: int) -> list[NewsDigestItem]:
    seen = {x.content_hash for x in primary}
    out = list(primary)
    for item in fallback:
        if len(out) >= target:
            break
        if item.content_hash not in seen:
            out.append(item)
            seen.add(item.content_hash)
    return out[:target]


def main() -> int:
    parser = argparse.ArgumentParser(description='Exam Update Hub Live Collector & Digest Runner')
    parser.add_argument('--mode', choices=['sites', 'morning', 'all'], default='all')
    parser.add_argument('--morning-style', choices=['burst', 'album'], default='burst')
    parser.add_argument('--target', choices=['dry-run', 'admin', 'monitor', 'public'], default='dry-run')
    parser.add_argument('--state-file', type=Path, default=Path('data/collector_state.json'))
    parser.add_argument('--out-dir', type=Path, default=Path('data/generated_cards'))
    args = parser.parse_args()

    today = datetime.now(UTC).strftime('%Y-%m-%d')
    seen = load_seen_hashes(args.state_file)
    token = os.environ.get('TELEGRAM_EXAM_ALERT_BOT_TOKEN', '').strip()

    chat_map = {
        'admin': os.environ.get('TELEGRAM_ADMIN_CHAT_ID', '').strip(),
        'monitor': os.environ.get('TELEGRAM_MONITOR_CHAT_ID', '').strip(),
        'public': os.environ.get('TELEGRAM_EXAM_CHAT_ID', '@examupdatehub1').strip(),
    }
    target_chat = chat_map.get(args.target, '')
    if args.target != 'dry-run' and (not token or not target_chat):
        print(f'ERROR: Missing bot token or target chat ID for target={args.target}')
        return 1

    if args.mode in {'sites', 'all'}:
        notices, site_errors = collect_official_portals()
        court_items = fetch_serper_court_and_exam_updates(limit=4)
        spa_items = fetch_spa_portal_updates_via_serper(limit=4)
        new_notices = [n for n in notices if n.content_hash not in seen]
        print(f'Collected {len(notices)} notices ({len(new_notices)} unseen), errors={site_errors}, court={len(court_items)}, spa={len(spa_items)}')
        for idx, notice in enumerate(new_notices[:8], start=1):
            caption = format_notice_caption(notice)
            pdf_path = _try_download_official_pdf(notice.source_url, args.out_dir / f'notice_{idx:02d}.pdf')
            card_path = render_notice_card(notice, args.out_dir / f'notice_{idx:02d}.png', today)
            if args.target != 'dry-run':
                if pdf_path:
                    res = send_telegram_document(token, target_chat, pdf_path, caption)
                else:
                    res = send_telegram_photo(token, target_chat, card_path, caption)
                print(f'Notice sent ({notice.source_id}, pdf={pdf_path is not None}): ok={res.get("ok")}')
                if res.get('ok'):
                    seen.add(notice.content_hash)

    if args.mode in {'morning', 'all'}:
        pib_hi = fetch_pib_rss('hi', limit=6)
        pib_en = fetch_pib_rss('en', limit=6)
        gnews_hi = fetch_gnews_student_items(lang='hi', limit=6)
        gnews_en = fetch_gnews_student_items(lang='en', limit=6)
        hi_pack = _pad_items(gnews_hi, pib_hi, 6)
        en_pack = _pad_items(gnews_en, pib_en, 4)
        cards = render_morning_digest_pack(hi_pack, en_pack, args.out_dir / 'morning', today)
        print(f'Rendered {len(cards)} morning digest PNG cards in {args.out_dir / "morning"}')
        if args.target != 'dry-run' and cards:
            if args.morning_style == 'album':
                caption = format_digest_caption(today, len(hi_pack), len(en_pack))
                res = send_telegram_media_group(token, target_chat, cards, caption)
                print(f'Morning digest album sent: ok={res.get("ok")}')
            else:
                all_items = hi_pack + en_pack
                for card_path, item in zip(cards, all_items):
                    if item.content_hash in seen:
                        continue
                    res = send_telegram_photo(token, target_chat, card_path, format_morning_card_caption(item))
                    print(f'Morning burst card sent ({card_path.name}): ok={res.get("ok")}')
                    if res.get('ok'):
                        seen.add(item.content_hash)
                    time.sleep(1.0)

    if args.target != 'dry-run':
        save_seen_hashes(args.state_file, seen)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
