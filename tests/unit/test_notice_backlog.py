from datetime import UTC, datetime
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from scripts import publish_pdf_notice as publisher


class NoticeBacklogTests(unittest.TestCase):
    def test_freshness_uses_original_discovery_time(self):
        observed = datetime(2026, 12, 25, 20, 0, tzinfo=UTC)
        self.assertTrue(publisher.is_listing_date_fresh('2026-12-26', observed))
        self.assertFalse(publisher.is_listing_date_fresh('2026-12-20', observed))
        self.assertTrue(publisher.is_stale_pre_today('Notice dated 20/12/2026', '', reference=observed)[0])

    def test_queued_pdf_is_sent_as_document_even_without_preview(self):
        summary = SimpleNamespace(skip=False, notice_date=None, headline='Notice', used_ai=False)
        argv = ['publisher', '--org', 'UPPSC', '--title', 'Notice',
                '--pdf-url', 'https://uppsc.up.nic.in/notice.pdf',
                '--listed-date', '2020-01-01', '--notice-id', 'n_test',
                '--observed-at', '2020-01-01T10:00:00Z']
        with (patch('sys.argv', argv),
              patch.dict('os.environ', {'TELEGRAM_EXAM_ALERT_BOT_TOKEN': 'test'}),
              patch.object(publisher, '_download_official_pdf', return_value=(b'%PDF-test', '')),
              patch.object(publisher, '_is_pdf_metadata_stale', return_value=(False, '')),
              patch.object(publisher, 'extract_pdf_text', return_value='Notice text'),
              patch.object(publisher, 'render_pdf_first_page', return_value=None),
              patch.object(publisher, 'summarize_notice', return_value=summary),
              patch.object(publisher, 'build_frontpage_caption', return_value='Caption'),
              patch.object(publisher, 'send_telegram_document', return_value={'ok': True, 'result': {'message_id': 42}}) as send,
              patch.object(publisher, '_notify_worker_published') as notify,
              patch.object(publisher, '_save_deadline_to_d1')):
            self.assertEqual(publisher.main(), 0)
            send.assert_called_once()
            self.assertEqual(notify.call_args.kwargs['telegram_message_id'], '42')
