"""The app's side of artifacts, over the real routes: a page's reads and writes, what you decide, and hearing
of a change whoever made it."""

import importlib.util
import sys
import tempfile
import threading
import types
import unittest
from pathlib import Path
from unittest import mock

from test_context import plugin

try:
    import fastapi
    from fastapi.testclient import TestClient
except ImportError:
    fastapi = None

ROOT = Path(__file__).resolve().parent.parent
artifacts, artifact_data = plugin.artifacts, plugin.artifact_data


@unittest.skipIf(fastapi is None, "needs FastAPI and httpx (tests/requirements.txt)")
class RouteCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.home = self.root / "profiles" / "fable"
        self.home.mkdir(parents=True)
        constants = types.ModuleType("hermes_constants")
        constants.get_default_hermes_root = lambda: self.root
        self.signed_in = True
        chat = types.ModuleType("hermes_cli.web_server_chat")
        chat._ws_auth_ok = lambda ws: self.signed_in
        self.profiles = types.ModuleType("hermes_cli.profiles")
        self.profiles._DEFAULT_EXPORT_INCLUDE_ROOT = frozenset({"skills"})
        package = types.ModuleType("hermes_cli")
        package.web_server_chat, package.profiles = chat, self.profiles
        patcher = mock.patch.dict(sys.modules, {
            "hermes_constants": constants, "hermes_cli": package, "hermes_cli.web_server_chat": chat, "hermes_cli.profiles": self.profiles, "usual_bot_plugin": plugin})
        patcher.start()
        self.addCleanup(patcher.stop)
        spec = importlib.util.spec_from_file_location("usual_bot_artifacts_api_under_test", ROOT / "dashboard" / "artifacts_api.py")
        self.api = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = self.api
        self.addCleanup(sys.modules.pop, spec.name)
        spec.loader.exec_module(self.api)
        app = fastapi.FastAPI()
        app.include_router(self.api.router)
        self.client = TestClient(app)
        artifacts.save(self.home, "board", {"who": "bot"}, name="Launch board", text="<p>Board</p>", sites={"api.weather.example": "the forecast"})
        artifact_data.run(self.file, [("CREATE TABLE cards (id INTEGER PRIMARY KEY, stage TEXT)", None), ("INSERT INTO cards (stage) VALUES ('todo')", None)], artifact_data.BOT, True)

    @property
    def file(self):
        return artifacts.database(self.home, "board")

    def ask(self, *statements, write=False, bot="fable", artifact="board", **more):
        return self.client.post(f"/artifacts/{artifact}/data", params={"bot": bot}, json={"statements": list(statements), "write": write} | more)

    def rows(self):
        return self.ask(["SELECT count(*) FROM cards", None]).json()["answers"][0]["rows"][0][0]

    def test_a_page_reads_and_writes_its_data(self):
        self.assertEqual(self.client.get("/artifacts/board", params={"bot": "fable"}).json()["page"], "<p>Board</p>")
        read = self.ask(["SELECT id, stage FROM cards", []]).json()
        self.assertEqual((read["answers"][0]["columns"], read["answers"][0]["rows"]), (["id", "stage"], [[1, "todo"]]))
        wrote = self.ask(["UPDATE cards SET stage = ? WHERE id = ?", ["done", 1]], write=True).json()
        self.assertEqual(wrote["answers"][0]["changes"], 1)
        self.assertNotEqual(wrote["data_revision"], read["data_revision"])
        self.assertEqual((read["was"], wrote["was"]), (read["data_revision"], read["data_revision"]))
        listed = self.client.get("/artifacts", params={"bot": "fable"}).json()
        self.assertEqual((listed["artifacts"][0]["by"], listed["artifacts"][0]["data_revision"]), ({"who": "you"}, wrote["data_revision"]))

    def test_what_a_page_cant_do_is_said(self):
        for statement, words in ((["DELETE FROM cards", None], "only reads"), (["ATTACH 'x' AS y", None], "own file"), (["SELECT * FROM crads", None], "crads")):
            answer = self.ask(statement)
            self.assertEqual(answer.status_code, 400)
            self.assertIn(words, answer.json()["detail"])
        self.assertEqual(self.ask(["SELECT 1; SELECT 2", None]).status_code, 400)
        self.assertEqual(self.ask(*[["SELECT 1", None]] * 201).status_code, 400)

    def test_a_change_sent_twice_is_made_once(self):
        """The app sends it again when no answer came: the gateway may have it."""
        add = ["INSERT INTO cards (stage) VALUES ('todo') RETURNING id", None]
        first = self.ask(add, write=True, id="one")
        again = self.ask(add, write=True, id="one", age=2.5)
        self.assertEqual((again.status_code, again.json()), (200, first.json()))
        self.assertEqual(self.rows(), 2)
        self.ask(add, write=True, id="two")
        self.assertEqual(self.rows(), 3)
        # Refused the first time, it's refused again in the same words.
        wrong = [self.ask(["INSERT INTO crads DEFAULT VALUES", None], write=True, id="three").json() for _ in range(2)]
        self.assertEqual(wrong[0], wrong[1])
        self.assertIn("crads", wrong[0]["detail"])

    def test_one_sent_again_while_the_first_is_still_being_made(self):
        began, go, run = threading.Event(), threading.Event(), artifact_data.run

        def slow(*args):
            began.set()
            go.wait(10)
            return run(*args)

        add, answers = ["INSERT INTO cards (stage) VALUES ('todo')", None], []
        with mock.patch.object(artifact_data, "run", slow):
            tries = [threading.Thread(target=lambda: answers.append(self.ask(add, write=True, id="one").json())) for _ in range(2)]
            tries[0].start()
            began.wait(10)
            tries[1].start()
            go.set()
            for one in tries:
                one.join(10)
        self.assertEqual((len(answers), answers[0], self.rows()), (2, answers[1], 2))

    def test_one_from_before_a_restart_may_be_saved_already(self):
        """What came first was answered by the Hermes before this one, if it got there: nobody can say."""
        add = ["INSERT INTO cards (stage) VALUES ('todo')", None]
        answer = self.ask(add, write=True, id="one", age=3600)
        self.assertEqual(answer.status_code, 409)
        self.assertIn("may be saved already", answer.json()["detail"])
        self.assertEqual(self.rows(), 1)
        # Never got there: this Hermes ran all along, and hasn't seen it.
        with mock.patch.object(self.api, "_began", self.api.time.monotonic() - 60):
            self.assertEqual(self.ask(add, write=True, id="one", age=5).status_code, 200)
        self.assertEqual(self.rows(), 2)

    def test_what_goes_wrong_after_its_saved_doesnt_undo_it(self):
        """Told that it failed, the page would make the change again."""
        with mock.patch.object(artifacts, "_keep", side_effect=OSError("disk full")), self.assertLogs(artifacts.log, "WARNING"):
            self.assertEqual(self.ask(["INSERT INTO cards (stage) VALUES ('todo')", None], write=True).status_code, 200)
        self.assertEqual(self.rows(), 2)

    def test_one_that_isnt_there(self):
        self.assertEqual(self.ask(["SELECT 1", None], artifact="gone").status_code, 404)
        self.assertEqual(self.ask(["SELECT 1", None], artifact="..%2Fdefault").status_code, 404)
        self.assertEqual(self.ask(["SELECT 1", None], bot="nobody").status_code, 404)
        self.assertEqual(self.ask(["SELECT 1", None], bot="../fable").status_code, 404)
        self.assertEqual(self.ask(["SELECT 1", None], bot="default").status_code, 404)

    def test_you_pin_it_let_a_site_in_and_delete_it(self):
        def choose(**choice):
            return self.client.patch("/artifacts/board", params={"bot": "fable"}, json=choice)

        self.assertTrue(choose(pinned=True).json()["artifact"]["pinned"])
        sites = choose(site={"host": "api.weather.example", "allowed": True}).json()["artifact"]["sites"]
        self.assertEqual(sites, [{"host": "api.weather.example", "why": "the forecast", "state": "allowed"}])
        self.assertEqual(choose(site={"host": "evil.example", "allowed": True}).status_code, 400)
        self.assertEqual(self.client.delete("/artifacts/board", params={"bot": "fable"}).json(), {"ok": True})
        listed = self.client.get("/artifacts", params={"bot": "fable"}).json()
        self.assertEqual((listed["artifacts"], [(gone["id"], gone["name"]) for gone in listed["deleted"]]), ([], [("board", "Launch board")]))

    def test_the_main_bots_backup_has_them(self):
        self.assertEqual(self.profiles._DEFAULT_EXPORT_INCLUDE_ROOT, {"skills", artifacts.FOLDER})
        del self.profiles._DEFAULT_EXPORT_INCLUDE_ROOT
        with self.assertLogs(self.api.log, "WARNING"):
            self.api._back_up()

    def test_a_bot_is_only_woken_where_hermes_can_and_you_asked(self):
        with mock.patch.object(self.api.pending, "note") as note:
            self.ask(["UPDATE cards SET stage = 'done'", None], write=True)
            note.assert_not_called()
            self.assertEqual(self.client.patch("/artifacts/board", params={"bot": "fable"}, json={"wake": True}).status_code, 400)
            with mock.patch.object(self.api.wakes, "possible", return_value=True):
                self.assertTrue(self.client.patch("/artifacts/board", params={"bot": "fable"}, json={"wake": True}).json()["artifact"]["wake"])
            self.ask(["UPDATE cards SET stage = 'todo'", None], write=True)
            note.assert_called_once()
            self.ask(["SELECT * FROM cards", None])
            note.assert_called_once()

    def test_the_feed_says_when_anyone_changed_it(self):
        with mock.patch.object(self.api, "_EVERY", 0.02), self.client.websocket_connect("/artifacts/feed?bot=fable") as feed:
            first = feed.receive_json()
            self.assertEqual((list(first["artifacts"]), first["tabs"]), (["board"], 0))
            artifact_data.run(self.file, [("UPDATE cards SET stage = 'doing'", None)], artifact_data.BOT, True)
            second = feed.receive_json()
            self.assertEqual(second["artifacts"]["board"][0], first["artifacts"]["board"][0])
            self.assertNotEqual(second["artifacts"]["board"][1], first["artifacts"]["board"][1])
            plugin.artifact_tabs.ask(self.home, "browser", "", live=False)
            self.assertEqual(feed.receive_json()["tabs"], 1)

    def test_the_feed_is_behind_the_sign_in(self):
        self.signed_in = False
        with self.assertRaises(fastapi.WebSocketDisconnect) as closed, self.client.websocket_connect("/artifacts/feed?bot=fable"):
            pass
        self.assertEqual(closed.exception.code, 4401)

    def test_a_tab_a_bot_opened_is_answered(self):
        said = self.client.post("/artifacts/opened", params={"bot": "fable"}, json={"kind": "artifact", "target": "board", "outcome": "open"})
        self.assertEqual(said.json(), {"ok": True})
        with mock.patch.object(plugin.artifact_tabs, "_WAIT", 0.1):
            self.assertEqual(plugin.artifact_tabs.ask(self.home, "artifact", "board", live=True), "open")


if __name__ == "__main__":
    unittest.main()
