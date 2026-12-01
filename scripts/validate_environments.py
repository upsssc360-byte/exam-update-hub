#!/usr/bin/env python3
"""Offline Phase 1 example validation and future startup guard; never prints values."""
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
SUFFIX = {'development': 'dev', 'staging': 'staging', 'production': 'prod'}
SECRET_KINDS = {
    'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHANNEL_ID', 'GOOGLE_OAUTH_CLIENT_SECRET',
    'GOOGLE_DRIVE_FOLDER_ID', 'CLOUDFLARE_API_TOKEN', 'AI_API_KEY',
}
FIELDS = {
    'environment', 'resource_prefix', 'deploy_enabled', 'monitoring_enabled',
    'monthly_budget_inr', 'quota_warning_percent', 'quota_pause_percent',
    'resource_names', 'required_secrets', 'future_secret_names',
}


class UniqueLoader(yaml.SafeLoader):
    """Reject duplicate mappings rather than silently taking the last value."""


def unique_mapping(loader, node, deep=False):
    result = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if not isinstance(key, str) or key in result:
            raise ValueError('duplicate or non-string configuration key')
        result[key] = loader.construct_object(value_node, deep=deep)
    return result


UniqueLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, unique_mapping)


def parse_example(text):
    try:
        return yaml.load(text, Loader=UniqueLoader)
    except (yaml.YAMLError, ValueError) as exc:
        raise ValueError('invalid YAML or duplicate key') from exc


def validate_example(cfg, expected_env):
    """Strictly validate disabled examples; this does not provision resources."""
    if expected_env not in SUFFIX or not isinstance(cfg, dict) or set(cfg) != FIELDS:
        raise ValueError('invalid environment or configuration fields')
    if cfg['environment'] != expected_env:
        raise ValueError('environment mismatch')
    prefix = f'exam-update-hub-{SUFFIX[expected_env]}'
    if cfg['resource_prefix'] != prefix:
        raise ValueError('environment resource prefix mismatch')
    expected_resources = {
        'worker': f'{prefix}-worker', 'database': f'{prefix}-db',
        'bucket': f'{prefix}-objects', 'queue': f'{prefix}-jobs',
    }
    if cfg['resource_names'] != expected_resources:
        raise ValueError('resource names must be environment-specific planned names')
    if cfg['deploy_enabled'] is not False or cfg['monitoring_enabled'] is not False:
        raise ValueError('Phase 1 examples must remain disabled')
    if type(cfg['monthly_budget_inr']) is not int or cfg['monthly_budget_inr'] != 0:
        raise ValueError('Phase 1 monthly budget must be zero')
    if cfg['quota_warning_percent'] != 70 or cfg['quota_pause_percent'] != 85:
        raise ValueError('unexpected warning or pause threshold')
    if type(cfg['quota_warning_percent']) is not int or type(cfg['quota_pause_percent']) is not int:
        raise ValueError('quota thresholds must be integers')
    if cfg['required_secrets'] != []:
        raise ValueError('no live secrets are required in Phase 1 examples')
    expected_names = {f'EXAM_HUB_{SUFFIX[expected_env].upper()}_{kind}' for kind in SECRET_KINDS}
    names = cfg['future_secret_names']
    if not isinstance(names, list) or len(names) != len(expected_names) or set(names) != expected_names:
        raise ValueError('invalid future secret names or secret values in example')


def validate_runtime(env_name, required_names, bindings):
    """Opt-in helper for future startup; not yet wired into the Worker or a deployment.

    Values must be supplied from the selected environment's isolated secret store.
    Do not print values. Production remains unconditionally disabled in Phase 1.
    """
    if env_name not in SUFFIX:
        raise ValueError('explicit valid environment is required')
    if env_name == 'production':
        raise ValueError('production is disabled in Phase 1')
    if not isinstance(required_names, (list, tuple)) or not isinstance(bindings, dict):
        raise TypeError('invalid secret input')
    prefix = f'EXAM_HUB_{SUFFIX[env_name].upper()}_'
    allowed_names = {prefix + kind for kind in SECRET_KINDS}
    if len(set(required_names)) != len(required_names) or any(name not in allowed_names for name in required_names):
        raise ValueError('invalid or cross-environment secret name')
    placeholders = ('placeholder', 'change-me', 'changeme', 'replace-me', 'example', '${', '<')
    for name in required_names:
        value = bindings.get(name)
        if not isinstance(value, str) or not value.strip():
            raise ValueError('required secret missing')
        if any(marker in value.strip().lower() for marker in placeholders):
            raise ValueError('placeholder secret rejected')
    return True


def main():
    try:
        for env in SUFFIX:
            path = ROOT / 'config' / 'environments' / f'{env}.example.yaml'
            validate_example(parse_example(path.read_text(encoding='utf-8')), env)
    except (OSError, ValueError, TypeError) as exc:
        print(f'FAIL: environment examples invalid: {exc}', file=sys.stderr)
        return 1
    print('PASS: 3 disabled environment examples validated; no resources provisioned.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
