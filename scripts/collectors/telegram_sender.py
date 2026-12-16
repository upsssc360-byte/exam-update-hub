"""Secret-safe Telegram multipart & JSON dispatcher (sendMessage, sendPhoto, sendMediaGroup)."""
from __future__ import annotations

import http.client
import json
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

from scripts.collectors import egress


def _redact(text: str, token: str) -> str:
    return text.replace(token, '[REDACTED]') if token else text


def is_chat_writable(bot_token: str, chat_id: str) -> bool:
    """Return True if the bot can send messages into target chat (or private DM)."""
    cid = chat_id.strip()
    if not cid or not bot_token.strip():
        return False
    if not cid.startswith('-'):
        return True
    token = bot_token.strip()
    try:
        with egress.urlopen(f'https://api.telegram.org/bot{token}/getMe', timeout=15) as r:
            bot_id = json.loads(r.read().decode('utf-8'))['result']['id']
        url = f'https://api.telegram.org/bot{token}/getChatMember?chat_id={urllib.parse.quote(cid)}&user_id={bot_id}'
        with egress.urlopen(url, timeout=15) as r:
            cm = json.loads(r.read().decode('utf-8')).get('result') or {}
        status = cm.get('status')
        if status in {'creator', 'administrator'}:
            return cm.get('can_post_messages', True) is not False
        if status == 'member':
            return cm.get('can_send_messages', True) is not False
        return False
    except (OSError, urllib.error.URLError, json.JSONDecodeError, KeyError, TypeError, ValueError):
        return False


def _post_telegram(
    token: str,
    method: str,
    data: bytes,
    content_type: str,
    *,
    timeout: int = 30,
    attempts: int = 3,
) -> dict:
    """POST to Telegram Bot API with bounded retries on transient resets or 429/5xx."""
    req = urllib.request.Request(
        f'https://api.telegram.org/bot{token}/{method}',
        data=data,
        headers={'Content-Type': content_type},
        method='POST',
    )
    last_err: dict = {'ok': False, 'error_code': 500, 'description': 'UNKNOWN_TELEGRAM_ERROR'}
    for attempt in range(attempts):
        try:
            with egress.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode('utf-8'))
        except urllib.error.HTTPError as exc:
            body = _redact(exc.read().decode('utf-8', errors='ignore'), token)[:200]
            last_err = {'ok': False, 'error_code': exc.code, 'description': body}
            if exc.code not in {429, 500, 502, 503, 504} or attempt + 1 >= attempts:
                return last_err
        except (OSError, urllib.error.URLError, http.client.HTTPException, json.JSONDecodeError, ValueError) as exc:
            last_err = {'ok': False, 'error_code': 503, 'description': _redact(type(exc).__name__, token)}
            if attempt + 1 >= attempts:
                return last_err
        time.sleep(1.5 * (attempt + 1))
    return last_err


def send_telegram_message(bot_token: str, chat_id: str, html_text: str) -> dict:
    """Send an HTML Telegram message safely without leaking the bot token."""
    token = bot_token.strip()
    payload = json.dumps({
        'chat_id': chat_id,
        'text': html_text[:4096],
        'parse_mode': 'HTML',
        'disable_web_page_preview': True,
    }).encode('utf-8')
    return _post_telegram(token, 'sendMessage', payload, 'application/json', timeout=20)


def _build_multipart(fields: dict[str, str], files: list[tuple[str, Path]], content_type: str = 'image/png') -> tuple[bytes, str]:
    boundary = f'----ExamHub{uuid.uuid4().hex}'
    parts: list[bytes] = []
    for key, val in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{val}\r\n'.encode())
    for field_name, path in files:
        data = path.read_bytes()
        header = (
            f'--{boundary}\r\n'
            f'Content-Disposition: form-data; name="{field_name}"; filename="{path.name}"\r\n'
            f'Content-Type: {content_type}\r\n\r\n'
        ).encode()
        parts.append(header + data + b'\r\n')
    parts.append(f'--{boundary}--\r\n'.encode())
    return b''.join(parts), f'multipart/form-data; boundary={boundary}'


def send_telegram_document(bot_token: str, chat_id: str, doc_path: Path, caption_html: str) -> dict:
    """Upload and send an official PDF notice directly as a Telegram document."""
    token = bot_token.strip()
    body, ctype = _build_multipart(
        {'chat_id': chat_id, 'caption': caption_html[:1024], 'parse_mode': 'HTML'},
        [('document', doc_path)],
        content_type='application/pdf',
    )
    return _post_telegram(token, 'sendDocument', body, ctype, timeout=45)


def send_telegram_quiz_poll(
    bot_token: str,
    chat_id: str,
    question: str,
    options: list[str],
    correct_option_id: int,
    explanation: str = '',
) -> dict:
    """Send a Telegram native quiz poll for daily exam practice."""
    token = bot_token.strip()
    payload = json.dumps({
        'chat_id': chat_id,
        'question': question[:300],
        'options': [{'text': opt[:100]} for opt in options[:10]],
        'type': 'quiz',
        'correct_option_id': correct_option_id,
        'explanation': explanation[:200],
        'is_anonymous': True,
    }).encode('utf-8')
    return _post_telegram(token, 'sendPoll', payload, 'application/json', timeout=20)


def send_telegram_photo(bot_token: str, chat_id: str, photo_path: Path, caption_html: str) -> dict:
    """Upload and send a single PNG visual card with HTML caption."""
    token = bot_token.strip()
    body, ctype = _build_multipart(
        {'chat_id': chat_id, 'caption': caption_html[:1024], 'parse_mode': 'HTML'},
        [('photo', photo_path)],
    )
    return _post_telegram(token, 'sendPhoto', body, ctype, timeout=30)


def send_telegram_media_group(bot_token: str, chat_id: str, photo_paths: list[Path], caption_html: str) -> dict:
    """Send up to 10 PNG cards together as a single Telegram photo album."""
    token = bot_token.strip()
    batch = photo_paths[:10]
    if not batch:
        return {'ok': False, 'error_code': 400, 'description': 'NO_PHOTOS_PROVIDED'}
    media_entries = []
    files: list[tuple[str, Path]] = []
    for idx, path in enumerate(batch):
        attach_key = f'card_{idx}'
        entry: dict[str, str] = {'type': 'photo', 'media': f'attach://{attach_key}'}
        if idx == 0 and caption_html.strip():
            entry['caption'] = caption_html[:1024]
            entry['parse_mode'] = 'HTML'
        media_entries.append(entry)
        files.append((attach_key, path))

    body, ctype = _build_multipart(
        {'chat_id': chat_id, 'media': json.dumps(media_entries, ensure_ascii=False)},
        files,
    )
    return _post_telegram(token, 'sendMediaGroup', body, ctype, timeout=45)
