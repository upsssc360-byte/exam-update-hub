"""Offline static security and safety-gate tests for deploy-staging.yml."""
import json
import os
import re
import subprocess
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
        self.assertEqual(set(triggers.keys()), {'workflow_dispatch'})
        inputs = triggers['workflow_dispatch']['inputs']
        for name in ('provision_d1', 'enable_queue', 'cloudflare_queue_entitled',
                     'apply_migrations', 'sync_worker_secrets', 'deploy_worker', 'verify_telegram',
                     'verify_private_staging_send'):
            self.assertIs(inputs[name]['default'], False, name)
        self.assertNotIn("github.event_name == 'push'", self.raw)

    def test_d1_id_is_resolved_from_unique_exact_named_resource(self):
        script = ROOT / 'scripts' / 'staging' / 'resolve_d1.mjs'
        expected = '12345678-1234-4234-9234-123456789abc'  # inert fixture UUID
        other = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        staging = {'name': 'exam-update-hub-staging-db', 'uuid': expected}
        production = {'name': 'exam-update-hub-production-db', 'uuid': other}

        def resolve(data, configured=''):
            env = {**os.environ, 'STAGING_D1_DATABASE_ID': configured}
            return subprocess.run(['node', str(script)], input=json.dumps(data), text=True,
                                  capture_output=True, env=env, check=False)

        result = resolve([production, staging], expected.upper())
        self.assertEqual((result.returncode, result.stdout), (0, expected))
        self.assertEqual(resolve([production]).stdout, 'missing')
        for data, configured in [([production], other), ([staging], other),
                                 ([staging, staging], ''), ([{'name': staging['name'], 'uuid': 'bad'}], ''),
                                 ([staging], 'not-a-uuid'), ({'results': [staging]}, '')]:
            with self.subTest(data=data, configured=configured):
                self.assertNotEqual(resolve(data, configured).returncode, 0)
        self.assertIn('node scripts/staging/resolve_d1.mjs < /tmp/d1-list.json', self.raw)
        self.assertNotIn('Using STAGING_D1_DATABASE_ID variable.', self.raw)

    def test_staging_secrets_and_verification_destination_are_isolated(self):
        self.assertIn('INPUT_DEPLOY_WORKER === "true" && process.env.INPUT_SYNC_SECRETS !== "true"', self.raw)
        self.assertIn('stagingAdmin === productionAdmin || stagingBot === productionBot', self.raw)
        self.assertIn('secrets.STAGING_ADMIN_API_TOKEN', self.raw)
        self.assertIn('secrets.STAGING_TELEGRAM_BOT_TOKEN', self.raw)
        self.assertIn('base.toLowerCase() !== expected.toLowerCase()', self.raw)
        self.assertIn('redirect: "error"', self.raw)
        self.assertNotIn('triggers: { crons:', self.raw)
        sync = self.raw.split('      - name: Sync staging Worker runtime secrets securely via stdin', 1)[1]
        sync = sync.split('      - name: Deploy ONLY', 1)[0]
        self.assertNotIn('GEMINI_API_KEY', sync)
        self.assertNotIn('GROQ_API_KEY', sync)

    def test_preflight_fail_closed_before_any_mutating_steps(self):
        steps = self.data['jobs']['deploy-staging']['steps']
        preflight = next(step for step in steps if step.get('name', '').startswith('Validate required secrets'))
        script = preflight['run'].split("node -e '", 1)[1].rsplit("'", 1)[0]
        baseline = {
            'CLOUDFLARE_API_TOKEN': 'reference-cloud',
            'ADMIN_API_TOKEN': 'reference-admin',
            'TELEGRAM_EXAM_ALERT_BOT_TOKEN': 'reference-bot',
            'STAGING_ADMIN_API_TOKEN': 'separate-staging-admin',
            'STAGING_TELEGRAM_BOT_TOKEN': 'separate-staging-bot',
            'CLOUDFLARE_ACCOUNT_ID': 'fixture-account',
            'TELEGRAM_EXAM_CHAT_ID': '@examupdatehub1',
            'TELEGRAM_MONITOR_CHAT_ID': '-100123456',
            'INPUT_ENABLE_QUEUE': 'false', 'INPUT_QUEUE_ENTITLED': 'false',
            'INPUT_DEPLOY_WORKER': 'false', 'INPUT_SYNC_SECRETS': 'false',
        }

        def run(**override):
            env = {**os.environ, **baseline, **override}
            result = subprocess.run(['node', '-e', script], text=True, capture_output=True, env=env, check=False)
            for secret in ('reference-cloud', 'reference-admin', 'reference-bot',
                           'separate-staging-admin', 'separate-staging-bot'):
                self.assertNotIn(secret, result.stdout + result.stderr)
            return result.returncode

        self.assertEqual(run(), 0)
        self.assertEqual(run(INPUT_SYNC_SECRETS='true', INPUT_DEPLOY_WORKER='true'), 0)
        self.assertNotEqual(run(INPUT_DEPLOY_WORKER='true'), 0)
        self.assertNotEqual(run(INPUT_SYNC_SECRETS='true', STAGING_ADMIN_API_TOKEN='reference-admin'), 0)
        self.assertNotEqual(run(INPUT_SYNC_SECRETS='true', STAGING_TELEGRAM_BOT_TOKEN='reference-bot'), 0)
        self.assertNotEqual(run(INPUT_SYNC_SECRETS='true', STAGING_TELEGRAM_BOT_TOKEN=''), 0)
        self.assertNotEqual(run(INPUT_ENABLE_QUEUE='true'), 0)
        self.assertNotEqual(run(TELEGRAM_MONITOR_CHAT_ID='@examupdatehub1'), 0)
        self.assertNotEqual(run(TELEGRAM_EXAM_CHAT_ID='@other'), 0)

    def test_authenticated_staging_probe_rejects_unexpected_urls_and_redirects(self):
        steps = self.data['jobs']['deploy-staging']['steps']
        step = next(item for item in steps if item.get('name', '').startswith('Verify staging Dashboard'))
        script = step['run'].split("node -e '", 1)[1].rsplit("'", 1)[0]
        mock = """
        globalThis.fetch = async (url, init) => {
          if (init.redirect !== 'error') throw Error('redirect not blocked');
          if (!url.startsWith('https://exam-update-hub-staging-worker.example.workers.dev/')) throw Error('wrong host');
          if (url.endsWith('/api/admin/agents') && init.headers.Authorization !== 'Bearer fixture-staging-admin') throw Error('wrong bearer');
          return {ok:true,status:200,json:async()=>({agents:Array.from({length:14},()=>({}))})};
        };
        """
        expected = 'https://exam-update-hub-staging-worker.example.workers.dev'
        baseline = {**os.environ, 'DEPLOYED_URL': expected, 'FALLBACK_URL': expected,
                    'ADMIN_API_TOKEN': 'fixture-staging-admin'}

        def run(**override):
            return subprocess.run(['node', '-e', mock + script], text=True, capture_output=True,
                                  env={**baseline, **override}, check=False)

        self.assertEqual(run().returncode, 0)
        self.assertNotEqual(run(DEPLOYED_URL='https://attacker.example', FALLBACK_URL='https://attacker.example').returncode, 0)
        self.assertNotEqual(run(FALLBACK_URL='https://exam-update-hub-staging-worker.other.workers.dev').returncode, 0)
        self.assertNotEqual(run(FALLBACK_URL='').returncode, 0)
        self.assertNotEqual(run(ADMIN_API_TOKEN='').returncode, 0)
        self.assertNotEqual(run(DEPLOYED_URL=expected + '@attacker.example').returncode, 0)
        self.assertNotIn('fixture-staging-admin', run().stdout + run().stderr)

    def test_telegram_preflight_checks_membership_and_actual_post_permission(self):
        steps = self.data['jobs']['deploy-staging']['steps']
        telegram = next(step for step in steps if step.get('name', '').startswith('Verify Telegram bot identity'))
        script = telegram['run'].split("node -e '", 1)[1].rsplit("'", 1)[0]
        mock = """
        globalThis.fetch = async (url) => ({json: async () => {
          if (url.endsWith('/getMe')) return {ok:true,result:{id:42,username:'fixture'}};
          if (url.includes('/getChat?')) return {ok:true,result:{type:'supergroup'}};
          if (url.includes(encodeURIComponent('-100123456'))) return JSON.parse(process.env.MONITOR_FIXTURE);
          if (url.includes(encodeURIComponent('@examupdatehub1'))) return JSON.parse(process.env.CHANNEL_FIXTURE);
          throw Error('unexpected URL');
        }});
        """
        baseline = {**os.environ, 'TELEGRAM_EXAM_ALERT_BOT_TOKEN': 'fixture-secret',
                    'TELEGRAM_EXAM_CHAT_ID': '@examupdatehub1', 'TELEGRAM_MONITOR_CHAT_ID': '-100123456',
                    'MONITOR_FIXTURE': json.dumps({'ok': True, 'result': {'status': 'member'}}),
                    'CHANNEL_FIXTURE': json.dumps({'ok': True, 'result': {'status': 'administrator',
                                                                          'can_post_messages': True}})}

        def run(**override):
            return subprocess.run(['node', '-e', mock + script], text=True, capture_output=True,
                                  env={**baseline, **override}, check=False)

        self.assertEqual(run().returncode, 0)
        self.assertNotEqual(run(CHANNEL_FIXTURE=json.dumps({'ok': True, 'result': {'status': 'administrator',
                                                                                   'can_post_messages': False}})).returncode, 0)
        self.assertNotEqual(run(CHANNEL_FIXTURE=json.dumps({'ok': True, 'result': {'status': 'administrator'}})).returncode, 0)
        self.assertNotEqual(run(MONITOR_FIXTURE=json.dumps({'ok': False})).returncode, 0)
        self.assertNotEqual(run(MONITOR_FIXTURE=json.dumps({'ok': True, 'result': {'status': 'left'}})).returncode, 0)
        self.assertNotIn('fixture-secret', run().stdout + run().stderr)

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
