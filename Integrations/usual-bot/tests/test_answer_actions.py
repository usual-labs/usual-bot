"""A question or approval's notification carries what the app needs to answer it from the
notification: Allow Once and Deny, or a question's choices and a typed answer."""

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
        "usual_bot_answers", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()
store, push, relay, prompts = plugin.store, plugin.push, plugin.relay, plugin.prompts
DEVICE = {"relay": "https://push.example.com", "send_key": "k", "seal_key": base64.b64encode(bytes(32)).decode()}


class AskTests(unittest.TestCase):
    def test_an_approval_offers_once_when_hermes_does(self):
        self.assertEqual(
            push.ask_for("approval", {"choices": ["once", "session", "always", "deny"]}),
            {"kind": "approval", "allows_once": True},
        )
        self.assertEqual(push.ask_for("approval", {"choices": ["deny"]}), {"kind": "approval", "allows_once": False})
        # No choices: the app offers "once", as its card does.
        self.assertEqual(push.ask_for("approval", {}), {"kind": "approval", "allows_once": True})

    def test_a_questions_choices_when_they_fit(self):
        event = {"question": "Which?", "choices": ["Red", "Green"], "multi_select": False}
        self.assertEqual(push.ask_for("clarify", event), {"kind": "question", "choices": ["Red", "Green"]})
        frame = {"questions": [{"qid": "q0", "question": "Which?", "choices": ["A"]}]}
        self.assertEqual(push.ask_for("clarify", frame), {"kind": "question", "choices": ["A"]})

    def test_a_typed_answer_only_when_they_dont(self):
        typed = {"kind": "question", "choices": []}
        self.assertEqual(push.ask_for("clarify", {"question": "Why?"}), typed)
        self.assertEqual(push.ask_for("clarify", {"choices": list("abcde")}), typed)
        self.assertEqual(push.ask_for("clarify", {"choices": ["a", "b"], "multi_select": True}), typed)
        self.assertEqual(push.ask_for("clarify", {"choices": ["a", "x" * 201]}), typed)

    def test_nothing_for_secrets_or_several_questions(self):
        self.assertIsNone(push.ask_for("sudo", {"command": "ls"}))
        self.assertIsNone(push.ask_for("secret", {}))
        self.assertIsNone(push.ask_for("vault.code", {}))
        two = {"questions": [{"qid": "a", "question": "One?"}, {"qid": "b", "question": "Two?"}]}
        self.assertIsNone(push.ask_for("clarify", two))


class SealedAskTests(unittest.TestCase):
    """What each device's sealed notification carries."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.sent = []
        for patcher in (
            mock.patch.object(store, "_root", return_value=Path(folder.name)),
            mock.patch.object(relay, "seal", lambda key, payload: json.dumps(payload)),
            mock.patch.object(relay, "send", self.relay_send),
            mock.patch.object(store, "first_to_hear", lambda ids, _: ids),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        store.put_device("mac", DEVICE)
        store.put_device("phone", DEVICE | {"previews": False})

    def relay_send(self, pushes, route="send"):
        for _, entry in pushes:
            self.sent.append((entry["device"], json.loads(entry["sealed"])))
        return {entry["device"]: "sent" for _, entry in pushes}

    def deliver(self, ask, prompt="p1", preview="Which?"):
        prompts.opened(prompt, "hermes")
        with mock.patch.object(push.time, "sleep", lambda _: None):
            push.deliver("needs_you", "{name} needs you", preview, "hermes", prompt=prompt, ask=ask)
        return dict(self.sent)

    def test_the_choices_only_where_previews_show(self):
        sealed = self.deliver({"kind": "question", "choices": ["Red", "Green"]})
        self.assertEqual(sealed["mac"]["ask"], {"kind": "question", "choices": ["Red", "Green"]})
        self.assertEqual(sealed["phone"]["ask"], {"kind": "question", "choices": []})

    def test_an_approval_everywhere(self):
        sealed = self.deliver({"kind": "approval", "allows_once": True}, prompt="p2")
        self.assertEqual({device: s["ask"] for device, s in sealed.items()}, {
            "mac": {"kind": "approval", "allows_once": True},
            "phone": {"kind": "approval", "allows_once": True},
        })

    def test_choices_too_long_to_seal_leave_the_typed_answer(self):
        persian = "کدام محیط را برای انتشار امروز آماده کنم و چه چیزی را اول بررسی کنیم؟ "
        sealed = self.deliver(
            {"kind": "question", "choices": [persian[:60] + str(n) for n in range(4)]}, prompt="p3",
            preview=(persian * 4)[:240])
        self.assertEqual(sealed["mac"]["ask"], {"kind": "question", "choices": []})
        self.assertLessEqual(len(json.dumps(sealed["mac"])), push._READ_ROOM)

    def test_no_ask_without_a_prompt(self):
        with mock.patch.object(push.time, "sleep", lambda _: None):
            push.deliver("needs_you", "{name} needs you", "Which?", "hermes", ask={"kind": "approval"})
        self.assertTrue(all("ask" not in sealed for _, sealed in self.sent))


if __name__ == "__main__":
    unittest.main()
