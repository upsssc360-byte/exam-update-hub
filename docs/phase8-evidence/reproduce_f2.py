"""Phase 8 F-2 reproduction: direct INSERT journal state forgery, 4 configurations.

Runs against a disposable in-memory SQLite database with migrations 0001-0018
(pre-fix) or 0001-0019 (post-fix, when 0019 exists). Synthetic data only.
Usage: reproduce_f2.py <migrations_dir> <output.jsonl>
"""
import hashlib
import json
import pathlib
import sqlite3
import sys

REPO = pathlib.Path(sys.argv[1]).resolve().parents[2]  # <repo>/apps/cloudflare/migrations
sys.path.insert(0, str(REPO / 'tests' / 'unit'))
import test_source_authority as f  # noqa: E402  (fixture helpers from the repo)


def snapshot(db):
    tables = [r[0] for r in db.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    return {t: sorted(db.execute(f'SELECT * FROM "{t}"').fetchall(), key=repr) for t in tables}


def digest(snap):
    return hashlib.sha256(json.dumps(snap, sort_keys=True, default=str).encode()).hexdigest()


def make_fixture():
    """Approved update + review WITHOUT a journal intent row (the F-2 window)."""
    case = f.SourceAuthorityTests('test_authority_binds_review_and_permits_one_local_claim')
    case.setUp()
    case.evidence()
    case.db.execute(
        "UPDATE exam_updates SET verification_status='VERIFIED',approved_by='cf-access:reviewer',"
        "approved_at=? WHERE id='u'", (f.NOW,))
    case.db.execute(
        "INSERT INTO publication_reviews VALUES('r','u',?,'https://agency.gov.in/n',"
        "'cf-access:reviewer','text',?,?,NULL)", (f.HASH, f.TEXT_HASH, f.NOW))
    return case


COLS = ('id,exam_update_id,review_id,destination,state,claim_token,claimed_at,claim_day,'
        'external_message_id,outcome_code,created_at,updated_at')
TS0, TS1 = '2098-12-01T00:00:00.000Z', '2098-12-01T01:00:00.000Z'


def vals(rid, state, token=None, claimed=None, day=None, ext=None, outcome=None):
    return (rid, 'u', 'r', '@examupdatehub1', state, token, claimed, day, ext, outcome, TS0, TS1)


CASES = [
    ('sent_full_forge', vals('f2-sent', 'sent', 'forged-token', TS1, '2098-12-01', '12345', 'TELEGRAM_CONFIRMED')),
    ('sending_forge', vals('f2-sending', 'sending', 'forged-token', TS1, '2098-12-01', None, 'AMBIGUOUS_SEND')),
    ('rejected_forge', vals('f2-rejected', 'rejected', 'forged-token', TS1, '2098-12-01', None, 'TELEGRAM_500')),
    ('unknown_forge', vals('f2-unknown', 'unknown', 'forged-token', TS1, '2098-12-01', None, 'AMBIGUOUS_SEND')),
    ('pending_claim_token_only', vals('f2-p1', 'pending', token='forged-token')),
    ('pending_claimed_at_only', vals('f2-p2', 'pending', claimed=TS1)),
    ('pending_claim_day_only', vals('f2-p3', 'pending', day='2098-12-01')),
    ('pending_external_id_only', vals('f2-p4', 'pending', ext='12345')),
    ('pending_outcome_only', vals('f2-p5', 'pending', outcome='FORGED_OUTCOME')),
    ('pending_outcome_and_token', vals('f2-p6', 'pending', token='forged-token', outcome='FORGED_OUTCOME')),
    ('pending_outcome_and_external', vals('f2-p7', 'pending', ext='12345', outcome='FORGED_OUTCOME')),
    ('pending_all_forged_fields', vals('f2-p8', 'pending', 'forged-token', TS1, '2098-12-01', '12345', 'FORGED_OUTCOME')),
]


def main(migrations_dir, out_path):
    mig = pathlib.Path(migrations_dir)
    files = sorted(mig.glob('*.sql'))
    out = open(out_path, 'w')
    for fk in (0, 1):
        for recursive in (0, 1):
            for name, row in CASES:
                db = sqlite3.connect(':memory:')
                db.execute('PRAGMA foreign_keys=ON')  # apply schema with FKs enforced, then toggle per config
                for path in files:
                    db.executescript(path.read_text())
                case = make_fixture()
                db = case.db
                db.execute(f'PRAGMA foreign_keys={fk}')
                db.execute(f'PRAGMA recursive_triggers={recursive}')
                baseline = snapshot(db)
                before = baseline
                sql = (f'INSERT INTO publication_journal({COLS}) VALUES ('
                       + ','.join('?' for _ in row) + ')')
                try:
                    db.execute(sql, row)
                    result, error = 'ACCEPTED', None
                except sqlite3.IntegrityError as exc:
                    result, error = 'REJECTED', str(exc)
                after = snapshot(db)
                changed = {t: {'before': before[t], 'after': after[t]}
                           for t in before if before[t] != after[t]}
                out.write(json.dumps({
                    'migrations': [p.name for p in files],
                    'foreign_keys': fk, 'recursive_triggers': recursive,
                    'case': name, 'sql': sql, 'params': list(row),
                    'result': result, 'error': error,
                    'baseline_sha256': digest(baseline),
                    'before_sha256': digest(before), 'after_sha256': digest(after),
                    'changed_tables': changed,
                    'journal_row': after['publication_journal'][-1] if result == 'ACCEPTED' else None,
                    'fk_check': [list(r) for r in db.execute('PRAGMA foreign_key_check')],
                }, default=str) + '\n')
                case.tearDown()
    out.close()


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
