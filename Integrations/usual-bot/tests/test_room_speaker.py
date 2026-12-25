"""A room's push names the speaking Bot in sealed fields, so a newer app can show that Bot first."""

import base64
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent


def _load_plugin():
    spec = importlib.util.spec_from_file_location(
        "usual_bot_room_speaker", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()
store, push, relay = plugin.store, plugin.push, plugin.relay
DEVICE = {"relay": "https://push.example.com", "send_key": "k", "seal_key": base64.b64encode(bytes(32)).decode()}


class RoomSpeakerTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for patcher in (
            mock.patch.object(store, "_root", return_value=Path(folder.name)),
            mock.patch.object(relay, "seal", lambda key, payload: json.dumps(payload)),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        store.put_device("phone", DEVICE)
        store.set_names({"forge": "Forge", "room:launch": "Launch crew"})

    def sealed(self, chat: str, preview: str = "hello", speaker: str | None = None) -> dict:
        sent: list[dict] = []

        def send(pushes, route="send"):
            sent.extend(entry for _, entry in pushes)
            return {entry["device"]: "sent" for entry in sent}

        with mock.patch.object(relay, "send", send):
            push.deliver("message", "{name}", preview, chat, speaker=speaker)
        return json.loads(sent[0]["sealed"])

    def test_a_room_with_previews_names_the_speaker(self):
        payload = self.sealed("room:launch", preview="Staging is ready.", speaker="forge")
        self.assertEqual(payload["speaker"], "forge")
        self.assertEqual(payload["speaker_name"], "Forge")
        # Older apps still see the room as the title and the Bot as a prefix on the body.
        self.assertEqual(payload["title"], "Launch crew")
        self.assertEqual(payload["body"], "Forge: Staging is ready.")
        self.assertLessEqual(len(json.dumps(payload | {"gateway": "g" * 64})), push._READ_ROOM)

    def test_previews_off_hides_the_speaker(self):
        store.put_device("phone", DEVICE | {"previews": False})
        payload = self.sealed("room:launch", preview="Staging is ready.", speaker="forge")
        self.assertNotIn("speaker", payload)
        self.assertNotIn("speaker_name", payload)
        self.assertEqual(payload["title"], "Launch crew")
        self.assertEqual(payload["body"], "New message. Open Usual Bot to read it.")

    def test_a_bot_chat_has_no_speaker_fields(self):
        payload = self.sealed("forge", preview="Done.")
        self.assertNotIn("speaker", payload)
        self.assertNotIn("speaker_name", payload)
        self.assertEqual(payload["title"], "Forge")
        self.assertEqual(payload["body"], "Done.")


if __name__ == "__main__":
    unittest.main()
