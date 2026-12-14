"""Offline static security and safety-gate tests for deploy-staging.yml."""
import re
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW_PATH = ROOT / '.github' / 'workflows' / 'deploy-staging.yml'


class DeployStagingWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.raw = WORKFLOW_PATH.read_text(encoding='utf-8')
        self.data = yaml.safe_load(self.raw)

    def test_safe_triggers_and_queue_defaults(self):
        triggers = self.data.get('on', self.data.get(True))
        self.assertIsInstance(triggers, dict)
        self.assertEqual(set(triggers.keys()), {'push', 'workflow_dispatch'})
        self.assertEqual(triggers['push']['branches'], ['feat/phase-2-central-backend'])
        inputs = triggers['workflow_dispatch']['inputs']
        self.assertIs(inputs['provision_d1']['default'], True)
        self.assertIs(inputs['enable_queue']['default'], False)
        self.assertIs(inputs['cloudflare_queue_entitled']['default'], False)

    def test_permissions_environment_and_concurrency_gates(self):
        self.assertEqual(self.data['permissions'], {'contents': 'read'})
        self.assertEqual(self.data['concurrency']['group'], 'deploy-staging')
        self.assertIs(self.data['concurrency']['cancel-in-progress'], False)
        job = self.data['jobs']['deploy-staging']
        self.assertEqual(job['environment'], 'staging')
        self.assertEqual(job['env']['CLOUDFLARE_API_TOKEN'], '${{ secrets.CLOUDFLARE_API_TOKEN }}')
        self.assertEqual(job['env']['CLOUDFLARE_ACCOUNT_ID'], '${{ vars.CLOUDFLARE_ACCOUNT_ID }}')

    def test_actions_pinned_and_forbidden_patterns_absent(self):
        steps = self.data['jobs']['deploy-staging']['steps']
        for step in steps:
            if 'uses' in step:
                self.assertRegex(step['uses'], r'^[^@]+@[0-9a-f]{40}$')
        for forbidden in (
            'CLOUDFLARE_GLOBAL_API_KEY',
            'GH_PERSONAL_ACCESS_TOKEN',
            'sendMessage',
            '--env production',
        ):
            self.assertNotIn(forbidden, self.raw)

    def test_staging_only_wrangler_commands_assets_and_cleanup(self):
        self.assertIn('wrangler d1 migrations apply exam-update-hub-staging-db --env staging --remote', self.raw)
        self.assertIn('secret", "bulk", "--env", "staging"', self.raw)
        self.assertIn('wrangler deploy --env staging', self.raw)
        self.assertIn('../dashboard/dist', self.raw)
        self.assertIn('rm -f apps/cloudflare/wrangler.jsonc', self.raw)
        self.assertTrue(re.search(r'^\s*if:\s*always\(\)\s*$', self.raw, re.MULTILINE))
