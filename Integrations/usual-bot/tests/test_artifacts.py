"""Artifacts: what a Bot can make, change and read, what its SQL can't do, and what the app hears."""

import json
import sqlite3
import sys
import tempfile
import threading
import time
import types
import unittest
from pathlib import Path
from unittest import mock

from test_context import plugin

artifacts, artifact_data = plugin.artifacts, plugin.artifact_data
tabs, wakes, tools = plugin.artifact_tabs, plugin.artifact_wakes, plugin.artifact_tools
Refused = artifacts.Refused

PAGE = "<!doctype html><p id=now></p><script>artifact.query('SELECT 1')</script>"
CARDS = "CREATE TABLE cards (id INTEGER PRIMARY KEY, title TEXT, stage TEXT); INSERT INTO cards (title, stage) VALUES ('Press list', 'todo'), ('Demo film', 'doing');"


class ArtifactCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        for patcher in (
            mock.patch.object(tools, "_home", return_value=self.home),
            mock.patch.object(plugin.store, "is_app_chat", side_effect=lambda sid, *_: sid == "chat"),
            mock.patch.object(tabs, "_WAIT", 0),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        tools.note_turn("chat", "tui")
        tools.note_turn("room", "bot_room")
        tools.note_turn("cron-1", "cron")

    def make(self, session="chat", **args):
        return json.loads(tools.make({"id": "launch-board"} | args, session_id=session))

    def board(self, **args):
        return self.make(name="Launch board", icon="board", page=PAGE, sql=CARDS, **args)

    def data(self, session="chat", **args):
        return json.loads(tools.data({"id": "launch-board"} | args, session_id=session))

    @property
    def about(self):
        return artifacts.about(self.home, "launch-board")

    @property
    def file(self):
        return artifacts.database(self.home, "launch-board")


class MakeTests(ArtifactCase):
    def test_a_new_one_has_its_page_data_and_card(self):
        made = self.board()
        self.assertTrue(made["ok"], made)
        self.assertEqual(made["made"], "Launch board")
        self.assertIn("under your reply by itself", made["card"])
        self.assertEqual(artifacts.page(self.home, "launch-board"), PAGE)
        self.assertEqual(self.data(sql="SELECT title FROM cards ORDER BY id")["rows"], [["Press list"], ["Demo film"]])
        self.assertEqual((self.about["icon"], self.about["by"]), ("board", {"who": "bot"}))

    def test_one_whose_sql_fails_leaves_nothing(self):
        made = self.make(name="Launch board", page=PAGE, sql="CREATE TABLE cards (id); INSERT INTO crads VALUES (1)")
        self.assertIn("crads", made["error"])
        self.assertFalse(artifacts.root(self.home).joinpath("launch-board").exists())

    def test_a_change_whose_sql_fails_changes_nothing(self):
        self.board()
        failed = self.make(page="<p>new</p>", sql="UPDATE cards SET title = 'x'; SELECT * FROM nowhere")
        self.assertFalse(failed["ok"])
        self.assertEqual(artifacts.page(self.home, "launch-board"), PAGE)
        self.assertEqual(self.data(sql="SELECT count(*) FROM cards WHERE title = 'x'")["rows"], [[0]])

    def test_edits_change_the_page_there_is(self):
        self.board()
        before = self.about["page_revision"]
        self.assertTrue(self.make(edits=[{"old": "SELECT 1", "new": "SELECT 2"}])["ok"])
        self.assertIn("SELECT 2", artifacts.page(self.home, "launch-board"))
        self.assertEqual(self.about["page_revision"], before + 1)
        for old, times in (("nothing like it", "0 times"), ("p", "times")):
            self.assertIn(times, self.make(edits=[{"old": old, "new": ""}])["error"])

    def test_an_id_is_only_letters_digits_and_dashes(self):
        for wrong in ("", "Board", "../board", "a/b", "-board", "board-", "board\n", ".deleted.json", "a" * 49):
            with self.subTest(wrong), self.assertRaises(artifacts.Refused):
                artifacts.folder(self.home, wrong)

    def test_a_wrong_id_names_the_ones_there_are(self):
        self.board()
        self.assertIn("Yours: launch-board", json.loads(tools.make({"id": "lunch-board", "edits": [{"old": "a", "new": "b"}]}, session_id="chat"))["error"])
        for artifact in ("../default", "Launch Board", "", "a/b", ".lock", "x" * 60):
            with self.subTest(artifact):
                self.assertFalse(json.loads(tools.make({"id": artifact, "name": "x", "page": PAGE}, session_id="chat"))["ok"])

    def test_a_routine_is_named_once_a_run(self):
        self.board()
        run = types.SimpleNamespace(job_id="abc123", job_name="Morning check", execution_id="run-1")
        with mock.patch.object(tools, "_running_routine", lambda: run):
            for title in ("One", "Two"):
                self.data(session="cron-1", sql="INSERT INTO cards (title, stage) VALUES (?, 'todo')", params=[title])
        self.assertEqual(self.about["by"]["name"], "Morning check")
        self.assertEqual([run["name"] for run in self.about["runs"]], ["Morning check"])
        # A Hermes that doesn't say which.
        self.data(session="cron-1", sql="DELETE FROM cards WHERE title = 'One'")
        self.assertEqual(self.about["by"], {"who": "routine", "name": "A routine", "run": "cron-1"})

    def test_where_its_card_shows(self):
        self.board()
        self.assertIn('::artifact{id="launch-board"}', self.make(session="room", name="Launch")["card"])
        self.assertIn("If your result goes to the chat", self.make(session="cron-1", name="Launch")["card"])
        self.assertIn("in your Space", self.make(session="telegram", name="Launch")["card"])

    def test_hosts_the_page_cant_reach_are_said_at_once(self):
        page = """<script src="https://cdn.jsdelivr.net/npm/d3"></script><img src='https://pictures.example.com/a.png'>
            <a href="https://news.example.com">News</a><script>fetch(`https://api.weather.example/v1`)</script>"""
        made = self.make(name="Trip", page=page, sites=[{"host": "https://api.weather.example/v1", "why": "the forecast"}])
        self.assertEqual(made["blocked"], ["pictures.example.com"])
        self.assertEqual(made["sites"], {"api.weather.example": "the user is being asked"})


class SiteTests(ArtifactCase):
    def test_your_answer_stays_and_an_unwanted_site_goes(self):
        self.board(sites=[{"host": "api.weather.example", "why": "the forecast"}, {"host": "tiles.example.com", "why": "the map"}])
        artifacts.choose(self.home, "launch-board", site=("api.weather.example", True))
        artifacts.choose(self.home, "launch-board", site=("tiles.example.com", False))
        self.make(name="Trip")
        self.assertEqual({site["host"]: site["state"] for site in self.about["sites"]}, {"api.weather.example": "allowed", "tiles.example.com": "refused"})
        self.make(sites=[{"host": "tiles.example.com", "why": "the map"}, {"host": "new.example.com", "why": "news"}])
        self.assertEqual({site["host"]: site["state"] for site in self.about["sites"]}, {"tiles.example.com": "refused", "new.example.com": "asked"})

    def test_only_a_site_it_asked_for_can_be_let_in(self):
        self.board()
        with self.assertRaises(Refused):
            artifacts.choose(self.home, "launch-board", site=("evil.example.com", True))

    def test_nothing_on_your_own_network(self):
        for host in ("localhost", "192.168.1.1", "100.101.102.103", "router.local", "nas.lan", "a b.com", "*.example.com", "[::1]", "x.test"):
            with self.subTest(host), self.assertRaises(Refused):
                artifacts.asked_sites([{"host": host, "why": "x"}])


class SqlTests(ArtifactCase):
    def setUp(self):
        super().setUp()
        self.board()

    def refused(self, *statements, limits=artifact_data.PAGE, write=True):
        with self.assertRaises(Refused) as refusal:
            artifact_data.run(self.file, [(statement, None) for statement in statements], limits, write)
        return str(refusal.exception)

    def test_it_never_leaves_its_own_file(self):
        outside = self.home / "outside.db"
        sqlite3.connect(outside).execute("CREATE TABLE keys (secret)").connection.close()
        for sql in (f"ATTACH '{outside}' AS other", f"VACUUM INTO '{self.home / 'copy.db'}'", "VACUUM", "DETACH main",
                    "PRAGMA journal_mode = WAL", "PRAGMA writable_schema = ON", "PRAGMA max_page_count = 1000000",
                    "PRAGMA query_only = OFF", "SELECT * FROM pragma_database_list", "CREATE VIRTUAL TABLE t USING csv(filename='/private/notes.csv')"):
            with self.subTest(sql):
                self.refused(sql)
                with self.assertRaises(Refused):
                    artifact_data.run(self.file, [(sql, None)], artifact_data.BOT, True)
        self.assertFalse((self.home / "copy.db").exists())
        self.assertIn("load_extension", self.refused("SELECT load_extension('x')"))

    def test_reading_changes_nothing(self):
        self.assertIn("artifact.run", self.refused("DELETE FROM cards", write=False))
        self.assertEqual(self.data(sql="SELECT count(*) FROM cards")["rows"], [[2]])

    def test_changes_are_all_kept_or_none(self):
        self.refused("DELETE FROM cards", "INSERT INTO nowhere VALUES (1)")
        self.assertEqual(self.data(sql="SELECT count(*) FROM cards")["rows"], [[2]])

    def test_an_endless_one_is_stopped(self):
        endless = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n"
        began = time.monotonic()
        said = self.refused(endless, limits=artifact_data.PAGE._replace(seconds=0.2))
        self.assertIn("longer than 0.2 seconds", said)
        self.assertLess(time.monotonic() - began, 2)
        self.assertEqual(len(self.data(sql="SELECT * FROM cards")["rows"]), 2)

    def test_it_can_only_grow_so_big(self):
        with mock.patch.object(artifact_data, "MAX_BYTES", 200 * 1024):
            said = self.refused("INSERT INTO cards (title) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000) SELECT hex(randomblob(500)) FROM n")
        self.assertIn("this would be more", said)
        self.assertEqual(self.data(sql="SELECT count(*) FROM cards")["rows"], [[2]])

    def test_too_many_rows_stop_a_page_and_are_cut_for_a_bot(self):
        many = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 9000) SELECT i FROM n"
        self.assertIn("Add a LIMIT", self.refused(many, write=False))
        answer = self.data(sql=many)
        self.assertEqual((len(answer["rows"]), answer["more"]), (200, True))

    def test_a_script_as_bots_write_them(self):
        answer = self.data(sql="""
            BEGIN TRANSACTION;  -- the week's
            INSERT INTO cards (title, stage) VALUES ('Semi; colon', 'todo');
            CREATE TRIGGER stamp AFTER UPDATE ON cards BEGIN SELECT 1; SELECT 2; END;
            /* and */ COMMIT;
            SELECT title FROM cards WHERE title LIKE 'Semi%'""")
        self.assertEqual(answer["answers"][-1]["rows"], [["Semi; colon"]])
        self.assertEqual(len(answer["answers"]), 3)

    def test_values_come_back_as_json_has_them(self):
        answer = self.data(sql="SELECT x'ff00', 1e999, NULL, ?, ?", params=[["a", 1], "é"])
        self.assertEqual(answer["rows"], [["/wA=", None, None, '["a", 1]', "é"]])

    def test_every_write_is_another_revision_whoever_made_it(self):
        before = self.about
        self.data(sql="SELECT * FROM cards")
        self.assertEqual(self.about["data_revision"], before["data_revision"])
        self.data(sql="UPDATE cards SET stage = 'done' WHERE id = 1")
        mine = self.about["data_revision"]
        self.assertNotEqual(mine, before["data_revision"])
        outside = sqlite3.connect(self.file)
        outside.execute("UPDATE cards SET stage = 'todo' WHERE id = 1")
        outside.commit()
        self.assertNotEqual(self.about["data_revision"], mine)
        outside.execute("PRAGMA journal_mode = WAL")
        outside.execute("UPDATE cards SET stage = 'doing' WHERE id = 1")
        outside.commit()
        first = self.about["data_revision"]
        outside.execute("UPDATE cards SET stage = 'todo' WHERE id = 1")
        outside.commit()
        self.assertNotEqual(self.about["data_revision"], first)
        outside.close()

    def test_a_bot_that_comes_back_finds_its_tables_and_page(self):
        found = self.data(page=True)
        self.assertEqual([(table["name"], table["rows"]) for table in found["tables"]], [("cards", 2)])
        self.assertEqual(found["page"], PAGE)
        self.assertEqual([one["id"] for one in json.loads(tools.data({}, session_id="chat"))["artifacts"]], ["launch-board"])


