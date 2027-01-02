"""The settings a person's devices share: the newest change wins, keys stay out of the list, and what nobody follows goes."""

import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent


def _load_plugin():
    spec = importlib.util.spec_from_file_location("usual_bot_synced", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)])
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()
synced = plugin.synced
MAC, PHONE = "mac-00000000", "phone-00000000"


def theme(value, at):
    return {"theme": {"value": {"appearance": value}, "at": at}}


class SyncedTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        patcher = mock.patch.object(plugin.store, "_root", return_value=self.root)
        patcher.start()
        self.addCleanup(patcher.stop)

    def value(self, name="theme"):
        return next((entry["value"] for entry in synced.public()["settings"] if entry["id"] == name), None)

    def test_the_newest_change_wins_whoever_made_it(self):
        synced.change(MAC, theme("dark", 10), [])
        synced.change(PHONE, theme("light", 5), [])
        self.assertEqual(self.value(), {"appearance": "dark"})
        synced.change(PHONE, theme(None, 11), [])
        self.assertEqual(self.value(), {"appearance": None})

    def test_an_app_that_knows_fewer_parts_leaves_the_others(self):
        synced.change(MAC, {"shades": {"value": {"on": "1", "count": "4"}, "at": 1}}, [])
        synced.change(PHONE, {"shades": {"value": {"on": None}, "at": 2}}, [])
        self.assertEqual(self.value("shades"), {"on": None, "count": "4"})

    def test_it_stays_while_a_device_follows_it_and_goes_with_the_last(self):
        synced.change(MAC, theme("dark", 1), [])
        synced.change(PHONE, theme("dark", 1), [])
        synced.put_secrets("theme", {"vercel": {"at": 1, "value": "made-up"}})
        synced.change(MAC, {}, ["theme"])
        self.assertIsNotNone(self.value())
        synced.forget(PHONE)
        self.assertIsNone(self.value())
        self.assertEqual(synced.secrets("theme"), {})
        self.assertNotIn("made-up", (self.root / "synced.json").read_text())

    def test_a_device_not_seen_for_months_keeps_nothing_here(self):
        synced.change(PHONE, theme("dark", 1), [])
        later = synced.time.time() + synced.FOLLOWS_FOR + 1
        with mock.patch.object(synced.time, "time", return_value=later):
            synced.change(MAC, theme("dark", 1), [])
            synced.change(MAC, {}, ["theme"])
        self.assertIsNone(self.value())

    def test_one_that_began_again_says_so(self):
        first = synced.change(MAC, theme("dark", 1), [])["settings"][0]["since"]
        synced.change(MAC, {}, ["theme"])
        self.assertGreater(synced.change(MAC, theme("dark", 1), [])["settings"][0]["since"], first)

    def test_keys_are_only_where_theyre_asked_for(self):
        self.assertEqual(synced.put_secrets("shades", {"vercel": {"at": 1, "value": "made-up"}}), {})
        synced.change(MAC, {"shades": {"value": {"on": "1"}, "at": 1}}, [])
        synced.put_secrets("shades", {"vercel": {"at": 2, "value": "made-up"}})
        self.assertNotIn("made-up", json.dumps(synced.public()))
        self.assertEqual(synced.put_secrets("shades", {"vercel": {"at": 1, "value": "older"}})["vercel"]["value"], "made-up")
        self.assertIsNone(synced.put_secrets("shades", {"vercel": {"at": 3, "value": None}})["vercel"]["value"])
        self.assertEqual((self.root / "synced.json").stat().st_mode & 0o077, 0)

    def test_the_revision_moves_with_every_change(self):
        before = synced.rev()
        after = synced.change(MAC, theme("dark", 1), [])["rev"]
        self.assertGreater(after, before)
        self.assertEqual(synced.rev(), after)
        # Another device that only says it follows has nothing new to read.
        self.assertEqual(synced.change(PHONE, theme("dark", 1), [])["rev"], after)

    def test_what_isnt_a_setting_is_refused(self):
        for follow in (theme(3, 1), theme("x" * 3000, 1), theme("dark", float("inf")), theme("dark", True), {"../x": theme("dark", 1)["theme"]}, {"theme": {"at": 1}}):
            with self.assertRaises(ValueError):
                synced.change(MAC, follow, [])
        with self.assertRaises(ValueError):
            synced.change("../etc", theme("dark", 1), [])
        with self.assertRaises(ValueError):
            synced.put_secrets("theme", {"vercel": "made-up"})


if __name__ == "__main__":
    unittest.main()
