#!/usr/bin/env python3
"""Phase 3: Nightly Code Doctor & Self-Improvement Agent.

Runs nightly (11:30 PM IST) to:
1. Pull live portal health telemetry from Cloudflare `/api/live/status`.
2. Send a concise Hinglish Daily Health Digest to Admin (1138783169).
3. For persistently failing portals (>=10 consecutive failures), probe the
   official root domain for a working notice URL; if verified, open an
   automated GitHub Pull Request and send Admin a 1-tap Merge & Deploy card.
"""
from __future__ import annotations

import json
import os
import re
import ssl
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import UTC, datetime, timedelta
from pathlib import Path

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
STATUS_URL = 'https://exam-update-hub-prod-worker.ahs864260.workers.dev/api/live/status'
REPO = 'upsssc360-byte/exam-update-hub'
ADMIN_CHAT_ID = os.environ.get('TELEGRAM_ADMIN_CHAT_ID', '1138783169').strip() or '1138783169'


def fetch_json(url: str, headers: dict[str, str] | None = None, timeout: int = 15) -> dict:
    hdrs = {'User-Agent': UA, **(headers or {})}
    req = urllib.request.Request(url, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode('utf-8', errors='replace'))


def send_telegram_admin(token: str, text: str, buttons: list[list[dict[str, str]]] | None = None) -> None:
    if not token:
        return
    payload: dict[str, object] = {
        'chat_id': ADMIN_CHAT_ID,
        'text': text[:4000],
        'parse_mode': 'HTML',
        'disable_web_page_preview': True,
    }
    if buttons:
        payload['reply_markup'] = {'inline_keyboard': buttons}
    req = urllib.request.Request(
        f'https://api.telegram.org/bot{token}/sendMessage',
        data=json.dumps(payload).encode('utf-8'),
        headers={'Content-Type': 'application/json', 'User-Agent': UA},
        method='POST',
    )
    try:
        urllib.request.urlopen(req, timeout=15).read()
    except (urllib.error.URLError, OSError):
        pass


def probe_replacement_url(portal_url: str) -> str | None:
    ctx = ssl.create_default_context()
    # Protocol compatibility only; certificate/hostname verification stays strict.
    if hasattr(ssl, 'OP_LEGACY_SERVER_CONNECT'):
        ctx.options |= ssl.OP_LEGACY_SERVER_CONNECT
    try:
        parsed = urllib.parse.urlsplit(portal_url)
        origin = f'{parsed.scheme}://{parsed.netloc}'
        req = urllib.request.Request(origin, headers={'User-Agent': UA, 'Accept': 'text/html,*/*'})
        with urllib.request.urlopen(req, timeout=10, context=ctx) as resp:
            if resp.status != 200:
                return None
            html_text = resp.read(300_000).decode('utf-8', errors='replace')
    except (urllib.error.URLError, TimeoutError, OSError, ssl.SSLError):
        return None

    link_re = re.compile(r'<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|\'([^\']+)\'|([^\s"\'<>`]+))[^>]*>(.*?)</a>', re.IGNORECASE | re.DOTALL)
    for m in link_re.finditer(html_text):
        href = (m.group(1) or m.group(2) or m.group(3) or '').strip()
        txt = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', m.group(4))).strip()
        if not re.search(r'notice|notif|recruit|whats-new|career|advt|latest|सूचना|भर्ती', f'{href} {txt}', re.IGNORECASE):
            continue
        candidate = urllib.parse.urljoin(origin, href)
        if candidate == portal_url or urllib.parse.urlsplit(candidate).netloc != parsed.netloc:
            continue
        try:
            r2 = urllib.request.urlopen(urllib.request.Request(candidate, headers={'User-Agent': UA}), timeout=8, context=ctx)
            if r2.status == 200:
                return candidate
        except (urllib.error.URLError, TimeoutError, OSError, ssl.SSLError):
            continue
    return None


