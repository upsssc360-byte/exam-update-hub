"""Unit tests for the National Government Exam Source Directory (28 states + 8 UTs, social, court)."""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from scripts import validate_national_directory as vnd


class NationalDirectoryTests(unittest.TestCase):
    def test_shipped_states_and_uts_covers_all_36_jurisdictions_fail_closed(self) -> None:
        stats = vnd.validate_states_and_uts(vnd.NATIONAL_DIR / 'states_and_uts.yaml')
        self.assertEqual(stats['states'], 28)
        self.assertEqual(stats['union_territories'], 8)
        self.assertGreaterEqual(stats['sources'], 39)

    def test_shipped_social_accounts_are_fail_closed_and_no_autopublish(self) -> None:
        count = vnd.validate_social_accounts(vnd.NATIONAL_DIR / 'official_social_accounts.yaml')
        self.assertGreaterEqual(count, 9)

    def test_shipped_court_sources_are_fail_closed_and_official(self) -> None:
        count = vnd.validate_court_sources(vnd.NATIONAL_DIR / 'court_legal_sources.yaml')
        self.assertGreaterEqual(count, 6)

    def test_aggregator_domains_are_rejected(self) -> None:
        self.assertFalse(vnd.is_official_government_domain('sarkariresult.com'))
        self.assertFalse(vnd.is_official_government_domain('www.testbook.com'))
        self.assertFalse(vnd.is_official_government_domain('adda247.com'))
        self.assertTrue(vnd.is_official_government_domain('uppsc.up.nic.in'))
        self.assertTrue(vnd.is_official_government_domain('sci.gov.in'))

    def test_enabled_source_in_directory_is_rejected(self) -> None:
        bad_yaml = """
version: 1
directory_policy: fail_closed
jurisdictions:
  - code: IN-UP
    name: Uttar Pradesh
    type: state
    sources:
      - id: up_psc
        organization: UPPSC
        category: state_psc
        official_domain: uppsc.up.nic.in
        official_url: https://uppsc.up.nic.in/
        monitoring_method: html_notice_board
        polling_interval_minutes: 15
        enabled: true
        authorization_status: unverified
        verification_evidence: [https://uppsc.up.nic.in/]
        review_expiry: null
"""
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / 'bad.yaml'
            p.write_text(bad_yaml, encoding='utf-8')
            with self.assertRaises(ValueError):
                vnd.validate_states_and_uts(p)


if __name__ == '__main__':
    unittest.main()
