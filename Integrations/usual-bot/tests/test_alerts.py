"""A chat's notification level and mute, kept for every device: which pushes they let through."""

import base64
import importlib.util
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import store  # noqa: E402  (by path: the plugin's folder name isn't a package name)

ROOT = Path(__file__).resolve().parent.parent
DEVICE = {"relay": "https://push.example.com", "send_key": "k", "seal_key": base64.b64encode(bytes(32)).decode()}


def _load_plugin():
    # As a package, as Hermes loads it: the plugin's modules import one another relatively.
    spec = importlib.util.spec_from_file_location(
        "usual_bot_alerts", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()


class AlertsTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        patcher = mock.patch.object(store, "_root", return_value=Path(folder.name))
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_a_chat_nobody_set_lets_everything_through(self):
        self.assertTrue(store.allows("ada", "message"))
        self.assertTrue(store.allows("ada", "needs_you"))
        self.assertEqual(store.alerts(), {})

    def test_only_when_it_needs_you_lets_through_prompts_and_failures(self):
        store.put_alerts("ada", {"level": "needs_you"})
        self.assertFalse(store.allows("ada", "message"))
        self.assertTrue(store.allows("ada", "needs_you"))
        self.assertTrue(store.allows("ada", "failed"))
        self.assertTrue(store.allows("grace", "message"))

    def test_nothing_lets_nothing_through_but_a_test(self):
        store.put_alerts("room:design", {"level": "none"})
        self.assertFalse(store.allows("room:design", "needs_you"))
        self.assertTrue(store.allows("room:design", "test"))

    def test_a_mute_holds_until_it_ends(self):
        store.put_alerts("ada", {"level": "all", "muted": True, "until": time.time() + 60})
        self.assertFalse(store.allows("ada", "needs_you"))
        with mock.patch.object(store.time, "time", return_value=time.time() + 120):
            self.assertTrue(store.allows("ada", "needs_you"))
            self.assertEqual(store.alerts(), {})

    def test_a_mute_without_an_end_holds_until_turned_off(self):
        store.put_alerts("ada", {"muted": True})
        self.assertFalse(store.allows("ada", "message"))
        self.assertEqual(store.alerts()["ada"], {"level": "all", "muted": True, "until": None})
        store.put_alerts("ada", {"level": "all", "muted": False})
        self.assertTrue(store.allows("ada", "message"))
        self.assertEqual(store.alerts(), {})

    def test_an_unknown_level_counts_as_all(self):
        self.assertEqual(store.put_alerts("ada", {"level": "loud"}), {"level": "all", "muted": False, "until": None})
        self.assertTrue(store.allows("ada", "message"))

    def test_devices_stay_when_levels_change(self):
        store.put_device("phone", {"relay": "https://push.example.com", "send_key": "k", "seal_key": "s"})
        store.put_alerts("ada", {"level": "none"})
        self.assertIn("phone", store.devices())


class DeliverTests(unittest.TestCase):
    """The level and mute hold for every device, before any of them hears."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for patcher in (
            mock.patch.object(plugin.store, "_root", return_value=Path(folder.name)),
            mock.patch.object(plugin.relay, "seal", lambda key, payload: json.dumps(payload)),
            mock.patch.object(plugin.push, "LATER", 0),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        plugin.store.put_device("mac", DEVICE)
        plugin.store.put_device("phone", DEVICE)
        self.sent: list[dict] = []

    def deliver(self, kind: str, chat: str = "ada") -> list[str]:
        def send(pushes, route="send"):
            entries = [entry for _, entry in pushes]
            self.sent += entries
            return {entry["device"]: "sent" for entry in entries}

        self.sent = []
        with mock.patch.object(plugin.relay, "send", send):
            plugin.push.deliver(kind, "{name}", "hello", chat)
        return sorted(entry["device"] for entry in self.sent)

    def test_nothing_reaches_no_device(self):
        plugin.store.put_alerts("ada", {"level": "none"})
        self.assertEqual(self.deliver("needs_you"), [])
        self.assertEqual(self.deliver("message", "grace"), ["mac", "phone"])

    def test_only_when_it_needs_you_skips_messages(self):
        plugin.store.put_alerts("ada", {"level": "needs_you"})
        self.assertEqual(self.deliver("message"), [])
        self.assertEqual(self.deliver("needs_you"), ["mac", "phone"])


if __name__ == "__main__":
    unittest.main()
