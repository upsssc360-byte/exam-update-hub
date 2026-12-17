"""Render real official PDF Page 1 previews and extract student-oriented e-paper pages via PyMuPDF."""
from __future__ import annotations

import http.client
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import pymupdf
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import service_account

from scripts.collectors import authorization, egress, network_hold
from scripts.collectors.court_and_news import (
    classify_student_section,
    is_exam_relevant_news,
)

DRIVE_SCOPES = ('https://www.googleapis.com/auth/drive.readonly',)
# An operator flag or folder ID cannot prove principal isolation and ACL denial.
# Keep Drive e-paper downloads disabled until those controls are implemented and tested.
DRIVE_EPAPER_ACL_VERIFICATION_IMPLEMENTED = False
EPAPER_SKIP_KEYWORDS = ('matrimonial', 'astrology', 'horoscope', 'classifieds', 'bollywood', 'obituary', 'राशिफल')


DEFAULT_WATERMARK_TEXT = 'Join Now: @examupdatehub1'


def build_branded_pdf_filename(org: str, title: str, *, handle: str = '@examupdatehub1') -> str:
    """Create a clean, shareable official PDF filename containing the channel handle."""
    import re
    clean_org = re.sub(r'[^A-Za-z0-9]+', '_', (org or 'Official').strip()).strip('_')[:24] or 'Official'
    clean_title = re.sub(r'[^A-Za-z0-9]+', '_', (title or 'Notice').strip()).strip('_')[:48] or 'Notice'
    clean_handle = handle.strip() if handle.strip().startswith('@') else f'@{handle.strip()}'
    return f'{clean_org}_{clean_title}_{clean_handle}.pdf'


def render_pdf_first_page(
    pdf_path: Path,
    out_png: Path,
    *,
    dpi: int = 160,
    watermark_text: str | None = DEFAULT_WATERMARK_TEXT,
) -> Path | None:
    """Render Page 1 (front page) of a genuine official PDF document as a PNG image.

    When watermark_text is set, appends a slim non-overlapping footer strip below the
    official notice page so original text is never obscured while preserving channel attribution.
    """
    if not pdf_path.exists():
        return None
    try:
        with pymupdf.open(pdf_path) as doc:
            if doc.page_count < 1:
                return None
            src_page = doc.load_page(0)
            scale = dpi / 72.0
            if watermark_text:
                rect = src_page.rect
                strip_h = 24.0
                out_doc = pymupdf.open()
                try:
                    canvas = out_doc.new_page(width=rect.width, height=rect.height + strip_h)
                    canvas.show_pdf_page(pymupdf.Rect(0, 0, rect.width, rect.height), doc, 0)
                    strip_rect = pymupdf.Rect(0, rect.height, rect.width, rect.height + strip_h)
                    canvas.draw_rect(strip_rect, color=None, fill=(0.95, 0.96, 0.98))
                    canvas.draw_line(
                        pymupdf.Point(0, rect.height),
                        pymupdf.Point(rect.width, rect.height),
                        color=(0.82, 0.85, 0.90),
                        width=0.6,
                    )
                    canvas.insert_textbox(
                        pymupdf.Rect(10, rect.height + 5, rect.width - 10, rect.height + strip_h - 3),
                        watermark_text,
                        fontsize=9.5,
                        color=(0.15, 0.25, 0.42),
                        align=pymupdf.TEXT_ALIGN_RIGHT,
                    )
                    pix = canvas.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
                finally:
                    out_doc.close()
            else:
                pix = src_page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
            out_png.parent.mkdir(parents=True, exist_ok=True)
            pix.save(str(out_png))
            return out_png
    except (OSError, RuntimeError, ValueError):
        return None


def _is_student_epaper_page(page_index: int, text: str) -> tuple[bool, str]:
    """Identify student-relevant pages (Front Page, Economy, Sports, Science, Exams) from PDF text."""
    if page_index == 0:
        return True, 'FRONT PAGE / मुख्य पृष्ठ'
    low = text.lower()
    if not text.strip():
        # Scanned image-only page: keep early/sports trailing fallback only when caller explicitly requests it
        return False, ''
    if any(k in low for k in EPAPER_SKIP_KEYWORDS) or not is_exam_relevant_news(low[:1500]):
        return False, ''
    section = classify_student_section(low[:3000])
    if section != 'NATIONAL / राष्ट्रीय':
        return True, section
    exam_hits = sum(
        1 for kw in ('upsc', 'ssc', 'rbi', 'isro', 'supreme court', 'high court', 'exam', 'budget', 'gdp', 'परीक्षा', 'भर्ती', 'बजट')
        if kw in low
    )
    return exam_hits >= 2, section


