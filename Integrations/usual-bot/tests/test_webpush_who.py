"""Which browsers hear about a message, and when: a browser joins the staggered notifications, but
one you aren't using stays quiet while a Mac or iPhone is signed up, unless it asked to hear always."""

import base64
import importlib.util
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent


def _load_plugin():
    # As a package, as Hermes loads it: the plugin's modules import one another relatively.
    spec = importlib.util.spec_from_file_location(
        "usual_bot_webpush_who", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()
store, push, relay, webpush, prompts = plugin.store, plugin.push, plugin.relay, plugin.webpush, plugin.prompts
APPLE = {"relay": "https://push.example.com", "send_key": "k", "seal_key": base64.b64encode(bytes(32)).decode()}
BROWSER = {
    "platform": "web",
    "subscription": {"endpoint": "https://push.example.com/send/abc", "keys": {"p256dh": "p", "auth": "a"}},
}
WAIT = object()


class WhoHearsTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.now = 1_000_000.0
        self.log: list = []
        self.cleared: list[str] = []
        self.browser_fields: list[dict] = []
        self.meanwhile = lambda: None

        def relay_send(pushes, route="send"):
            if route == "clear":
                self.cleared.extend(entry["device"] for _, entry in pushes)
            else:
                self.log.extend(entry["device"] for _, entry in pushes)
            return {entry["device"]: "sent" for _, entry in pushes}

        def web_send(items, chat):
            self.log.extend(device_id for device_id, _, _ in items)
            self.browser_fields.extend(fields for _, _, fields in items)
            return {device_id: "sent" for device_id, _, _ in items}

        def sleep(seconds):
            self.now += seconds
            self.log.append(WAIT)
            self.meanwhile()

        for patcher in (
            mock.patch.object(store, "_root", return_value=Path(folder.name)),
            mock.patch.object(relay, "seal", lambda key, payload: json.dumps(payload)),
            mock.patch.object(relay, "send", relay_send),
            mock.patch.object(webpush, "send", web_send),
            mock.patch.object(push.time, "sleep", sleep),
            mock.patch.object(time, "time", lambda: self.now),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def devices(self, *names: str, always: bool = False) -> None:
        for name in names:
            store.put_device(name, BROWSER | {"always": always} if name.startswith("web") else APPLE)

    def deliver(self, chat: str = "ada", **options) -> list[list[str]]:
        """Who heard, round by round: straight away, then after the wait."""
        push.deliver("message", "{name}", "hello", chat, **options)
        rounds, current = [], []
        for entry in self.log:
            if entry is WAIT:
                rounds.append(sorted(current))
                current = []
            else:
                current.append(entry)
        return rounds + [sorted(current)]

    def test_a_browser_you_arent_using_stays_quiet_while_a_mac_or_iphone_is_signed_up(self):
        self.devices("mac", "web")
        self.assertEqual(self.deliver(), [["mac"]])

    def test_a_browser_hears_when_no_mac_or_iphone_is_signed_up(self):
        self.devices("web", "web2")
        self.assertEqual(self.deliver(), [["web", "web2"]])

    def test_a_browser_youre_using_hears_first_and_the_others_later(self):
        self.devices("mac", "phone", "web")
        store.set_open("web", None, active=True)
        self.assertEqual(self.deliver(), [["web"], ["mac", "phone"]])

    def test_once_you_stop_using_it_the_browser_is_quiet_again(self):
        self.devices("phone", "web")
        store.set_open("web", None, active=True)
        self.now += store.PRESENCE_LIFETIME
        self.assertEqual(self.deliver(), [["phone"]])

    def test_a_browser_that_asked_to_hear_always_waits_its_turn(self):
        self.devices("mac", "phone", "web", always=True)
        store.set_open("phone", None, active=True)
        self.assertEqual(self.deliver(), [["phone"], ["mac", "web"]])

    def test_reading_the_chat_before_the_wait_is_over_keeps_the_browser_quiet(self):
        self.devices("phone", "web", always=True)
        store.set_open("phone", None, active=True)
        self.meanwhile = lambda: store.set_open("phone", "ada", active=True)
        self.assertEqual(self.deliver(), [["phone"], []])

    def test_a_chat_open_in_a_browser_quiets_every_device(self):
        self.devices("mac", "web")
        store.set_open("web", "ada", active=True)
        self.assertEqual(self.deliver(), [[]])

    def test_a_browser_muting_the_chat_doesnt_hear_it(self):
        self.devices("web")
        store.put_device("web", {"muted": ["ada"]})
        self.assertEqual(self.deliver(), [[]])

    def test_what_a_bot_says_before_its_reply_reaches_a_browser_youre_using(self):
        self.devices("phone", "web")
        store.set_open("web", None, active=True)
        self.assertEqual(self.deliver(interim=True), [["web"]])
        self.assertTrue(self.browser_fields[0]["interim"])

    def test_a_browser_is_never_sent_a_clear(self):
        # Browsers forbid silent pushes: the page closes a chat's notifications itself.
        self.devices("phone", "web", always=True)
        self.assertEqual(self.deliver(), [["phone", "web"]])
        self.assertEqual(store.take_told("ada", "mac"), ["phone"])
        push._clear(["phone", "web"], "ada")
        self.assertEqual(self.cleared, ["phone"])
        self.assertEqual(store.owed_clears("web"), [])

    def test_a_settled_prompt_takes_down_only_apple_devices_notifications(self):
        self.devices("phone", "web", always=True)
        prompts.opened("p1", "ada")
        push.deliver("needs_you", "{name} needs you", "Asks for a secret", "ada", prompt="p1")
        self.assertEqual(prompts.settle("p1"), ("ada", ["phone"]))

    def test_what_a_browser_is_sent(self):
        self.devices("web")
        store.put_device("web", {"gateway": "gw1", "previews": False})
        store.set_names({"ada": "Ada"})
        prompts.opened("p2", "ada")
        push.deliver("needs_you", "{name} needs you", "Wants to run “ls”", "ada", prompt="p2")
        fields = self.browser_fields[0]
        self.assertEqual(fields["title"], "Ada needs you")
        self.assertEqual(fields["body"], "Open Usual Bot to answer.")
        self.assertEqual((fields["chat"], fields["kind"], fields["prompt"]), ("ada", "needs_you", "p2"))
        self.assertNotIn("read", fields)
        sent = json.loads(webpush.payload(store.devices()["web"], fields, "ada"))
        self.assertEqual((sent["gateway"], sent["tag"]), ("gw1", "gw1/ada"))
        self.assertEqual(json.loads(webpush.payload(BROWSER, fields, "room:r1"))["tag"], "room:r1")

    def test_the_test_notification_reaches_a_browser(self):
        self.devices("web")
        self.assertEqual(push.send_test("web"), "sent")
        self.assertEqual(self.browser_fields[0]["kind"], "test")


class PushServiceAnswerTests(unittest.TestCase):
    """What the browser's push service says back. Encrypting and posting are faked here; the
    integration test does them for real."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.now = 1_000_000.0
        self.answers: list = []  # (status, Retry-After)
        self.posted = 0

        def post(_request):
            self.posted += 1
            return self.answers.pop(0)

        for patcher in (
            mock.patch.object(store, "_root", return_value=Path(folder.name)),
            mock.patch.object(webpush, "_request", lambda device, text, urgency: None),
            mock.patch.object(webpush, "_post", post),
            mock.patch.object(time, "time", lambda: self.now),
            mock.patch.object(webpush, "logger"),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        webpush._resting.clear()
        store.put_device("web", BROWSER)

    def send(self, status: int, retry_after=None) -> str:
        self.answers.append((status, retry_after))
        fates = webpush.send([("web", store.devices()["web"], {"title": "Ada", "kind": "message"})], "ada")
        push._forget_gone(fates)
        return fates["web"]

    def test_accepted_is_sent(self):
        self.assertEqual(self.send(201), "sent")

    def test_a_subscription_thats_gone_drops_the_browser(self):
        self.assertEqual(self.send(410), "gone")
        self.assertNotIn("web", store.devices())

    def test_not_found_drops_it_too(self):
        self.assertEqual(self.send(404), "gone")
        self.assertNotIn("web", store.devices())

    def test_too_big_keeps_the_browser(self):
        self.assertEqual(self.send(413), "too_big")
        self.assertIn("web", store.devices())

    def test_too_many_waits_as_long_as_the_service_asks(self):
        self.assertEqual(self.send(429, "120"), "later")
        self.now += 60
        self.answers.append((201, None))
        fates = webpush.send([("web", store.devices()["web"], {"title": "Ada"})], "ada")
        self.assertEqual((fates["web"], self.posted), ("later", 1))
        self.now += 61
        self.assertEqual(webpush.send([("web", store.devices()["web"], {"title": "Ada"})], "ada")["web"], "sent")
        self.assertIn("web", store.devices())

    def test_too_many_without_saying_how_long_waits_a_minute(self):
        self.send(429)
        self.now += webpush._BACKOFF + 1
        self.assertEqual(self.send(201), "sent")

    def test_an_unreachable_service_fails_and_keeps_the_browser(self):
        def unreachable(_request):
            raise OSError("no route")

        with mock.patch.object(webpush, "_post", unreachable):
            fates = webpush.send([("web", store.devices()["web"], {"title": "Ada"})], "ada")
        self.assertEqual(fates["web"], "failed")
        self.assertIn("web", store.devices())



class ForgottenBrowserTests(unittest.TestCase):
    """Only the page has a browser's name and choices, so only it brings back a browser this gateway
    forgot; the service worker's renewal and a choice saved meanwhile are told to sign up again."""

    SUBSCRIPTION = {"endpoint": "https://push.example.com/send/abc", "keys": {"p256dh": "P", "auth": "A"}}

    def test_the_page_signs_a_new_browser_up(self):
        self.assertFalse(webpush.forgotten({"subscription": self.SUBSCRIPTION, "gateway": "gw"}, None))

    def test_the_workers_renewal_doesnt_bring_back_a_forgotten_browser(self):
        self.assertTrue(webpush.forgotten({"subscription": self.SUBSCRIPTION}, None))
        self.assertFalse(webpush.forgotten({"subscription": self.SUBSCRIPTION}, {"platform": "web"}))

    def test_choices_for_a_forgotten_browser_ask_for_the_page(self):
        self.assertTrue(webpush.forgotten({"previews": False, "always": False}, None))
        self.assertFalse(webpush.forgotten({"previews": False, "always": False}, {"platform": "web"}))

    def test_a_mac_or_iphone_is_left_to_the_relay_rules(self):
        self.assertFalse(webpush.forgotten({"relay": "https://push.example.com", "previews": True}, None))

if __name__ == "__main__":
    unittest.main()
