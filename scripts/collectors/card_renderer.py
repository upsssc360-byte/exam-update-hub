"""Render student-oriented PNG visual cards for Telegram notices and morning digests."""
from __future__ import annotations

import contextlib
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from scripts.collectors.court_and_news import NewsDigestItem
from scripts.collectors.official_sites import CollectedNotice

FONT_CANDIDATES = (
    'C:/Windows/Fonts/Nirmala.ttc',
    'C:/Windows/Fonts/mangal.ttf',
    '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf',
    '/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf',
    '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
)

BOLD_FONT_CANDIDATES = (
    'C:/Windows/Fonts/Nirmala.ttc',
    'C:/Windows/Fonts/mangalb.ttf',
    '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf',
    '/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf',
    '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
)


def _load_font(size: int, *, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = BOLD_FONT_CANDIDATES if bold else FONT_CANDIDATES
    for path in candidates:
        if Path(path).exists():
            index = 1 if (bold and path.endswith('.ttc')) else 0
            with contextlib.suppress(OSError, ValueError):
                return ImageFont.truetype(path, size=size, index=index)
            with contextlib.suppress(OSError, ValueError):
                return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont, max_width: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    cur = ''
    for word in words:
        trial = f'{cur} {word}'.strip()
        bbox = draw.textbbox((0, 0), trial, font=font)
        if bbox[2] - bbox[0] <= max_width or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def render_notice_card(notice: CollectedNotice, out_path: Path, date_str: str) -> Path:
    """Render a crisp 1080x720 exam notification visual card."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new('RGB', (1080, 720), '#F8FAFC')
    draw = ImageDraw.Draw(img)

    f_brand = _load_font(34, bold=True)
    f_badge = _load_font(26, bold=True)
    f_title = _load_font(42, bold=True)
    f_body = _load_font(28, bold=False)
    f_footer = _load_font(26, bold=True)

    # Top header banner
    draw.rectangle([0, 0, 1080, 110], fill='#0F172A')
    draw.text((48, 34), 'EXAM UPDATE HUB  |  OFFICIAL NOTICE', font=f_brand, fill='#FFFFFF')
    draw.text((870, 38), date_str, font=f_badge, fill='#38BDF8')

    # Organization badge
    draw.rounded_rectangle([48, 145, 420, 200], radius=12, fill='#1D4ED8')
    draw.text((70, 158), f'{notice.organization[:22]}', font=f_badge, fill='#FFFFFF')

    # Main title
    y = 235
    for line in _wrap_text(draw, notice.title, f_title, 980)[:4]:
        draw.text((48, y), line, font=f_title, fill='#0F172A')
        y += 56

    # Metadata box
    draw.rounded_rectangle([48, 495, 1032, 600], radius=14, fill='#E2E8F0', outline='#94A3B8', width=2)
    deadline_label = notice.deadline or 'Check Official Portal'
    draw.text((72, 514), f'Category: {notice.category}   |   Deadline: {deadline_label}', font=f_body, fill='#1E293B')
    draw.text((72, 554), f'Source: {notice.source_url[:74]}', font=_load_font(22), fill='#334155')

    # Footer channel growth strip
    draw.rectangle([0, 640, 1080, 720], fill='#0F172A')
    draw.text((48, 666), 'Join Official Telegram Channel:  https://t.me/examupdatehub1   |   @examupdatehub1', font=f_footer, fill='#FACC15')

    img.save(out_path, format='PNG', optimize=True)
    return out_path


def _render_single_digest_card(
    item: NewsDigestItem,
    *,
    card_index: int,
    total_cards: int,
    lang_badge: str,
    date_str: str,
    out_path: Path,
) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new('RGB', (1080, 1350), '#FFFDF7')
    draw = ImageDraw.Draw(img)

    f_mast = _load_font(36, bold=True)
    f_sub = _load_font(24, bold=True)
    f_head = _load_font(44, bold=True)
    f_body = _load_font(32, bold=False)
    f_meta = _load_font(24, bold=False)

    # Masthead
    draw.rectangle([0, 0, 1080, 130], fill='#111827')
    draw.text((48, 28), 'EXAM UPDATE HUB — MORNING DIGEST', font=f_mast, fill='#FBBF24')
    draw.text((48, 80), f'Date: {date_str}   |   {lang_badge}   |   Card {card_index}/{total_cards}', font=f_sub, fill='#E5E7EB')

    # Section tag ribbon
    draw.rounded_rectangle([48, 165, 580, 222], radius=10, fill='#047857')
    draw.text((68, 178), item.section, font=f_sub, fill='#FFFFFF')

    # Headline
    y = 260
    for line in _wrap_text(draw, item.headline, f_head, 980)[:6]:
        draw.text((48, y), line, font=f_head, fill='#111827')
        y += 58

    draw.line([(48, y + 18), (1032, y + 18)], fill='#CBD5E1', width=3)
    y += 45

    # Summary block
    for line in _wrap_text(draw, item.summary, f_body, 980)[:10]:
        draw.text((48, y), line, font=f_body, fill='#1F2937')
        y += 46

    # Source attribution card
    draw.rounded_rectangle([48, 1085, 1032, 1210], radius=12, fill='#F1F5F9', outline='#CBD5E1', width=2)
    draw.text((70, 1105), f'Verified Attribution: {item.source_name}', font=f_sub, fill='#0F172A')
    draw.text((70, 1150), f'Link: {item.source_url[:76]}', font=f_meta, fill='#475569')

    # Channel growth footer
    draw.rectangle([0, 1255, 1080, 1350], fill='#111827')
    draw.text((48, 1288), 'Share & Join: https://t.me/examupdatehub1   |   @examupdatehub1', font=f_sub, fill='#FBBF24')

    img.save(out_path, format='PNG', optimize=True)
    return out_path


def render_morning_digest_pack(
    hindi_items: list[NewsDigestItem],
    english_items: list[NewsDigestItem],
    output_dir: Path,
    date_str: str,
) -> list[Path]:
    """Generate 6 Hindi + 4 English (10 total) student newspaper digest PNG cards."""
    output_dir.mkdir(parents=True, exist_ok=True)
    selected_hi = list(hindi_items[:6])
    selected_en = list(english_items[:4])
    combined = [(item, 'HINDI EDITION') for item in selected_hi] + [(item, 'ENGLISH EDITION') for item in selected_en]
    total = len(combined)
    paths: list[Path] = []
    for idx, (item, badge) in enumerate(combined, start=1):
        suffix = 'hi' if badge.startswith('HINDI') else 'en'
        out = output_dir / f'digest_{idx:02d}_{suffix}.png'
        paths.append(_render_single_digest_card(
            item,
            card_index=idx,
            total_cards=total,
            lang_badge=badge,
            date_str=date_str,
            out_path=out,
        ))
    return paths