class TabTests(ArtifactCase):
    def open(self, **answers):
        """The Bot opens a tab, and the app answers after that many seconds each. The tool waits for those however
        busy the machine is, and for nothing else."""
        for outcome, delay in answers.items():
            threading.Timer(delay, tabs.answer, (self.home, "browser", "", outcome)).start()
        with mock.patch.object(tabs, "_WAIT", 30 if answers else 0), mock.patch.object(tabs, "_LONGER", 30 if len(answers) > 1 else 0):
            return json.loads(tools.open_tab({"what": "browser"}, session_id="chat"))["shown"]

    def test_the_bot_hears_what_the_app_did(self):
        self.assertIn("sees it now", self.open(open=0.05))
        self.assertIn("Don't say it's open", self.open(quiet=0.05))
        self.assertEqual(tabs.waiting(self.home), [])

    def test_a_macs_answer_stands_over_an_iphones(self):
        self.assertIn("sees it now", self.open(phone=0.02, open=0.08))
        self.assertIn("iPhone", self.open(phone=0.02))
        self.assertEqual([tab["kind"] for tab in tabs.waiting(self.home)], ["browser"])

    def test_an_answer_can_come_before_the_tool_gets_there(self):
        tabs.answer(self.home, "artifact", "launch-board", "open")
        with mock.patch.object(tabs, "_WAIT", 30):
            self.assertIn("sees it now", self.board()["shown"])

    def test_with_no_app_the_tab_waits_and_a_late_answer_takes_it(self):
        self.assertIn("isn't open", self.open())
        self.assertEqual(len(tabs.waiting(self.home)), 1)
        tabs.answer(self.home, "browser", "", "quiet")
        self.assertEqual(tabs.waiting(self.home), [])

    def test_a_routine_doesnt_wait_for_an_app(self):
        with mock.patch.object(tabs, "_WAIT", 60):
            self.assertIn("isn't open", self.board(session="cron-1")["shown"])
        self.assertEqual([(tab["kind"], tab["target"]) for tab in tabs.waiting(self.home)], [("artifact", "launch-board")])

    def test_a_room_opens_none_in_the_bots_own_chat(self):
        with mock.patch.object(tabs, "_WAIT", 60):
            self.assertIn("from its card", self.board(session="room")["shown"])
            self.assertNotIn("card", json.loads(tools.open_tab({"what": "browser"}, session_id="room"))["shown"])
        self.assertEqual(tabs.waiting(self.home), [])

    def test_only_a_new_one_opens_by_itself(self):
        self.assertIn("shown", self.board())
        self.assertNotIn("shown", self.make(name="Launch"))
        self.assertIn("shown", self.make(open=True))


