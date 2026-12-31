"""A Bot is told about Usual Bot once per chat the app opened, and nowhere else, and how to write
there on every turn after."""

import importlib.util
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent


def _load_plugin():
    # As a package, as Hermes loads it: the plugin's modules import one another relatively.
    spec = importlib.util.spec_from_file_location(
        "usual_bot_under_test", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()
store = plugin.store
context = plugin.context


class PluginCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for patcher in (
            mock.patch.object(store, "_root", return_value=Path(folder.name)),
            mock.patch.object(plugin.push, "_profile", return_value="scout"),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def turn(self, session="s1", history=None, platform="tui", parent="", message="hi"):
        history = history if history is not None else [{"role": "user", "content": message}]
        return plugin._before_turn(
            session_id=session, parent_session_id=parent, platform=platform, conversation_history=history,
            user_message=message, is_first_turn=True, model="m", task_id="t", turn_id="u", sender_id="")


class ContextTests(PluginCase):
    def test_a_chat_the_app_opened_is_told(self):
        store.note_chat("s1")
        self.assertEqual(self.turn(), {"context": context.TEXT})

    def test_other_chats_arent(self):
        store.note_chat("s1")
        self.assertIsNone(self.turn(session="s2"))

    def test_only_once_while_the_history_has_it_then_the_voice_line(self):
        store.note_chat("s1")
        # Hermes keeps what it sent as the message's `api_content` and gives it back on later turns.
        told = [
            {"role": "user", "content": "hi", "api_content": "hi\n\n" + context.TEXT},
            {"role": "assistant", "content": "Hello."},
            {"role": "user", "content": "and now?"},
        ]
        self.assertEqual(self.turn(history=told), {"context": context.VOICE})

    def test_a_chat_told_the_earlier_text_gets_this_one(self):
        store.note_chat("s1")
        old = [{"role": "user", "content": "hi", "api_content": "hi\n\n<usual-bot-context>\nThis chat is in Usual Bot"},
               {"role": "user", "content": "and now?"}]
        self.assertEqual(self.turn(history=old), {"context": context.TEXT})

    def test_the_voice_line_never_counts_as_the_context(self):
        self.assertFalse(context.told([{"role": "user", "content": "hi", "api_content": "hi\n\n" + context.VOICE}]))

    def test_again_once_compression_drops_it(self):
        store.note_chat("s1")
        compressed = [{"role": "user", "content": "[summary of earlier turns]"}, {"role": "user", "content": "next"}]
        self.assertEqual(self.turn(history=compressed), {"context": context.TEXT})

    def test_a_message_with_images_carries_it_as_a_part(self):
        store.note_chat("s1")
        told = [{"role": "user", "content": [{"type": "image_url"}, {"type": "text", "text": context.TEXT}]}]
        self.assertEqual(self.turn(history=told), {"context": context.VOICE})

    def test_a_chat_compression_moved_to_a_new_session_is_still_the_apps(self):
        store.note_chat("old")
        self.assertIsNotNone(self.turn(session="new", parent="old"))
        # Remembered under its new ID, so it stays the app's once the old one is forgotten.
        self.assertIn("new", store._read("chats.json"))

    def test_helpers_and_routines_arent_told(self):
        store.note_chat("s1")
        for platform in ("subagent", "cron"):
            self.assertIsNone(self.turn(session="child", parent="s1", platform=platform), platform)
        self.assertNotIn("child", store._read("chats.json"))

    def test_a_room_turn_gets_only_the_voice_line(self):
        # The app shows every room on the gateway, and rooms aren't told about widgets this way.
        self.assertEqual(self.turn(session="member", platform="bot_room"), {"context": context.VOICE})
        self.assertNotIn("member", store._read("chats.json"))

    def test_a_chat_unused_for_30_days_is_forgotten(self):
        store.note_chat("s1")
        later = time.time() + store.CHAT_LIFETIME + 1
        with mock.patch.object(store.time, "time", return_value=later):
            self.assertIsNone(self.turn())

    def test_using_it_keeps_it(self):
        store.note_chat("s1")
        day = time.time() + 2 * 24 * 3600
        with mock.patch.object(store.time, "time", return_value=day):
            self.turn()
        with mock.patch.object(store.time, "time", return_value=day + store.CHAT_LIFETIME - 60):
            self.assertIsNotNone(self.turn())

    def test_a_broken_store_never_stops_the_turn(self):
        with mock.patch.object(store, "_read", side_effect=OSError("disk")):
            self.assertIsNone(self.turn())

    def test_the_text_says_who_and_what_shows(self):
        for words in ("Usual Bot", "isn't Hermes's official app", "Nous Research", "MEDIA:", "::preview",
                      "also send it on a MEDIA: line"):
            self.assertIn(words, context.TEXT)
        # Once per chat, so it can say more than the line sent every turn.
        self.assertLess(len(context.TEXT), 3000)

    def test_the_text_says_how_to_write_before_what_renders(self):
        for words in ("texts", "one to four sentences", "first send one short line", "Say what happened, not how",
                      "If your own instructions set a different voice, theirs wins", "For example"):
            self.assertIn(words, context.TEXT)
        self.assertLess(context.TEXT.index("Write to the user"), context.TEXT.index("What shows here"))
        # Written as prose: a list of what renders reads as an invitation to use all of it.
        self.assertNotRegex(context.TEXT, r"(?m)^\s*[-*] ")
        self.assertNotIn("tables and code blocks", context.TEXT)

    def test_the_voice_line_is_short_and_defers_to_the_bots_own(self):
        self.assertIn("Your own instructions can set another tone and length", context.VOICE)
        self.assertLess(len(context.VOICE), 320)

    def test_the_voice_line_keeps_the_line_before_long_work_whatever_the_voice(self):
        # Bots with their own SOUL voice took the old "unless your own instructions…" as leave to
        # skip it, and the context saying it once was hundreds of messages back by then.
        self.assertIn("first send one short line", context.VOICE)
        self.assertIn("whatever voice", context.VOICE)
        self.assertNotIn("unless your own instructions", context.VOICE)


class OlderAppTests(PluginCase):
    """The plugin is every device's, and one of them can have a newer app than the others: a beta on the Mac updates
    it under an older iPhone. The app says what it can show as it says which chat you're reading."""

    def setUp(self):
        super().setUp()
        store.note_chat("s1")

    def said(self, history=None):
        return self.turn(history=history)["context"]

    def test_only_an_app_that_shows_artifacts_has_its_bots_told_about_them(self):
        store.set_open("mac", "scout", True, ["artifacts"])
        self.assertEqual(self.said(), context.TEXT + "\n\n" + context.ARTIFACTS)
        store.set_open("mac", "scout", True)
        self.assertEqual(self.said(), context.TEXT)

    def test_the_one_you_have_the_chat_open_in_counts_before_the_one_you_used_last(self):
        store.set_open("iphone", "scout", True)
        store.set_open("mac", "ada", True, ["artifacts"])
        self.assertFalse(store.shows("artifacts", "scout"))
        # You're at the Mac, and the iPhone lies there with the chat on its screen.
        store.set_open("iphone", "scout", False)
        self.assertTrue(store.shows("artifacts", "scout"))

    def test_with_it_open_nowhere_its_the_app_you_used_last(self):
        self.assertFalse(store.shows("artifacts", "scout"))
        store.set_open("iphone", None, True)
        store.set_open("mac", "scout", True, ["artifacts"])
        store.set_open("mac", None, False)
        self.assertTrue(store.shows("artifacts", "scout"))
        store.set_open("iphone", "ada", True)
        self.assertFalse(store.shows("artifacts", "scout"))

    def test_told_once_when_an_app_that_shows_them_comes_later(self):
        store.set_open("mac", "scout", True, ["artifacts"])
        history = [{"role": "user", "content": "hi", "api_content": "hi\n\n" + context.TEXT}, {"role": "user", "content": "and now?"}]
        self.assertEqual(self.said(history), context.ARTIFACTS + "\n\n" + context.VOICE)
        history.insert(1, {"role": "user", "content": "x", "api_content": "x\n\n" + context.ARTIFACTS})
        self.assertEqual(self.said(history), context.VOICE)
        # The chat context says it replaces what was said before it, so this goes with it.
        self.assertEqual(self.said(history[1:]), context.TEXT + "\n\n" + context.ARTIFACTS)

    def test_the_text_is_what_every_app_takes_out_of_a_message(self):
        # A message with a picture keeps it in its words, and an older app knows only this tag.
        self.assertTrue(context.ARTIFACTS.startswith("<usual-bot-context ") and context.ARTIFACTS.endswith("</usual-bot-context>"))
        self.assertNotIn("artifact", context.TEXT)


class BotTurnTests(PluginCase):
    """A turn another Bot started is told, every time, that its reply goes back to that Bot."""

    ASK = "Message from 🤖 CMO (@cmo): Make the Work Analyst a routine on my profile."
    NOTE = "Message from 🤖 dr eggbot (@dr-eggbot): [no reply needed] The test passed."

    def told_history(self, message):
        return [{"role": "user", "content": "hi", "api_content": "hi\n\n" + context.TEXT},
                {"role": "assistant", "content": "Hello."}, {"role": "user", "content": message}]

    def test_an_ask_says_the_reply_goes_back(self):
        store.note_chat("s1")
        said = self.turn(history=self.told_history(self.ASK), message=self.ASK)["context"]
        self.assertNotIn(context.TEXT, said)
        self.assertNotIn(context.VOICE, said)
        for words in ("from CMO, another Bot", "goes back to CMO", "Write the reply to CMO", "don't address the user"):
            self.assertIn(words, said)

    def test_a_note_says_nothing_goes_back(self):
        store.note_chat("s1")
        said = self.turn(history=self.told_history(self.NOTE), message=self.NOTE)["context"]
        self.assertIn("Nothing goes back to dr eggbot", said)
        self.assertNotIn("Write the reply", said)

    def test_a_chat_not_yet_told_gets_both(self):
        store.note_chat("s1")
        said = self.turn(message=self.ASK)["context"]
        self.assertTrue(said.startswith(context.TEXT))
        self.assertIn("goes back to CMO", said)

    def test_the_line_never_counts_as_the_context(self):
        # After compression drops the context, a kept Bot turn's line mustn't stop it coming back.
        line = context.bot_turn("CMO", False)
        self.assertFalse(context.told([{"role": "user", "content": self.ASK, "api_content": self.ASK + line}]))

    def test_other_chats_get_no_line_and_your_own_messages_get_the_voice(self):
        store.note_chat("s1")
        self.assertIsNone(self.turn(session="s2", message=self.ASK))
        mine = "Message from me: hi"
        self.assertEqual(self.turn(history=self.told_history(mine), message=mine), {"context": context.VOICE})

    def test_a_name_with_brackets_keeps_them(self):
        self.assertEqual(context.bot_sender("Message from 🤖 Dr. (Egg) Bot (@egg): hi"), ("Dr. (Egg) Bot", False))
        self.assertIsNone(context.bot_sender("Message from 🤖 nobody"))


if __name__ == "__main__":
    unittest.main()
