"""A browser's notification is encrypted as RFC 8291 says and signed as RFC 8292 says, so only that
browser reads it and only this gateway can send it."""

import importlib.util
import json
import os
import stat
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
HAS_CRYPTOGRAPHY = importlib.util.find_spec("cryptography") is not None


def _load_plugin():
    # As a package, as Hermes loads it: the plugin's modules import one another relatively.
    spec = importlib.util.spec_from_file_location(
        "usual_bot_webpush_crypto", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()
store, webpush = plugin.store, plugin.webpush

# RFC 8291, Appendix A.
PLAINTEXT = b"When I grow up, I want to be a watermelon"
SENDER_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
BROWSER_PUBLIC = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
SALT = "DGv6ra1nlYgDCS1FRnbzlw"
MESSAGE = (
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl"
    "7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
)


@unittest.skipUnless(HAS_CRYPTOGRAPHY, "needs cryptography, which Hermes has")
class WebPushCryptoTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        patcher = mock.patch.object(store, "_root", return_value=self.root)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_it_encrypts_the_rfcs_example_byte_for_byte(self):
        sent = webpush.encrypt(
            PLAINTEXT, BROWSER_PUBLIC, AUTH, salt=webpush.unb64url(SALT), private=webpush._private(SENDER_PRIVATE)
        )
        self.assertEqual(webpush.b64url(sent), MESSAGE)

    def test_the_browser_it_was_meant_for_opens_it(self):
        from fake_browser import Browser

        browser = Browser()
        keys = browser.subscription()["keys"]
        sent = webpush.encrypt(b'{"title":"Ada"}', keys["p256dh"], keys["auth"])
        self.assertEqual(browser.open(sent), b'{"title":"Ada"}')
        # Fresh salt and key every time.
        self.assertNotEqual(sent[:16], webpush.encrypt(b"x", keys["p256dh"], keys["auth"])[:16])

    def test_the_vapid_token_verifies_with_the_key_browsers_subscribe_with(self):
        from fake_browser import verify_vapid

        now = time.time()
        header = webpush.authorization("https://fcm.googleapis.com/fcm/send/abc:def?x=1", now)
        claims, key = verify_vapid(header)
        self.assertEqual(key, webpush.public_key())
        self.assertEqual(claims["aud"], "https://fcm.googleapis.com")
        self.assertGreater(claims["exp"], now)
        self.assertLessEqual(claims["exp"] - now, 24 * 3600)
        self.assertEqual(claims["sub"], webpush.SUBJECT)
        self.assertTrue(claims["sub"].startswith("https://"))

    def test_the_key_is_made_once_and_kept_private(self):
        first = webpush.public_key()
        self.assertEqual(len(webpush.unb64url(first)), 65)
        self.assertEqual(webpush.public_key(), first)
        mode = stat.S_IMODE(os.stat(self.root / "vapid.json").st_mode)
        self.assertEqual(mode, 0o600)
        self.assertNotIn("vapid", json.dumps(store.settings()))

    def test_a_browsers_subscription_is_checked(self):
        from fake_browser import Browser

        good = Browser().subscription()
        self.assertIsNone(webpush.check(good))
        self.assertIsNotNone(webpush.check(good | {"endpoint": "http://push.example.com/x"}))
        self.assertIsNotNone(webpush.check(good | {"keys": good["keys"] | {"auth": "AAAA"}}))
        self.assertIsNotNone(webpush.check(good | {"keys": good["keys"] | {"p256dh": "B" + "A" * 86}}))
        self.assertIsNotNone(webpush.check(good | {"keys": good["keys"] | {"p256dh": "not base64!"}}))
        self.assertIsNotNone(webpush.check({}))

    def test_the_longest_notification_fits_what_a_push_service_takes(self):
        from fake_browser import Browser

        browser = Browser()
        device = {"subscription": browser.subscription(), "gateway": "g" * 64}
        # A Bot's name is the one thing without a limit of its own.
        fields = {"title": "🦄" * 1000, "body": "🦄" * 240, "chat": "c" * 128, "kind": "message"}
        fields["prompt"] = "p" * 64
        text = webpush.payload(device, fields, "c" * 128)
        keys = device["subscription"]["keys"]
        self.assertLessEqual(len(webpush.encrypt(text, keys["p256dh"], keys["auth"])), webpush.LIMIT)
        self.assertEqual(json.loads(text)["chat"], "c" * 128)
        self.assertEqual(json.loads(text)["prompt"], "p" * 64)


if __name__ == "__main__":
    unittest.main()