def extract_student_epaper_pages(
    pdf_path: Path,
    out_dir: Path,
    *,
    prefix: str = 'paper',
    max_pages: int = 5,
    dpi: int = 140,
) -> list[tuple[Path, str]]:
    """Render student-relevant pages from an owner-supplied e-paper PDF into PNG cuttings."""
    rendered: list[tuple[Path, str]] = []
    if not pdf_path.exists():
        return rendered
    try:
        out_dir.mkdir(parents=True, exist_ok=True)
        with pymupdf.open(pdf_path) as doc:
            total = doc.page_count
            selected: list[tuple[int, str]] = []
            for idx in range(total):
                text = doc.load_page(idx).get_text() or ''
                keep, label = _is_student_epaper_page(idx, text)
                if keep:
                    selected.append((idx, label))
                if len(selected) >= max_pages:
                    break
            if not selected and total >= 1:
                selected.append((0, 'FRONT PAGE / मुख्य पृष्ठ'))
            if len(selected) < max_pages and total >= 2 and all(i != total - 1 for i, _ in selected):
                selected.append((total - 1, 'SPORTS / खेल व अंतिम पृष्ठ'))

            scale = dpi / 72.0
            mat = pymupdf.Matrix(scale, scale)
            for out_idx, (page_idx, label) in enumerate(selected[:max_pages], start=1):
                pix = doc.load_page(page_idx).get_pixmap(matrix=mat, alpha=False)
                out_path = out_dir / f'{prefix}_p{page_idx + 1}_{out_idx:02d}.png'
                pix.save(str(out_path))
                rendered.append((out_path, label))
    except (OSError, RuntimeError, ValueError):
        return rendered
    return rendered


def _load_drive_access_token(sa_raw: str) -> str | None:
    """Obtain an OAuth2 bearer token from GOOGLE_SERVICE_ACCOUNT_JSON (JSON string or file path)."""
    network_hold.require_source_collection_ready()
    authorization.require_collection_authorized(source_id='google_drive_epaper')
    raw = sa_raw.strip()
    if not raw:
        return None
    try:
        info = json.loads(raw) if raw.startswith('{') else json.loads(Path(raw).read_text(encoding='utf-8'))
        creds = service_account.Credentials.from_service_account_info(info, scopes=DRIVE_SCOPES)
        creds.refresh(GoogleAuthRequest())
        return creds.token
    except (OSError, json.JSONDecodeError, GoogleAuthError, ValueError, TypeError):
        return None


def _download_pdf_bytes(url: str, token: str, max_bytes: int = 35 * 1024 * 1024) -> bytes | None:
    network_hold.require_source_collection_ready()
    authorization.require_collection_authorized(url=url, method='https_fetch')
    req = urllib.request.Request(url, headers={'Authorization': f'Bearer {token}'})
    try:
        with egress.urlopen(req, timeout=45) as resp:
            data = resp.read(max_bytes + 1)
        if len(data) > max_bytes or not data.startswith(b'%PDF-'):
            return None
        return data
    except (OSError, urllib.error.URLError, http.client.HTTPException, ValueError):
        return None


def fetch_drive_epaper_cuttings(
    out_dir: Path,
    *,
    sa_json: str | None = None,
    folder_id: str | None = None,
    max_pdfs: int = 3,
    max_total_pages: int = 10,
) -> list[tuple[Path, str]]:
    """Fetch owner-dropped PDFs only after independent project-folder ACL enforcement exists."""
    if not DRIVE_EPAPER_ACL_VERIFICATION_IMPLEMENTED:
        return []
    network_hold.require_source_collection_ready()
    authorization.require_collection_authorized(source_id='google_drive_epaper')
    # Missing or malformed folder ID must never broaden this query to all accessible files.
    fid = (folder_id if folder_id is not None else os.environ.get('GOOGLE_DRIVE_FOLDER_ID', '')).strip()
    if not fid or not all(c.isascii() and (c.isalnum() or c in '_-') for c in fid):
        return []
    raw = (sa_json if sa_json is not None else os.environ.get('GOOGLE_SERVICE_ACCOUNT_JSON', '')).strip()
    token = _load_drive_access_token(raw)
    if not token:
        return []
    clauses = ["mimeType='application/pdf'", 'trashed=false', f"'{fid}' in parents"]
    query = urllib.parse.quote(' and '.join(clauses))
    url = (
        f'https://www.googleapis.com/drive/v3/files?q={query}'
        '&orderBy=modifiedTime%20desc&pageSize=6&fields=files(id,name,modifiedTime,size)'
    )
    req = urllib.request.Request(url, headers={'Authorization': f'Bearer {token}'})
    try:
        with egress.urlopen(req, timeout=20) as resp:
            files = json.loads(resp.read().decode('utf-8')).get('files', [])
    except (OSError, urllib.error.URLError, http.client.HTTPException, json.JSONDecodeError, ValueError):
        return []

    cuttings: list[tuple[Path, str]] = []
    pdf_dir = out_dir / 'drive_pdfs'
    pdf_dir.mkdir(parents=True, exist_ok=True)
    for file_idx, meta in enumerate(files[:max_pdfs], start=1):
        if len(cuttings) >= max_total_pages:
            break
        file_id = str(meta.get('id') or '').strip()
        name = str(meta.get('name') or f'paper_{file_idx}.pdf')
        size = int(meta.get('size') or 0)
        if not file_id or size > 35 * 1024 * 1024:
            continue
        data = _download_pdf_bytes(
            f'https://www.googleapis.com/drive/v3/files/{urllib.parse.quote(file_id)}?alt=media',
            token,
        )
        if not data:
            continue
        local_pdf = pdf_dir / f'epaper_{file_idx:02d}.pdf'
        local_pdf.write_bytes(data)
        remaining = max_total_pages - len(cuttings)
        pages = extract_student_epaper_pages(
            local_pdf,
            out_dir / 'cuttings',
            prefix=f'paper{file_idx}',
            max_pages=min(5, remaining),
        )
        cuttings.extend((p, f'{name} | {lbl}') for p, lbl in pages)
    return cuttings[:max_total_pages]
