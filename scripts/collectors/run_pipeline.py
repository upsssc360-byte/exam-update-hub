"""Unified collector + Mode B morning digest runner with hash deduplication."""
from __future__ import annotations

import argparse
import html
import http.client
import json
import os
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import UTC, datetime
from pathlib import Path

from scripts.collectors import authorization, egress, network_hold
from scripts.collectors.court_and_news import (
    NewsDigestItem,
    fetch_geoblocked_portal_updates_via_serper,
    fetch_gnews_student_items,
    fetch_jagranjosh_student_news,
    fetch_official_x_updates_via_serper,
    fetch_pib_rss,
    fetch_sarkariresult_verified_updates,
    fetch_serper_court_and_exam_updates,
    fetch_spa_portal_updates_via_serper,
    is_approved_source_url,
)
from scripts.collectors.official_sites import CollectedNotice, collect_official_portals
from scripts.collectors.pdf_renderer import (
    render_pdf_first_page,
)
from scripts.collectors.telegram_sender import (
    is_chat_writable,
    send_telegram_document,
    send_telegram_message,
    send_telegram_photo,
)


def load_seen_hashes(state_path: Path) -> set[str]:
    """Load previously dispatched content hashes from disk."""
    if not state_path.exists():
        return set()
    try:
        data = json.loads(state_path.read_text(encoding='utf-8'))
        return set(data.get('seen_hashes', []))
    except (OSError, json.JSONDecodeError, TypeError, ValueError):
        return set()


def save_seen_hashes(state_path: Path, seen: set[str]) -> None:
    """Persist bounded deduplication hashes to disk."""
    state_path.parent.mkdir(parents=True, exist_ok=True)
    trimmed = sorted(seen)[-2000:]
    state_path.write_text(json.dumps({'seen_hashes': trimmed}, indent=2), encoding='utf-8')


# No paid/optional search calls until provider-side spend limits and owner
# approval are implemented and verified. Secret presence alone is not consent.
OPTIONAL_PAID_PROVIDERS_ENABLED = False


CATEGORY_BADGE = {
    'recruitment_announcement': '🟢 नया भर्ती विज्ञापन / NEW RECRUITMENT',
    'admit_card': '🟡 प्रवेश पत्र / ADMIT CARD',
    'result': '🔵 परीक्षा परिणाम / RESULT OUT',
    'official_clarification': '🔴⚖️ महत्वपूर्ण सूचना / NOTICE &amp; COURT',
    'official_x': '🐦🔵 आधिकारिक X अपडेट / OFFICIAL X',
}


def format_notice_caption(notice: CollectedNotice) -> str:
    """Format a concise HTML caption (<1024 chars) for official PDF Page-1 preview & attachment."""
    badge = CATEGORY_BADGE.get(notice.category, '🟠 आधिकारिक अपडेट / OFFICIAL UPDATE')
    title = html.escape(notice.title)
    org = html.escape(notice.organization)
    url = html.escape(notice.source_url)
    lines = [badge, f'🏛️ <b>{org}</b>', f'📌 <b>{title}</b>', '']
    if notice.deadline:
        lines.append(f'📅 <b>अंतिम तिथि:</b> <code>{html.escape(notice.deadline)}</code>')
    lines.append(f'🔗 <a href="{url}">आधिकारिक सूचना / PDF देखें</a>')
    lines.append('')
    lines.append('📢 <b>Join Now:</b> @examupdatehub1 | https://t.me/examupdatehub1')
    return '\n'.join(lines)[:1024]


def format_notice_message(notice: CollectedNotice) -> str:
    """Format a rich multi-emoji HTML post (no synthetic PNG card) for HTML-only notices."""
    badge = CATEGORY_BADGE.get(notice.category, '🟠 आधिकारिक अपडेट / OFFICIAL UPDATE')
    title = html.escape(notice.title)
    org = html.escape(notice.organization)
    url = html.escape(notice.source_url)
    lines = [
        badge,
        '━━━━━━━━━━━━━━━━━━',
        f'🏛️ <b>संस्थान:</b> {org}',
        '',
        f'<blockquote>📌 <b>{title}</b></blockquote>',
    ]
    if notice.advt_no:
        lines.append(f'🆔 <b>विज्ञापन संख्या:</b> <code>{html.escape(notice.advt_no)}</code>')
    if notice.deadline:
        lines.append(f'🔴 <b>अंतिम तिथि:</b> <code>{html.escape(notice.deadline)}</code>')
    lines.extend([
        f'🟢 <b>आधिकारिक लिंक:</b> <a href="{url}">यहाँ क्लिक करें</a>',
        '━━━━━━━━━━━━━━━━━━',
        '📢 <b>Join Now:</b> @examupdatehub1 | https://t.me/examupdatehub1',
    ])
    return '\n'.join(lines)[:4096]


