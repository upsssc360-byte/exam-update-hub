"""Offline regression tests for fail-closed publication and folder boundaries."""
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

from scripts.collectors import court_and_news, pdf_renderer, run_pipeline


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

    def test_valid_looking_folder_still_cannot_access_drive_without_acl_implementation(self):
        with patch.object(pdf_renderer, '_load_drive_access_token') as token, \
             patch('urllib.request.urlopen') as request:
            self.assertEqual(pdf_renderer.fetch_drive_epaper_cuttings(Path('unused'), sa_json='fixture', folder_id='valid_folder_123'), [])
            token.assert_not_called()
            request.assert_not_called()

    def test_collector_cannot_self_approve(self):
        with self.assertRaises(ValueError):
            run_pipeline.sync_notices_to_worker('https://example.invalid', 'synthetic', [], auto_approve=True)

    def test_gnews_429_circuits_only_optional_provider_for_current_run(self):
        err = urllib.error.HTTPError('https://gnews.invalid/', 429, 'rate limited', {}, None)
        with patch.object(court_and_news, '_GNEWS_RATE_LIMITED', False), \
             patch('urllib.request.urlopen', side_effect=err) as request:
            self.assertEqual(court_and_news.fetch_gnews_student_items('synthetic'), [])
            self.assertEqual(court_and_news.fetch_gnews_student_items('synthetic', lang='hi'), [])
            self.assertEqual(request.call_count, 1)

    def test_morning_dry_run_skips_optional_provider_calls(self):
        with patch.object(sys, 'argv', ['collector', '--mode', 'morning', '--target', 'dry-run']), \
             patch.object(run_pipeline, 'fetch_pib_rss', return_value=[]) as pib, \
             patch.object(run_pipeline, 'fetch_gnews_student_items') as gnews, \
             patch.object(run_pipeline, 'fetch_jagranjosh_student_news') as serper, \
             patch.object(run_pipeline, 'sync_notices_to_worker') as sync:
            self.assertEqual(run_pipeline.main(), 0)
            self.assertEqual(pib.call_count, 2)
            gnews.assert_not_called()
            serper.assert_not_called()
            sync.assert_not_called()

    def test_dry_run_does_not_write_database_download_pdfs_or_send(self):
        with tempfile.TemporaryDirectory() as tmp, \
             patch.object(sys, 'argv', ['collector', '--mode', 'sites', '--target', 'dry-run', '--out-dir', tmp]), \
             patch.object(run_pipeline, 'collect_official_portals', return_value=([], [])), \
             patch.object(run_pipeline, 'fetch_serper_court_and_exam_updates', return_value=[]) as paid_search, \
             patch.object(run_pipeline, 'fetch_spa_portal_updates_via_serper', return_value=[]), \
             patch.object(run_pipeline, 'fetch_official_x_updates_via_serper', return_value=[]), \
             patch.object(run_pipeline, 'fetch_sarkariresult_verified_updates', return_value=[]), \
             patch.object(run_pipeline, 'sync_notices_to_worker') as sync, \
             patch.object(run_pipeline, 'resolve_worker_url_from_cloudflare') as resolve, \
             patch.object(run_pipeline, '_try_download_official_pdf') as download, \
             patch.object(run_pipeline, 'send_telegram_message') as send:
            self.assertEqual(run_pipeline.main(), 0)
            paid_search.assert_not_called()
            sync.assert_not_called()
            resolve.assert_not_called()
            download.assert_not_called()
            send.assert_not_called()