class WakeTests(ArtifactCase):
    def setUp(self):
        super().setUp()
        self.board()
        self.sent, self.rings = [], []
        test = self

        class Timer:
            def __init__(self, wait, ring, args):
                self.wait, self.ring, self.args, self.live = wait, ring, args, False

            def start(self):
                self.live = True
                test.rings.append(self)

            def cancel(self):
                self.live = False

        self.failing = 0

        def deliver(home, message):
            if self.failing:
                self.failing -= 1
                raise RuntimeError("starting")
            self.sent.append(message)

        self.wakes = wakes.Wakes(deliver=deliver, timer=Timer)
        artifacts.choose(self.home, "launch-board", wake=True)

    def change(self, sql, *values):
        self.wakes.note(self.home, "launch-board", [(sql, list(values))])

    def ring(self):
        live = [timer for timer in self.rings if timer.live]
        self.assertEqual(len(live), 1)
        live[0].live = False
        live[0].ring(*live[0].args)

    def test_one_message_after_the_last_change(self):
        self.change("UPDATE cards SET stage = ? WHERE id = ?", "done", 2)
        self.change("DELETE FROM cards WHERE id = 1")
        self.assertEqual(self.rings[-1].wait, 300)
        self.ring()
        self.assertEqual(len(self.sent), 1)
        self.assertTrue(self.sent[0].startswith('<usual-bot-artifact-changes id="launch-board" name="Launch board">'))
        self.assertIn('UPDATE cards SET stage = ? WHERE id = ?  with ["done", 2]', self.sent[0])
        self.assertLess(self.sent[0].index("UPDATE"), self.sent[0].index("DELETE"))
        self.wakes.resume([self.home])
        self.assertFalse(any(timer.live for timer in self.rings))

    def test_turned_off_nothing_is_sent(self):
        self.change("DELETE FROM cards")
        self.wakes.forget(self.home, "launch-board")
        self.assertFalse(any(timer.live for timer in self.rings))
        self.change("DELETE FROM cards")
        artifacts.choose(self.home, "launch-board", wake=False)
        self.ring()
        self.assertEqual(self.sent, [])

    def test_a_restart_loses_nothing(self):
        self.change("DELETE FROM cards")
        self.rings.clear()
        self.wakes.resume([self.home])
        self.ring()
        self.assertEqual(len(self.sent), 1)

    def test_tried_again_when_hermes_isnt_there(self):
        self.failing = 2
        self.change("DELETE FROM cards")
        with self.assertLogs("usual_bot_under_test.artifact_wakes", "WARNING"):
            for _ in range(3):
                self.ring()
        self.assertEqual(len(self.sent), 1)


