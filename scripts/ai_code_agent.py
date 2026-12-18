#!/usr/bin/env python3
"""Autonomous AI Coding Agent for Exam Update Hub.

Dispatched by the Telegram LLM System Agent (`@invitati_bot`) whenever owner
Krishna Singh requests any code change, new feature, bug fix, parser tweak,
or workflow/dashboard update in natural language.

Pipeline:
1. Scans the repository tree and asks Gemini/Groq to select relevant files.
2. Reads selected files and generates exact structured code edits.
3. Runs automated verification (`npm run typecheck`, `ruff check scripts`,
   `python3 -m unittest discover -s tests/unit -p "test_*.py"`).
4. Self-heals up to 2 times if any typecheck/lint/test fails.
5. Commits to a clean branch `agent/task-<timestamp>`, opens a GitHub PR,
   and either auto-merges + deploys (if explicitly requested & all checks pass)
   or sends Krishna a 1-tap `[✅ Merge & Deploy Live]` button on Telegram.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import UTC, datetime, timedelta
from pathlib import Path

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
REPO = 'upsssc360-byte/exam-update-hub'
ADMIN_CHAT_ID = os.environ.get('TELEGRAM_ADMIN_CHAT_ID', '1138783169').strip() or '1138783169'
SKIP_DIRS = {'.git', 'node_modules', 'dist', '.wrangler', '__pycache__', '.venv', 'artifacts'}

GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.6-flash', 'gemini-2.5-flash']
GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile']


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


def parse_json_obj(raw: str) -> dict | None:
    if not raw:
        return None
    cleaned = raw.strip()
    m = re.search(r'```(?:json)?\s*(\{[\s\S]*?\})\s*```', cleaned)
    if m:
        cleaned = m.group(1)
    else:
        m2 = re.search(r'\{[\s\S]*\}', cleaned)
        if m2:
            cleaned = m2.group(0)
    try:
        obj = json.loads(cleaned)
        return obj if isinstance(obj, dict) else None
    except json.JSONDecodeError:
        return None


def call_llm_json(system_prompt: str, user_prompt: str) -> dict | None:
    gemini_keys = [
        k.strip()
        for k in (
            os.environ.get('GEMINI_API_KEY', ''),
            os.environ.get('GEMINI_API_KEY_1', ''),
            os.environ.get('GEMINI_API_KEY_2', ''),
        )
        if k.strip()
    ]
    for key in dict.fromkeys(gemini_keys):
        for model in GEMINI_MODELS:
            try:
                req = urllib.request.Request(
                    f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}',
                    data=json.dumps({
                        'systemInstruction': {'parts': [{'text': system_prompt}]},
                        'contents': [{'role': 'user', 'parts': [{'text': user_prompt}]}],
                        'generationConfig': {
                            'temperature': 0.15,
                            'maxOutputTokens': 8192,
                            'responseMimeType': 'application/json',
                        },
                    }).encode('utf-8'),
                    headers={'Content-Type': 'application/json', 'User-Agent': UA},
                    method='POST',
                )
                with urllib.request.urlopen(req, timeout=45) as resp:
                    body = json.loads(resp.read().decode('utf-8', errors='replace'))
                text = ''.join(
                    p.get('text', '')
                    for p in body.get('candidates', [{}])[0].get('content', {}).get('parts', [])
                )
                parsed = parse_json_obj(text)
                if parsed:
                    return parsed
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
                continue

    groq_keys = [
        k.strip()
        for k in (os.environ.get('GROQ_API_KEY', ''), os.environ.get('GROQ_API_KEY_2', ''))
        if k.strip()
    ]
    for key in dict.fromkeys(groq_keys):
        for model in GROQ_MODELS:
            try:
                req = urllib.request.Request(
                    'https://api.groq.com/openai/v1/chat/completions',
                    data=json.dumps({
                        'model': model,
                        'temperature': 0.15,
                        'max_tokens': 4096,
                        'response_format': {'type': 'json_object'},
                        'messages': [
                            {'role': 'system', 'content': system_prompt},
                            {'role': 'user', 'content': user_prompt},
                        ],
                    }).encode('utf-8'),
                    headers={
                        'Content-Type': 'application/json',
                        'Authorization': f'Bearer {key}',
                        'User-Agent': UA,
                    },
                    method='POST',
                )
                with urllib.request.urlopen(req, timeout=45) as resp:
                    body = json.loads(resp.read().decode('utf-8', errors='replace'))
                text = body.get('choices', [{}])[0].get('message', {}).get('content', '')
                parsed = parse_json_obj(text)
                if parsed:
                    return parsed
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
                continue
    return None


def list_repo_tree() -> list[str]:
    files: list[str] = []
    for root, dirs, filenames in os.walk('.'):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for fn in sorted(filenames):
            rel = os.path.relpath(os.path.join(root, fn), '.')
            if rel.startswith('.git/') or rel.endswith(('.png', '.jpg', '.pdf', '.lock', '.pyc')):
                continue
            files.append(rel)
    return files[:250]


def is_safe_path(rel: str) -> bool:
    p = Path(rel)
    if p.is_absolute() or '..' in p.parts:
        return False
    if p.parts and p.parts[0] in {'.git', 'node_modules'}:
        return False
    return True


def apply_edits(edits: list[dict]) -> list[str]:
    changed: list[str] = []
    for edit in edits:
        path_str = str(edit.get('path', '')).strip().lstrip('/')
        op = str(edit.get('op', 'replace')).strip().lower()
        if not path_str or not is_safe_path(path_str):
            continue
        fp = Path(path_str)
        if op == 'write':
            content = str(edit.get('content', ''))
            fp.parent.mkdir(parents=True, exist_ok=True)
            fp.write_text(content, encoding='utf-8')
            changed.append(path_str)
        elif op == 'replace' and fp.exists():
            old = str(edit.get('old', ''))
            new = str(edit.get('new', ''))
            src = fp.read_text(encoding='utf-8')
            if old and old in src:
                fp.write_text(src.replace(old, new, 1), encoding='utf-8')
                changed.append(path_str)
    return list(dict.fromkeys(changed))


def run_verification(changed_files: list[str]) -> tuple[bool, str]:
    checks: list[tuple[str, list[str]]] = []
    if any(f.endswith(('.ts', '.tsx', '.js', '.jsx')) for f in changed_files):
        checks.append(('npm run typecheck', ['npm', 'run', 'typecheck']))
    if any(f.endswith('.py') for f in changed_files):
        checks.append(('ruff check scripts', ['ruff', 'check', 'scripts']))
        checks.append(('python unit tests', [sys.executable, '-m', 'unittest', 'discover', '-s', 'tests/unit', '-p', 'test_*.py']))

    logs: list[str] = []
    for label, cmd in checks:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if proc.returncode != 0:
            out = (proc.stdout + '\n' + proc.stderr).strip()[-1800:]
            return False, f'{label} FAILED:\n{out}'
        logs.append(f'✅ {label}')
    return True, ', '.join(logs) if logs else '✅ No lint/type errors'


def gh_api(token: str, path: str, method: str = 'GET', payload: dict | None = None) -> tuple[int, dict]:
    req = urllib.request.Request(
        f'https://api.github.com/repos/{REPO}{path}',
        data=json.dumps(payload).encode('utf-8') if payload is not None else None,
        headers={
            'Authorization': f'Bearer {token}',
            'Accept': 'application/vnd.github+json',
            'Content-Type': 'application/json',
            'User-Agent': UA,
        },
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode('utf-8', errors='replace')
            return resp.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf-8', errors='replace')
        try:
            return e.code, json.loads(raw)
        except json.JSONDecodeError:
            return e.code, {'error': raw[:300]}


def main() -> int:
    task = os.environ.get('AGENT_TASK', '').strip()
    auto_merge = os.environ.get('AGENT_AUTO_MERGE', 'false').strip().lower() == 'true'
    target_hint = os.environ.get('AGENT_TARGET_FILES', '').strip()
    tg_token = os.environ.get('TELEGRAM_EXAM_ALERT_BOT_TOKEN', '').strip()
    gh_token = os.environ.get('GH_PERSONAL_ACCESS_TOKEN', '').strip()

    if not task:
        print('No AGENT_TASK provided.')
        return 1

    tree = list_repo_tree()
    planner_sys = (
        'You are a senior software architect for Exam Update Hub. '
        'Given the repository file list and the owner task, return STRICT JSON: '
        '{"files": ["path/1", "path/2"], "plan": "1-sentence plan"}. Select at most 6 files to read.'
    )
    planner_user = f'Task: {task}\nTarget hint: {target_hint or "none"}\nRepo files:\n' + '\n'.join(tree)
    plan = call_llm_json(planner_sys, planner_user) or {}
    files_to_read = [f for f in plan.get('files', []) if isinstance(f, str) and is_safe_path(f) and Path(f).exists()][:6]
    if target_hint:
        for h in [x.strip() for x in target_hint.split(',') if x.strip()]:
            if is_safe_path(h) and Path(h).exists() and h not in files_to_read:
                files_to_read.append(h)

    coder_sys = (
        'You are the Autonomous Senior Coding Agent for Exam Update Hub (TypeScript Cloudflare Worker + React Dashboard + Python scripts). '
        'Apply the owner task cleanly with zero syntax/type errors. Never expose secrets or break existing features. '
        'Return STRICT JSON ONLY:\n'
        '{\n'
        '  "summary_hinglish": "2-3 crisp Hinglish lines explaining what you changed",\n'
        '  "commit_message": "feat/fix: concise commit message",\n'
        '  "edits": [\n'
        '    {"path": "relative/path", "op": "replace", "old": "exact existing snippet", "new": "updated snippet"},\n'
        '    {"path": "relative/new_file", "op": "write", "content": "full file content"}\n'
        '  ]\n'
        '}\n'
        'Prefer op="replace" with exact unique old snippets for existing files; use op="write" only for new or small files.'
    )

    changed_files: list[str] = []
    summary_hinglish = ''
    commit_msg = f'feat(agent): {task[:60]}'
    verify_ok = False
    verify_log = ''
    error_feedback = ''

    for attempt in range(3):
        file_blob = []
        for f in files_to_read:
            content = Path(f).read_text(encoding='utf-8', errors='replace')
            file_blob.append(f'=== FILE: {f} ===\n{content[:18000]}')
        coder_user = f'Owner Task: {task}\n\n' + '\n\n'.join(file_blob)
        if error_feedback:
            coder_user += f'\n\nPREVIOUS VERIFICATION FAILED — FIX THIS:\n{error_feedback}'

        result = call_llm_json(coder_sys, coder_user)
        if not result or not isinstance(result.get('edits'), list) or len(result['edits']) == 0:
            error_feedback = 'No valid edits returned.'
            continue

        applied = apply_edits(result['edits'])
        if not applied:
            error_feedback = 'Edits did not match existing file text. Ensure exact `old` substring.'
            continue

        changed_files = list(dict.fromkeys(changed_files + applied))
        summary_hinglish = str(result.get('summary_hinglish') or summary_hinglish).strip()
        commit_msg = str(result.get('commit_message') or commit_msg).strip()

        verify_ok, verify_log = run_verification(changed_files)
        if verify_ok:
            break
        error_feedback = verify_log
        print(f'Attempt {attempt + 1} failed verification: {verify_log}')

    if not changed_files or not verify_ok:
        send_telegram_admin(
            tg_token,
            f'❌ <b>AI Coding Agent Update</b>\n\nTask: <i>{task[:200]}</i>\n'
            f'Code change safely apply/verify nahi ho saka.\n<code>{(verify_log or error_feedback)[:500]}</code>',
        )
        return 1

    stamp = (datetime.now(UTC) + timedelta(hours=5, minutes=30)).strftime('%Y%m%d-%H%M%S')
    branch = f'agent/task-{stamp}'
    subprocess.check_call(['git', 'config', 'user.name', 'Exam Update Hub AI Agent'])
    subprocess.check_call(['git', 'config', 'user.email', 'upsssc360-byte@users.noreply.github.com'])
    subprocess.check_call(['git', 'checkout', '-B', branch])
    subprocess.check_call(['git', 'add', *changed_files])
    subprocess.check_call(['git', 'commit', '-m', commit_msg])
    subprocess.check_call(['git', 'push', '--force', 'origin', branch])

    status, pr = gh_api(
        gh_token,
        '/pulls',
        method='POST',
        payload={
            'title': commit_msg[:120],
            'head': branch,
            'base': 'main',
            'body': (
                f'### 🤖 Autonomous AI Coding Agent\n\n'
                f'**Owner Request:** {task}\n\n'
                f'**Summary:** {summary_hinglish}\n\n'
                f'**Changed Files:** {", ".join(f"`{f}`" for f in changed_files)}\n\n'
                f'**Verification:** {verify_log}\n'
            ),
        },
    )
    pr_num = pr.get('number') if status in (200, 201) else None
    pr_url = pr.get('html_url', '') if pr_num else ''

    if pr_num and auto_merge:
        m_status, _ = gh_api(gh_token, f'/pulls/{pr_num}/merge', method='PUT', payload={'merge_method': 'squash'})
        if m_status in (200, 201):
            gh_api(
                gh_token,
                '/actions/workflows/deploy-production.yml/dispatches',
                method='POST',
                payload={
                    'ref': 'main',
                    'inputs': {
                        'apply_migrations': True,
                        'sync_worker_secrets': False,
                        'deploy_worker': True,
                        'verify_telegram': True,
                    },
                },
            )
            send_telegram_admin(
                tg_token,
                f'🚀 <b>Code Update Live Deploy Ho Raha Hai!</b>\n\n'
                f'■ <b>Kya Badla:</b> {summary_hinglish}\n'
                f'■ <b>Files:</b> <code>{", ".join(changed_files)}</code>\n'
                f'■ <b>Checks:</b> {verify_log}\n'
                f'■ <b>PR #{pr_num}</b> merged & Cloudflare auto-deploy triggered!',
            )
            return 0

    if pr_num:
        send_telegram_admin(
            tg_token,
            f'🤖 <b>AI Coding Agent — PR #{pr_num} Ready!</b>\n\n'
            f'■ <b>Kya Badla:</b> {summary_hinglish}\n'
            f'■ <b>Files:</b> <code>{", ".join(changed_files)}</code>\n'
            f'■ <b>Verification:</b> {verify_log}\n'
            f'■ <a href="{pr_url}">View PR #{pr_num}</a>\n\n'
            f'Neeche 1-tap karein aur ye seedha merge + live deploy ho jayega:',
            buttons=[
                [
                    {'text': f'✅ Merge & Deploy PR #{pr_num}', 'callback_data': f'merge_pr:{pr_num}'},
                    {'text': '❌ Close PR', 'callback_data': f'close_pr:{pr_num}'},
                ]
            ],
        )
    else:
        send_telegram_admin(
            tg_token,
            f'⚠️ Branch <code>{branch}</code> push ho gayi par PR create nahi hua (HTTP {status}).',
        )
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
