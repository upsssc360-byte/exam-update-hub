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
        tables = {r[0] for r in self.db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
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
                                  'publication_successor_proposals', 'publication_successors', 'publication_successor_cancellations'})
        self.assertEqual(self.db.execute('PRAGMA foreign_keys').fetchone()[0], 1)
        self.assertEqual(self.db.execute('PRAGMA foreign_key_check').fetchall(), [])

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
