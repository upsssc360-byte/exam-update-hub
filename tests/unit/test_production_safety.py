"""Offline regression tests for fail-closed publication and folder boundaries."""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.collectors import pdf_renderer, run_pipeline


class ProductionSafetyTests(unittest.TestCase):
    def test_public_target_is_blocked_before_any_network_or_send(self):
        with patch.object(sys, 'argv', ['collector', '--mode', 'all', '--target', 'public']), \
             patch.object(run_pipeline, 'collect_official_portals') as sites, \
             patch.object(run_pipeline, 'send_telegram_message') as send:
            self.assertEqual(run_pipeline.main(), 2)
            sites.assert_not_called()
            send.assert_not_called()

    def test_admin_and_monitor_sends_are_blocked_before_network(self):
        for target in ('admin', 'monitor'):
            with self.subTest(target=target), \
                 patch.object(sys, 'argv', ['collector', '--target', target]), \
                 patch.object(run_pipeline, 'collect_official_portals') as sites:
                self.assertEqual(run_pipeline.main(), 2)
                sites.assert_not_called()

    def test_force_initial_is_blocked_for_every_target(self):
        with patch.object(sys, 'argv', ['collector', '--target', 'monitor', '--force-initial']), \
             patch.object(run_pipeline, 'collect_official_portals') as sites:
            self.assertEqual(run_pipeline.main(), 2)
            sites.assert_not_called()

    def test_missing_or_invalid_folder_fails_before_getting_drive_token(self):
        for folder in ('', "' or trashed=false", '../bad'):
            with self.subTest(folder=folder), \
                 patch.object(pdf_renderer, '_load_drive_access_token') as token:
                self.assertEqual(pdf_renderer.fetch_drive_epaper_cuttings(Path('unused'), sa_json='fixture', folder_id=folder), [])
                token.assert_not_called()

    def test_collector_cannot_self_approve(self):
        with self.assertRaises(ValueError):
            run_pipeline.sync_notices_to_worker('https://example.invalid', 'synthetic', [], auto_approve=True)

    def test_dry_run_does_not_write_database_download_pdfs_or_send(self):
        with tempfile.TemporaryDirectory() as tmp, \
             patch.object(sys, 'argv', ['collector', '--mode', 'sites', '--target', 'dry-run', '--out-dir', tmp]), \
             patch.object(run_pipeline, 'collect_official_portals', return_value=([], [])), \
             patch.object(run_pipeline, 'fetch_serper_court_and_exam_updates', return_value=[]), \
             patch.object(run_pipeline, 'fetch_spa_portal_updates_via_serper', return_value=[]), \
             patch.object(run_pipeline, 'fetch_official_x_updates_via_serper', return_value=[]), \
             patch.object(run_pipeline, 'fetch_sarkariresult_verified_updates', return_value=[]), \
             patch.object(run_pipeline, 'sync_notices_to_worker') as sync, \
             patch.object(run_pipeline, 'resolve_worker_url_from_cloudflare') as resolve, \
             patch.object(run_pipeline, '_try_download_official_pdf') as download, \
             patch.object(run_pipeline, 'send_telegram_message') as send:
            self.assertEqual(run_pipeline.main(), 0)
            sync.assert_not_called()
            resolve.assert_not_called()
            download.assert_not_called()
            send.assert_not_called()
