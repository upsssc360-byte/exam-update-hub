"""Offline registry/collector/DB tests for the national portal expansion (registry only)."""
from __future__ import annotations

import datetime as dt
import glob
import re
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import yaml

from scripts import validate_portal_expansion as validator
from scripts.collectors import (
    authorization,
    expansion_registry,
    network_hold,
    official_sites,
)

REPO = Path(__file__).resolve().parents[2]
MIGRATIONS = REPO / 'apps' / 'cloudflare' / 'migrations'
MIGRATION_0031 = MIGRATIONS / '0031_national_portal_expansion.sql'
AUTH_REGISTER = REPO / 'config' / 'source_authorization_register.yaml'
PORTALS_TS = REPO / 'apps' / 'cloudflare' / 'src' / 'live' / 'portals.ts'
NOW = '2026-12-21T00:00:00Z'

REUSED_IDS = {'bssc', 'bpssc', 'csbc', 'opsc', 'wbpsc', 'sbi_careers'}
SUPPLEMENTARY_PARENTS = {
    'upsc_online': 'upsc',
    'rrb_unified': 'rrb',
    'rrb_apply': 'rrb',
    'nta_home': 'nta',
    'nta_exams': 'nta',
    'ctet_home': 'ctet',
    'ctet_latest_news': 'ctet',
    'ibps_reg': 'ibps',
}
EXPANSION_IDS = {
    'bssc', 'bpssc', 'csbc', 'mpesb', 'rssb', 'rajasthan_recruitment', 'jssc',
    'uksssc', 'opsc', 'ossc', 'osssc', 'jkssb', 'wbpsc', 'psssb', 'wbssc',
    'sbi_careers', 'rbi', 'lic', 'india_post_gds', 'aai', 'fssai', 'drdo_rac',
    'isro', 'kvs', 'nvs', 'upsc_online', 'rrb_unified', 'rrb_apply', 'nta_home',
    'nta_exams', 'ctet_home', 'ctet_latest_news', 'ibps_reg',
'ugc', 'nios', 'ignou', 'sebi', 'niacl', 'bsf',
}


def _migration_files(up_to: str | None = None) -> list[Path]:
    files = sorted(MIGRATIONS.glob('*.sql'))
    if up_to is not None:
        files = [p for p in files if p.name <= up_to]
    return files


def _connection(up_to: str | None = None) -> sqlite3.Connection:
    db = sqlite3.connect(':memory:')
    db.execute('PRAGMA foreign_keys = ON')
    for path in _migration_files(up_to):
        db.executescript(path.read_text(encoding='utf-8'))
    return db


def _ids_from_yaml_dir(pattern: str) -> set[str]:
    ids: set[str] = set()
    for filename in glob.glob(str(REPO / pattern)):
        doc = yaml.safe_load(Path(filename).read_text(encoding='utf-8'))
        ids.update(str(entry['id']) for entry in doc.get('sources', []))
    return ids


