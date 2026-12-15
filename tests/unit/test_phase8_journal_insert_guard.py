"""Phase 8 F-2: direct INSERT journal state-forgery guard (migration 0019).

Local SQLite only, synthetic data, no provider or network calls. Covers:
direct INSERT rejection in all four foreign-key/recursive-trigger
configurations, legitimate pending intent acceptance, authorized state
transitions, claim fencing, fresh 0001-0019 application and the 0018->0019
upgrade with byte-identical existing rows.
"""
import sqlite3
import unittest
from pathlib import Path

import test_source_authority as f

NOW = f.NOW
HOUR = f.HOUR
MIGRATIONS = Path(__file__).resolve().parents[2] / 'apps/cloudflare/migrations'
GUARD_MESSAGE = 'publication journal insert must start pending without claim or outcome fields'
CONFIGS = ((0, 0), (0, 1), (1, 0), (1, 1))  # (foreign_keys, recursive_triggers)

COLS = ('id,exam_update_id,review_id,destination,state,claim_token,claimed_at,claim_day,'
        'external_message_id,outcome_code,created_at,updated_at')
TS0, TS1 = NOW, HOUR


def snapshot(db):
    tables = [x[0] for x in db.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    return {t: sorted(db.execute(f'SELECT * FROM "{t}"').fetchall(), key=repr) for t in tables}


def forged_rows():
    def row(rid, state, token=None, claimed=None, day=None, ext=None, outcome=None):
        return (rid, 'u', 'r', '@examupdatehub1', state, token, claimed, day, ext, outcome, TS0, TS1)
    return [
        ('sending_state', row('f-send', 'sending', 'tok', TS1, '2098-12-01')),
        ('sent_state', row('f-sent', 'sent', 'tok', TS1, '2098-12-01', '77', 'TELEGRAM_CONFIRMED')),
        ('rejected_state', row('f-rej', 'rejected', 'tok', TS1, '2098-12-01', None, 'TELEGRAM_500')),
        ('unknown_state', row('f-unk', 'unknown', 'tok', TS1, '2098-12-01', None, 'AMBIGUOUS_SEND')),
        ('pending_claim_token', row('f-tok', 'pending', token='tok')),
        ('pending_claimed_at', row('f-cat', 'pending', claimed=TS1)),
        ('pending_claim_day', row('f-day', 'pending', day='2098-12-01')),
        ('pending_external_id', row('f-ext', 'pending', ext='77')),
        ('pending_outcome', row('f-out', 'pending', outcome='FORGED')),
        ('pending_token_and_outcome', row('f-to', 'pending', token='tok', outcome='FORGED')),
        ('pending_external_and_outcome', row('f-eo', 'pending', ext='77', outcome='FORGED')),
        ('pending_all_forged', row('f-all', 'pending', 'tok', TS1, '2098-12-01', '77', 'FORGED')),
    ]


def case(fk, recursive, with_journal=True):
    """Fresh approved fixture; optionally with the legitimate pending intent row."""
    c = f.SourceAuthorityTests('test_authority_binds_review_and_permits_one_local_claim')
    c.setUp()
    c.evidence()
    if with_journal:
        c.approve()
    else:
        c.db.execute(
            "UPDATE exam_updates SET verification_status='VERIFIED',approved_by='cf-access:reviewer',"
            "approved_at=? WHERE id='u'", (NOW,))
        c.db.execute(
            "INSERT INTO publication_reviews VALUES('r','u',?,'https://agency.gov.in/n',"
            "'cf-access:reviewer','text',?,?,NULL)", (f.HASH, f.TEXT_HASH, NOW))
    c.db.execute(f'PRAGMA foreign_keys={fk}')
    c.db.execute(f'PRAGMA recursive_triggers={recursive}')
    return c


class Phase8InsertGuard(unittest.TestCase):
    def assert_rejected_unchanged(self, c, sql, params, expect_guard_message=True):
        db = c.db
        before = snapshot(db)
        with self.assertRaises(sqlite3.IntegrityError, msg=sql) as ctx:
            db.execute(sql, params)
        if expect_guard_message:
            self.assertEqual(str(ctx.exception), GUARD_MESSAGE, sql)
        self.assertEqual(snapshot(db), before, sql)
        self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_a_direct_insert_rejected_in_all_configurations(self):
        sql = ('INSERT INTO publication_journal(' + COLS + ') VALUES (' +
               ','.join('?' for _ in COLS.split(',')) + ')')
        for fk, recursive in CONFIGS:
            for name, row in forged_rows():
                with self.subTest(case=name, foreign_keys=fk, recursive=recursive):
                    c = case(fk, recursive, with_journal=False)
                    try:
                        self.assert_rejected_unchanged(c, sql, row)
                    finally:
                        c.tearDown()

    def test_b_legitimate_pending_intent_accepted_in_all_configurations(self):
        app_shaped = ("INSERT INTO publication_journal(id,exam_update_id,review_id,destination,"
                      "state,created_at,updated_at) VALUES('legit','u2','r2','@examupdatehub1',"
                      "'pending',?,?)")
        for fk, recursive in CONFIGS:
            with self.subTest(foreign_keys=fk, recursive=recursive):
                c = case(fk, recursive, with_journal=True)  # fixture approve() inserts pending 'j'
                try:
                    row = c.db.execute(
                        "SELECT state,claim_token,claimed_at,claim_day,external_message_id,outcome_code "
                        "FROM publication_journal WHERE id='j'").fetchone()
                    self.assertEqual(row, ('pending', None, None, None, None, None))
                    # a second legitimate intent on a different update uses the same app column shape
                    c.db.execute("""INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,
                        official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,
                        content_hash,deduplication_key,source_adapter_id,created_at,updated_at)
                        VALUES('u2','src','Agency','Exam','notice','Title','https://agency.gov.in/n',?,?,
                        'VERIFICATION_PENDING',1,?,'dedup2','adapter',?,?)""", (NOW, NOW, 'd' * 64, NOW, NOW))
                    c.db.execute("INSERT INTO source_version_events VALUES('v2','src','u2','baseline',NULL,?,"
                                 "'CASE-1234','cf-access:owner',?)", (f.SNAPSHOT, NOW))
                    c.db.execute("UPDATE exam_updates SET verification_status='VERIFIED',"
                                 "approved_by='cf-access:reviewer',approved_at=? WHERE id='u2'", (NOW,))
                    c.db.execute("INSERT INTO publication_reviews VALUES('r2','u2',?,'https://agency.gov.in/n',"
                                 "'cf-access:reviewer','text',?,?,NULL)", ('d' * 64, f.TEXT_HASH, NOW))
                    c.db.execute(app_shaped, (NOW, NOW))
                    self.assertEqual(
                        c.db.execute("SELECT state FROM publication_journal WHERE id='legit'").fetchone(),
                        ('pending',))
                    self.assertEqual(c.db.execute('PRAGMA foreign_key_check').fetchall(), [])
                finally:
                    c.tearDown()

    def test_c_authorized_transitions_preserved(self):
        # pending -> sending through the claim UPDATE (authority fence applies)
        for fk, recursive in CONFIGS:
            with self.subTest(step='claim', foreign_keys=fk, recursive=recursive):
                c = case(fk, recursive)
                try:
                    c.claim(HOUR)
                    self.assertEqual(
                        c.db.execute("SELECT state,claim_token,claim_day FROM publication_journal WHERE id='j'").fetchone(),
                        ('sending', 'token', '2098-12-01'))
                finally:
                    c.tearDown()
        # sending -> sent through completion fencing
        for fk, recursive in CONFIGS:
            with self.subTest(step='complete', foreign_keys=fk, recursive=recursive):
                c = case(fk, recursive)
                try:
                    c.claim(HOUR)
                    cur = c.db.execute(
                        "UPDATE publication_journal SET state='sent',external_message_id='42',"
                        "outcome_code='TELEGRAM_CONFIRMED',updated_at=? "
                        "WHERE id='j' AND state='sending' AND claim_token='token'", (HOUR,))
                    self.assertEqual(cur.rowcount, 1)
                    self.assertEqual(
                        c.db.execute("SELECT state,external_message_id FROM publication_journal WHERE id='j'").fetchone(),
                        ('sent', '42'))
                finally:
                    c.tearDown()
        # sending -> unknown through the stale/ambiguous handling path
        for fk, recursive in CONFIGS:
            with self.subTest(step='stale', foreign_keys=fk, recursive=recursive):
                c = case(fk, recursive)
                try:
                    c.claim(HOUR)
                    cur = c.db.execute(
                        "UPDATE publication_journal SET state='unknown',outcome_code='STALE_IN_FLIGHT',"
                        "updated_at=? WHERE id='j' AND state='sending' AND claimed_at<=?", (HOUR, HOUR))
                    self.assertEqual(cur.rowcount, 1)
                    self.assertEqual(
                        c.db.execute("SELECT state,outcome_code FROM publication_journal WHERE id='j'").fetchone(),
                        ('unknown', 'STALE_IN_FLIGHT'))
                finally:
                    c.tearDown()
        # sending -> rejected through terminal completion fencing
        for fk, recursive in CONFIGS:
            with self.subTest(step='reject', foreign_keys=fk, recursive=recursive):
                c = case(fk, recursive)
                try:
                    c.claim(HOUR)
                    cur = c.db.execute(
                        "UPDATE publication_journal SET state='rejected',outcome_code='TELEGRAM_500',"
                        "updated_at=? WHERE id='j' AND state='sending' AND claim_token='token'", (HOUR,))
                    self.assertEqual(cur.rowcount, 1)
                    self.assertEqual(
                        c.db.execute("SELECT state FROM publication_journal WHERE id='j'").fetchone(),
                        ('rejected',))
                finally:
                    c.tearDown()

    def test_d_claim_fencing_preserved(self):
        for fk, recursive in CONFIGS:
            # wrong token cannot complete a claimed publication
            with self.subTest(check='wrong_token', foreign_keys=fk, recursive=recursive):
                c = case(fk, recursive)
                try:
                    db = c.db
                    c.claim(HOUR)
                    before = snapshot(db)
                    cur = db.execute(
                        "UPDATE publication_journal SET state='sent',external_message_id='1',"
                        "outcome_code='TELEGRAM_CONFIRMED',updated_at=? "
                        "WHERE id='j' AND state='sending' AND claim_token='wrong'", (HOUR,))
                    self.assertEqual(cur.rowcount, 0)
                    self.assertEqual(snapshot(db), before)
                finally:
                    c.tearDown()
            # pending cannot be jumped directly to a terminal state
            with self.subTest(check='direct_terminal', foreign_keys=fk, recursive=recursive):
                c = case(fk, recursive)
                try:
                    before = snapshot(c.db)
                    with self.assertRaises(sqlite3.IntegrityError):
                        c.db.execute(
                            "UPDATE publication_journal SET state='sent',claim_token='x',claimed_at=?,"
                            "claim_day='2098-12-01',external_message_id='1',updated_at=? WHERE id='j'",
                            (HOUR, HOUR))
                    self.assertEqual(snapshot(c.db), before)
                finally:
                    c.tearDown()
            # second claim cannot re-claim, and claim fields are immutable once set
            with self.subTest(check='second_claim_and_immutability', foreign_keys=fk, recursive=recursive):
                c = case(fk, recursive)
                try:
                    db = c.db
                    c.claim(HOUR)
                    before = snapshot(db)
                    cur = db.execute(
                        "UPDATE publication_journal SET state='sending',claim_token='other',claimed_at=?,"
                        "claim_day='2098-12-01',updated_at=? WHERE id='j' AND state='pending'", (HOUR, HOUR))
                    self.assertEqual(cur.rowcount, 0)
                    with self.assertRaises(sqlite3.IntegrityError):
                        db.execute(
                            "UPDATE publication_journal SET claim_token='stolen' WHERE id='j' AND state='sending'")
                    self.assertEqual(snapshot(db), before)
                finally:
                    c.tearDown()
            # after stale/ambiguous unknown, the original worker cannot overwrite
            with self.subTest(check='stale_worker', foreign_keys=fk, recursive=recursive):
                c = case(fk, recursive)
                try:
                    db = c.db
                    c.claim(HOUR)
                    cur = db.execute(
                        "UPDATE publication_journal SET state='unknown',outcome_code='STALE_IN_FLIGHT',"
                        "updated_at=? WHERE id='j' AND state='sending' AND claimed_at<=?", (HOUR, HOUR))
                    self.assertEqual(cur.rowcount, 1)
                    before = snapshot(db)
                    cur = db.execute(
                        "UPDATE publication_journal SET state='sent',external_message_id='9',"
                        "outcome_code='TELEGRAM_CONFIRMED',updated_at=? "
                        "WHERE id='j' AND state='sending' AND claim_token='token'", (HOUR,))
                    self.assertEqual(cur.rowcount, 0)
                    self.assertEqual(snapshot(db), before)
                    self.assertEqual(
                        db.execute("SELECT state FROM publication_journal WHERE id='j'").fetchone(),
                        ('unknown',))
                    self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
                finally:
                    c.tearDown()

    def test_e_fresh_0001_0019_application(self):
        db = sqlite3.connect(':memory:')
        db.execute('PRAGMA foreign_keys=ON')
        applied = []
        for path in sorted(MIGRATIONS.glob('*.sql')):
            db.executescript(path.read_text(encoding='utf-8'))
            applied.append(path.name)
        self.assertTrue(any(name.startswith('0019_') for name in applied), applied)
        self.assertEqual(db.execute('PRAGMA integrity_check').fetchone(), ('ok',))
        self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
        expected = [
            'phase8_publication_journal_insert_pending_only',
            'phase6_publication_journal_no_conflicting_insert',
            'phase6_telegram_attempt_no_update',
            'publication_journal_immutable',
            'publication_journal_no_delete',
            'source_original_claim_fence',
            'source_successor_creation_fence',
            'publication_source_binding_no_replace',
            'source_rights_no_replace',
            'audit_no_replace',
            'successor_creation_guard',
        ]
        present = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='trigger'")}
        for name in expected:
            self.assertIn(name, present)
        db.close()

    def test_f_upgrade_0018_to_0019_rewrites_nothing(self):
        db = sqlite3.connect(':memory:')
        db.execute('PRAGMA foreign_keys=ON')
        for path in sorted(MIGRATIONS.glob('*.sql')):
            if path.name.startswith('0019_'):
                continue
            db.executescript(path.read_text(encoding='utf-8'))
        legacy = f.SourceAuthorityTests('test_authority_binds_review_and_permits_one_local_claim')
        legacy.db = db
        db.execute("INSERT INTO source_profiles(id,organization,jurisdiction,official_domain,"
                   "verification_status,last_verified_at,enabled,created_at,updated_at) "
                   "VALUES('src','Agency','central','agency.gov.in','VERIFIED',?,1,?,?)", (NOW, NOW, NOW))
        db.execute("""INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,
            official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,
            content_hash,deduplication_key,source_adapter_id,created_at,updated_at)
            VALUES('u','src','Agency','Exam','notice','Title','https://agency.gov.in/n',?,?,
            'VERIFICATION_PENDING',1,?,'dedup','adapter',?,?)""", (NOW, NOW, f.HASH, NOW, NOW))
        legacy.evidence()
        legacy.approve()  # pending j on u/r
        # second update -> pending intent via the same reviewed pattern
        db.execute("""INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,
            official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,
            content_hash,deduplication_key,source_adapter_id,created_at,updated_at)
            VALUES('u2','src','Agency','Exam','notice','Title','https://agency.gov.in/n',?,?,
            'VERIFICATION_PENDING',1,?,'dedup2','adapter',?,?)""", (NOW, NOW, 'd' * 64, NOW, NOW))
        db.execute("INSERT INTO source_version_events VALUES('v2','src','u2','baseline',NULL,?,"
                   "'CASE-1234','cf-access:owner',?)", (f.SNAPSHOT, NOW))
        db.execute("UPDATE exam_updates SET verification_status='VERIFIED',approved_by='cf-access:reviewer',"
                   "approved_at=? WHERE id='u2'", (NOW,))
        db.execute("INSERT INTO publication_reviews VALUES('r2','u2',?,'https://agency.gov.in/n',"
                   "'cf-access:reviewer','text',?,?,NULL)", ('d' * 64, f.TEXT_HASH, NOW))
        db.execute("INSERT INTO publication_journal(id,exam_update_id,review_id,destination,state,"
                   "created_at,updated_at) VALUES('j2','u2','r2','@examupdatehub1','pending',?,?)", (NOW, NOW))
        # third update -> claimed then stale-marked to unknown
        db.execute("""INSERT INTO exam_updates(id,source_id,organization,exam_name,category,title,
            official_source_url,first_detected_at,last_checked_at,verification_status,confidence_score,
            content_hash,deduplication_key,source_adapter_id,created_at,updated_at)
            VALUES('u3','src','Agency','Exam','notice','Title','https://agency.gov.in/n',?,?,
            'VERIFICATION_PENDING',1,?,'dedup3','adapter',?,?)""", (NOW, NOW, 'e' * 64, NOW, NOW))
        db.execute("INSERT INTO source_version_events VALUES('v3','src','u3','baseline',NULL,?,"
                   "'CASE-1234','cf-access:owner',?)", (f.SNAPSHOT, NOW))
        db.execute("UPDATE exam_updates SET verification_status='VERIFIED',approved_by='cf-access:reviewer',"
                   "approved_at=? WHERE id='u3'", (NOW,))
        db.execute("INSERT INTO publication_reviews VALUES('r3','u3',?,'https://agency.gov.in/n',"
                   "'cf-access:reviewer','text',?,?,NULL)", ('e' * 64, f.TEXT_HASH, NOW))
        db.execute("INSERT INTO publication_journal(id,exam_update_id,review_id,destination,state,"
                   "created_at,updated_at) VALUES('j3','u3','r3','@examupdatehub1','pending',?,?)", (NOW, NOW))
        db.execute("UPDATE publication_journal SET state='sending',claim_token='token2',claimed_at=?,"
                   "claim_day='2098-12-01',updated_at=? WHERE id='j2'", (HOUR, HOUR))
        db.execute("UPDATE publication_journal SET state='sending',claim_token='token3',claimed_at=?,"
                   "claim_day='2098-12-01',updated_at=? WHERE id='j3'", (HOUR, HOUR))
        db.execute("UPDATE publication_journal SET state='unknown',outcome_code='STALE_IN_FLIGHT',"
                   "updated_at=? WHERE id='j3' AND state='sending'", (HOUR,))
        states = dict(db.execute("SELECT id,state FROM publication_journal"))
        self.assertEqual(states, {'j': 'pending', 'j2': 'sending', 'j3': 'unknown'})
        before = snapshot(db)
        triggers_before = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='trigger'")}
        db.executescript((MIGRATIONS / '0019_publication_journal_insert_state_guard.sql').read_text(encoding='utf-8'))

        after = snapshot(db)
        self.assertEqual(before, after, '0019 must not rewrite any existing row')
        triggers_after = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='trigger'")}
        self.assertEqual(triggers_after - triggers_before, {'phase8_publication_journal_insert_pending_only'})
        self.assertTrue(triggers_before <= triggers_after, '0019 must not drop existing triggers')
        self.assertEqual(db.execute('PRAGMA integrity_check').fetchone(), ('ok',))
        self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
        # post-upgrade: forged insert rejected, existing rows untouched
        forged = ('f2', 'u', 'r', '@examupdatehub1', 'sent', 'tok', HOUR, '2098-12-01', '9',
                  'TELEGRAM_CONFIRMED', NOW, HOUR)
        with self.assertRaises(sqlite3.IntegrityError) as ctx:
            db.execute('INSERT INTO publication_journal(' + COLS + ') VALUES (' +
                       ','.join('?' for _ in COLS.split(',')) + ')', forged)
        self.assertEqual(str(ctx.exception), GUARD_MESSAGE)
        self.assertEqual(snapshot(db), after)
        self.assertEqual(
            dict(db.execute("SELECT id,state FROM publication_journal")),
            {'j': 'pending', 'j2': 'sending', 'j3': 'unknown'})
        db.close()


if __name__ == '__main__':
    unittest.main()
