"""How much room each Bot takes: which files are whose, each counted once, and measured in the background."""

import importlib.util
import os
import sys
import tempfile
import threading
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load():
    # FastAPI is the dashboard's; the tests need only the names the module imports.
    module = types.ModuleType("fastapi")
    module.APIRouter = type("Router", (), {"get": lambda self, *_a, **_k: lambda function: function})
    before = sys.modules.get("fastapi")
    sys.modules["fastapi"] = module
    try:
        spec = importlib.util.spec_from_file_location("usual_bot_storage_under_test", ROOT / "dashboard" / "storage_api.py")
        loaded = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(loaded)
        return loaded
    finally:
        if before is None:
            del sys.modules["fastapi"]
        else:
            sys.modules["fastapi"] = before


storage_api = _load()
KB = 1024


def write(path: Path, size: int) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(os.urandom(size))
    return path


class MeasureCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def measure(self):
        found = storage_api.measure(self.root, rest=lambda _seconds: None)
        return {bot["bot"]: bot for bot in found["bots"]}, found["hermes"]

    def near(self, bytes_, size):
        # A disk rounds each file up to its blocks.
        self.assertGreaterEqual(bytes_, size)
        self.assertLess(bytes_, size + 64 * KB)

    def test_a_bots_home_is_its_own_by_kind(self):
        home = self.root / "profiles" / "ops"
        write(home / "state.db", 256 * KB)
        write(home / "state.db-wal", 128 * KB)
        write(home / "workspace" / "deep" / "report.pdf", 512 * KB)
        write(home / "logs" / "agent.log", 128 * KB)
        write(home / "something-new" / "file", 128 * KB)
        bots, hermes = self.measure()
        self.near(bots["ops"]["chats"], 384 * KB)
        self.near(bots["ops"]["files"], 512 * KB)
        self.near(bots["ops"]["temporary"], 128 * KB)
        self.near(bots["ops"]["other"], 128 * KB)
        self.near(bots["ops"]["bytes"], 1152 * KB)
        self.assertEqual((bots["default"]["bytes"], hermes), (0, 0))

    def test_the_main_bot_has_only_what_a_bot_has_of_hermes_folder(self):
        write(self.root / "state.db", 256 * KB)
        write(self.root / "hermes-agent" / "run.py", 512 * KB)
        write(self.root / "profiles" / ".deleted" / "old", 128 * KB)
        bots, hermes = self.measure()
        self.assertEqual(list(bots), ["default"])
        self.near(bots["default"]["bytes"], 256 * KB)
        self.near(hermes, 640 * KB)

    def test_a_file_with_two_names_counts_once_and_links_arent_followed(self):
        big = write(self.root / "installs" / "one" / "lib", 512 * KB)
        (self.root / "installs" / "two").mkdir()
        os.link(big, self.root / "installs" / "two" / "lib")
        (self.root / "profiles" / "ops" / "plugins").mkdir(parents=True)
        os.symlink(self.root / "installs", self.root / "profiles" / "ops" / "plugins" / "usual-bot")
        bots, hermes = self.measure()
        self.near(hermes, 512 * KB)
        self.assertLess(bots["ops"]["bytes"], 64 * KB)

    def test_it_says_the_bots_before_hermes_itself(self):
        write(self.root / "profiles" / "ops" / "state.db", KB)
        told = []
        storage_api.measure(self.root, told.append, rest=lambda _seconds: None)
        self.assertEqual([bot["bot"] for bot in told[0]["bots"]], ["default", "ops"])
        self.assertIsNone(told[0]["hermes"])


class StorageCase(unittest.TestCase):
    def setUp(self):
        self.clock = 1000.0
        self.go = threading.Event()
        self.begun = threading.Event()
        self.runs = 0
        self.fails = False

    def storage(self):
        def measure(_root, tell):
            self.runs += 1
            tell({"bots": [{"bot": "ops", "bytes": self.runs}], "hermes": None})
            self.begun.set()
            self.go.wait(5)
            if self.fails:
                raise OSError("gone")
            return {"bots": [{"bot": "ops", "bytes": self.runs}], "hermes": 7}

        return storage_api.Storage(lambda: tempfile.gettempdir(), measure, lambda: self.clock)

    def finish(self, storage):
        running = storage._running
        self.go.set()
        if running:
            running.join(5)

    def test_it_answers_while_it_measures_and_measures_again_only_when_old(self):
        storage = self.storage()
        self.assertTrue(storage.read()["measuring"])
        self.begun.wait(5)
        first = storage.read()
        self.assertEqual((first["bots"][0]["bytes"], first["hermes"], first["measured_at"]), (1, None, None))
        self.assertGreater(first["free"], 0)
        self.finish(storage)
        whole = storage.read()
        self.assertEqual((whole["measuring"], whole["hermes"], whole["measured_at"], self.runs), (False, 7, 1000.0, 1))
        # Old: the last numbers stay up, whole, while it measures again.
        self.clock += storage_api.FRESH
        self.go.clear()
        self.begun.clear()
        storage.read()
        self.begun.wait(5)
        again = storage.read()
        self.assertEqual((again["measuring"], again["bots"][0]["bytes"], again["hermes"]), (True, 1, 7))
        self.finish(storage)
        self.assertEqual(storage.read()["bots"][0]["bytes"], 2)

    def test_a_measurement_that_failed_isnt_tried_on_every_read(self):
        self.fails = True
        storage = self.storage()
        with self.assertLogs(storage_api.log, "ERROR"):
            storage.read()
            self.finish(storage)
        self.assertEqual((storage.read()["measuring"], storage.read()["measured_at"], self.runs), (False, None, 1))


if __name__ == "__main__":
    unittest.main()