class ExpansionRegistryTests(unittest.TestCase):
    def test_validator_passes_and_reports_expected_invariants(self):
        self.assertEqual(validator.validate_all(), [])
        doc = validator.load_registry()
        self.assertEqual(doc['status'], 'REGISTRY_ONLY_DISABLED_PENDING_AUTHORIZATION')
        self.assertEqual(doc['source_count'], 39)
        self.assertEqual(doc['candidate_authority_count'], 31)
        self.assertEqual(doc['supplementary_endpoint_count'], 8)
        self.assertEqual(
            doc['group_counts'],
            {'hindi_belt': 8, 'other_state': 7, 'banking_psu': 8, 'teaching_national': 8, 'supplementary': 8},
        )
        self.assertEqual(doc['tier_counts'], {'1': 17, '2': 19, '3': 3})
        self.assertEqual(
            doc['verification_status_counts'],
            {'VERIFIED': 25, 'PARTIALLY_VERIFIED': 10, 'BLOCKED': 4},
        )
        self.assertEqual(doc['operational_status_counts'], {'DISABLED': 39})
        self.assertEqual(doc['collection_status_counts'], {'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW': 39})
        self.assertEqual(doc['rights_review_status_counts'], {'pending_independent_review': 39})

    def test_registry_record_level_fail_closed_and_no_invented_selectors(self):
        doc = validator.load_registry()
        sources = doc['sources']
        ids = [s['id'] for s in sources]
        self.assertEqual(len(ids), 39)
        self.assertEqual(len(set(ids)), 39)
        self.assertEqual(set(ids), EXPANSION_IDS)
        protected_ids = {row[0] for row in validator.parse_protected_portals(PORTALS_TS.read_text(encoding='utf-8'))}
        self.assertFalse(set(ids) & protected_ids)
        for source in sources:
            with self.subTest(source=source['id']):
                self.assertEqual(source['operational_status'], 'DISABLED')
                self.assertEqual(source['collection_status'], 'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW')
                self.assertEqual(source['rights_review_status'], 'pending_independent_review')
                self.assertEqual(source['adapter_status'], 'not_registered_collection_blocked')
                self.assertNotIn('collection_enabled', source)
                self.assertNotIn('crawl_allowed', source)
                for forbidden in validator.FORBIDDEN_SOURCE_KEYS:
                    self.assertNotIn(forbidden, source)
                self.assertEqual(set(source['endpoints']), set(validator.ENDPOINT_KEYS))
                for key, endpoint in source['endpoints'].items():
                    self.assertEqual(set(endpoint), {'url', 'status', 'reason'})
                    if endpoint['url'] is None:
                        self.assertEqual(endpoint['status'], 'UNVERIFIED', key)
                        self.assertTrue(endpoint['reason'], key)
                    else:
                        self.assertTrue(endpoint['url'].startswith('https://'), key)
                    if endpoint['status'] == 'VERIFIED':
                        self.assertIsNone(endpoint['reason'], key)
                if source['verification_status'] == 'BLOCKED':
                    self.assertIsNone(source['homepage_url'])
                    self.assertTrue(source['verification_reason'])
                else:
                    self.assertIsInstance(source['homepage_url'], str)
                    self.assertTrue(source['homepage_url'].startswith('https://'))
                if source['record_type'] == 'supplementary_endpoint':
                    self.assertEqual(source['group'], 'supplementary')
                    self.assertEqual(
                        source['parent_authority_id'],
                        SUPPLEMENTARY_PARENTS[source['id']],
                    )
        # BLOCKED and PARTIALLY_VERIFIED tallies match the reviewed evidence.
        statuses = {s['id']: s['verification_status'] for s in sources}
        blocked = {sid for sid, status in statuses.items() if status == 'BLOCKED'}
        self.assertEqual(blocked, {'bpssc', 'jssc', 'opsc', 'sbi_careers'})
        partial = {sid for sid, status in statuses.items() if status == 'PARTIALLY_VERIFIED'}
        self.assertEqual(partial, {'rbi', 'nvs', 'aai', 'fssai', 'upsc_online', 'rrb_apply', 'ibps_reg', 'ugc', 'ignou', 'bsf'})

    def test_protected_runtime_30_snapshot_and_regression_detection(self):
        text = PORTALS_TS.read_text(encoding='utf-8')
        parsed = validator.parse_protected_portals(text)
        self.assertEqual(len(parsed), 30)
        self.assertEqual(tuple(parsed), validator.PROTECTED_PORTAL_SNAPSHOT)
        protected_ids = {pid for pid, _, _, _ in parsed}
        self.assertEqual(len(protected_ids), 30)
        self.assertFalse(protected_ids & EXPANSION_IDS)
        self.assertIn(('up_essc', 'UPESSC', 'https://apply.upessc.org/', 1), parsed)
        self.assertIn(('hr_sssc', 'HSSC', 'https://hssc.gov.in/', 2), parsed)
        for pid, _org, url, _tier in parsed:
            self.assertTrue(url.startswith('https://'), pid)

        # Regression: removing or altering a protected URL must fail validation.
        with tempfile.TemporaryDirectory() as tmp:
            tampered = Path(tmp) / 'portals.ts'
            tampered.write_text(
                text.replace('https://www.upsc.gov.in/whats-new', 'https://example.invalid/upsc'),
                encoding='utf-8',
            )
            errors: list[str] = []
            with patch.object(validator, 'PROTECTED_PORTALS_PATH', tampered):
                validator.validate_protected_runtime(errors)
            self.assertTrue(any('protected runtime snapshot changed' in e for e in errors), errors)

            removed = Path(tmp) / 'portals_removed.ts'
            removed.write_text(
                re.sub(r'\{\s*"id":\s*"dl_dsssb".*?\},', '', text, count=1, flags=re.DOTALL),
                encoding='utf-8',
            )
            removed_errors: list[str] = []
            with patch.object(validator, 'PROTECTED_PORTALS_PATH', removed):
                validator.validate_protected_runtime(removed_errors)
            self.assertTrue(any('protected runtime portal count changed' in e for e in removed_errors))

    def test_duplicate_reconciliation_reuses_existing_ids_and_never_duplicates(self):
        doc = validator.load_registry()
        planning_ids = _ids_from_yaml_dir('config/source_registry/*.yaml')
        intelligence_ids = _ids_from_yaml_dir('config/source_intelligence/*.yaml')
        register = yaml.safe_load(AUTH_REGISTER.read_text(encoding='utf-8'))
        entries = register['sources']
        self.assertEqual(len(entries), 79)
        self.assertEqual(len({e['id'] for e in entries}), 79)
        by_id = {e['id']: e for e in entries}
        auth_expansion_ids = {
            e['id'] for e in entries
            if e.get('registry_file') == 'config/source_expansion/national_portal_expansion.yaml'
        }
        self.assertEqual(len(auth_expansion_ids), 33)
        self.assertEqual(auth_expansion_ids, EXPANSION_IDS - REUSED_IDS)

        reused = [s for s in doc['sources'] if s['duplicate_reconciliation']['action'] == 'reused_existing_id']
        self.assertEqual({s['id'] for s in reused}, REUSED_IDS)
        for source in reused:
            recon = source['duplicate_reconciliation']
            self.assertTrue(recon['existing_auth_register_entry'])
            self.assertEqual(recon['existing_planning_ids'], [source['id']])
            self.assertEqual(recon['existing_intelligence_ids'], [source['id']])
            self.assertIn(source['id'], planning_ids)
            self.assertIn(source['id'], intelligence_ids)
            self.assertNotIn(source['id'], auth_expansion_ids)

        new_sources = [s for s in doc['sources'] if s['duplicate_reconciliation']['action'] != 'reused_existing_id']
        self.assertEqual(len(new_sources), 33)
        for source in new_sources:
            recon = source['duplicate_reconciliation']
            self.assertFalse(recon['existing_auth_register_entry'])
            self.assertEqual(recon['existing_planning_ids'], [])
            self.assertEqual(recon['existing_intelligence_ids'], [])
            self.assertNotIn(source['id'], planning_ids)
            self.assertNotIn(source['id'], intelligence_ids)
            self.assertIn(source['id'], auth_expansion_ids)
            self.assertEqual(by_id[source['id']]['candidate_homepage'], source['official_domain'])
            self.assertEqual(
                by_id[source['id']]['registry_file'],
                'config/source_expansion/national_portal_expansion.yaml',
            )

        # Every register entry stays fail-closed (no rights approval inferred from ownership).
        for entry in entries:
            self.assertEqual(entry['approval_status'], 'unverified')
            for field in (
                'canonical_domain', 'owner_publisher', 'permission_terms', 'allowed_method',
                'attribution_requirements', 'restrictions', 'review_expiry', 'evidence_location',
            ):
                self.assertIsNone(entry.get(field), f"{entry['id']}.{field}")

    def test_authorization_and_hard_hold_deny_all_expansion_sources(self):
        today = dt.date(2026, 12, 21)
        for source_id in sorted(EXPANSION_IDS):
            with self.subTest(source=source_id):
                self.assertEqual(expansion_registry.expansion_authorization_denial(source_id, today=today), 'NOT_APPROVED')
                with self.assertRaises(authorization.SourceAuthorizationDenied):
                    authorization.require_collection_authorized(source_id=source_id, method='https_fetch', today=today)
        with self.assertRaises(network_hold.SourceCollectionHeld):
            network_hold.require_source_collection_ready()
        # Hard hold is outermost for expansion sources.
        with self.assertRaises(network_hold.SourceCollectionHeld):
            expansion_registry.require_expansion_collection_authorized('bssc')
        # Even if the hard hold were lifted, unverified authorization still denies.
        with patch.object(network_hold, 'require_source_collection_ready'):
            with self.assertRaises(authorization.SourceAuthorizationDenied):
                expansion_registry.require_expansion_collection_authorized('bssc')
            # Even a hypothetical approved authorization cannot bypass the disabled record.
            with patch.object(authorization, 'require_collection_authorized', return_value={'id': 'bssc'}):
                with self.assertRaises(expansion_registry.ExpansionCollectionBlocked) as ctx:
                    expansion_registry.require_expansion_collection_authorized('bssc')
                self.assertIn('BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW', str(ctx.exception))

    def test_collector_registrations_are_disabled_and_collection_makes_no_requests(self):
        registrations = expansion_registry.expansion_collector_registrations()
        self.assertEqual(len(registrations), 39)
        self.assertEqual({r.source_id for r in registrations}, EXPANSION_IDS)
        for reg in registrations:
            self.assertFalse(reg.collection_enabled)
            self.assertEqual(reg.operational_status, 'DISABLED')
            self.assertEqual(reg.collection_status, 'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW')
            self.assertEqual(reg.rights_review_status, 'pending_independent_review')
            self.assertEqual(reg.adapter_status, 'not_registered_collection_blocked')
            self.assertEqual(len(reg.endpoints), 9)
            if reg.verification_status == 'BLOCKED':
                self.assertIsNone(reg.homepage_url)

        def forbidden_fetcher(*_args, **_kwargs):
            raise AssertionError('network fetcher must never be called for disabled expansion sources')

        with patch.object(official_sites, 'fetch_html', forbidden_fetcher), \
             patch('urllib.request.urlopen', forbidden_fetcher), \
             patch('scripts.collectors.egress.urlopen', forbidden_fetcher):
            result = expansion_registry.collect_expansion_portals(fetcher=forbidden_fetcher)
        self.assertEqual(result.notices, ())
        self.assertEqual(result.attempted_requests, 0)
        self.assertEqual(len(result.blocks), 39)
        for block in result.blocks:
            self.assertEqual(block.status, 'BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW')
            self.assertIn('BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW', block.reason)
            self.assertIn('AUTHORIZATION=NOT_APPROVED', block.reason)
            self.assertIn('OPERATIONAL=DISABLED', block.reason)
            self.assertEqual(block.attempted_requests, 0)

        subset = expansion_registry.collect_expansion_portals(['bssc', 'upsc_online', 'not_a_source'])
        self.assertEqual(len(subset.blocks), 3)
        self.assertEqual(subset.blocks[2].reason, 'EXPANSION_SOURCE_UNKNOWN')
        self.assertEqual(subset.attempted_requests, 0)

        # LIVE_PORTAL_SPECS and the legacy collector remain untouched/not extended.
        self.assertEqual(len(official_sites.LIVE_PORTAL_SPECS), 18)
        legacy_ids = {spec[0] for spec in official_sites.LIVE_PORTAL_SPECS}
        self.assertEqual(legacy_ids & EXPANSION_IDS, {'bssc', 'bpssc', 'csbc'})
        self.assertTrue(legacy_ids & EXPANSION_IDS <= REUSED_IDS)

    def test_offline_fixture_parser_and_canonical_event_mapping(self):
        fixture_html = (
            '<a href="/notice/admit-card-2026.pdf">Admit Card for Combined Recruitment Examination 2026</a>'
            '<a href="/notice/result-2026.pdf">Result for Combined Recruitment Examination 2026</a>'
            '<a href="/about">About us</a>'
        )
        notices = expansion_registry.parse_expansion_fixture_html('bssc', fixture_html)
        self.assertGreaterEqual(len(notices), 2)
        self.assertTrue(all(n.source_id == 'bssc' for n in notices))
        categories = {n.category for n in notices}
        self.assertIn('admit_card', categories)
        self.assertIn('result', categories)
        mapped = [expansion_registry.notice_to_canonical_event(n) for n in notices]
        self.assertIn('admit_card', mapped)
        self.assertIn('result', mapped)

        with self.assertRaises(expansion_registry.ExpansionCollectionBlocked):
            expansion_registry.parse_expansion_fixture_html('bpssc', fixture_html)
        with self.assertRaises(expansion_registry.ExpansionCollectionBlocked):
            expansion_registry.parse_expansion_fixture_html('unknown_source', fixture_html)

        mapping = expansion_registry.canonical_event_mapping()
        self.assertEqual(mapping['ADMIT_CARD'], 'admit_card')
        self.assertEqual(mapping['RESULT'], 'result')
        self.assertEqual(mapping['ANSWER_KEY'], 'answer_key')
        self.assertEqual(mapping['EXAM_CITY_SLIP'], 'exam_city_slip')
        self.assertEqual(mapping['CORRIGENDUM'], 'corrigendum')
        self.assertEqual(mapping['EXAM_CALENDAR'], 'exam_schedule')
        self.assertEqual(mapping['NEW_RECRUITMENT'], 'new_recruitment')
        self.assertEqual(expansion_registry.map_expansion_event('CORRIGENDUM'), 'corrigendum')
        with self.assertRaises(ValueError):
            expansion_registry.map_expansion_event('NOT_A_CANONICAL_EVENT')
        self.assertEqual(
            expansion_registry.canonical_lifecycle_states(),
            ('DISCOVERED', 'FETCHED', 'PARSED', 'CONTENT_EXTRACTION_PENDING', 'DRAFT_READY',
             'NEEDS_VERIFICATION', 'READY_FOR_ADMIN_REVIEW', 'APPROVED', 'REJECTED',
             'SCHEDULED', 'PUBLISHED', 'DELIVERY_FAILED', 'ARCHIVED'),
        )
        # Existing anchor adapter rejects non-http schemes and preserves its behavior.
        self.assertEqual(
            official_sites.parse_anchor_notices(
                '<a href="javascript:void(0)">Admit Card for Combined Recruitment Examination 2026</a>',
                source_id='ibps', organization='IBPS', base_url='https://www.ibps.in/',
            ),
            [],
        )


