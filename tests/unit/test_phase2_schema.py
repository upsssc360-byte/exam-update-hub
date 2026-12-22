"""Schema migration tests on local SQLite; these do not test deployed Cloudflare D1."""
import sqlite3
import unittest
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[2] / 'apps' / 'cloudflare' / 'migrations'
NOW = '2026-12-01T00:00:00.000Z'


class SchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.execute('PRAGMA foreign_keys = ON')
        for path in sorted(MIGRATIONS.glob('*.sql')):
            self.db.executescript(path.read_text(encoding='utf-8'))

    def tearDown(self):
        self.db.close()

    def job(self, ident='job1', key='unique1', payload='{}'):
        self.db.execute(
            '''INSERT INTO jobs
            (id,job_type,status,priority,payload_json,max_attempts,idempotency_key,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?)''',
            (ident, 'fixture', 'pending', 0, payload, 3, key, NOW, NOW),
        )

    def test_all_migrations_and_foreign_keys_enabled(self):
        tables = {r[0] for r in self.db.execute("SELECT name FROM sqlite_master WHERE type='table'") if not r[0].startswith("sqlite_")}
        self.assertEqual(tables, {'sources', 'jobs', 'content_items', 'deliveries', 'audit_logs',
                                  'system_health', 'approvals', 'outbox_events', 'job_processing_leases',
                                  'source_profiles', 'exam_updates', 'newspaper_rights_evidence',
                                  'source_snapshots', 'scheduler_runs', 'publication_caps',
                                  'telegram_delivery_attempts', 'ai_verification_assessments',
                                  'agent_registry', 'agent_executions', 'orchestrator_state',
                                  'monitoring_notifications', 'publication_reviews', 'publication_journal', 'publication_observations',
                                  'newspaper_page_reservations', 'publication_cancellations',
                                  'publication_resolution_proposals', 'publication_resolution_confirmations',
                                  'safety_alert_attempts', 'publication_rereviews', 'publication_rereview_revocations',
                                  'publication_successor_proposals', 'publication_successors', 'publication_successor_cancellations',
                                  'source_rights_evidence', 'source_evidence_revocations', 'source_version_events',
                                  'source_fetch_permissions', 'publication_source_bindings',
                                  'live_seen_notices', 'live_portal_health', 'live_portals',
                                  'admin_drafts', 'ai_model_state', 'watchdog_alerts', 'agent_chat_history', 'exam_deadlines',
                                  'live_pending_notices', 'live_section_scan_state', 'live_delivery_metrics',
                                  'live_scheduler_runs', 'live_portal_governance'})
        self.assertEqual(self.db.execute('PRAGMA foreign_keys').fetchone()[0], 1)
        self.assertEqual(self.db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_source_evidence_revocation_is_immutable_and_disables_verified_content(self):
        self.db.execute("INSERT INTO source_profiles(id,organization,jurisdiction,official_domain,verification_status,enabled,created_at,updated_at) VALUES('agency','Agency','central','agency.gov.in','VERIFIED',1,?,?)", (NOW, NOW))
        self.db.execute("""INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,content_hash,deduplication_key,source_adapter_id,created_at,updated_at) VALUES('u','agency','A','E','notice','T','https://agency.gov.in/n',?,?,'VERIFICATION_PENDING',1,?,'dedup','adapter',?,?)""", (NOW, NOW, 'a'*64, NOW, NOW))
        self.db.execute("""INSERT INTO source_rights_evidence VALUES('e','agency','agency.gov.in','OWNER-REF','TERMS-REF','CRAWL-REF','allowed','allowed','allowed','allowed','cf-access:human',?,'2027-01-01T00:00:00Z')""", (NOW,))
        self.db.execute("UPDATE source_profiles SET last_verified_at=? WHERE id='agency'", (NOW,))
        self.db.execute("INSERT INTO source_fetch_permissions VALUES('e','allowed','cf-access:human',?)", (NOW,))
        self.db.execute("INSERT INTO source_version_events VALUES('v','agency','u','baseline',NULL,?,'CASE-1111','cf-access:human',?)", ('b'*64, NOW))
        self.db.execute("UPDATE exam_updates SET verification_status='VERIFIED',approved_at=? WHERE id='u'", (NOW,))
        self.assertEqual(self.db.execute("SELECT enabled FROM source_profiles WHERE id='agency'").fetchone()[0], 1)  # evidence never enables a source
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE source_rights_evidence SET storage_permission='denied' WHERE id='e'")
        self.db.execute("INSERT INTO source_evidence_revocations VALUES('e','cf-access:reviewer','contradictory_evidence',?)", (NOW,))
        self.assertEqual(self.db.execute("SELECT enabled,verification_status FROM source_profiles WHERE id='agency'").fetchone(), (0, 'DEGRADED'))
        self.assertEqual(self.db.execute("SELECT verification_status FROM exam_updates WHERE id='u'").fetchone()[0], 'DEGRADED')
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("DELETE FROM source_evidence_revocations WHERE evidence_id='e'")
        self.assertEqual(self.db.execute("SELECT actor_id FROM audit_logs WHERE action='source_rights_revoked'").fetchone()[0], 'cf-access:reviewer')

    def test_expired_or_contradictory_permission_evidence_fails_closed(self):
        for n, expiry, permission in ((1, '2000-01-02T00:00:00Z', 'allowed'), (2, '2099-01-01T00:00:00Z', 'denied')):
            source = f'agency{n}'
            self.db.execute("INSERT INTO source_profiles(id,organization,jurisdiction,official_domain,verification_status,enabled,created_at,updated_at) VALUES(?,'Agency','central','agency.gov.in','VERIFIED',1,?,?)", (source, NOW, NOW))
            self.db.execute("INSERT INTO source_rights_evidence VALUES(?,?,'agency.gov.in','OWNER-REF','TERMS-REF','CRAWL-REF',?,'allowed','allowed','allowed','cf-access:human','2000-01-01T00:00:00Z',?)", (f'e{n}', source, permission, expiry))
            self.assertEqual(self.db.execute('SELECT enabled,verification_status FROM source_profiles WHERE id=?', (source,)).fetchone(), (0, 'DEGRADED'))

    def test_version_event_invalidates_and_audit_rows_are_append_only(self):
        self.db.execute("INSERT INTO source_profiles(id,organization,jurisdiction,official_domain,verification_status,enabled,created_at,updated_at) VALUES('agency','Agency','central','agency.gov.in','VERIFIED',1,?,?)", (NOW, NOW))
        self.db.execute("INSERT INTO source_version_events VALUES('v','agency',NULL,'modified',?,?,'CASE-1111','cf-access:reviewer',?)", ('a'*64, 'b'*64, NOW))
        self.assertEqual(self.db.execute("SELECT enabled FROM source_profiles WHERE id='agency'").fetchone()[0], 0)
        event = self.db.execute("SELECT id,actor_type,actor_id,action,resource_type,resource_id,result,metadata_json,created_at FROM audit_logs WHERE action='source_modified'").fetchone()
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute('DELETE FROM audit_logs WHERE id=?', (event[0],))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE audit_logs SET actor_id='tampered' WHERE id=?", (event[0],))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute('INSERT OR REPLACE INTO audit_logs VALUES(?,?,?,?,?,?,?,?,?)', event)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("DELETE FROM source_version_events WHERE id='v'")

    def test_idempotency_and_duplicate_id_are_rejected(self):
        self.job()
        with self.assertRaises(sqlite3.IntegrityError):
            self.job('job2', 'unique1')
        with self.assertRaises(sqlite3.IntegrityError):
            self.job('job1', 'unique2')

    def test_invalid_payloads_and_attempts_rejected(self):
        for payload in ('{invalid', '[]', '"text"', 'x' * 9000):
            with self.subTest(payload=payload[:12]), self.assertRaises(sqlite3.IntegrityError):
                self.job(payload=payload)
        self.job()
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute('UPDATE jobs SET attempts = 4 WHERE id = ?', ('job1',))

    def test_content_requires_source_and_prevents_duplicate_url_or_hash(self):
        sql = '''INSERT INTO content_items
          (id,source_id,content_type,title,canonical_url,content_hash,discovered_at,verification_status,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)'''
        data = ('i1', 's1', 'notice', 'title', 'https://example.invalid/a', 'hash1', NOW, 'unverified', NOW, NOW)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(sql, data)
        self.db.execute('INSERT INTO sources VALUES (?,?,?,?,?,?,?,?,?)',
                        ('s1', 'source', 'official', 'https://example.invalid', 'exam', 0, 'official', NOW, NOW))
        self.db.execute(sql, data)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(sql, ('i2', *data[1:]))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(sql, ('i3', 's1', 'notice', 'other', 'https://example.invalid/b', 'hash1', NOW, 'unverified', NOW, NOW))

    def test_legal_and_illegal_status_edges(self):
        allowed = {('pending', 'scheduled'), ('pending', 'processing'), ('pending', 'cancelled'),
                   ('scheduled', 'processing'), ('scheduled', 'cancelled'),
                   ('processing', 'completed'), ('processing', 'failed'), ('processing', 'dead_letter'),
                   ('failed', 'pending'), ('failed', 'cancelled'), ('failed', 'dead_letter')}
        statuses = ('pending', 'scheduled', 'processing', 'completed', 'failed', 'cancelled', 'dead_letter')
        for start in statuses:
            for end in statuses:
                self.db.execute('DELETE FROM jobs')
                self.db.execute('''INSERT INTO jobs (id,job_type,status,payload_json,idempotency_key,created_at,updated_at)
                                VALUES (?,?,?,?,?,?,?)''', ('j', 'fixture', start, '{}', 'k', NOW, NOW))
                with self.subTest(start=start, end=end):
                    if start == end or (start, end) in allowed:
                        self.db.execute('UPDATE jobs SET status = ? WHERE id = ?', (end, 'j'))
                    else:
                        with self.assertRaises(sqlite3.IntegrityError):
                            self.db.execute('UPDATE jobs SET status = ? WHERE id = ?', (end, 'j'))

    def test_approval_requires_reviewer_and_time(self):
        sql = 'INSERT INTO approvals VALUES (?,?,?,?,?,?,?)'
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(sql, ('a1', 'content', 'x', 'approved', None, None, NOW))
        self.db.execute(sql, ('a2', 'content', 'x', 'pending', None, None, NOW))
        self.db.execute(sql, ('a3', 'content', 'x', 'approved', 'reviewer', NOW, NOW))

    def test_delivery_requires_valid_job_and_optional_content(self):
        sql = '''INSERT INTO deliveries(id,job_id,content_item_id,destination_type,destination_identifier,delivery_status,created_at)
                 VALUES (?,?,?,?,?,?,?)'''
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(sql, ('d1', 'missing', None, 'fixture', 'local', 'pending', NOW))
        self.job()
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(sql, ('d2', 'job1', 'missing', 'fixture', 'local', 'pending', NOW))
        self.db.execute(sql, ('d3', 'job1', None, 'fixture', 'local', 'pending', NOW))


if __name__ == '__main__':
    unittest.main()
