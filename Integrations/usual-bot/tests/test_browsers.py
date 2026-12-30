"""A chat's own browser is found by its folder's name, and never another chat's."""

import hashlib
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from test_context import plugin

browsers = plugin.browsers


class BrowsersTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name).resolve()

    def opened(self, key: str) -> Path:
        """A browser's folder as Hermes names it (`browser/launcher.py`, `_default_user_data_dir`)."""
        digest = hashlib.sha256(f"{self.home}\0{key}".encode()).hexdigest()[:16]
        marker = self.home / "cache" / "browser" / "chromium" / f"{digest}-41-7" / "DevToolsActivePort"
        marker.parent.mkdir(parents=True)
        marker.write_text("55727\n/devtools/browser/abc")
        return marker

    def test_by_the_chats_id(self):
        mine, served = self.opened("s1"), self.opened(f"s1@{self.home}")
        self.opened("s2")
        self.assertCountEqual(browsers.markers(self.home, "s1"), [mine, served])

    def test_a_named_one_only_for_the_chat_that_named_it(self):
        named = self.opened("bu-named-shop")
        self.assertEqual(browsers.markers(self.home, "s1"), [])
        browsers.note(self.home, "s1", "s1", "shop")
        self.assertEqual(browsers.markers(self.home, "s1"), [named])
        self.assertEqual(browsers.markers(self.home, "s2"), [])

    def test_an_ordinary_one_writes_nothing(self):
        browsers.note(self.home, "s1", "s1")
        browsers.note(self.home, "", "t1", "shop")
        self.assertEqual(list(self.home.iterdir()), [])

    def test_the_file_doesnt_grow(self):
        for at in range(80):
            browsers.note(self.home, f"s{at}", name="shop")
        for at in range(20):
            browsers.note(self.home, "s79", name=f"n{at}")
        kept = json.loads((self.home / "usual-browser" / "chats.json").read_text())
        self.assertEqual((len(kept), len(kept["s79"])), (50, 8))

    def test_no_chat_or_an_odd_one_finds_nothing(self):
        self.opened("")
        for chat in ("", "../s1", "*"):
            self.assertEqual(browsers.markers(self.home, chat), [])

    def test_the_hook_notes_it(self):
        constants = types.ModuleType("hermes_constants")
        constants.get_hermes_home = lambda: str(self.home)
        with mock.patch.dict(sys.modules, {"hermes_constants": constants}), mock.patch.object(plugin.flags, "sync"):
            self.assertIsNone(plugin._before_tool("browser_exec", {"session": "shop"}, session_id="s1", task_id="s1"))
        self.assertEqual(browsers._read(self.home), {"s1": ["bu-named-shop"]})


if __name__ == "__main__":
    unittest.main()
