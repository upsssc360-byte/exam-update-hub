"""Unit tests for live exam monitor AI summarization, deduping, and caption formatting."""
from __future__ import annotations

import unittest

from scripts.live_exam_monitor import build_caption, find_embedded_pdf_url
from scripts.notice_summarizer import (
    NoticeSummary,
    _parse_json_summary,
    build_fallback_summary,
    canonical_topic_key,
    clean_raw_title,
    is_generic_anchor,
)


class TestLiveExamMonitorFormatting(unittest.TestCase):
    def test_mirror_links_deduplicate_to_same_topic(self) -> None:
        k1 = canonical_topic_key('CTET', 'Admit Card: CTET Dec-2026 (link1)')
        k2 = canonical_topic_key('CTET', 'Admit Card: CTET Dec-2026 (link2)')
        self.assertEqual(k1, k2)
        self.assertEqual(clean_raw_title('Admit Card: CTET Dec-2026 (link2)'), 'Admit Card: CTET Dec-2026')

    def test_generic_anchors_filtered(self) -> None:
        self.assertTrue(is_generic_anchor('Click Here'))
        self.assertTrue(is_generic_anchor('Link 2'))
        self.assertTrue(is_generic_anchor('Download PDF'))
        self.assertFalse(is_generic_anchor('Admit Card: CTET Dec-2026 (link2)'))

    def test_parse_json_summary_cleans_bullets(self) -> None:
        raw = '''```json
        {
          "headline": "UPSSSC लेखा परीक्षक मुख्य परीक्षा 2026: एडमिट कार्ड जारी!",
          "bullets": [
            "■ मुख्य परीक्षा 22 दिसंबर 2026 को होगी।",
            "अभ्यर्थी upsssc.gov.in से प्रवेश पत्र डाउनलोड करें।"
          ],
          "skip": false
        }
        ```'''
        res = _parse_json_summary(raw)
        self.assertIsNotNone(res)
        assert res is not None
        self.assertFalse(res.skip)
        self.assertEqual(len(res.bullets), 2)
        self.assertFalse(res.bullets[0].startswith('■'))

    def test_parse_json_summary_skip_flag(self) -> None:
        res = _parse_json_summary('{"headline": "", "bullets": [], "skip": true}')
        self.assertIsNotNone(res)
        assert res is not None
        self.assertTrue(res.skip)

    def test_fallback_summary_is_clean_hindi(self) -> None:
        fb = build_fallback_summary('CTET', 'Admit Card: CTET Dec-2026 (link2)', 'एडमिट कार्ड अपडेट')
        self.assertNotIn('link2', fb.headline.lower())
        self.assertGreaterEqual(len(fb.bullets), 2)

    def test_build_caption_matches_target_style(self) -> None:
        summary = NoticeSummary(
            headline='UPESSC PGT परीक्षा सम्पन्न!',
            bullets=(
                'दोनों पालियों में कुल 1,65,819 अभ्यर्थियों ने परीक्षा दी।',
                'कुल उपस्थिति 79.93% रही।',
            ),
            used_ai=True,
        )
        cap = build_caption(
            'UPESSC',
            'PGT Exam Press Note',
            'https://upessc.up.gov.in/notice.pdf',
            True,
            summary=summary,
        )
        self.assertIn('<b>UPESSC PGT परीक्षा सम्पन्न!</b>', cap)
        self.assertIn('■ दोनों पालियों में कुल 1,65,819 अभ्यर्थियों ने परीक्षा दी।', cap)
        self.assertIn('https://t.me/examupdatehubindia', cap)
        self.assertNotIn('⚠️', cap)
        self.assertLessEqual(len(cap), 1024)

    def test_find_embedded_pdf_url_official_only(self) -> None:
        html_bytes = (
            b'<a href="https://evil.example.com/fake.pdf">Fake</a>'
            b'<a href="/uploads/admit_notice.pdf">Official Notice</a>'
        )
        found = find_embedded_pdf_url(
            html_bytes,
            'https://ctet.nic.in/notices/',
            frozenset({'ctet.nic.in'}),
        )
        self.assertEqual(found, 'https://ctet.nic.in/uploads/admit_notice.pdf')


if __name__ == '__main__':
    unittest.main()
