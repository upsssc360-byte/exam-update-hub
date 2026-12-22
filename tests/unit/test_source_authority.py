"""Fail-closed rights/snapshot fences against local SQLite, never live delivery."""
import sqlite3
import unittest
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[2] / 'apps' / 'cloudflare' / 'migrations'
NOW = '2098-12-01T00:00:00.000Z'
HOUR = '2098-12-01T01:00:00.000Z'
LATER = '2098-12-01T02:00:00.000Z'
HASH = 'a' * 64
SNAPSHOT = 'b' * 64
TEXT_HASH = 'c' * 64


class SourceAuthorityTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.execute('PRAGMA foreign_keys=ON')
        for path in sorted(MIGRATIONS.glob('*.sql')):
            self.db.executescript(path.read_text(encoding='utf-8'))
        self.db.execute("INSERT INTO source_profiles(id,organization,jurisdiction,official_domain,verification_status,last_verified_at,enabled,created_at,updated_at) VALUES('src','Agency','central','agency.gov.in','VERIFIED',?,1,?,?)", (NOW, NOW, NOW))
        self.db.execute("""INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,content_hash,deduplication_key,source_adapter_id,created_at,updated_at)
          VALUES('u','src','Agency','Exam','notice','Title','https://agency.gov.in/n',?,?,'VERIFICATION_PENDING',1,?,'dedup','adapter',?,?)""", (NOW, NOW, HASH, NOW, NOW))

    def tearDown(self):
        self.db.close()

    def evidence(self, expiry='2098-12-02T00:00:00.000Z', permission='allowed'):
        self.db.execute("INSERT INTO source_rights_evidence VALUES('e','src','agency.gov.in','OWNER-REF','TERMS-REF','CRAWL-REF','allowed','allowed','allowed','allowed','cf-access:owner',?,?)", (NOW, expiry))
        self.db.execute("INSERT INTO source_fetch_permissions VALUES('e',?,'cf-access:owner',?)", (permission, NOW))
        self.db.execute("INSERT INTO source_version_events VALUES('v','src','u','baseline',NULL,?,'CASE-1234','cf-access:owner',?)", (SNAPSHOT, NOW))

    def approve(self):
        self.db.execute("UPDATE exam_updates SET verification_status='VERIFIED',approved_by='cf-access:reviewer',approved_at=? WHERE id='u'", (NOW,))
        self.db.execute("INSERT INTO publication_reviews VALUES('r','u',?,'https://agency.gov.in/n','cf-access:reviewer','text',?,?,NULL)", (HASH, TEXT_HASH, NOW))
        self.db.execute("INSERT INTO publication_journal(id,exam_update_id,review_id,destination,state,created_at,updated_at) VALUES('j','u','r','@examupdatehub1','pending',?,?)", (NOW, NOW))

    def claim(self, at=HOUR):
        self.db.execute("UPDATE publication_journal SET state='sending',claim_token='token',claimed_at=?,claim_day='2098-12-01',updated_at=? WHERE id='j'", (at, at))

    def successor(self):
        self.db.execute("INSERT INTO publication_cancellations VALUES('j','cf-access:operator','other_safety_hold',?)", (NOW,))
        self.db.execute("INSERT INTO publication_successor_proposals VALUES('p','j','r',?,?,'https://agency.gov.in/n','@examupdatehub1','cf-access:reviewer2','CASE-1234','cancelled_before_claim',?)", (HASH, TEXT_HASH, NOW))
        self.db.execute("INSERT INTO publication_successors(id,parent_id,proposal_id,confirmer_id,state,created_at,updated_at) VALUES('s','j','p','cf-access:reviewer3','pending',?,?)", (NOW, NOW))

    def test_verified_insert_cannot_bypass_approval_fence(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,content_hash,deduplication_key,source_adapter_id,created_at,updated_at) SELECT 'u2',source_id,organization,exam_name,category,title,official_source_url,first_detected_at,last_checked_at,'VERIFIED',confidence_score,content_hash,'dedup2',source_adapter_id,created_at,updated_at FROM exam_updates WHERE id='u'")

    def test_missing_evidence_denies_approval(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE exam_updates SET verification_status='VERIFIED',approved_at=? WHERE id='u'", (NOW,))
        self.assertEqual(self.db.execute("SELECT verification_status FROM exam_updates WHERE id='u'").fetchone()[0], 'VERIFICATION_PENDING')

    def test_expiry_fails_closed_at_claim(self):
        self.evidence(expiry=HOUR)
        self.approve()
        with self.assertRaises(sqlite3.IntegrityError):
            self.claim(HOUR)  # exact expiry is not valid
        self.assertEqual(self.db.execute("SELECT state FROM publication_journal WHERE id='j'").fetchone()[0], 'pending')

    def test_unknown_and_denied_fetch_never_authorize_approval(self):
        for permission in ('unknown', 'denied'):
            with self.subTest(permission=permission):
                self.db.execute('SAVEPOINT example')
                self.evidence(permission=permission)
                with self.assertRaises(sqlite3.IntegrityError):
                    self.approve()
                self.db.execute('ROLLBACK TO example')
                self.db.execute('RELEASE example')

    def test_authority_binds_review_and_permits_one_local_claim(self):
        self.evidence()
        self.approve()
        binding = self.db.execute("SELECT evidence_id,version_id,content_hash,snapshot_hash,reviewer_id FROM publication_source_bindings").fetchone()
        self.assertEqual(binding, ('e', 'v', HASH, SNAPSHOT, 'cf-access:reviewer'))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE publication_source_bindings SET snapshot_hash=?", ('d'*64,))
        self.claim()
        self.assertEqual(self.db.execute("SELECT state FROM publication_journal WHERE id='j'").fetchone()[0], 'sending')

    def test_revoked_permission_blocks_original_and_successor(self):
        self.evidence()
        self.approve()
        self.successor()
        self.db.execute("INSERT INTO source_evidence_revocations VALUES('e','cf-access:reviewer2','revoked_permission',?)", (HOUR,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE publication_successors SET state='sending',claim_token='x',claimed_at=?,claim_day='2098-12-01',updated_at=? WHERE id='s'", (HOUR, HOUR))
        self.assertEqual(self.db.execute("SELECT verification_status FROM exam_updates WHERE id='u'").fetchone()[0], 'DEGRADED')

    def test_modified_withdrawn_or_unavailable_snapshot_invalidates(self):
        for event in ('modified', 'withdrawn', 'unavailable'):
            with self.subTest(event=event):
                self.db.execute('SAVEPOINT example')
                self.evidence()
                self.approve()
                previous, observed = (SNAPSHOT, 'd'*64) if event == 'modified' else (None, None)
                self.db.execute("INSERT INTO source_version_events VALUES('v2','src','u',?,?,?,'CASE-5678','cf-access:operator',?)", (event, previous, observed, HOUR))
                with self.assertRaises(sqlite3.IntegrityError):
                    self.claim(HOUR)
                self.db.execute('ROLLBACK TO example')
                self.db.execute('RELEASE example')

    def test_later_conflicting_evidence_cannot_fall_back_to_earlier_positive(self):
        self.evidence()
        self.approve()
        self.db.execute("INSERT INTO source_rights_evidence VALUES('e2','src','agency.gov.in','OWNER-REF','TERMS-REF','CRAWL-REF','denied','allowed','allowed','allowed','cf-access:owner',?,'2098-12-02T00:00:00.000Z')", (HOUR,))
        # Even an unauthorized direct re-enable cannot make the old binding current.
        self.db.execute("UPDATE source_profiles SET enabled=1,verification_status='VERIFIED' WHERE id='src'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.claim(LATER)

    def test_modified_content_hash_invalidates_existing_binding(self):
        self.evidence()
        self.approve()
        self.db.execute("UPDATE exam_updates SET content_hash=? WHERE id='u'", ('e'*64,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.claim()

    def test_successor_confirmation_after_expiry_is_rejected(self):
        self.evidence(expiry=HOUR)
        self.approve()
        self.db.execute("INSERT INTO publication_cancellations VALUES('j','cf-access:operator','other_safety_hold',?)", (NOW,))
        self.db.execute("INSERT INTO publication_successor_proposals VALUES('p','j','r',?,?,'https://agency.gov.in/n','@examupdatehub1','cf-access:reviewer2','CASE-1234','cancelled_before_claim',?)", (HASH, TEXT_HASH, NOW))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO publication_successors(id,parent_id,proposal_id,confirmer_id,state,created_at,updated_at) VALUES('s','j','p','cf-access:reviewer3','pending',?,?)", (HOUR, HOUR))

    def test_insert_or_replace_cannot_overwrite_immutable_authority(self):
        self.evidence()
        self.approve()
        operations = (
            "INSERT OR REPLACE INTO source_rights_evidence SELECT * FROM source_rights_evidence WHERE id='e'",
            "INSERT OR REPLACE INTO source_fetch_permissions SELECT * FROM source_fetch_permissions WHERE evidence_id='e'",
            "INSERT OR REPLACE INTO source_version_events SELECT * FROM source_version_events WHERE id='v'",
            "INSERT OR REPLACE INTO publication_source_bindings SELECT * FROM publication_source_bindings WHERE review_id='r'",
        )
        self.assertEqual(self.db.execute('PRAGMA recursive_triggers').fetchone()[0], 0)
        for sql in operations:
            with self.subTest(sql=sql), self.assertRaises(sqlite3.IntegrityError):
                self.db.execute(sql)
        self.db.execute("INSERT INTO source_evidence_revocations VALUES('e','cf-access:reviewer2','revoked_permission',?)", (HOUR,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT OR REPLACE INTO source_evidence_revocations SELECT * FROM source_evidence_revocations WHERE evidence_id='e'")

    def test_expired_successor_cannot_be_claimed(self):
        self.evidence(expiry=HOUR)
        self.approve()
        self.successor()
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE publication_successors SET state='sending',claim_token='x',claimed_at=?,claim_day='2098-12-01',updated_at=? WHERE id='s'", (HOUR, HOUR))
        self.assertEqual(self.db.execute("SELECT state FROM publication_successors WHERE id='s'").fetchone()[0], 'pending')


if __name__ == '__main__':
    unittest.main()
