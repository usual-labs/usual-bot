"""A Bot calling one of Hermes Mobile's phone tools wakes the devices that gave it Phone access."""

import base64
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent


def _load_plugin():
    # As a package, as Hermes loads it: the plugin's modules import one another relatively.
    spec = importlib.util.spec_from_file_location(
        "usual_bot_phone", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()
store, phone, relay = plugin.store, plugin.phone, plugin.relay
DEVICE = {"relay": "https://push.example.com", "send_key": "k", "seal_key": base64.b64encode(bytes(32)).decode()}


class _Now:
    """Inline: the wake runs on the hook's thread, so a test sees its pushes at once."""

    def __init__(self, target, args=(), daemon=None):
        self.target, self.args = target, args

    def start(self):
        self.target(*self.args)


class PhoneWakeTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.bot = "default"
        self.clock = 1000.0
        self.sent: list[tuple[str, dict]] = []

        def send(pushes, route="send"):
            self.sent += [(route, entry) for _, entry in pushes]
            return {entry["device"]: "sent" for _, entry in pushes}

        for patcher in (
            mock.patch.object(store, "_root", return_value=Path(folder.name)),
            mock.patch.object(relay, "seal", lambda key, payload: json.dumps(payload)),
            mock.patch.object(relay, "send", send),
            mock.patch.object(phone, "bot", lambda: self.bot),
            mock.patch.object(phone, "threading", SimpleNamespace(Thread=_Now)),
            mock.patch.object(phone.time, "monotonic", lambda: self.clock),
            mock.patch.dict(phone._woken, clear=True),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        store.put_device("phone", DEVICE | {"phone": True}, "default")
        store.put_device("mac", DEVICE)

    def woken(self) -> dict[str, dict]:
        """Each woken device's sealed body, and forgets them."""
        woken = {entry["device"]: json.loads(entry["sealed"]) for route, entry in self.sent if route == "clear"}
        self.assertTrue(all(route == "clear" for route, _ in self.sent))
        self.sent = []
        return woken

    def test_a_phone_tool_wakes_the_devices_with_phone_access(self):
        plugin._before_tool(tool_name="mobile_calendar_events")
        self.assertEqual(self.woken(), {"phone": {"kind": "phone", "profile": "default"}})

    def test_the_wake_carries_the_gateway_tag_like_the_other_silent_pushes(self):
        store.put_device("phone", {"gateway": "g1"})
        plugin._before_tool(tool_name="mobile_location")
        self.assertEqual(self.woken()["phone"], {"kind": "phone", "profile": "default", "gateway": "g1"})

    def test_other_tools_wake_nothing(self):
        for name in ("mobile_devices", "mobile_request_result", "web_search", "terminal", "", "mobile"):
            plugin._before_tool(tool_name=name)
        self.assertEqual(self.woken(), {})

    def test_only_devices_that_gave_this_bot_phone_access(self):
        store.put_device("ipad", DEVICE | {"phone": True}, "work")
        store.put_device("old", DEVICE | {"phone": False}, "default")
        plugin._before_tool(tool_name="mobile_reminders_list")
        self.assertEqual(set(self.woken()), {"phone"})
        self.bot = "work"
        plugin._before_tool(tool_name="mobile_reminders_list")
        self.assertEqual(self.woken(), {"ipad": {"kind": "phone", "profile": "work"}})

    def test_turning_it_off_for_one_bot_leaves_the_others(self):
        store.put_device("phone", {"phone": True}, "work")
        store.put_device("phone", {"phone": False}, "default")
        self.assertEqual(store.phone_devices("default"), [])
        self.assertEqual(store.phone_devices("work"), ["phone"])

    def test_at_most_one_wake_per_device_every_ten_seconds(self):
        plugin._before_tool(tool_name="mobile_contacts_search")
        self.assertEqual(set(self.woken()), {"phone"})
        self.clock += 9.9
        plugin._before_tool(tool_name="mobile_calendar_create")
        self.assertEqual(self.woken(), {})
        self.clock += 0.1
        plugin._before_tool(tool_name="mobile_calendar_create")
        self.assertEqual(set(self.woken()), {"phone"})

    def test_the_limit_is_per_bot(self):
        # The app claims only the Bot its push names.
        store.put_device("phone", {"phone": True}, "work")
        plugin._before_tool(tool_name="mobile_location")
        self.bot = "work"
        plugin._before_tool(tool_name="mobile_location")
        self.assertEqual([json.loads(entry["sealed"])["profile"] for _, entry in self.sent], ["default", "work"])

    def test_a_failed_send_never_reaches_the_tool(self):
        with mock.patch.object(relay, "send", side_effect=OSError):
            self.assertIsNone(plugin._before_tool(tool_name="mobile_location"))

    def test_a_device_the_relay_no_longer_knows_is_forgotten(self):
        with mock.patch.object(relay, "send", return_value={"phone": "gone"}):
            plugin._before_tool(tool_name="mobile_location")
        self.assertNotIn("phone", store.devices())


class OldDeviceRecordTests(unittest.TestCase):
    """Devices saved before Phone access, and apps that never send it."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        patcher = mock.patch.object(store, "_root", return_value=self.root)
        patcher.start()
        self.addCleanup(patcher.stop)
        # As an older plugin wrote it.
        (self.root / "settings.json").write_text(json.dumps({"devices": {"phone": DEVICE | {"message": True}}}))

    def test_an_old_record_has_no_phone_access(self):
        self.assertEqual(store.phone_devices("default"), [])
        self.assertIs(store.public("phone", store.devices()["phone"])["phone"], False)

    def test_a_change_without_phone_keeps_what_was_there(self):
        store.put_device("phone", {"phone": True}, "default")
        device = store.put_device("phone", {"sound": False}, "default")
        self.assertIs(store.public("phone", device, "default")["phone"], True)
        self.assertEqual(store.phone_devices("default"), ["phone"])

    def test_public_shows_only_the_asking_bot_and_no_keys(self):
        device = store.put_device("phone", {"phone": True}, "work")
        shown = store.public("phone", device, "default")
        self.assertIs(shown["phone"], False)
        self.assertNotIn(store.PHONE_BOTS, shown)
        self.assertNotIn("send_key", shown)
        self.assertIs(store.public("phone", device, "work")["phone"], True)

    def test_an_odd_phone_bots_value_is_none(self):
        (self.root / "settings.json").write_text(json.dumps({"devices": {"phone": DEVICE | {"phone_bots": "default"}}}))
        self.assertEqual(store.phone_devices("default"), [])
        device = store.put_device("phone", {"phone": True}, "default")
        self.assertEqual(device[store.PHONE_BOTS], ["default"])


if __name__ == "__main__":
    unittest.main()
