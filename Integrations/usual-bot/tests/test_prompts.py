"""A question or approval in a gateway chat notifies with its prompt's ID, and once it's answered
anywhere, the devices that showed it take it down and those still waiting never hear it."""

import base64
import importlib.util
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent


def _load_plugin():
    # As a package, as Hermes loads it: the plugin's modules import one another relatively.
    spec = importlib.util.spec_from_file_location(
        "usual_bot_prompts", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()
store, push, relay, prompts = plugin.store, plugin.push, plugin.relay, plugin.prompts
DEVICE = {"relay": "https://push.example.com", "send_key": "k", "seal_key": base64.b64encode(bytes(32)).decode()}


def _session(**reads):
    """A fake `hermes_cli.plugin_session` with these reads."""
    module = types.ModuleType("hermes_cli.plugin_session")
    for name, value in reads.items():
        setattr(module, name, lambda value=value: value)
    package = types.ModuleType("hermes_cli")
    package.plugin_session = module
    return mock.patch.dict(sys.modules, {"hermes_cli": package, "hermes_cli.plugin_session": module})


class AsksTests(unittest.TestCase):
    """What `on_prompt` says, and where."""

    def setUp(self):
        self.pushed = []
        for patcher in (
            mock.patch.object(push, "_push_unless_hidden", lambda *args, **kw: self.pushed.append((args, kw))),
            mock.patch.object(push, "_profile", return_value="hermes"),
            mock.patch.object(store, "is_app_chat", lambda session_id: session_id == "s"),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def asks(self, kind, params, prompt_id="p1", **reads):
        self.pushed.clear()
        with _session(**(reads or {"session_source": "gui"})):
            push.on_prompt(session_id="s", kind=kind, prompt_id=prompt_id, execution_generation=None, params=params)
        return self.pushed[0][0][2] if self.pushed else None

    def test_each_kind_in_plain_words(self):
        self.assertEqual(self.asks("approval", {"command": "rm -rf build", "description": "recursive delete"}), "Wants to run a command: recursive delete")
        self.assertEqual(self.asks("approval", {"command": "rm -rf build"}), "Wants to run a command")
        self.assertEqual(self.asks("approval", {"kind": "access", "path": "~/notes", "risk": "It could read any file there."}), "Wants to open a folder: It could read any file there.")
        self.assertEqual(self.asks("approval", {"kind": "network", "host": "example.com"}), "Wants to reach a site")
        self.assertEqual(self.asks("sudo", {"command": "apt install jq"}), "Asks for the administrator password")
        self.assertEqual(self.asks("secret", {"env_var": "X", "prompt": "Token"}), "Asks for a secret")
        self.assertEqual(self.asks("clarify", {"question": "Which **bakery**?"}), "Which bakery?")
        frame = {"questions": [{"qid": "q0", "question": "Which day?"}, {"qid": "q1", "question": "What time?"}]}
        self.assertEqual(self.asks("clarify", frame), "Which day? What time?")
        self.assertEqual(self.asks("vault.unlock_prompt", {"backend": "1password"}), "Asks to unlock your password manager")
        self.assertEqual(self.asks("vault.code", {"site": "example.com"}), "Asks for a one-time code")
        self.assertEqual(self.asks("vault.save_login", {"origin": "https://example.com"}), "Asks to save a login")

    def test_to_the_bots_chat_with_the_prompt(self):
        self.asks("approval", {"command": "ls"}, prompt_id="p7")
        args, kw = self.pushed[0]
        self.assertEqual(args[:2] + args[3:], ("needs_you", "{name} needs you", "hermes"))
        self.assertEqual(kw, {"prompt": "p7", "ask": {"kind": "approval", "allows_once": True}})
        self.assertEqual(prompts.settle("p7"), ("hermes", []))

    def test_another_apps_chat_offers_no_answers(self):
        self.pushed.clear()
        with _session(session_source="gui"):
            push.on_prompt(session_id="other", kind="approval", prompt_id="p8", params={"command": "ls"})
        self.assertEqual(self.pushed[0][1], {"prompt": "p8", "ask": None})

    def test_an_unknown_kind_or_no_id_is_quiet(self):
        self.assertIsNone(self.asks("theme.apply", {}))
        self.assertIsNone(self.asks("approval", {"command": "ls"}, prompt_id=""))

    def test_only_in_the_apps_a_person_reads(self):
        self.assertIsNone(self.asks("approval", {"command": "ls"}, session_source="cli"))
        self.assertIsNone(self.asks("approval", {"command": "ls"}, session_source="acp"))
        self.assertIsNotNone(self.asks("approval", {"command": "ls"}, session_source="tui"))
        # A session handed over from another gateway is labelled `local`: its surface says.
        self.assertIsNotNone(self.asks("approval", {"command": "ls"}, session_source="local", session_surface="desktop"))
        self.assertIsNone(self.asks("approval", {"command": "ls"}, session_source="local", session_surface="cli"))
        # A Hermes from before `session_source`.
        self.assertIsNotNone(self.asks("approval", {"command": "ls"}, session_surface="tui"))


class RequestTests(unittest.TestCase):
    """`on_request` steps aside for the prompts `on_prompt` hears, and only those."""

    def setUp(self):
        self.pushed = []
        for patcher in (
            mock.patch.object(push, "_push_unless_hidden", lambda kind, title, text, chat: self.pushed.append(text)),
            mock.patch.object(push, "_profile", return_value="hermes"),
            mock.patch.object(push, "_surface", return_value="desktop"),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_with_the_prompt_hooks_a_gateway_chat_notifies_once(self):
        with mock.patch.object(push, "prompt_hooks", return_value=True):
            for kind in ("approval", "clarify", "sudo", "secret"):
                push.on_request(kind=kind, platform="local", prompt="ls")
            push.on_request(kind="elicitation", platform="local", prompt="Pick a repo")
            push.on_request(kind="approval", platform="desktop", prompt="ls")
        self.assertEqual(self.pushed, ["Pick a repo", "Wants to run a command"])

    def test_without_them_as_before(self):
        with mock.patch.object(push, "prompt_hooks", return_value=False):
            push.on_request(kind="approval", platform="local", prompt="ls")
            push.on_request(kind="sudo", platform="local", prompt="ls")
        self.assertEqual(self.pushed, ["Wants to run a command", "Asks for the administrator password"])

    def test_registered_only_where_hermes_has_them(self):
        for supported in (True, False):
            ctx = mock.Mock()
            with mock.patch.object(push, "prompt_hooks", return_value=supported):
                plugin.register(ctx)
            hooks = {call.args[0] for call in ctx.register_hook.call_args_list}
            self.assertEqual({"on_session_prompt", "on_session_prompt_settled"} <= hooks, supported)

    def test_outside_hermes_there_are_none(self):
        self.assertFalse(push.prompt_hooks())


class SettledTests(unittest.TestCase):
    """What the devices are sent, and taken down."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for patcher in (
            mock.patch.object(store, "_root", return_value=Path(folder.name)),
            mock.patch.object(relay, "seal", lambda key, payload: json.dumps(payload)),
            mock.patch.object(relay, "send", self.relay_send),
            mock.patch.object(store, "first_to_hear", lambda ids, _: [i for i in ids if i == "mac"]),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        store.put_device("mac", DEVICE | {"gateway": "g1"})
        store.put_device("phone", DEVICE)
        self.sent: list[tuple[str, str, dict]] = []
        self.while_waiting = lambda: None

    def relay_send(self, pushes, route="send"):
        for _, entry in pushes:
            self.sent.append((route, entry["device"], json.loads(entry["sealed"])))
        return {entry["device"]: "sent" for _, entry in pushes}

    def deliver(self, prompt=None):
        def sleep(_):
            self.while_waiting()

        with mock.patch.object(push.time, "sleep", sleep):
            push.deliver("needs_you", "{name} needs you", "Wants to run “ls”", "hermes", prompt=prompt)

    def settle(self, prompt):
        with mock.patch.object(push.threading, "Thread", lambda target, args, daemon: types.SimpleNamespace(start=lambda: target(*args))):
            push.on_prompt_settled(session_id="s", kind="approval", prompt_id=prompt, execution_generation=3, reason="settled")

    def test_only_a_prompts_notification_carries_its_id(self):
        prompts.opened("p1", "hermes")
        self.deliver(prompt="p1")
        self.deliver()
        self.assertEqual([sealed.get("prompt") for _, _, sealed in self.sent], ["p1", "p1", None, None])

    def test_answered_while_the_others_wait(self):
        prompts.opened("p2", "hermes")
        self.while_waiting = lambda: self.settle("p2")
        self.deliver(prompt="p2")
        self.assertEqual(
            [(route, device, sealed["kind"]) for route, device, sealed in self.sent],
            [("send", "mac", "needs_you"), ("clear", "mac", "settled")],
        )
        self.assertEqual(self.sent[1][2], {"kind": "settled", "chat": "hermes", "prompt": "p2", "gateway": "g1"})

    def test_answered_after_every_device_heard(self):
        prompts.opened("p3", "hermes")
        self.deliver(prompt="p3")
        self.sent.clear()
        self.settle("p3")
        self.assertEqual(sorted(device for _, device, _ in self.sent), ["mac", "phone"])
        self.assertEqual({route for route, _, _ in self.sent}, {"clear"})
        # Settled once.
        self.sent.clear()
        self.settle("p3")
        self.assertEqual(self.sent, [])

    def test_answered_before_any_device_heard(self):
        prompts.opened("p4", "hermes")
        self.settle("p4")
        self.deliver(prompt="p4")
        self.assertEqual(self.sent, [])

    def test_answered_while_it_was_being_sent(self):
        prompts.opened("p5", "hermes")
        prompts.settle("p5")
        self.assertEqual(prompts.sent("p5", ["mac"]), ["mac"])

    def test_a_prompt_never_sent_here_clears_nothing(self):
        self.settle("elsewhere")
        self.assertEqual(self.sent, [])


class InternalTurnTests(unittest.TestCase):
    """A helper's or a fork's turn never notifies, where Hermes can say so."""

    def setUp(self):
        self.pushed = []
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for patcher in (
            mock.patch.object(push, "_push_unless_hidden", lambda kind, title, text, chat, interim=False: self.pushed.append(text)),
            mock.patch.object(push, "_profile", return_value="hermes"),
            mock.patch.object(push.store, "_root", return_value=Path(folder.name)),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        plugin._before_turn(session_id="s", platform="desktop", conversation_history=[], user_message="", turn_id="t1")

    def speak(self, **reads):
        self.pushed.clear()
        with _session(**reads):
            push.on_interim(text="On it", surface="desktop", turn_id="t1")
            push.on_reply(assistant_response="Done", platform="desktop", conversation_history=[])
        return self.pushed

    def test_a_fork_or_a_helper_is_quiet(self):
        for origin in ("background_review", "side_question", "plugin_fork:other"):
            self.assertEqual(self.speak(fork_origin=origin, in_delegated_child=False), [])
        self.assertEqual(self.speak(fork_origin="", in_delegated_child=True), [])

    def test_the_chats_own_turn_notifies(self):
        self.assertEqual(self.speak(fork_origin="", in_delegated_child=False), ["On it", "Done"])

    def test_a_hermes_that_cant_say(self):
        self.assertEqual(self.speak(), ["On it", "Done"])


if __name__ == "__main__":
    unittest.main()