def open_autofix_pr(gh_token: str, fixes: list[tuple[str, str, str, str]]) -> int | None:
    if not gh_token or not fixes:
        return None
    portals_file = Path('apps/cloudflare/src/live/portals.ts')
    if not portals_file.exists():
        return None
    src = portals_file.read_text(encoding='utf-8')
    applied: list[tuple[str, str, str, str]] = []
    for pid, org, old_url, new_url in fixes:
        needle = f'"{old_url}"'
        if needle in src:
            src = src.replace(needle, f'"{new_url}"', 1)
            applied.append((pid, org, old_url, new_url))
    if not applied:
        return None

    today = (datetime.now(UTC) + timedelta(hours=5, minutes=30)).strftime('%Y%m%d')
    branch = f'auto-fix/portal-urls-{today}'
    portals_file.write_text(src, encoding='utf-8')

    try:
        subprocess.check_call(['git', 'config', 'user.name', 'Exam Update Hub Code Doctor'])
        subprocess.check_call(['git', 'config', 'user.email', 'upsssc360-byte@users.noreply.github.com'])
        subprocess.check_call(['git', 'checkout', '-B', branch])
        subprocess.check_call(['git', 'add', str(portals_file)])
        subprocess.check_call(['git', 'commit', '-m', f'fix(portals): auto-heal {len(applied)} failing portal URL(s)'])
        subprocess.check_call(['git', 'push', '--force', 'origin', branch])
    except subprocess.CalledProcessError:
        return None

    summary_lines = [f'- **{org}** (`{pid}`): `{old_u}` -> `{new_u}`' for pid, org, old_u, new_u in applied]
    pr_payload = {
        'title': f'fix(portals): Auto-heal {len(applied)} failing portal URL(s) ({today})',
        'head': branch,
        'base': 'main',
        'body': 'Automated Nightly Code Doctor verified working replacement notice URLs:\n\n' + '\n'.join(summary_lines),
    }
    req = urllib.request.Request(
        f'https://api.github.com/repos/{REPO}/pulls',
        data=json.dumps(pr_payload).encode('utf-8'),
        headers={
            'Authorization': f'Bearer {gh_token}',
            'Accept': 'application/vnd.github+json',
            'Content-Type': 'application/json',
            'User-Agent': UA,
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            pr = json.loads(resp.read().decode('utf-8'))
            return int(pr.get('number', 0)) or None
    except (urllib.error.URLError, OSError, json.JSONDecodeError, ValueError):
        return None


def main() -> int:
    tg_token = os.environ.get('TELEGRAM_EXAM_ALERT_BOT_TOKEN', '').strip()
    gh_token = os.environ.get('GH_PERSONAL_ACCESS_TOKEN', '').strip()

    try:
        status = fetch_json(STATUS_URL)
    except (urllib.error.URLError, OSError, json.JSONDecodeError) as exc:
        send_telegram_admin(tg_token, f'🩺 <b>Nightly Code Doctor:</b> Status fetch fail hua ({exc}).')
        return 0

    portals = status.get('portals', [])
    total = status.get('total_portals_configured', 59)
    healthy = status.get('portals_healthy_with_links', 0)
    tracked = status.get('tracked_notices', 0)
    chronic_fails = [p for p in portals if int(p.get('consecutive_failures', 0)) >= 10]

    digest = (
        f'🩺 <b>Nightly Code Doctor — Daily Health Report</b>\n\n'
        f'■ Total Portals: <b>{total}</b>\n'
        f'■ Healthy (Live Notices): <b>{healthy}</b>\n'
        f'■ Chronic Failing (10+ errors): <b>{len(chronic_fails)}</b>\n'
        f'■ Total Notices Tracked (D1): <b>{tracked}</b>'
    )
    if chronic_fails:
        top = ', '.join(str(p.get('org', p.get('portal_id'))) for p in chronic_fails[:6])
        digest += f'\n■ Top Failing: <code>{top}</code>'
    send_telegram_admin(tg_token, digest)

    fixes: list[tuple[str, str, str, str]] = []
    for p in chronic_fails[:4]:
        old_url = str(p.get('url', ''))
        new_url = probe_replacement_url(old_url)
        if new_url:
            fixes.append((str(p.get('portal_id')), str(p.get('org')), old_url, new_url))

    if fixes:
        pr_num = open_autofix_pr(gh_token, fixes)
        if pr_num:
            details = '\n'.join(f'■ <b>{org}</b> → {new_u}' for _, org, _, new_u in fixes)
            send_telegram_admin(
                tg_token,
                f'🤖 <b>Code Doctor Auto-PR #{pr_num} Ready!</b>\n\n{details}\n\nMerge karke Cloudflare deploy karein?',
                buttons=[[
                    {'text': f'✅ Merge & Deploy PR #{pr_num}', 'callback_data': f'merge_pr:{pr_num}'},
                    {'text': '❌ Ignore', 'callback_data': f'ignore_pr:{pr_num}'},
                ]],
            )

    print(f'CODE_DOCTOR_DONE healthy={healthy} chronic_fails={len(chronic_fails)} fixes={len(fixes)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
