"""Unit tests for morning newspaper paper-cut generator, sources YAML, and production workflow."""
from __future__ import annotations

from pathlib import Path
import tempfile
import unittest

import pymupdf
import yaml

from scripts.collectors.morning_paper_cut import PaperCutItem, render_morning_paper_cut_png

REPO_ROOT = Path(__file__).resolve().parents[2]


class MorningPaperCutAndProdWorkflowTests(unittest.TestCase):
    def test_render_morning_paper_cut_png_creates_valid_image(self) -> None:
        items = [
            PaperCutItem(
                headline='UPSC Annual Exam Calendar 2027 Released',
                bullets=(
                    'Civil Services Prelims 2027 scheduled on 23 May 2027.',
                    'NDA/CDS I & II 2027 notification dates published on upsc.gov.in.',
                ),
                source_name='UPSC Official (upsc.gov.in)',
                source_url='https://www.upsc.gov.in/',
                category='UPSC CALENDAR',
            ),
            PaperCutItem(
                headline='SSC CGL & CHSL 2026 Official Schedule Update',
                bullets=(
                    'Tier-I and Tier-II exam windows published on ssc.gov.in.',
                    'Candidates should verify admit card dates on regional portals.',
                ),
                source_name='SSC Official (ssc.gov.in)',
                source_url='https://ssc.gov.in/',
                category='SSC UPDATE',
            ),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            out_png = Path(tmp) / 'morning_paper_cut.png'
            rendered = render_morning_paper_cut_png(
                date_label='17 Dec 2026',
                edition_title='EXAM UPDATE HUB — दैनिक परीक्षा समाचार',
                items=items,
                out_png=out_png,
            )
            self.assertEqual(rendered, out_png)
            self.assertTrue(out_png.exists() and out_png.stat().st_size > 5000)
            with pymupdf.open(out_png) as img:
                self.assertEqual(img.page_count, 1)
                self.assertGreater(img[0].rect.width, 800)

    def test_morning_paper_sources_yaml_keeps_mode_a_disabled(self) -> None:
        cfg_path = REPO_ROOT / 'config' / 'national_directory' / 'morning_paper_sources.yaml'
        data = yaml.safe_load(cfg_path.read_text(encoding='utf-8'))
        self.assertEqual(data['policy'], 'mode_b_original_digest_default')
        self.assertIs(data['licensed_epaper_mode_a']['enabled'], False)
        self.assertGreaterEqual(len(data['official_public_sources']), 5)

    def test_deploy_production_workflow_uses_production_env_and_main_only(self) -> None:
        wf_path = REPO_ROOT / '.github' / 'workflows' / 'deploy-production.yml'
        raw = wf_path.read_text(encoding='utf-8')
        wf = yaml.safe_load(raw)
        job = wf['jobs']['deploy-production']
        self.assertEqual(job['environment'], 'production')
        self.assertIn('GITHUB_REF_NAME', raw)
        self.assertIn('*/10 * * * *', raw)


if __name__ == '__main__':
    unittest.main()
