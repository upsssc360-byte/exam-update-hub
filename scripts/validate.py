#!/usr/bin/env python3
"""Offline structural checks; not a substitute for a full security audit."""
import json
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

import yaml

ROOT = Path(__file__).resolve().parents[1]
EXCLUDE = {'.git', 'node_modules', 'dist', 'coverage', '.wrangler', '.venv'}
SOURCE_FIELDS = {
    'source_id', 'organization', 'category', 'official_homepage', 'recruitment_url',
    'notification_url', 'admit_card_url', 'result_url', 'answer_key_url', 'priority',
    'monitoring_interval', 'parser_type', 'enabled', 'last_checked', 'notes',
}
NEWSPAPER_FIELDS = {
    'newspaper_id', 'newspaper_name', 'official_website', 'authorized_feed_or_source',
    'language', 'relevant_sections', 'copyright_policy', 'enabled',
}
errors = []


def files_under(root):
    return [p for p in root.rglob('*') if p.is_file() and not EXCLUDE.intersection(p.parts)]


def fail(path, message):
    errors.append(f'{path.relative_to(ROOT)}: {message}')


def anchors(path):
    counts = {}
    found = set()
    for line in path.read_text(encoding='utf-8').splitlines():
        match = re.match(r'^#{1,6}\s+(.+?)\s*#*$', line)
        if not match:
            continue
        title = re.sub(r'[`*_~]', '', match.group(1)).lower()
        slug = re.sub(r'[^\w\- ]', '', title).replace(' ', '-')
        count = counts.get(slug, 0)
        counts[slug] = count + 1
        found.add(slug + (f'-{count}' if count else ''))
    return found


all_files = files_under(ROOT)
for path in all_files:
    rel = path.relative_to(ROOT)
    try:
        if path.suffix in {'.yaml', '.yml'}:
            yaml.safe_load(path.read_text(encoding='utf-8'))
        if path.suffix == '.json':
            json.loads(path.read_text(encoding='utf-8'))
        if path.suffix == '.jsonc':
            # Phase 0 JSONC only uses full-line comments, not inline comments.
            text = '\n'.join(line for line in path.read_text(encoding='utf-8').splitlines()
                             if not line.lstrip().startswith('//'))
            json.loads(text)
        if path.suffix == '.md':
            text = path.read_text(encoding='utf-8')
            for raw in re.findall(r'(?<!!)\[[^\]]+\]\(([^)]+)\)', text):
                link = raw.split(' ', 1)[0]
                parts = urlsplit(link)
                if parts.scheme or parts.netloc:
                    continue
                target = (path.parent / unquote(parts.path)).resolve() if parts.path else path
                if not target.is_relative_to(ROOT) or not target.exists():
                    fail(path, f'broken local link {link}')
                elif (parts.fragment and target.is_file() and target.suffix == '.md'
                      and unquote(parts.fragment).lower() not in anchors(target)):
                    fail(path, f'broken local anchor {link}')
        if path.suffix in {'.py', '.md', '.json', '.jsonc', '.yaml', '.yml', '.ts', '.tsx', '.css', '.html', '.txt'} or rel.name in {'.env.example', '.gitignore', 'LICENSE'}:
            text = path.read_text(encoding='utf-8')
            patterns = [
                r'gh' + r'p_[A-Za-z0-9]{30,}',
                r'github_' + r'pat_[A-Za-z0-9_]{30,}',
                r'\b\d{8,12}:' + r'AA[A-Za-z0-9_-]{30,}\b',
                r'-----BEGIN ' + r'(?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
            ]
            for pattern in patterns:
                if re.search(pattern, text):
                    fail(path, 'possible credential detected (value redacted)')
    except (OSError, UnicodeError, ValueError, yaml.YAMLError):
        # Parser errors can include source lines: do not echo possible credentials.
        fail(path, 'parse error (details redacted)')

for name, key, required in [
    ('source_registry.example.yaml', 'sources', SOURCE_FIELDS),
    ('newspaper_sources.example.yaml', 'newspapers', NEWSPAPER_FIELDS),
]:
    path = ROOT / 'config' / name
    try:
        data = yaml.safe_load(path.read_text(encoding='utf-8'))
        for item in data[key]:
            missing = required - item.keys()
            if missing:
                fail(path, f'missing required fields: {sorted(missing)}')
            if item.get('enabled') is not False:
                fail(path, 'example sources must remain disabled')
    except (KeyError, TypeError, yaml.YAMLError):
        fail(path, 'invalid registry (details redacted)')

if errors:
    print('\n'.join(errors))
    raise SystemExit(1)
print(f'PASS: validated {len(all_files)} files; YAML, JSON/JSONC, local Markdown links/anchors, registry fields and basic credential patterns.')
print('External URLs, image contents, binary files, Git history and comprehensive secret detection are not checked.')
