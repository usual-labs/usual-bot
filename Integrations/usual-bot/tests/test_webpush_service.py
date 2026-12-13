"""The whole way from a Bot's reply to a browser: a push service on 127.0.0.1 holds the browser's
private key, checks the gateway's VAPID signature and opens what the plugin posts."""

import importlib.util
import logging
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
HAS_CRYPTOGRAPHY = importlib.util.find_spec("cryptography") is not None


def _load_plugin():
    # As a package, as Hermes loads it: the plugin's modules import one another relatively.
    spec = importlib.util.spec_from_file_location(
        "usual_bot_webpush_service", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()
store, push, webpush = plugin.store, plugin.push, plugin.webpush


@unittest.skipUnless(HAS_CRYPTOGRAPHY, "needs cryptography, which Hermes has")
class PushServiceTests(unittest.TestCase):
    def setUp(self):
        from fake_browser import PushService

        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        patcher = mock.patch.object(store, "_root", return_value=Path(folder.name))
        patcher.start()
        self.addCleanup(patcher.stop)
        webpush._resting.clear()
        self.service = PushService()
        self.addCleanup(self.service.close)
        # The API takes only https endpoints; the plugin sends to whatever it was given.
        subscription = self.service.browser.subscription()
        store.put_device("web", {"platform": "web", "subscription": subscription, "gateway": "gw1"})
        store.set_names({"ada": "Ada"})

    def test_a_reply_reaches_the_browser_and_only_it_can_read_it(self):
        push.deliver("message", "{name}", "Done: the report is in your inbox.", "ada")
        self.assertEqual(self.service.problems, [])
        [shown] = self.service.received
        self.assertEqual(shown["title"], "Ada")
        self.assertEqual(shown["body"], "Done: the report is in your inbox.")
        self.assertEqual((shown["chat"], shown["kind"]), ("ada", "message"))
        self.assertEqual((shown["gateway"], shown["tag"]), ("gw1", "gw1/ada"))
        self.assertTrue(shown["sound"])
        self.assertIsInstance(shown["sent_at"], float)
        headers = self.service.headers[0]
        self.assertEqual((headers["Urgency"], headers["Content-Type"]), ("normal", "application/octet-stream"))

    def test_needs_you_is_urgent(self):
        push.deliver("needs_you", "{name} needs you", "Asks for a secret", "ada")
        self.assertEqual(self.service.problems, [])
        self.assertEqual(self.service.received[0]["title"], "Ada needs you")
        self.assertEqual(self.service.headers[0]["Urgency"], "high")

    def test_the_test_notification(self):
        self.assertEqual(push.send_test("web"), "sent")
        self.assertEqual(self.service.received[0]["kind"], "test")
        self.assertNotIn("tag", self.service.received[0])

    def test_a_subscription_the_service_says_is_gone_is_forgotten(self):
        self.service.status = 410
        with self.assertLogs(level=logging.INFO):
            push.deliver("message", "{name}", "hello", "ada")
        self.assertEqual(self.service.problems, [])
        self.assertNotIn("web", store.devices())

    def test_a_service_that_refuses_the_signature_keeps_the_browser(self):
        # As when the browser subscribed with another key: it subscribes again when the page next loads.
        self.service.status = 403
        with self.assertLogs(level=logging.WARNING):
            self.assertEqual(push.send_test("web"), "failed")
        self.assertIn("web", store.devices())


if __name__ == "__main__":
    unittest.main()