class ExpansionMigrationTests(unittest.TestCase):
    def test_0031_is_additive_only(self):
        sql = MIGRATION_0031.read_text(encoding='utf-8')
        body = '\n'.join(line for line in sql.splitlines() if not line.strip().startswith('--'))
        self.assertNotRegex(
            body,
            r'\b(DELETE|UPDATE|REPLACE|DROP|ALTER|TRUNCATE|CREATE|PRAGMA|ATTACH|DETACH|VACUUM)\b',
        )
        statements = [s.strip() for s in body.split(';') if s.strip()]
        self.assertEqual(len(statements), 74)
        self.assertTrue(all(s.upper().startswith('INSERT OR IGNORE INTO ') for s in statements))
        self.assertNotIn('crawlAllowed', sql)
        self.assertNotIn('expectedMarker', sql)
        self.assertNotIn('extractionMethod', sql)
        for name in (
            '0024_prune_non_hindi_portals.sql',
            '0026_prune_non_exam_and_fix_urls.sql',
            '0027_remove_archive_urls.sql',
            '0028_add_upessc_portal.sql',
            '0029_update_upessc_apply_url.sql',
            '0030_fix_failing_portals.sql',
        ):
            path = MIGRATIONS / name
            self.assertTrue(path.exists() and path.read_text(encoding='utf-8').strip())

    def test_fresh_database_applies_expansion_disabled_and_idempotently(self):
        db = _connection(up_to='0031_national_portal_expansion.sql')
        try:
            self.assertEqual(db.execute('PRAGMA foreign_keys').fetchone()[0], 1)
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
            profiles = db.execute(
                "SELECT id, jurisdiction, verification_status, enabled, last_verified_at FROM source_profiles"
            ).fetchall()
            self.assertEqual(len(profiles), 39)
            self.assertEqual({row[0] for row in profiles}, EXPANSION_IDS)
            for _sid, _jur, verification, enabled, last_verified in profiles:
                self.assertEqual(enabled, 0)
                if verification == 'PENDING_ACCESS':
                    self.assertIsNone(last_verified)
                else:
                    self.assertIn(last_verified, (NOW, '2026-12-24T00:00:00Z'))

            portals = db.execute('SELECT id, enabled, url FROM live_portals').fetchall()
            self.assertEqual(len(portals), 37)
            enabled_ids = {row[0] for row in portals if row[1] == 1}
            self.assertEqual(enabled_ids, {'up_essc', 'hr_sssc'})
            self.assertEqual(
                db.execute("SELECT url FROM live_portals WHERE id = 'up_essc'").fetchone()[0],
                'https://apply.upessc.org/',
            )
            expansion_portals = {row[0]: row for row in portals if row[0] in EXPANSION_IDS}
            self.assertEqual(len(expansion_portals), 35)
            self.assertTrue(all(row[1] == 0 for row in expansion_portals.values()))
            for blocked in ('bpssc', 'jssc', 'opsc', 'sbi_careers'):
                self.assertNotIn(blocked, expansion_portals)

            sections = db.execute("SELECT sections_json FROM source_profiles WHERE id = 'bssc'").fetchone()[0]
            self.assertIn('"notice":{"url":"https://bssc.bihar.gov.in/NoticeBoard.htm"', sections)
            self.assertNotIn('crawlAllowed', sections)
            self.assertNotIn('expectedMarker', sections)
            self.assertNotIn('extractionMethod', sections)

            before = db.execute('SELECT * FROM source_profiles ORDER BY id').fetchall()
            db.executescript(MIGRATION_0031.read_text(encoding='utf-8'))
            after = db.execute('SELECT * FROM source_profiles ORDER BY id').fetchall()
            self.assertEqual(before, after)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM live_portals').fetchone()[0], 37)
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
        finally:
            db.close()


    def test_0032_activates_verified_expansion_portals(self):
        db = _connection()
        try:
            enabled = {
                row[0]
                for row in db.execute('SELECT id FROM live_portals WHERE enabled = 1').fetchall()
            }
            disabled = {
                row[0]
                for row in db.execute('SELECT id FROM live_portals WHERE enabled = 0').fetchall()
            }
            # 2 from 0028/0030 (up_essc, hr_sssc) + 24 activated by 0032 = 26 enabled
            self.assertEqual(len(enabled), 26)
            self.assertEqual(disabled, {'upsc_online', 'ibps_reg', 'rrb_apply', 'nta_home', 'ctet_home', 'ugc', 'nios', 'ignou', 'sebi', 'niacl', 'bsf'})
        finally:
            db.close()

    def test_existing_snapshot_rows_preserved_and_0031_idempotent(self):
        db = _connection(up_to='0030_fix_failing_portals.sql')
        try:
            db.execute(
                "INSERT INTO source_profiles (id, organization, jurisdiction, official_domain, verification_status, enabled, created_at, updated_at) "
                "VALUES ('ssc', 'SSC', 'central', 'ssc.gov.in', 'VERIFIED', 1, ?, ?)",
                (NOW, NOW),
            )
            db.execute(
                "INSERT INTO source_profiles (id, organization, jurisdiction, official_domain, verification_status, enabled, created_at, updated_at) "
                "VALUES ('bssc', 'Custom Existing BSSC', 'bihar', 'bssc.bihar.gov.in', 'UNVERIFIED', 1, ?, ?)",
                (NOW, NOW),
            )
            db.execute(
                "INSERT INTO live_portals (id, org, url, tier, enabled) VALUES ('ssc', 'SSC', 'https://ssc.gov.in/', 1, 1)"
            )
            db.execute(
                "INSERT INTO live_portals (id, org, url, tier, enabled) VALUES ('bssc', 'Custom Existing BSSC', 'https://bssc.bihar.gov.in/', 3, 1)"
            )
            db.execute(
                "INSERT INTO live_portal_health (portal_id, org, url, last_status, links_found, consecutive_failures, last_checked_at, last_ok_at) "
                "VALUES ('ssc', 'SSC', 'https://ssc.gov.in/', 200, 4, 0, ?, ?)",
                (NOW, NOW),
            )
            preserved_profiles = db.execute(
                "SELECT * FROM source_profiles WHERE id IN ('ssc', 'bssc') ORDER BY id"
            ).fetchall()
            preserved_portals = db.execute(
                "SELECT * FROM live_portals WHERE id IN ('ssc', 'bssc') ORDER BY id"
            ).fetchall()
            preserved_health = db.execute('SELECT * FROM live_portal_health ORDER BY portal_id').fetchall()

            db.executescript(MIGRATION_0031.read_text(encoding='utf-8'))
            # Pre-existing operator rows are never overwritten or re-enabled.
            self.assertEqual(
                db.execute("SELECT * FROM source_profiles WHERE id IN ('ssc', 'bssc') ORDER BY id").fetchall(),
                preserved_profiles,
            )
            self.assertEqual(
                db.execute("SELECT * FROM live_portals WHERE id IN ('ssc', 'bssc') ORDER BY id").fetchall(),
                preserved_portals,
            )
            self.assertEqual(db.execute('SELECT * FROM live_portal_health ORDER BY portal_id').fetchall(), preserved_health)
            self.assertEqual(db.execute("SELECT organization, enabled FROM source_profiles WHERE id='bssc'").fetchone(),
                             ('Custom Existing BSSC', 1))
            self.assertEqual(db.execute("SELECT org, tier, enabled FROM live_portals WHERE id='bssc'").fetchone(),
                             ('Custom Existing BSSC', 3, 1))

            # New rows were added additively.
            self.assertEqual(db.execute('SELECT COUNT(*) FROM source_profiles').fetchone()[0], 40)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM live_portals').fetchone()[0], 38)
            new_expansion_profiles = db.execute(
                f"SELECT COUNT(*) FROM source_profiles WHERE id IN ({','.join('?' * 38)})",
                tuple(EXPANSION_IDS - {'bssc'}),
            ).fetchone()[0]
            self.assertEqual(new_expansion_profiles, 38)
            new_expansion_portals = db.execute(
                f"SELECT id, enabled FROM live_portals WHERE id IN ({','.join('?' * 34)})",
                tuple((EXPANSION_IDS - {'bssc'}) - {'bpssc', 'jssc', 'opsc', 'sbi_careers'}),
            ).fetchall()
            self.assertEqual(len(new_expansion_portals), 34)
            self.assertTrue(all(enabled == 0 for _id, enabled in new_expansion_portals))
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])

            # Rerun idempotency.
            snapshot = db.execute('SELECT * FROM source_profiles ORDER BY id').fetchall()
            portal_snapshot = db.execute('SELECT * FROM live_portals ORDER BY id').fetchall()
            db.executescript(MIGRATION_0031.read_text(encoding='utf-8'))
            self.assertEqual(db.execute('SELECT * FROM source_profiles ORDER BY id').fetchall(), snapshot)
            self.assertEqual(db.execute('SELECT * FROM live_portals ORDER BY id').fetchall(), portal_snapshot)
        finally:
            db.close()


if __name__ == '__main__':
    unittest.main()
