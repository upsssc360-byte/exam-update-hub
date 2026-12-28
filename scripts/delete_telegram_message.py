#!/usr/bin/env python3
"""Delete a single erroneous message from the official @examindiano1 channel.

Fail-closed maintenance tool: fixed destination chat only, explicit message id,
bot token read from environment and never printed.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request

OFFICIAL_CHAT_ID = '-1005639528588'


def delete_message(token: str, chat_id: str, message_id: int, timeout: int = 20) -> tuple[bool, str]:
    if chat_id.strip() != OFFICIAL_CHAT_ID:
        return False, 'destination_not_allowed'
    if message_id <= 0:
        return False, 'invalid_message_id'
    req = urllib.request.Request(
        f'https://api.telegram.org/bot{token}/deleteMessage',
        data=json.dumps({'chat_id': OFFICIAL_CHAT_ID, 'message_id': message_id}).encode('utf-8'),
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode('utf-8', errors='replace'))
            ok = payload.get('ok') is True
            desc = str(payload.get('description') or ('deleted' if ok else 'delete_failed'))
            return ok, desc
    except urllib.error.HTTPError as e:
        desc = ''
        try:
            body = json.loads(e.read().decode('utf-8', errors='replace'))
            desc = str(body.get('description') or '')
        except (ValueError, OSError):
            desc = ''
        return False, f'http_{e.code}:{desc}'[:200]
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
        return False, type(e).__name__


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--message-id', type=int, required=True)
    args = ap.parse_args()
    token = os.environ.get('TELEGRAM_EXAM_ALERT_BOT_TOKEN', '').strip()
    chat_id = os.environ.get('TELEGRAM_EXAM_CHAT_ID', OFFICIAL_CHAT_ID).strip() or OFFICIAL_CHAT_ID
    if not token:
        print('Missing TELEGRAM_EXAM_ALERT_BOT_TOKEN', file=sys.stderr)
        return 1
    ok, desc = delete_message(token, chat_id, args.message_id)
    print(f'DELETE_MESSAGE message_id={args.message_id} ok={ok} detail={desc}')
    return 0 if ok else 1


if __name__ == '__main__':
    raise SystemExit(main())
