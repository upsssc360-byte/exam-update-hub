"""Static and execution checks of the legacy workflow's local safety hold."""
import os
import subprocess
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / '.github/workflows/collect-and-publish.yml'


class LegacyWorkflowSafetyTests(unittest.TestCase):
    def test_manual_only_dry_run_no_credentials(self):
        raw = WORKFLOW.read_text(encoding='utf-8')
        workflow = yaml.safe_load(raw)
        triggers = workflow.get('on', workflow.get(True))
        self.assertEqual(set(triggers), {'workflow_dispatch'})
        inputs = triggers['workflow_dispatch']['inputs']
        self.assertEqual(inputs['target']['default'], 'dry-run')
        self.assertEqual(inputs['target']['options'], ['dry-run'])
        self.assertIs(inputs['force_initial']['default'], False)
        self.assertNotIn('secrets.', raw)
        self.assertNotIn('vars.', raw)
        self.assertNotIn('schedule:', raw)
        self.assertIn('--target dry-run', raw)

    def test_input_guard_fails_closed_before_checkout(self):
        workflow = yaml.safe_load(WORKFLOW.read_text(encoding='utf-8'))
        steps = workflow['jobs']['collect-and-publish']['steps']
        self.assertEqual(steps[0]['name'], 'Fail closed on unsafe dispatch inputs')
        for target, force, success in [('dry-run', 'false', True), ('public', 'false', False),
                                       ('monitor', 'false', False), ('dry-run', 'true', False),
                                       ('', 'false', False), ('dry-run', '', False), ('dry-run', 'unknown', False)]:
            with self.subTest(target=target, force=force):
                env = {**os.environ, 'INPUT_TARGET': target, 'INPUT_FORCE_INITIAL': force}
                result = subprocess.run(['bash', '-e', '-c', steps[0]['run']], env=env,
                                        capture_output=True, text=True, check=False)
                self.assertEqual(result.returncode == 0, success)


if __name__ == '__main__':
    unittest.main()
