"""Unit tests for the Morning Newspaper Digest PDF generator and automated QA validator."""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from scripts.collectors.newspaper_digest_pdf import (
    MAX_ORIGINAL_SUMMARY_CHARS,
    NEWSPAPER_SECTIONS,
    DigestArticle,
    generate_morning_digest_pdf,
    run_pdf_visual_qa,
    validate_article_for_copyright_safety,
)


def _sample_articles() -> list[DigestArticle]:
    return [
        DigestArticle(
            section='National News',
            headline='Cabinet Approves National Digital Literacy Expansion Mission (Synthetic Test)',
            summary='Original exam-oriented summary covering digital infrastructure targets across rural blocks.',
            exam_relevance='UPSC GS-2, UPPSC PCS, SSC CGL Current Affairs',
            source_attribution='PIB India (Synthetic Test)',
            source_url='https://pib.gov.in/',
            published_date='2026-12-17',
        ),
        DigestArticle(
            section='Agriculture',
            headline='ICAR Releases Climate-Resilient Wheat Variety for Indo-Gangetic Plains (Synthetic Test)',
            summary='Original summary noting heat-tolerant traits and yield benchmarks relevant for agriculture exams.',
            exam_relevance='UPSSSC AGTA, IBPS AFO, NABARD, ICAR',
            source_attribution='ICAR Official Portal (Synthetic Test)',
            source_url='https://icar.org.in/',
            published_date='2026-12-17',
        ),
        DigestArticle(
            section='Important Court Decisions',
            headline='Supreme Court Clarifies Equivalence Criteria in Public Recruitment Rules (Synthetic Test)',
            summary='Factual summary distinguishing judicial review scope from recruitment board discretion.',
            exam_relevance='UPSC Polity, State PSC Judicial & Recruitment Updates',
            source_attribution='Supreme Court of India (Synthetic Test)',
            source_url='https://www.sci.gov.in/',
            published_date='2026-12-17',
        ),
        DigestArticle(
            section='Economy',
            headline='RBI Publishes Quarterly Financial Stability Assessment (Synthetic Test)',
            summary='Key macroeconomic indicators, credit growth trends, and banking capital adequacy summary.',
            exam_relevance='RBI Grade B, IBPS PO, SBI PO, NABARD',
            source_attribution='Reserve Bank of India (Synthetic Test)',
            source_url='https://rbi.org.in/',
            published_date='2026-12-17',
        ),
    ]


class NewspaperDigestPdfTests(unittest.TestCase):
    def test_all_15_required_sections_exist(self) -> None:
        self.assertEqual(len(NEWSPAPER_SECTIONS), 15)
        self.assertIn('Agriculture', NEWSPAPER_SECTIONS)
        self.assertIn('Important Court Decisions', NEWSPAPER_SECTIONS)
        self.assertIn('Exam-Oriented Current Affairs', NEWSPAPER_SECTIONS)

    def test_generate_and_qa_passes_clean_pdf(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            out = Path(td) / 'morning_digest_test.pdf'
            result_path = generate_morning_digest_pdf(
                _sample_articles(),
                out,
                edition_date_ist='17 December 2026 (Thursday)',
            )
            self.assertTrue(result_path.exists())
            qa = run_pdf_visual_qa(result_path)
            self.assertTrue(qa.passed, f'QA failed: {qa.errors}')
            self.assertGreaterEqual(qa.page_count, 1)
            self.assertEqual(qa.blank_pages, ())
            self.assertEqual(qa.orphan_headings, ())
            self.assertFalse(qa.missing_attribution)

    def test_copyright_guard_rejects_full_article_reproduction(self) -> None:
        too_long = DigestArticle(
            section='National News',
            headline='Test',
            summary='A' * (MAX_ORIGINAL_SUMMARY_CHARS + 5),
            exam_relevance='UPSC',
            source_attribution='PIB',
            source_url='https://pib.gov.in/',
            published_date='2026-12-17',
        )
        with self.assertRaises(ValueError):
            validate_article_for_copyright_safety(too_long)

    def test_copyright_guard_rejects_missing_source_attribution(self) -> None:
        missing_src = DigestArticle(
            section='Economy',
            headline='Test',
            summary='Short original summary.',
            exam_relevance='IBPS',
            source_attribution='',
            source_url='',
            published_date='2026-12-17',
        )
        with self.assertRaises(ValueError):
            validate_article_for_copyright_safety(missing_src)


if __name__ == '__main__':
    unittest.main()