def format_digest_caption(date_str: str, cutting_count: int) -> str:
    """Format caption for authentic morning newspaper cutting pages."""
    return (
        f'🗞️ <b>EXAM UPDATE HUB — मॉर्निंग न्यूज़पेपर कटिंग्स ({html.escape(date_str)})</b>\n'
        f'🔴 मुख्य पृष्ठ | 🔵 अर्थव्यवस्था | 🟢 खेल व पुरस्कार | 🟡 विज्ञान व परीक्षा ({cutting_count} Pages)\n\n'
        '📢 <b>Join Now:</b> @examupdatehub1 | https://t.me/examupdatehub1'
    )[:1024]


def format_morning_card_caption(item: NewsDigestItem) -> str:
    """Format individual morning digest headline caption."""
    head = html.escape(item.headline)
    src = html.escape(item.source_name)
    url = html.escape(item.source_url)
    return f'🔰 <b>{head}</b> ✔️\n📰 <i>{src}</i> | <a href="{url}">Read</a>\n\n📢 Join Now: @examupdatehub1 | https://t.me/examupdatehub1'[:1024]


def format_morning_text_digest(items: list[NewsDigestItem], date_str: str, *, heading: str) -> str:
    """Format structured student news digest with color category emojis (zero AI cards)."""
    emoji_map = {
        'SPORTS': '🟢',
        'ECONOMY': '🔵',
        'SCIENCE': '🟡',
        'COURT': '⚖️',
        'OFFICIAL X': '🐦',
    }
    lines = [f'🗞️ <b>{html.escape(heading)} ({html.escape(date_str)})</b>', '━━━━━━━━━━━━━━━━━━', '']
    for idx, item in enumerate(items[:8], start=1):
        tag = next((v for k, v in emoji_map.items() if k in item.section), '🔴')
        lines.append(
            f'{tag} <b>{idx}. {html.escape(item.headline)}</b>\n'
            f'   <i>{html.escape(item.source_name)}</i> — <a href="{html.escape(item.source_url)}">विस्तृत देखें</a>'
        )
    lines.extend(['', '━━━━━━━━━━━━━━━━━━', '📢 <b>Join Now:</b> @examupdatehub1 | https://t.me/examupdatehub1'])
    return '\n'.join(lines)[:4096]


def _try_download_official_pdf(url: str, dest_path: Path, max_bytes: int = 15 * 1024 * 1024) -> Path | None:
    """Safely download an official .pdf document if size and %PDF- header validate."""
    network_hold.require_source_collection_ready()
    authorization.require_collection_authorized(url=url, method='https_fetch')
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or '').lower()
    if parsed.scheme not in {'http', 'https'} or not host.endswith(
        ('.gov.in', '.nic.in', '.res.in', '.ac.in', '.ibps.in', '.org.in')
    ):
        return None
    if '.pdf' not in parsed.path.lower():
        return None
    try:
        ctx = ssl.create_default_context()
        ctx.options |= getattr(ssl, 'OP_LEGACY_SERVER_CONNECT', 0x4)
        req = urllib.request.Request(url, headers={'User-Agent': 'ExamUpdateHubCollector/1.0'})
        with egress.urlopen(req, timeout=25, context=ctx) as resp:
            data = resp.read(max_bytes + 1)
        if len(data) > max_bytes or not data.startswith(b'%PDF-'):
            return None
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        dest_path.write_bytes(data)
        return dest_path
    except (OSError, urllib.error.URLError, http.client.HTTPException, ValueError):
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


