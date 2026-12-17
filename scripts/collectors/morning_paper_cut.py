"""Generate copyright-compliant morning newspaper-cutting style PNG cards for Telegram.

Renders crisp Hindi/English exam-news clippings (Mode B: original summaries with
verified official/public source attribution) in a classic newspaper-cut layout
with a non-overlapping 'Join Now: @examupdatehub1' footer strip.
"""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

import pymupdf


@dataclass(frozen=True)
class PaperCutItem:
    headline: str
    bullets: tuple[str, ...]
    source_name: str
    source_url: str
    category: str = 'EXAM NEWS'


def _find_devanagari_font() -> str | None:
    candidates = (
        '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf',
        '/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    )
    for path in candidates:
        if Path(path).exists():
            return path
    return None


def _find_devanagari_bold_font() -> str | None:
    candidates = (
        '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf',
        '/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    )
    for path in candidates:
        if Path(path).exists():
            return path
    return None


def render_morning_paper_cut_png(
    *,
    date_label: str,
    edition_title: str,
    items: Sequence[PaperCutItem],
    out_png: Path,
    channel_handle: str = '@examupdatehub1',
    dpi: int = 180,
) -> Path:
    """Render a classic newspaper-cutting style morning exam news PNG image."""
    if not items:
        raise ValueError('At least one PaperCutItem is required')

    out_png.parent.mkdir(parents=True, exist_ok=True)
    font_reg = _find_devanagari_font()
    font_bold = _find_devanagari_bold_font() or font_reg

    width = 620.0
    margin = 24.0
    # Compute adaptive height based on item count
    item_count = min(len(items), 5)
    height = 148.0 + item_count * 124.0 + 44.0

    doc = pymupdf.open()
    try:
        page = doc.new_page(width=width, height=height)
        reg_name = 'freg' if font_reg else 'helv'
        bold_name = 'fbold' if font_bold else 'hebo'
        if font_reg:
            page.insert_font(fontname=reg_name, fontfile=font_reg)
        if font_bold:
            page.insert_font(fontname=bold_name, fontfile=font_bold)

        # Warm newsprint paper background
        page.draw_rect(pymupdf.Rect(0, 0, width, height), color=None, fill=(0.985, 0.978, 0.955))
        # Outer newspaper clipping border
        page.draw_rect(
            pymupdf.Rect(12, 12, width - 12, height - 38),
            color=(0.18, 0.20, 0.24),
            width=1.6,
        )

        # Masthead banner
        page.draw_rect(
            pymupdf.Rect(14, 14, width - 14, 78),
            color=None,
            fill=(0.08, 0.14, 0.26),
        )
        page.insert_textbox(
            pymupdf.Rect(margin, 20, width - margin, 50),
            edition_title,
            fontsize=17,
            fontname=bold_name,
            color=(1.0, 1.0, 1.0),
            align=pymupdf.TEXT_ALIGN_CENTER,
        )
        page.insert_textbox(
            pymupdf.Rect(margin, 52, width - margin, 74),
            f'MORNING EXAM PAPER CUT  |  {date_label}  |  OFFICIAL & VERIFIED SUMMARY',
            fontsize=9.2,
            fontname=bold_name,
            color=(0.98, 0.82, 0.35),
            align=pymupdf.TEXT_ALIGN_CENTER,
        )

        # Double newspaper rule below masthead
        page.draw_line(pymupdf.Point(18, 86), pymupdf.Point(width - 18, 86), color=(0.15, 0.15, 0.15), width=1.4)
        page.draw_line(pymupdf.Point(18, 90), pymupdf.Point(width - 18, 90), color=(0.45, 0.45, 0.45), width=0.6)

        y = 100.0
        for idx, item in enumerate(items[:5], start=1):
            box_h = 114.0
            # Clipping box
            page.draw_rect(
                pymupdf.Rect(margin, y, width - margin, y + box_h),
                color=(0.76, 0.74, 0.68),
                fill=(1.0, 0.996, 0.985),
                width=0.8,
            )
            # Category pill
            page.draw_rect(
                pymupdf.Rect(margin + 8, y + 7, margin + 126, y + 23),
                color=None,
                fill=(0.72, 0.11, 0.11),
            )
            page.insert_textbox(
                pymupdf.Rect(margin + 10, y + 8, margin + 124, y + 22),
                f'{idx}. {item.category[:16]}',
                fontsize=8.2,
                fontname=bold_name,
                color=(1.0, 1.0, 1.0),
                align=pymupdf.TEXT_ALIGN_CENTER,
            )
            # Source tag on right
            page.insert_textbox(
                pymupdf.Rect(margin + 132, y + 8, width - margin - 10, y + 23),
                f'Source: {item.source_name[:38]}',
                fontsize=8.0,
                fontname=reg_name,
                color=(0.35, 0.38, 0.44),
                align=pymupdf.TEXT_ALIGN_RIGHT,
            )
            # Bold headline
            page.insert_textbox(
                pymupdf.Rect(margin + 10, y + 27, width - margin - 10, y + 54),
                item.headline[:120],
                fontsize=11.5,
                fontname=bold_name,
                color=(0.08, 0.10, 0.15),
            )
            # Bullets
            bullet_text = '\n'.join(f'• {b[:110]}' for b in item.bullets[:2])
            page.insert_textbox(
                pymupdf.Rect(margin + 12, y + 56, width - margin - 10, y + box_h - 6),
                bullet_text,
                fontsize=9.3,
                fontname=reg_name,
                color=(0.20, 0.22, 0.26),
            )
            y += box_h + 10.0

        # Non-overlapping bottom branding strip
        strip_rect = pymupdf.Rect(0, height - 30, width, height)
        page.draw_rect(strip_rect, color=None, fill=(0.08, 0.14, 0.26))
        page.insert_textbox(
            pymupdf.Rect(14, height - 24, width - 14, height - 4),
            f'Join Now: {channel_handle}   |   https://t.me/{channel_handle.lstrip("@")}',
            fontsize=10.5,
            fontname=bold_name,
            color=(1.0, 1.0, 1.0),
            align=pymupdf.TEXT_ALIGN_CENTER,
        )

        scale = dpi / 72.0
        pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
        pix.save(str(out_png))
        return out_png
    finally:
        doc.close()
