"""One copy of the plugin, in the main Bot, and every other profile linked to it."""

import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from test_context import plugin

links = plugin.links


class LinkTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.real = self.copy_at(self.root / "plugins" / "usual-bot", version="0.19.0")

    def copy_at(self, folder: Path, name: str = "usual-bot", version: str = "0.18.0") -> Path:
        folder.mkdir(parents=True)
        (folder / "plugin.yaml").write_text(f'name: {name}\nversion: "{version}"\n')
        return folder

    def profile(self, name: str) -> Path:
        home = self.root / "profiles" / name
        (home / "plugins").mkdir(parents=True, exist_ok=True)
        return home / "plugins" / "usual-bot"

    def results(self) -> dict:
        answer = links.link_profiles(self.root)
        return {row["name"]: row["result"] for row in answer["profiles"]}

    def assert_linked(self, slot: Path):
        self.assertTrue(slot.is_symlink())
        # Relative, so the whole Hermes folder can move.
        self.assertEqual(os.readlink(slot), os.path.relpath(self.real, slot.parent))
        self.assertEqual(slot.resolve(), self.real.resolve())
        self.assertIn("0.19.0", (slot / "plugin.yaml").read_text())

    def test_a_profile_without_the_plugin_gets_a_link(self):
        slot = self.profile("ops")
        self.assertEqual(self.results(), {"ops": links.LINKED})
        self.assert_linked(slot)

    def test_a_profile_with_no_plugins_folder_gets_one(self):
        (self.root / "profiles" / "fresh").mkdir(parents=True)
        self.assertEqual(self.results(), {"fresh": links.LINKED})
        self.assert_linked(self.root / "profiles" / "fresh" / "plugins" / "usual-bot")

    def test_an_older_copy_becomes_a_link_and_leaves_nothing_behind(self):
        slot = self.profile("ops")
        self.copy_at(slot)
        (slot / "push.py").write_text("old = True\n")
        self.assertEqual(self.results(), {"ops": links.REPLACED})
        self.assert_linked(slot)
        self.assertEqual(sorted(p.name for p in slot.parent.iterdir()), ["usual-bot"])

    def test_a_folder_that_isnt_ours_is_left_alone_and_reported(self):
        slot = self.profile("ops")
        self.copy_at(slot, name="someone-elses")
        self.assertEqual(self.results(), {"ops": links.FOREIGN})
        self.assertFalse(slot.is_symlink())
        self.assertIn("someone-elses", (slot / "plugin.yaml").read_text())

    def test_a_folder_without_a_manifest_is_left_alone(self):
        slot = self.profile("ops")
        slot.mkdir()
        (slot / "notes.txt").write_text("mine")
        self.assertEqual(self.results(), {"ops": links.FOREIGN})
        self.assertEqual((slot / "notes.txt").read_text(), "mine")

    def test_a_correct_link_is_kept(self):
        slot = self.profile("ops")
        os.symlink(os.path.relpath(self.real, slot.parent), slot)
        before = os.lstat(slot).st_ino
        self.assertEqual(self.results(), {"ops": links.KEPT})
        self.assertEqual(os.lstat(slot).st_ino, before)

    def test_a_dangling_link_is_replaced(self):
        slot = self.profile("ops")
        os.symlink(self.root / "gone", slot)
        self.assertEqual(self.results(), {"ops": links.RELINKED})
        self.assert_linked(slot)

    def test_a_link_that_leads_elsewhere_is_replaced(self):
        elsewhere = self.copy_at(self.root / "checkout" / "usual-bot")
        slot = self.profile("ops")
        os.symlink(elsewhere, slot)
        self.assertEqual(self.results(), {"ops": links.RELINKED})
        self.assert_linked(slot)
        self.assertTrue((elsewhere / "plugin.yaml").exists())

    def test_every_profile_is_answered_and_tombstones_are_skipped(self):
        self.profile("a")
        self.copy_at(self.profile("b"))
        self.copy_at(self.profile("c"), name="other")
        (self.root / "profiles" / ".deleted").mkdir()
        answer = links.link_profiles(self.root)
        self.assertTrue(answer["ok"])
        self.assertEqual(
            answer["profiles"],
            [
                {"name": "a", "result": links.LINKED},
                {"name": "b", "result": links.REPLACED},
                {"name": "c", "result": links.FOREIGN},
            ],
        )

    def test_a_second_run_changes_nothing(self):
        slot = self.profile("ops")
        self.copy_at(slot)
        self.results()
        self.assertEqual(self.results(), {"ops": links.KEPT})
        self.assert_linked(slot)

    def test_no_main_copy_links_nothing(self):
        for child in self.real.iterdir():
            child.unlink()
        self.real.rmdir()
        slot = self.profile("ops")
        answer = links.link_profiles(self.root)
        self.assertFalse(answer["ok"])
        self.assertIn("error", answer)
        self.assertFalse(slot.exists() or slot.is_symlink())


class MainRootTests(unittest.TestCase):
    """The route answers only as the default profile: from another, it would relink its siblings."""

    def main_root_as(self, home: Path, root: Path):
        fake = types.ModuleType("hermes_constants")
        fake.get_default_hermes_root = lambda: root
        fake.get_hermes_home = lambda: home
        with mock.patch.dict(sys.modules, {"hermes_constants": fake}):
            return links.main_root()

    def test_the_default_profile_gets_the_root(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            self.assertEqual(self.main_root_as(root, root), root)

    def test_another_profile_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            home = root / "profiles" / "ops"
            home.mkdir(parents=True)
            self.assertIsNone(self.main_root_as(home, root))


if __name__ == "__main__":
    unittest.main()
