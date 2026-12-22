"""Offline registry tests do not assert the listed organisations or domains are verified."""
import copy
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
from validate_environments import parse_example  # noqa: E402
from validate_source_registry import (  # noqa: E402
    GROUPS,
    INTELLIGENCE_GROUPS,
    validate_registry,
    validate_source_intelligence,
)


class SourceRegistryTests(unittest.TestCase):
    def setUp(self):
        path = ROOT / 'config' / 'source_registry'
        self.docs = {group: parse_example((path / f'{group}.yaml').read_text()) for group in GROUPS}

    def test_all_mandated_candidates_are_disabled(self):
        self.assertEqual(validate_registry(self.docs), 40)

    def test_duplicate_ids_across_groups_are_rejected(self):
        self.docs['bihar']['sources'][0]['id'] = 'ssc'
        with self.assertRaises(ValueError):
            validate_registry(self.docs)

    def test_activation_is_rejected(self):
        self.docs['central']['sources'][0]['enabled'] = True
        with self.assertRaises(ValueError):
            validate_registry(self.docs)

    def test_unverified_url_or_fabricated_section_is_rejected(self):
        for field in ('homepage_url', 'official_domain'):
            doc = copy.deepcopy(self.docs)
            doc['central']['sources'][0][field] = 'https://example.invalid'
            with self.subTest(field=field), self.assertRaises(ValueError):
                validate_registry(doc)
        self.docs['central']['sources'][0]['section_urls']['result'] = 'https://example.invalid/'
        with self.assertRaises(ValueError):
            validate_registry(self.docs)

    def test_social_handle_or_monitoring_cannot_be_enabled(self):
        self.docs['central']['sources'][0]['official_x_accounts'] = ['not-verified']
        with self.assertRaises(ValueError):
            validate_registry(self.docs)

    def test_missing_fields_and_missing_source_fail(self):
        del self.docs['central']['sources'][0]['section_urls']['exam_city']
        with self.assertRaises(ValueError):
            validate_registry(self.docs)

    def test_unexpected_group_or_source_fails(self):
        self.docs['central']['sources'].pop()
        with self.assertRaises(ValueError):
            validate_registry(self.docs)

    def test_duplicate_yaml_key_fails(self):
        with self.assertRaises(ValueError):
            parse_example('enabled: false\nenabled: true\n')


class SourceIntelligenceRegistryTests(unittest.TestCase):
    def setUp(self):
        path = ROOT / 'config' / 'source_intelligence'
        self.docs = {
            group: parse_example((path / f'{group}.yaml').read_text(encoding='utf-8'))
            for group in INTELLIGENCE_GROUPS
        }

    def test_all_phase2b_intelligence_profiles_valid(self):
        self.assertEqual(validate_source_intelligence(self.docs), 38)

    def test_fabricated_url_in_unknown_section_rejected(self):
        self.docs['central']['sources'][0]['sections']['admit_card']['url'] = 'https://ssc.gov.in/fake'
        with self.assertRaises(ValueError):
            validate_source_intelligence(self.docs)

    def test_off_domain_verified_section_rejected(self):
        self.docs['bihar']['sources'][0]['sections']['recruitment']['url'] = 'https://evil-jobs.test/bpsc'
        with self.assertRaises(ValueError):
            validate_source_intelligence(self.docs)

    def test_other_states_cannot_be_marked_verified_or_enabled(self):
        self.docs['other_states']['sources'][0]['verification_status'] = 'VERIFIED'
        with self.assertRaises(ValueError):
            validate_source_intelligence(self.docs)

    def test_pending_access_cannot_claim_verified_section(self):
        pending = next(s for s in self.docs['central']['sources'] if s['verification_status'] == 'PENDING_ACCESS')
        pending['sections']['recruitment'] = {'status': 'VERIFIED', 'url': f"https://{pending['official_domain']}/vacancies"}
        with self.assertRaises(ValueError):
            validate_source_intelligence(self.docs)


if __name__ == '__main__':
    unittest.main()
