"""Unit tests for PDF front-page branding watermark and polling_schedule.yaml integrity."""
from __future__ import annotations

from pathlib import Path
import unittest
import tempfile

import pymupdf
import yaml

from scripts.collectors.pdf_renderer import (
    DEFAULT_WATERMARK_TEXT,
    build_branded_pdf_filename,
    render_pdf_first_page,
)

REPO_ROOT = Path(__file__).resolve().parents[2]


class PdfBrandingAndScheduleTests(unittest.TestCase):
    def test_branded_pdf_filename_contains_channel_handle(self) -> None:
        name = build_branded_pdf_filename('UPSSSC', 'AGTA 2026 Admit Card Notice')
        self.assertTrue(name.endswith('_@examupdatehub1.pdf'))
        self.assertIn('UPSSSC', name)
        self.assertNotIn(' ', name)

    def test_render_pdf_first_page_adds_non_overlapping_footer_strip(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            pdf_path = tmp_dir / 'sample.pdf'
            doc = pymupdf.open()
            page = doc.new_page(width=400, height=500)
            page.insert_text((36, 72), 'UPSSSC Official Test Notice 2026', fontsize=14)
            doc.save(str(pdf_path))
            doc.close()

            plain_png = tmp_dir / 'plain.png'
            branded_png = tmp_dir / 'branded.png'

            res_plain = render_pdf_first_page(pdf_path, plain_png, dpi=100, watermark_text=None)
            res_branded = render_pdf_first_page(pdf_path, branded_png, dpi=100, watermark_text=DEFAULT_WATERMARK_TEXT)

            self.assertEqual(res_plain, plain_png)
            self.assertEqual(res_branded, branded_png)
            self.assertTrue(branded_png.exists() and branded_png.stat().st_size > 500)

            with pymupdf.open(plain_png) as p1, pymupdf.open(branded_png) as p2:
                # Footer strip increases height slightly without overlapping original notice area
                self.assertGreater(p2[0].rect.height, p1[0].rect.height)

    def test_polling_schedule_yaml_has_quiet_hours_and_ai_rotation(self) -> None:
        cfg_path = REPO_ROOT / 'config' / 'national_directory' / 'polling_schedule.yaml'
        self.assertTrue(cfg_path.exists())
        data = yaml.safe_load(cfg_path.read_text(encoding='utf-8'))
        self.assertEqual(data['timezone'], 'Asia/Kolkata')
        self.assertEqual(data['quiet_hours_ist']['start_hour'], 23)
        self.assertEqual(data['quiet_hours_ist']['end_hour'], 5)
        self.assertEqual(data['polling_tiers']['tier1_fast_10m']['interval_minutes'], 10)
        self.assertEqual(data['polling_tiers']['tier2_medium_40m']['interval_minutes'], 40)
        self.assertEqual(data['polling_tiers']['tier3_slow_80m']['interval_minutes'], 80)
        self.assertTrue(data['ai_model_rotation']['auto_discover_free_models'])
        self.assertIn('@examupdatehub1', data['branding']['message_footer'])


if __name__ == '__main__':
    unittest.main()