def _news_items_to_notices(items: list[NewsDigestItem], source_prefix: str, category: str) -> list[CollectedNotice]:
    """Convert court or SPA search discoveries into unified CollectedNotice records."""
    out: list[CollectedNotice] = []
    for item in items:
        out.append(CollectedNotice(
            source_id=source_prefix,
            organization=item.source_name[:40],
            category=category,
            title=item.headline,
            source_url=item.source_url,
            deadline=None,
            advt_no=None,
            content_hash=item.content_hash,
        ))
    return out


def sync_notices_to_worker(
    worker_url: str,
    admin_token: str,
    notices: list[CollectedNotice],
    *,
    auto_approve: bool = False,
) -> set[str] | None:
    """Persist collected notices into Cloudflare Worker D1 (/api/admin/ingest) with dedup."""
    if auto_approve:
        raise ValueError('collector auto-approval is not permitted')
    base = worker_url.strip().rstrip('/')
    tok = admin_token.strip()
    if not base or not tok or not notices:
        return None
    network_hold.require_source_collection_ready()
    inserted_hashes: set[str] = set()
    total_dedup = 0
    try:
        for offset in range(0, len(notices), 50):
            batch = notices[offset : offset + 50]
            payload = {
                'items': [
                    {
                        'sourceId': n.source_id,
                        'organization': n.organization,
                        'category': n.category,
                        'title': n.title,
                        'sourceUrl': n.source_url,
                        'deadline': n.deadline,
                        'contentHash': n.content_hash,
                        'autoApprove': auto_approve,
                    }
                    for n in batch
                ]
            }
            req = urllib.request.Request(
                f'{base}/api/admin/ingest',
                data=json.dumps(payload).encode('utf-8'),
                headers={
                    'Authorization': f'Bearer {tok}',
                    'Content-Type': 'application/json',
                    'User-Agent': 'ExamUpdateHubCollector/1.0',
                },
                method='POST',
            )
            with egress.urlopen(req, timeout=25) as resp:
                body = json.loads(resp.read().decode('utf-8'))
            inserted_hashes.update(item['contentHash'] for item in body.get('inserted', []) if 'contentHash' in item)
            total_dedup += int(body.get('deduplicatedCount', 0))
        print(f'Worker D1 ingest synced: inserted={len(inserted_hashes)}, deduplicated={total_dedup}')
        return inserted_hashes
    except (OSError, urllib.error.URLError, http.client.HTTPException, json.JSONDecodeError, ValueError) as exc:
        print(f'WARN: Worker D1 ingest skipped ({type(exc).__name__}); continuing with local dedup.')
        return None


def resolve_worker_url_from_cloudflare(account_id: str, api_token: str, worker_name: str = 'exam-update-hub-staging-worker') -> str:
    """Auto-discover the deployed *.workers.dev URL using Cloudflare API when STAGING_WORKER_URL is unset."""
    acc = account_id.strip()
    tok = api_token.strip()
    if not acc or not tok:
        return ''
    network_hold.require_source_collection_ready()
    req = urllib.request.Request(
        f'https://api.cloudflare.com/client/v4/accounts/{acc}/workers/subdomain',
        headers={'Authorization': f'Bearer {tok}', 'Content-Type': 'application/json', 'User-Agent': 'ExamUpdateHubCollector/1.0'},
    )
    try:
        with egress.urlopen(req, timeout=15) as resp:
            sub = ((json.loads(resp.read().decode('utf-8')).get('result') or {}).get('subdomain') or '').strip()
        return f'https://{worker_name}.{sub}.workers.dev' if sub else ''
    except (OSError, urllib.error.URLError, http.client.HTTPException, json.JSONDecodeError, ValueError):
        return ''


