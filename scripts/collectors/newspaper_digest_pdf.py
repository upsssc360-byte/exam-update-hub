"""Morning Newspaper Digest PDF generator & automated QA validator (PyMuPDF).

Generates a mobile-readable, newspaper-style morning current affairs digest PDF
from authorized, original exam-oriented summaries across 15 standard sections.
Never reproduces copyrighted full-text newspaper pages or paid articles.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pymupdf

IST = ZoneInfo('Asia/Kolkata')

NEWSPAPER_SECTIONS: tuple[str, ...] = (
    'National News',
    'Government Policies',
    'Government Schemes',
    'Education',
    'Employment',
    'Agriculture',
    'Rural Development',
    'Economy',
    'Banking',
    'Science and Technology',
    'Environment',
    'Important Court Decisions',
    'International News',
    'Appointments and Awards',
    'Exam-Oriented Current Affairs',
)

MAX_ORIGINAL_SUMMARY_CHARS = 650


@dataclass(frozen=True)
class DigestArticle:
    """Single authorized, original summary item for the morning digest PDF."""

    section: str
    headline: str
    summary: str
    exam_relevance: str
    source_attribution: str
    source_url: str
    published_date: str


@dataclass(frozen=True)
class PdfQaReport:
    """Automated visual and structural QA result before Telegram delivery."""

    passed: bool
    page_count: int
    file_size_bytes: int
    blank_pages: tuple[int, ...]
    missing_attribution: bool
    orphan_headings: tuple[int, ...]
    errors: tuple[str, ...]


def validate_article_for_copyright_safety(article: DigestArticle) -> None:
    """Enforce original-summary bounds and mandatory source attribution."""
    if article.section not in NEWSPAPER_SECTIONS:
        raise ValueError(f'Unsupported digest section: {article.section}')
    if not article.headline.strip():
        raise ValueError('Article headline must be non-empty')
    if not article.summary.strip():
        raise ValueError('Article summary must be non-empty')
    if len(article.summary) > MAX_ORIGINAL_SUMMARY_CHARS:
        raise ValueError(
            f'Summary exceeds {MAX_ORIGINAL_SUMMARY_CHARS} chars; '
            'must remain a concise original summary, never a reproduced article.'
        )
    if not article.source_attribution.strip() or not article.source_url.strip():
        raise ValueError('Every digest item must include explicit source attribution and URL')


def _wrap_lines(text: str, max_chars: int = 86) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ''
    for word in words:
        candidate = f'{current} {word}'.strip()
        if len(candidate) <= max_chars:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines or ['']


def generate_morning_digest_pdf(
    articles: list[DigestArticle],
    output_path: Path,
    *,
    edition_date_ist: str | None = None,
    brand_title: str = 'EXAM UPDATE HUB — MORNING NEWSPAPER DIGEST',
    brand_subtitle: str = 'Daily Government Exam Current Affairs & Official Intelligence | Agri Learning Point',
    target_delivery_time_ist: str = '06:00 AM IST',
) -> Path:
    """Render a clean multi-page A4 newspaper-style PDF from authorized summaries."""
    if not articles:
        raise ValueError('Cannot generate morning newspaper PDF with zero articles')
    for art in articles:
        validate_article_for_copyright_safety(art)

    date_label = edition_date_ist or datetime.now(UTC).astimezone(IST).strftime('%d %B %Y (%A)')
    output_path.parent.mkdir(parents=True, exist_ok=True)

    page_w, page_h = 595.0, 842.0  # A4 portrait
    margin_x = 42.0
    margin_top = 48.0
    margin_bottom = 52.0
    content_bottom = page_h - margin_bottom

    doc = pymupdf.open()

    def new_page(is_cover: bool = False) -> tuple[pymupdf.Page, float]:
        page = doc.new_page(width=page_w, height=page_h)
        y = margin_top
        if is_cover:
            # Masthead banner
            banner = pymupdf.Rect(margin_x, y, page_w - margin_x, y + 66)
            page.draw_rect(banner, color=(0.08, 0.22, 0.42), fill=(0.08, 0.22, 0.42))
            page.insert_text(
                (margin_x + 14, y + 28),
                brand_title,
                fontsize=14,
                fontname='helv',
                color=(1, 1, 1),
            )
            page.insert_text(
                (margin_x + 14, y + 48),
                f'{brand_subtitle}',
                fontsize=8.5,
                fontname='helv',
                color=(0.86, 0.92, 1.0),
            )
            y += 78
            meta_line = f'Edition: {date_label}  |  Schedule: {target_delivery_time_ist} (Asia/Kolkata)  |  Items: {len(articles)}'
            page.insert_text((margin_x, y), meta_line, fontsize=8.5, fontname='helv', color=(0.25, 0.25, 0.25))
            y += 10
            page.draw_line((margin_x, y), (page_w - margin_x, y), color=(0.08, 0.22, 0.42), width=1.2)
            y += 18
        else:
            page.insert_text(
                (margin_x, y - 14),
                f'{brand_title}  |  {date_label}',
                fontsize=8,
                fontname='helv',
                color=(0.4, 0.4, 0.4),
            )
            page.draw_line((margin_x, y - 6), (page_w - margin_x, y - 6), color=(0.75, 0.78, 0.82), width=0.6)
            y += 12
        return page, y

    page, y = new_page(is_cover=True)
    grouped: dict[str, list[DigestArticle]] = {}
    for art in articles:
        grouped.setdefault(art.section, []).append(art)

    for section in NEWSPAPER_SECTIONS:
        sec_items = grouped.get(section)
        if not sec_items:
            continue

        # Orphan-heading prevention: ensure room for section header + first article block (>= 110pt)
        if y + 115 > content_bottom:
            page, y = new_page(is_cover=False)

        header_rect = pymupdf.Rect(margin_x, y, page_w - margin_x, y + 20)
        page.draw_rect(header_rect, color=(0.90, 0.94, 0.98), fill=(0.90, 0.94, 0.98))
        page.insert_text(
            (margin_x + 8, y + 14),
            f'SECTION: {section.upper()}',
            fontsize=10,
            fontname='hebo',
            color=(0.08, 0.22, 0.42),
        )
        y += 30

        for item in sec_items:
            hl_lines = _wrap_lines(item.headline, max_chars=74)
            sum_lines = _wrap_lines(item.summary, max_chars=92)
            needed_h = len(hl_lines) * 14 + len(sum_lines) * 12 + 44
            if y + needed_h > content_bottom:
                page, y = new_page(is_cover=False)

            for hl in hl_lines:
                page.insert_text((margin_x, y), hl, fontsize=11, fontname='hebo', color=(0.05, 0.05, 0.05))
                y += 14
            for sl in sum_lines:
                page.insert_text((margin_x, y), sl, fontsize=9.5, fontname='helv', color=(0.18, 0.18, 0.18))
                y += 12
            page.insert_text(
                (margin_x, y + 2),
                f'Exam Relevance: {item.exam_relevance}',
                fontsize=8.5,
                fontname='hebo',
                color=(0.10, 0.35, 0.20),
            )
            y += 13
            page.insert_text(
                (margin_x, y),
                f'Source: {item.source_attribution} ({item.published_date}) — {item.source_url}',
                fontsize=8,
                fontname='helv',
                color=(0.35, 0.35, 0.40),
            )
            y += 10
            page.draw_line((margin_x, y), (page_w - margin_x, y), color=(0.86, 0.88, 0.90), width=0.5)
            y += 14

    # Stamp page numbers and copyright disclaimer footer on every page
    total_pages = doc.page_count
    for idx in range(total_pages):
        pg = doc.load_page(idx)
        footer_y = page_h - 24
        pg.draw_line((margin_x, footer_y - 12), (page_w - margin_x, footer_y - 12), color=(0.75, 0.78, 0.82), width=0.5)
        pg.insert_text(
            (margin_x, footer_y),
            'Original exam-oriented summaries with source attribution. Always verify official notices.',
            fontsize=7.5,
            fontname='helv',
            color=(0.42, 0.42, 0.42),
        )
        pg.insert_text(
            (page_w - margin_x - 62, footer_y),
            f'Page {idx + 1} of {total_pages}',
            fontsize=8,
            fontname='hebo',
            color=(0.25, 0.25, 0.25),
        )

    doc.save(str(output_path))
    doc.close()
    return output_path


def run_pdf_visual_qa(pdf_path: Path, *, max_bytes: int = 20 * 1024 * 1024) -> PdfQaReport:
    """Validate generated PDF before Telegram delivery (no blank pages, orphans, or missing sources)."""
    errors: list[str] = []
    if not pdf_path.exists():
        return PdfQaReport(False, 0, 0, (), True, (), ('PDF file does not exist',))

    raw = pdf_path.read_bytes()
    size = len(raw)
    if not raw.startswith(b'%PDF-'):
        errors.append('Invalid PDF signature')
    if size < 500 or size > max_bytes:
        errors.append(f'PDF size out of bounds: {size} bytes')

    blank_pages: list[int] = []
    orphan_headings: list[int] = []
    has_attribution = False

    with pymupdf.open(pdf_path) as doc:
        page_count = doc.page_count
        if page_count < 1:
            errors.append('PDF has 0 pages')
        for idx in range(page_count):
            text = (doc.load_page(idx).get_text() or '').strip()
            if len(text) < 40:
                blank_pages.append(idx + 1)
            if 'Source:' in text:
                has_attribution = True
            lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
            body_lines = [
                ln for ln in lines
                if not ln.startswith('Page ') and not ln.startswith('Original exam-oriented')
            ]
            if body_lines and body_lines[-1].startswith('SECTION:'):
                orphan_headings.append(idx + 1)

    if blank_pages:
        errors.append(f'Blank or near-empty pages detected: {blank_pages}')
    if orphan_headings:
        errors.append(f'Orphan section heading at bottom of pages: {orphan_headings}')
    if not has_attribution:
        errors.append('Missing Source: attribution in PDF text')

    return PdfQaReport(
        passed=not errors,
        page_count=page_count,
        file_size_bytes=size,
        blank_pages=tuple(blank_pages),
        missing_attribution=not has_attribution,
        orphan_headings=tuple(orphan_headings),
        errors=tuple(errors),
    )