class RegisterTests(unittest.TestCase):
    def test_every_tool_is_registered_and_listed(self):
        self.addCleanup(setattr, tools, "_running_routine", tools._running_routine)
        ctx = mock.Mock()
        plugin.register(ctx)
        names = [call.kwargs["name"] for call in ctx.register_tool.call_args_list]
        listed = (Path(plugin.__file__).parent / "plugin.yaml").read_text().split("provides_tools:")[1].split("author:")[0]
        self.assertEqual(names, [line.strip(" -") for line in listed.split("\n") if line.strip()])
        self.assertTrue(ctx.register_skill.call_args.args[1].is_file())

    def test_a_hermes_without_plugin_skills_still_has_the_tools(self):
        self.addCleanup(setattr, tools, "_running_routine", tools._running_routine)
        ctx = mock.Mock()
        ctx.register_skill.side_effect = AttributeError("register_skill")
        with self.assertLogs("usual_bot_under_test.artifact_tools", "WARNING"):
            plugin.register(ctx)
        self.assertEqual(ctx.register_tool.call_count, 4)


class DeleteTests(ArtifactCase):
    def test_the_page_and_its_data_are_gone(self):
        self.board()
        artifacts.remove(self.home, "launch-board")
        self.assertEqual(artifacts.every(self.home), [])
        self.assertEqual([entry.name for entry in artifacts.root(self.home).iterdir() if not entry.name.startswith(".")], [])
        self.assertFalse(self.data(sql="SELECT 1")["ok"])
        self.assertTrue(self.board()["ok"])

    def test_its_name_is_kept_until_its_made_again(self):
        self.board()
        artifacts.remove(self.home, "launch-board")
        self.assertEqual([(gone["id"], gone["name"]) for gone in artifacts.deleted(self.home)], [("launch-board", "Launch board")])
        # A routine that updates it hears that you deleted it, and doesn't bring it back.
        self.assertIn("The user deleted", self.data(sql="SELECT 1")["error"])
        self.board()
        self.assertEqual(artifacts.deleted(self.home), [])

    def test_only_the_newest_names_are_kept(self):
        with mock.patch.object(artifacts, "MAX_DELETED", 2):
            for name in ("one", "two", "three"):
                artifacts.save(self.home, name, {"who": "bot"}, name=name, text="<p>")
                artifacts.remove(self.home, name)
        self.assertEqual([gone["id"] for gone in artifacts.deleted(self.home)], ["two", "three"])


if __name__ == "__main__":
    unittest.main()