def main() -> int:
    parser = argparse.ArgumentParser(description='Exam Update Hub Live Collector & Digest Runner')
    parser.add_argument('--mode', choices=['sites', 'morning', 'all'], default='all')
    parser.add_argument('--morning-style', choices=['burst', 'album'], default='burst')
    parser.add_argument('--target', choices=['dry-run', 'admin', 'monitor', 'public'], default='dry-run')
    parser.add_argument('--fallback-target', choices=['none', 'admin'], default='admin')
    parser.add_argument('--worker-url', default=os.environ.get('STAGING_WORKER_URL', ''))
    parser.add_argument('--force-initial', action='store_true')
    parser.add_argument('--limit', type=int, default=8)
    parser.add_argument('--state-file', type=Path, default=Path('data/collector_state.json'))
    parser.add_argument('--out-dir', type=Path, default=Path('data/generated_cards'))
    args = parser.parse_args()

    # A monitor/admin destination can itself identify a public channel. Until
    # identity and delivery guards are shared, do not permit any direct sends.
    if args.force_initial:
        print('BLOCKED: force-initial bypasses durable deduplication.')
        return 2
    if args.target != 'dry-run':
        print('BLOCKED: direct publishing requires the reviewed durable approval path.')
        return 2

    try:
        network_hold.require_source_collection_ready()
    except network_hold.SourceCollectionHeld:
        print('BLOCKED: collection requires verified controlled egress and source-specific rights.')
        return 2

    try:
        authorization.load_register()
    except authorization.SourceAuthorizationDenied:
        print('BLOCKED: source authorization register unavailable or invalid (fail-closed).')
        return 2

    today = datetime.now(UTC).strftime('%Y-%m-%d')
    seen = load_seen_hashes(args.state_file)
    token = os.environ.get('TELEGRAM_EXAM_ALERT_BOT_TOKEN', '').strip()
    admin_token = os.environ.get('ADMIN_API_TOKEN', '').strip()

    worker_url = (args.worker_url or '').strip()
    if not worker_url and args.target != 'dry-run':
        worker_url = resolve_worker_url_from_cloudflare(
            os.environ.get('CLOUDFLARE_ACCOUNT_ID', ''),
            os.environ.get('CLOUDFLARE_API_TOKEN', ''),
        )

    chat_map = {
        'admin': os.environ.get('TELEGRAM_ADMIN_CHAT_ID', '').strip(),
        'monitor': os.environ.get('TELEGRAM_MONITOR_CHAT_ID', '').strip(),
        'public': os.environ.get('TELEGRAM_EXAM_CHAT_ID', '@examupdatehub1').strip(),
    }
    effective_target = args.target
    target_chat = chat_map.get(effective_target, '')
    if (
        effective_target == 'monitor'
        and token
        and target_chat
        and not is_chat_writable(token, target_chat)
        and args.fallback_target == 'admin'
        and chat_map['admin']
    ):
        print('INFO: Monitor group not yet writable by bot; falling back to admin DM target.')
        effective_target = 'admin'
        target_chat = chat_map['admin']
    if effective_target != 'dry-run' and (not token or not target_chat):
        print(f'ERROR: Missing bot token or target chat ID for target={effective_target}')
        return 1

    if args.mode in {'sites', 'all'}:
        notices, site_errors = collect_official_portals()
        court_items = _news_items_to_notices(fetch_serper_court_and_exam_updates(limit=4), 'court_cases', 'official_clarification') if OPTIONAL_PAID_PROVIDERS_ENABLED else []
        spa_items = _news_items_to_notices(fetch_spa_portal_updates_via_serper(limit=4), 'ssc_sbi_index', 'recruitment_announcement') if OPTIONAL_PAID_PROVIDERS_ENABLED else []
        geo_items = (
            _news_items_to_notices(fetch_geoblocked_portal_updates_via_serper(limit=6), 'geo_official', 'recruitment_announcement')
            if OPTIONAL_PAID_PROVIDERS_ENABLED and site_errors else []
        )
        x_items = _news_items_to_notices(fetch_official_x_updates_via_serper(limit=4), 'official_x', 'official_x') if OPTIONAL_PAID_PROVIDERS_ENABLED else []
        sr_items = _news_items_to_notices(fetch_sarkariresult_verified_updates(limit=4), 'sarkari_verified', 'recruitment_announcement') if OPTIONAL_PAID_PROVIDERS_ENABLED else []
        if not OPTIONAL_PAID_PROVIDERS_ENABLED:
            print('INFO: Optional paid search providers disabled pending budget controls.')
        combined = [
            n for n in (notices + court_items + spa_items + geo_items + x_items + sr_items)
            if is_approved_source_url(n.source_url)
        ]

        worker_inserted = (sync_notices_to_worker(worker_url, admin_token, combined)
                           if effective_target != 'dry-run' else None)
        if args.force_initial:
            new_notices = combined
        elif worker_inserted is not None:
            new_notices = [n for n in combined if n.content_hash in worker_inserted]
        elif effective_target == 'public' and not seen:
            print('WARN: Skipping public site dispatch because Worker D1 dedup is unavailable and local state is empty.')
            new_notices = []
        else:
            new_notices = [n for n in combined if n.content_hash not in seen]

        print(
            f'Collected {len(combined)} approved items ({len(new_notices)} queued), '
            f'errors={site_errors}, court={len(court_items)}, geo={len(geo_items)}, x={len(x_items)}, sr={len(sr_items)}'
        )
        for idx, notice in enumerate(new_notices[: max(1, args.limit)], start=1):
            pdf_path = (_try_download_official_pdf(notice.source_url, args.out_dir / f'notice_{idx:02d}.pdf')
                        if effective_target != 'dry-run' else None)
            front_png = render_pdf_first_page(pdf_path, args.out_dir / f'notice_{idx:02d}_p1.png') if pdf_path else None
            if effective_target != 'dry-run':
                if pdf_path and front_png:
                    res = send_telegram_photo(token, target_chat, front_png, format_notice_caption(notice))
                    send_telegram_document(token, target_chat, pdf_path, format_notice_caption(notice))
                elif pdf_path:
                    res = send_telegram_document(token, target_chat, pdf_path, format_notice_caption(notice))
                else:
                    res = send_telegram_message(token, target_chat, format_notice_message(notice))
                print(f'Notice sent ({notice.source_id}, pdf={pdf_path is not None}, p1={front_png is not None}): ok={res.get("ok")}')
                if res.get('ok'):
                    seen.add(notice.content_hash)
                time.sleep(0.8)

    if args.mode in {'morning', 'all'}:
        # Newspaper image redistribution remains disabled until a rights gate is
        # integrated into this Python path; use original attributed text only.
        pib_hi = fetch_pib_rss('hi', limit=5)
        pib_en = fetch_pib_rss('en', limit=5)
        jj_news = fetch_jagranjosh_student_news(limit=5) if OPTIONAL_PAID_PROVIDERS_ENABLED else []
        gnews_hi = fetch_gnews_student_items(lang='hi', limit=4) if OPTIONAL_PAID_PROVIDERS_ENABLED else []
        gnews_en = fetch_gnews_student_items(lang='en', limit=4) if OPTIONAL_PAID_PROVIDERS_ENABLED else []
        if not OPTIONAL_PAID_PROVIDERS_ENABLED:
            print('INFO: Optional news providers disabled pending budget controls.')
        hi_pack = _pad_items(pib_hi, gnews_hi, 6)
        en_pack = _pad_items(jj_news + pib_en, gnews_en, 6)
        all_items = hi_pack + en_pack
        morning_inserted = (sync_notices_to_worker(
            worker_url, admin_token,
            _news_items_to_notices(all_items, 'morning_digest', 'official_clarification'),
        ) if effective_target != 'dry-run' else None)
        print(f'Morning summary: licensed page distribution disabled, hi={len(hi_pack)}, en={len(en_pack)}')
        if effective_target != 'dry-run':
            if morning_inserted is None and effective_target == 'public' and not seen and not args.force_initial:
                print('WARN: Skipping public morning text digest because Worker D1 dedup is unavailable and local state is empty.')
            elif morning_inserted is not None and not morning_inserted and not args.force_initial:
                print('INFO: Morning text digest already synced in D1; skipping duplicate send.')
            else:
                if hi_pack:
                    res_hi = send_telegram_message(token, target_chat, format_morning_text_digest(hi_pack, today, heading='मॉर्निंग स्टूडेंट करेंट अफेयर्स व सरकारी समाचार (हिंदी)'))
                    print(f'Morning Hindi text digest sent: ok={res_hi.get("ok")}')
                    time.sleep(0.8)
                if en_pack:
                    res_en = send_telegram_message(token, target_chat, format_morning_text_digest(en_pack, today, heading='MORNING STUDENT CURRENT AFFAIRS &amp; EXAM NEWS (English)'))
                    print(f'Morning English text digest sent: ok={res_en.get("ok")}')

    if effective_target != 'dry-run':
        save_seen_hashes(args.state_file, seen)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
