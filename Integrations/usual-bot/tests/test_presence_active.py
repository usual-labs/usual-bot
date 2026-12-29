"""A chat left on screen on a device you aren't using (a Mac you walked away from) isn't being read:
it holds no push, doesn't count as read, and takes nothing down on your other devices. An app that
doesn't say whether you're using it keeps the old rule: a chat open is a chat read."""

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
    spec = importlib.util.spec_from_file_location(
        "usual_bot_presence_active", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()
store, push, relay = plugin.store, plugin.push, plugin.relay
DEVICE = {"relay": "https://push.example.com", "send_key": "k", "seal_key": base64.b64encode(bytes(32)).decode()}


class PresenceActiveTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.now = 1_000_000.0
        self.sent: list[str] = []
        self.cleared: list[tuple[list[str], str]] = []

        def send(pushes, route="send"):
            self.sent += [entry["device"] for _, entry in pushes]
            return {entry["device"]: "sent" for _, entry in pushes}

        for patcher in (
            mock.patch.object(store, "_root", return_value=Path(folder.name)),
            mock.patch.object(relay, "seal", lambda key, payload: json.dumps(payload)),
            mock.patch.object(relay, "send", send),
            mock.patch.object(push.time, "sleep", lambda seconds: None),
            mock.patch.object(time, "time", lambda: self.now),
            mock.patch.object(push, "_clear", lambda devices, chat: self.cleared.append((sorted(devices), chat))),
            # `read_on` clears on a thread; run it here.
            mock.patch.object(push.threading, "Thread", _Inline),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        for device_id in ("mac", "phone"):
            store.put_device(device_id, DEVICE)

    def deliver(self) -> list[str]:
        push.deliver("message", "{name}", "hello", "ada")
        return self.sent

    def test_a_chat_on_an_idle_mac_holds_nothing(self):
        push.present("mac", "ada", False)
        self.assertFalse(store.is_open("ada"))
        self.assertEqual(sorted(self.deliver()), ["mac", "phone"])

    def test_a_chat_on_a_mac_in_use_still_holds_the_push(self):
        push.present("mac", "ada", True)
        self.assertTrue(store.is_open("ada"))
        self.assertEqual(self.deliver(), [])

    def test_an_older_app_that_doesnt_say_still_holds_the_push(self):
        push.present("mac", "ada", None)
        self.assertTrue(store.is_open("ada"))
        self.assertEqual(self.deliver(), [])

    def test_a_chat_on_an_idle_mac_doesnt_count_as_read(self):
        since = self.now
        push.present("mac", "ada", False)
        self.assertFalse(store.read_since("ada", since))
        push.present("mac", "ada", True)
        self.assertTrue(store.read_since("ada", since))

    def test_a_chat_on_an_idle_mac_takes_down_nothing_elsewhere(self):
        store.note_told(["phone"], "ada")
        push.present("mac", "ada", False)
        self.assertEqual(self.cleared, [])
        push.present("mac", "ada", True)
        self.assertEqual(self.cleared, [(["phone"], "ada")])


    def test_a_mac_app_in_use_keeps_the_phone_waiting(self):
        """The Mac app isn't signed up for push: it tells you itself."""
        waited: list[int] = []
        with mock.patch.object(push.time, "sleep", waited.append):
            push.present("electron", "bo", True)
            self.deliver()
            self.assertEqual((waited, sorted(self.sent)), ([push.LATER], ["mac", "phone"]))
            # What a Bot says on the way to its reply reaches only the device you're using.
            push.deliver("message", "{name}", "on it", "ada", interim=True)
            self.assertEqual(len(self.sent), 2)

    def test_a_mac_app_in_use_and_read_there_leaves_the_phone_alone(self):
        push.present("electron", "bo", True)
        with mock.patch.object(push.time, "sleep", lambda _: push.present("electron", "ada", True)):
            self.assertEqual(self.deliver(), [])

    def test_a_mac_app_you_left_holds_nothing_back(self):
        push.present("phone", None, True)
        self.now += 60
        push.present("electron", "bo", True)
        self.now += store.PRESENCE_LIFETIME
        with mock.patch.object(push.time, "sleep", lambda _: self.assertEqual(self.sent, ["phone"])):
            self.assertEqual(sorted(self.deliver()), ["mac", "phone"])

    def test_the_phone_in_your_hand_hears_first_beside_a_mac_app(self):
        push.present("electron", "bo", True)
        push.present("phone", None, True)
        with mock.patch.object(push.time, "sleep", lambda _: self.assertEqual(self.sent, ["phone"])):
            self.deliver()


class _Inline:
    def __init__(self, target, args=(), daemon=None):
        self.target, self.args = target, args

    def start(self):
        self.target(*self.args)


if __name__ == "__main__":
    unittest.main()
