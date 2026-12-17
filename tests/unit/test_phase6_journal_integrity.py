"""Adversarial local SQLite integrity tests, no provider or live D1 calls."""
import sqlite3
import tempfile
import threading
import unittest
from pathlib import Path

import test_source_authority as fixtures

HOUR = fixtures.HOUR
NOW = fixtures.NOW

MIGRATIONS = Path(__file__).resolve().parents[2] / 'apps/cloudflare/migrations'


def snapshot(db):
    tables = [x[0] for x in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    return {table: sorted(db.execute(f'SELECT * FROM "{table}"').fetchall(), key=repr) for table in tables}


class Phase6Integrity(unittest.TestCase):
    def setUp(self):
        self.case = fixtures.SourceAuthorityTests('test_authority_binds_review_and_permits_one_local_claim')
        self.case.setUp()
        self.case.evidence()
        self.case.approve()
        self.db = self.case.db

    def tearDown(self):
        self.case.tearDown()

    def denied_unchanged(self, sql):
        before = snapshot(self.db)
        with self.assertRaises(sqlite3.IntegrityError, msg=sql):
            self.db.execute(sql)
        self.assertEqual(snapshot(self.db), before, sql)
        self.assertEqual(self.db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def check_conflicts(self, table, pk):
        for recursive in (0, 1):
            self.db.execute(f'PRAGMA recursive_triggers={recursive}')
            for sql in (
                f'INSERT OR REPLACE INTO {table} SELECT * FROM {table}',
                f'REPLACE INTO {table} SELECT * FROM {table}',
                f'INSERT INTO {table} SELECT * FROM {table} WHERE 1 ON CONFLICT DO UPDATE SET {pk}=excluded.{pk}',
            ):
                with self.subTest(recursive=recursive, table=table, sql=sql):
                    self.denied_unchanged(sql)

    def test_original_unknown_cannot_reset_or_reclaim(self):
        self.case.claim(HOUR)
        self.db.execute("UPDATE publication_journal SET state='unknown',outcome_code='AMBIGUOUS_SEND',updated_at=? WHERE id='j'", (HOUR,))
        self.check_conflicts('publication_journal', 'id')
        self.denied_unchanged("INSERT OR REPLACE INTO publication_journal(id,exam_update_id,review_id,destination,state,created_at,updated_at) SELECT 'other',exam_update_id,review_id,destination,'pending',created_at,updated_at FROM publication_journal WHERE id='j'")
        self.denied_unchanged("UPDATE publication_journal SET state='pending',claim_token=NULL,claimed_at=NULL,claim_day=NULL WHERE id='j'")
        self.denied_unchanged("UPDATE publication_journal SET state='sent',external_message_id='1' WHERE id='j'")
        self.check_conflicts('publication_reviews', 'id')
        self.check_conflicts('publication_source_bindings', 'review_id')
        self.check_conflicts('source_rights_evidence', 'id')
        self.check_conflicts('source_fetch_permissions', 'evidence_id')
        self.check_conflicts('source_version_events', 'id')
        self.check_conflicts('audit_logs', 'id')

    def test_cancelled_successor_cannot_reset_or_replace_linkage(self):
        self.case.successor()
        self.check_conflicts('publication_cancellations', 'publication_id')
        self.check_conflicts('publication_successor_proposals', 'id')
        self.check_conflicts('publication_successors', 'id')
        self.denied_unchanged("INSERT OR REPLACE INTO publication_successors(id,parent_id,proposal_id,confirmer_id,state,created_at,updated_at) SELECT 'other',parent_id,proposal_id,confirmer_id,'pending',created_at,updated_at FROM publication_successors WHERE id='s'")
        self.denied_unchanged("UPDATE publication_journal SET state='sending',claim_token='bad',claimed_at='2098-12-01T01:00:00.000Z',claim_day='2098-12-01' WHERE id='j'")
        self.db.execute("UPDATE publication_successors SET state='sending',claim_token='owner',claimed_at=?,claim_day='2098-12-01',updated_at=? WHERE id='s'", (HOUR, HOUR))
        self.db.execute("UPDATE publication_successors SET state='unknown',outcome_code='AMBIGUOUS_SEND',updated_at=? WHERE id='s'", (HOUR,))
        self.check_conflicts('publication_successors', 'id')
        self.denied_unchanged("UPDATE publication_successors SET state='pending',claim_token=NULL,claimed_at=NULL,claim_day=NULL WHERE id='s'")
        self.denied_unchanged("UPDATE publication_successors SET state='sent',external_message_id='2' WHERE id='s'")

    def test_observation_and_resolution_are_immutable(self):
        self.case.claim(HOUR)
        self.db.execute("UPDATE publication_journal SET state='unknown',outcome_code='AMBIGUOUS_SEND',updated_at=? WHERE id='j'", (HOUR,))
        self.db.execute("INSERT INTO publication_observations VALUES('obs','j','123','cf-access:observer',?)", (HOUR,))
        self.db.execute("INSERT INTO publication_resolution_proposals VALUES('rp','j','not_delivered','operator_investigation','CASE-1234',NULL,'cf-access:proposer',?)", (HOUR,))
        self.db.execute("INSERT INTO publication_resolution_confirmations VALUES('j','rp','cf-access:confirmer',?)", (HOUR,))
        for t, pk in [('publication_observations','id'), ('publication_resolution_proposals','id'), ('publication_resolution_confirmations','publication_id')]:
            self.check_conflicts(t, pk)
        self.denied_unchanged("INSERT OR REPLACE INTO publication_observations SELECT 'obs2',publication_id,external_message_id,observer_id,observed_at FROM publication_observations WHERE id='obs'")
        self.denied_unchanged("UPDATE publication_journal SET state='pending',claim_token=NULL,claimed_at=NULL,claim_day=NULL WHERE id='j'")

    def test_rereview_and_revocation_immutable(self):
        self.db.execute("INSERT INTO publication_rereviews SELECT 'rr',j.id,r.id,r.update_content_hash,r.text_sha256,r.source_url,'cf-access:other','CASE-1234',? FROM publication_journal j JOIN publication_reviews r ON r.id=j.review_id WHERE j.id='j'", (HOUR,))
        self.db.execute("INSERT INTO publication_rereview_revocations VALUES('rr','cf-access:other','source_changed',?)", (HOUR,))
        self.check_conflicts('publication_rereviews', 'id')
        self.check_conflicts('publication_rereview_revocations', 'rereview_id')

    def test_successor_cancellation_immutable(self):
        self.case.successor()
        self.db.execute("INSERT INTO publication_successor_cancellations VALUES('s','cf-access:other','source_changed',?)", (HOUR,))
        self.check_conflicts('publication_successor_cancellations', 'successor_id')
        self.denied_unchanged("UPDATE publication_successors SET state='sending',claim_token='bad',claimed_at='2098-12-01T01:00:00.000Z',claim_day='2098-12-01' WHERE id='s'")

    def test_stale_worker_cannot_override_fence_and_transaction_rolls_back(self):
        self.case.claim(HOUR)
        before = snapshot(self.db)
        self.db.execute('SAVEPOINT attack')
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE publication_journal SET state='sent',claim_token='other',external_message_id='1' WHERE id='j'")
        self.db.execute('ROLLBACK TO attack')
        self.db.execute('RELEASE attack')
        self.assertEqual(snapshot(self.db), before)
        self.db.execute("UPDATE publication_journal SET state='unknown',outcome_code='STALE',updated_at=? WHERE id='j'", (HOUR,))
        before = snapshot(self.db)
        result = self.db.execute("UPDATE publication_journal SET state='sent',external_message_id='1' WHERE id='j' AND state='sending' AND claim_token='token'")
        self.assertEqual(result.rowcount, 0)
        self.assertEqual(snapshot(self.db), before)

    def test_legacy_delivery_attempts_are_append_only(self):
        self.db.execute("INSERT INTO jobs(id,job_type,status,payload_json,idempotency_key,created_at,updated_at) VALUES('job','notice','pending','{}','idem',?,?)", (NOW, NOW))
        self.db.execute("INSERT INTO deliveries(id,job_id,destination_type,destination_identifier,delivery_status,created_at) VALUES('delivery','job','telegram','private','unknown',?)", (NOW,))
        self.db.execute("INSERT INTO telegram_delivery_attempts(id,delivery_id,exam_update_id,chat_id,message_hash,dry_run,attempt_number,status,created_at) VALUES('attempt','delivery','u','private',?,1,1,'dry_run_ok',?)", ('f' * 64, NOW))
        self.check_conflicts('deliveries', 'id')
        self.check_conflicts('telegram_delivery_attempts', 'id')
        self.denied_unchanged("INSERT OR REPLACE INTO telegram_delivery_attempts SELECT 'other',delivery_id,exam_update_id,chat_id,message_hash,dry_run,attempt_number,status,telegram_message_id,error_code,created_at FROM telegram_delivery_attempts WHERE id='attempt'")
        self.denied_unchanged("UPDATE telegram_delivery_attempts SET status='sent' WHERE id='attempt'")
        self.denied_unchanged("DELETE FROM telegram_delivery_attempts WHERE id='attempt'")
        self.denied_unchanged("UPDATE deliveries SET delivery_status='delivered' WHERE id='delivery'")

    def test_update_or_replace_cannot_collide_with_another_journal_id(self):
        self.db.execute("""INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,content_hash,deduplication_key,source_adapter_id,created_at,updated_at)
          VALUES('u2','src','Agency','Exam','notice','Title','https://agency.gov.in/n',?,?,'VERIFICATION_PENDING',1,?,'dedup2','adapter',?,?)""", (NOW, NOW, 'd' * 64, NOW, NOW))
        self.db.execute("INSERT INTO source_version_events VALUES('v2','src','u2','baseline',NULL,?,'CASE-1234','cf-access:owner',?)", (fixtures.SNAPSHOT, NOW))
        self.db.execute("UPDATE exam_updates SET verification_status='VERIFIED',approved_by='cf-access:reviewer',approved_at=? WHERE id='u2'", (NOW,))
        self.db.execute("INSERT INTO publication_reviews VALUES('r2','u2',?,'https://agency.gov.in/n','cf-access:reviewer','text',?,?,NULL)", ('d' * 64, fixtures.TEXT_HASH, NOW))
        self.db.execute("INSERT INTO publication_journal(id,exam_update_id,review_id,destination,state,created_at,updated_at) VALUES('j2','u2','r2','@examupdatehub1','pending',?,?)", (NOW, NOW))
        self.denied_unchanged("UPDATE OR REPLACE publication_journal SET id='j2' WHERE id='j'")
        self.denied_unchanged("UPDATE OR REPLACE publication_reviews SET id='r2' WHERE id='r'")

    def test_failed_replacement_rolls_back_prior_work_in_transaction(self):
        before = snapshot(self.db)
        self.db.execute('SAVEPOINT batch')
        self.db.execute("INSERT INTO audit_logs VALUES('temporary','system','test','fixture','publication','j','success','{}',?)", (NOW,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("REPLACE INTO publication_journal SELECT * FROM publication_journal WHERE id='j'")
        self.db.execute('ROLLBACK TO batch')
        self.db.execute('RELEASE batch')
        self.assertEqual(snapshot(self.db), before)
        self.assertEqual(self.db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_concurrent_original_and_successor_claims_are_fenced(self):
        self.case.successor()
        self.db.commit()
        with tempfile.TemporaryDirectory() as folder:
            path = str(Path(folder) / 'local.sqlite')
            dest = sqlite3.connect(path)
            self.db.backup(dest)
            dest.close()
            barrier = threading.Barrier(2)
            results = []
            lock = threading.Lock()

            def claim(table, row_id):
                con = sqlite3.connect(path, timeout=10)
                con.execute('PRAGMA foreign_keys=ON')
                barrier.wait()
                try:
                    con.execute('BEGIN IMMEDIATE')
                    con.execute(f"UPDATE {table} SET state='sending',claim_token=?,claimed_at=?,claim_day='2098-12-01',updated_at=? WHERE id=? AND state='pending'", (row_id, HOUR, HOUR, row_id))
                    con.commit()
                    result = (table, 'committed')
                except sqlite3.Error as error:
                    con.rollback()
                    result = (table, type(error).__name__)
                finally:
                    con.close()
                with lock:
                    results.append(result)

            threads = [threading.Thread(target=claim, args=('publication_journal', 'j')),
                       threading.Thread(target=claim, args=('publication_successors', 's'))]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(15)
                self.assertFalse(thread.is_alive())
            self.assertCountEqual(results, [('publication_journal', 'IntegrityError'), ('publication_successors', 'committed')])
            final = sqlite3.connect(path)
            self.assertEqual(final.execute("SELECT state,claim_token FROM publication_journal WHERE id='j'").fetchone(), ('pending', None))
            self.assertEqual(final.execute("SELECT state,claim_token FROM publication_successors WHERE id='s'").fetchone(), ('sending', 's'))
            self.assertEqual(final.execute('PRAGMA foreign_key_check').fetchall(), [])
            final.close()

    def test_upgrade_retains_all_existing_rows(self):
        before = sqlite3.connect(':memory:')
        before.execute('PRAGMA foreign_keys=ON')
        for path in sorted(MIGRATIONS.glob('*.sql')):
            if path.name.startswith('0018_'):
                continue
            before.executescript(path.read_text())
        # Create a genuinely claimed pre-0018 fixture through the same reviewed path.
        before.execute("INSERT INTO source_profiles(id,organization,jurisdiction,official_domain,verification_status,last_verified_at,enabled,created_at,updated_at) VALUES('src','Agency','central','agency.gov.in','VERIFIED',?,1,?,?)", (NOW, NOW, NOW))
        before.execute("""INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,content_hash,deduplication_key,source_adapter_id,created_at,updated_at)
          VALUES('u','src','Agency','Exam','notice','Title','https://agency.gov.in/n',?,?,'VERIFICATION_PENDING',1,?,'dedup','adapter',?,?)""", (NOW, NOW, fixtures.HASH, NOW, NOW))
        legacy = fixtures.SourceAuthorityTests('test_authority_binds_review_and_permits_one_local_claim')
        legacy.db = before
        legacy.evidence()
        legacy.approve()
        legacy.claim(HOUR)
        before.execute("UPDATE publication_journal SET state='unknown',outcome_code='AMBIGUOUS_SEND',updated_at=? WHERE id='j'", (HOUR,))
        old = snapshot(before)
        before.executescript((MIGRATIONS / '0018_publication_integrity.sql').read_text())
        self.assertEqual(snapshot(before), old)
        self.assertEqual(before.execute('PRAGMA integrity_check').fetchone(), ('ok',))
        self.assertEqual(before.execute('PRAGMA foreign_key_check').fetchall(), [])
        before.close()

if __name__ == '__main__':
    unittest.main()
