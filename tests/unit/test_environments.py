"""Offline synthetic tests for environment example and startup guard."""
import copy
import unittest
from pathlib import Path

from scripts.validate_environments import (
    parse_example,
    validate_example,
    validate_runtime,
)

ROOT = Path(__file__).resolve().parents[2]


class EnvironmentValidationTests(unittest.TestCase):
    def setUp(self):
        self.dev = parse_example((ROOT / 'config/environments/development.example.yaml').read_text())
        self.staging = parse_example((ROOT / 'config/environments/staging.example.yaml').read_text())
        self.prod = parse_example((ROOT / 'config/environments/production.example.yaml').read_text())

    def test_all_examples_pass_without_credentials(self):
        for name, config in [('development', self.dev), ('staging', self.staging), ('production', self.prod)]:
            validate_example(config, name)

    def test_missing_and_extra_fields_fail(self):
        for key in list(self.dev):
            cfg = copy.deepcopy(self.dev)
            del cfg[key]
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate_example(cfg, 'development')
        self.dev['unexpected'] = 'not permitted'
        with self.assertRaises(ValueError):
            validate_example(self.dev, 'development')

    def test_bad_name_or_cross_environment_config_fails(self):
        with self.assertRaises(ValueError):
            validate_example(self.dev, 'staging')
        with self.assertRaises(ValueError):
            validate_example(self.dev, 'dev')
        self.staging['resource_names'] = self.dev['resource_names']
        with self.assertRaises(ValueError):
            validate_example(self.staging, 'staging')

    def test_production_and_live_automation_cannot_be_enabled_in_examples(self):
        for key in ('deploy_enabled', 'monitoring_enabled'):
            cfg = copy.deepcopy(self.prod)
            cfg[key] = True
            with self.assertRaises(ValueError):
                validate_example(cfg, 'production')
        with self.assertRaisesRegex(ValueError, 'production is disabled'):
            validate_runtime('production', [], {})

    def test_rejects_secret_value_instead_of_expected_name(self):
        self.dev['future_secret_names'][0] = 'not-a-secret-name'
        with self.assertRaises(ValueError):
            validate_example(self.dev, 'development')

    def test_runtime_missing_placeholder_and_cross_environment_secrets(self):
        dev_name = 'EXAM_HUB_DEV_TELEGRAM_BOT_TOKEN'
        staging_name = 'EXAM_HUB_STAGING_TELEGRAM_BOT_TOKEN'
        with self.assertRaises(ValueError):
            validate_runtime('development', [dev_name], {})
        with self.assertRaises(ValueError):
            validate_runtime('development', [dev_name], {dev_name: 'change-me'})
        with self.assertRaises(ValueError):
            validate_runtime('production', [dev_name], {dev_name: 'any-value'})
        with self.assertRaises(ValueError):
            validate_runtime('staging', [dev_name], {dev_name: 'fixture'})
        with self.assertRaises(ValueError):
            validate_runtime('staging', [staging_name], {dev_name: 'fixture'})
        self.assertTrue(validate_runtime('development', [dev_name], {dev_name: 'fixture-value'}))

    def test_invalid_runtime_environment_is_rejected_without_fallback(self):
        for name in ('', 'dev', 'prod', 'Production', None):
            with self.subTest(name=name), self.assertRaises(ValueError):
                validate_runtime(name, [], {})

    def test_duplicate_yaml_keys_fail(self):
        with self.assertRaises(ValueError):
            parse_example('environment: development\nenvironment: production\n')

    def test_nonzero_budget_and_duplicate_names_fail(self):
        self.dev['monthly_budget_inr'] = 1
        with self.assertRaises(ValueError):
            validate_example(self.dev, 'development')
        self.prod['future_secret_names'][0] = self.prod['future_secret_names'][1]
        with self.assertRaises(ValueError):
            validate_example(self.prod, 'production')


if __name__ == '__main__':
    unittest.main()
