"""Push: tells your devices what agents do, through Usual's push relay, even when Usual Bot isn't running.
Browsers are told through their own push services instead (`webpush`).

Hooks only watch: anything going wrong here is logged and never touches an agent's turn.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import logging
import threading
import time
from collections import OrderedDict
from pathlib import Path

from . import prompts, relay, store, webpush
from .plain import banner, plain
from .turns import asked_by_bot, asked_hidden, said

logger = logging.getLogger(__name__)

# Where a person talks to the agent. Leaves out helpers ("subagent"), routines and other platforms.
_CHAT_PLATFORMS = {"tui", "desktop", "dashboard"}
# A gateway's own chats (`hermes gateway`) ask for input as "local", whichever app made them, a
# terminal's or an editor's included; Hermes's plugin session API says which.
_GATEWAY_PLATFORM = "local"
_ROOM_PLATFORM = "bot_room"
# A room's activity reports on a queue of its own, so it can land just after the reply's hook.
_ROOM_ACTIVITY_DELAY = 1.5
_PREVIEW_LIMIT = 240
_HIDDEN = {"message": "New message. Open Usual Bot to read it.", "needs_you": "Open Usual Bot to answer."}
# The relay refuses a sealed text over 3000 characters: 2222 bytes of JSON once its base64, nonce
# and tag are taken off. Less the gateway's tag, which `relay` adds.
_READ_ROOM = 2100
# Turns whose words reach your devices, by Hermes's turn ID, as `pre_llm_call` saw them start: what
# a Bot says mid-turn arrives without the turn's history, so this is the only place to tell.
_LOUD_TURNS: OrderedDict[str, None] = OrderedDict()
_LOUD_TURNS_LIMIT = 256
_LOUD_TURNS_LOCK = threading.Lock()
# How long your other devices wait after the one you're using, or used last, hears the reply. Long
# enough to read it there first, as Telegram does; short enough that a phone in your pocket still
# buzzes.
LATER = 20
TEST = {"title": "Usual Bot", "body": "Notifications from your gateway are working."}


def tag(text: str) -> str:
    """A short stand-in for a chat or device in the log, the same as the app's `Trace.tag`, so the
    gateway's lines and each device's line up without naming anything."""
    return hashlib.sha256(text.encode()).hexdigest()[:8]


def _tags(device_ids: list[str]) -> str:
    return ",".join(tag(device_id) for device_id in device_ids) or "none"


def _home() -> Path:
    """The profile whose hook is running. Only right in the hook itself: a thread it starts sees
    the gateway's main home, as a gateway serving several profiles sets the home per call."""
    from hermes_constants import get_hermes_home

    return Path(get_hermes_home())


def _profile() -> str:
    home = _home()
    return home.name if home.parent.name == "profiles" else "default"


def _is_hidden(home: Path) -> bool:
    """Hidden from the sidebar, in Usual Bot or the official app: it keeps working, quietly.

    Hermes keeps that in the profile's ``profile.yaml``, under ``ui_meta['hermes-bots'].hidden``.
    """
    try:
        try:
            from hermes_yaml import safe_load
        except ImportError:  # A Hermes from before its own YAML module.
            from yaml import safe_load
        meta = safe_load((home / "profile.yaml").read_text(encoding="utf-8-sig")) or {}
        return meta.get("ui_meta", {}).get("hermes-bots", {}).get("hidden") is True
    except Exception:  # Missing or odd: notify, as before hiding existed.
        return False


def _shorten(text: str) -> str:
    line = " ".join(text.split())
    return line if len(line) <= _PREVIEW_LIMIT else line[: _PREVIEW_LIMIT - 1] + "…"


def deliver(
    kind: str, title: str, preview: str, chat: str, speaker: str | None = None, interim: bool = False,
    prompt: str | None = None, ask: dict | None = None,
) -> None:
    """To the device you're using, or else the one you used last, and `LATER` seconds after to
    every other device that wants it, unless you've read that chat by then. While you use the Mac app,
    which tells you by itself, every device waits. Nothing goes when the
    chat's level or mute leaves this kind out, for every device (`store.allows`). Nothing goes while
    you're reading that chat on any device. A browser you aren't using hears only when no Mac or
    iPhone is signed up, or when it asked to hear always (`webpush.heard`). `interim` is what a Bot
    says before its reply, which the app doesn't count as unread on its own: it reaches only that
    first device, and the others hear just the reply. `prompt` is the question or approval it asks
    you to answer: once that's answered or gone, the devices still waiting don't hear about it.
    `ask` is what the notification can answer about it without opening the app (`ask_for`).

    Blocks for `LATER` when some devices wait: call it on a thread of its own."""
    if prompt and prompts.settled(prompt):
        return
    if not store.allows(chat, kind):
        logger.info("usual-bot: push held chat=%s kind=%s: its level or mute", tag(chat), kind)
        return
    if store.is_open(chat):
        logger.info("usual-bot: push held chat=%s kind=%s: open on a device", tag(chat), kind)
        return
    since = time.time()
    settings = store.settings()
    names = settings["names"]
    if kind == "message":
        preview = banner(preview)  # First line; a room's name prefix goes on after.
    if speaker:
        preview = f"{names.get(speaker, speaker)}: {preview}"
    title = title.format(name=names.get(chat, chat))
    devices = settings["devices"]
    wanting = [
        device_id
        for device_id, device in devices.items()
        if device.get(kind, True) and chat not in device.get("muted", [])
    ]
    wanting = webpush.heard(wanting, devices, store.in_use_now(wanting))
    first = store.first_to_hear(wanting, devices)
    rest = [device_id for device_id in wanting if device_id not in first]
    if interim:
        rest = []
    logger.info(
        "usual-bot: push chat=%s kind=%s now=%s later=%s", tag(chat), kind, _tags(first), _tags(rest)
    )
    _send(first, kind, title, preview, chat, interim, prompt, ask, speaker)
    if not rest:
        return
    time.sleep(LATER)
    if prompt and prompts.settled(prompt):
        logger.info("usual-bot: push skipped chat=%s later=%s: answered meanwhile", tag(chat), _tags(rest))
    elif not store.allows(chat, kind):
        logger.info("usual-bot: push skipped chat=%s later=%s: muted meanwhile", tag(chat), _tags(rest))
    elif not (store.is_open(chat) or store.read_since(chat, since)):
        _send(rest, kind, title, preview, chat, interim, prompt, ask, speaker)
    else:
        logger.info("usual-bot: push skipped chat=%s later=%s: read meanwhile", tag(chat), _tags(rest))


def _send(
    device_ids: list[str], kind: str, title: str, preview: str, chat: str, interim: bool, prompt: str | None = None,
    ask: dict | None = None, speaker: str | None = None,
) -> None:
    # Read again: a device may have gone, or had clears owed, while the others waited.
    devices = store.devices()
    pushes = []
    browsers = []
    carried: dict[str, list[str]] = {}
    for device_id in device_ids:
        if (device := devices.get(device_id)) is None:
            continue
        body = _HIDDEN[kind] if not device.get("previews", True) else (
            _shorten(preview) if kind == "needs_you" else preview
        )
        payload = {"title": title, "body": body, "chat": chat, "kind": kind, "sound": device.get("sound", True)}
        # A newer app shows the speaking Bot first. Older apps ignore these; title and the prefixed
        # body stay as they are. Previews off already replaced the body, so the speaker stays out.
        if speaker and kind == "message" and chat.startswith("room:") and device.get("previews", True):
            payload["speaker"] = speaker
            payload["speaker_name"] = store.settings()["names"].get(speaker, speaker)
        # When it left, so the device can log how long the relay and Apple took (`notification.received`).
        payload["sent_at"] = round(time.time(), 3)
        if interim:
            payload["interim"] = True
        if prompt:
            payload["prompt"] = prompt
            if ask:
                payload["ask"] = _sealed_ask(ask, device.get("previews", True))
                # Choices in a script JSON escapes (6 bytes a character) can pass what the relay
                # takes: the typed answer still fits.
                if len(json.dumps(payload)) > _READ_ROOM and payload["ask"].get("choices"):
                    payload["ask"] = {"kind": "question", "choices": []}
        if webpush.is_web(device):
            # A browser can't be sent the silent push that takes a notification down, so it's never
            # owed a clear or told about one: its page closes a chat's notifications itself.
            browsers.append((device_id, device, payload))
            continue
        if read := _fitting(payload, chat, store.owed_clears(device_id)):
            payload["read"] = carried[device_id] = read
        pushes.append((device["relay"], relay.push(device_id, device, kind, payload, chat)))
    if not (pushes or browsers):
        return
    started = time.monotonic()
    fates = relay.send(pushes) if pushes else {}
    fates |= webpush.send(browsers, chat)
    logger.info(
        "usual-bot: push sent chat=%s ms=%d %s",
        tag(chat),
        (time.monotonic() - started) * 1000,
        " ".join(f"{tag(device_id)}={fate}" for device_id, fate in fates.items()),
    )
    _forget_gone(fates)
    web = {device_id for device_id, _, _ in browsers}
    sent = [device_id for device_id, fate in fates.items() if fate == "sent" and device_id not in web]
    for device_id in sent:
        if device_id in carried:
            store.paid_clears(device_id, carried[device_id])
    store.note_told(sent, chat)
    if prompt and (late := prompts.sent(prompt, sent)):
        _clear_prompt(late, chat, prompt)


# A question's choices go as buttons when there are this few, each this short; otherwise the
# notification offers a typed answer only. The app takes the same number (`NotificationActions`).
_MAX_CHOICES = 4
_MAX_CHOICE = 200


def ask_for(kind: str, params: dict) -> dict | None:
    """What a notification can answer without opening the app: Allow Once and Deny on an approval,
    and a question's choices or a typed answer. `None` for anything else, such as a secret, and for
    several questions at once, which the app answers."""
    if kind == "approval":
        choices = params.get("choices")
        offered = [str(choice) for choice in choices] if isinstance(choices, list) else []
        return {"kind": "approval", "allows_once": not offered or "once" in offered}
    if kind != "clarify":
        return None
    questions = params.get("questions")
    if isinstance(questions, list):
        if len(questions) != 1 or not isinstance(questions[0], dict):
            return None
        params = questions[0]
    choices = params.get("choices")
    choices = [str(choice) for choice in choices] if isinstance(choices, list) else []
    fits = (
        not params.get("multi_select")
        and 0 < len(choices) <= _MAX_CHOICES
        and all(0 < len(choice) <= _MAX_CHOICE for choice in choices)
    )
    return {"kind": "question", "choices": choices if fits else []}


def _sealed_ask(ask: dict, previews: bool) -> dict:
    """With previews off, a question's buttons would say what was asked: a typed answer only."""
    if ask.get("kind") == "question" and not previews:
        return {"kind": "question", "choices": []}
    return ask


def _fitting(payload: dict, chat: str, owed: list[str]) -> list[str]:
    """The owed clears that fit beside the notification, this chat's first, so the read ones about
    it go before the new one shows. The rest wait for the next notification."""
    owed = sorted(owed, key=lambda known: known != chat)
    room = _READ_ROOM - len(json.dumps(payload))
    read: list[str] = []
    for known in owed:
        room -= len(json.dumps(known)) + 2
        if room < 0:
            break
        read.append(known)
    return read


def present(device: str, chat: str | None, active: bool | None) -> None:
    """A device's presence report: the chat it has in front of you, and whether you're using it.

    A chat left on screen on a device you aren't using (a Mac you walked away from) isn't read, so
    your other devices keep what they show about it. An app from before `active` reads as today."""
    store.set_open(device, chat, active)
    if chat and active is not False:
        read_on(device, chat)


def read_on(reader: str, chat: str) -> None:
    """You're reading `chat` on `reader`: your other devices take down what they show about it.

    Runs on every presence report, so it sends only to devices notified about it since."""
    others = store.take_told(chat, reader)
    if others:
        threading.Thread(target=_safely, args=(_clear, others, chat), daemon=True).start()


def _apple(device_ids: list[str], devices: dict[str, dict]) -> list[str]:
    """Those a silent push can reach: browsers forbid them."""
    return [key for key in device_ids if key in devices and not webpush.is_web(devices[key])]


def _clear(device_ids: list[str], chat: str) -> None:
    devices = store.devices()
    pushes = [(devices[key]["relay"], relay.clear(key, devices[key], chat)) for key in _apple(device_ids, devices)]
    if pushes:
        _forget_gone(relay.send(pushes, route="clear"))


def _clear_prompt(device_ids: list[str], chat: str, prompt: str) -> None:
    devices = store.devices()
    pushes = [
        (devices[key]["relay"], relay.settled(key, devices[key], chat, prompt)) for key in _apple(device_ids, devices)
    ]
    if pushes:
        logger.info("usual-bot: push settled chat=%s devices=%s", tag(chat), _tags(device_ids))
        _forget_gone(relay.send(pushes, route="clear"))


def send_test(device_id: str) -> str:
    """Answers the relay's verdict for that device, such as `sent`."""
    device = store.devices().get(device_id)
    if device is None:
        return "gone"
    payload = TEST | {"kind": "test", "sound": device.get("sound", True)}
    if webpush.is_web(device):
        fates = webpush.send([(device_id, device, payload)], None)
    else:
        fates = relay.send([(device["relay"], relay.push(device_id, device, "test", payload, None))])
    _forget_gone(fates)
    return fates.get(device_id, "failed")


def _forget_gone(fates: dict[str, str]) -> None:
    for device_id, fate in fates.items():
        if fate == "gone":
            store.remove_device(device_id)


def _push(kind: str, title: str, preview: str, chat: str) -> None:
    threading.Thread(target=_safely, args=(deliver, kind, title, preview, chat), daemon=True).start()


def _push_unless_hidden(
    kind: str, title: str, preview: str, chat: str, interim: bool = False, prompt: str | None = None,
    ask: dict | None = None,
) -> None:
    """A Bot's own chat. A hidden Bot still speaks up in rooms, which aren't hidden."""
    home = _home()

    def deliver_unless_hidden() -> None:
        if not _is_hidden(home):
            deliver(kind, title, preview, chat, interim=interim, prompt=prompt, ask=ask)

    threading.Thread(target=_safely, args=(deliver_unless_hidden,), daemon=True).start()


def _safely(action, *args) -> None:
    try:
        action(*args)
    except Exception as error:  # Named only: an error can quote the message.
        logger.warning("usual-bot: couldn't notify: %s", type(error).__name__)


def _deliver_room_reply(profile: str, text: str, interim: bool) -> None:
    """The reply's hook doesn't say which room, but that member's activity just did."""
    time.sleep(_ROOM_ACTIVITY_DELAY)
    if room := store.room_of(profile):
        deliver("message", "{name}", text, f"room:{room}", speaker=profile, interim=interim)


def _is_loud(platform: str, conversation_history) -> bool:
    return platform in _CHAT_PLATFORMS | {_ROOM_PLATFORM} and not (
        asked_hidden(conversation_history) or asked_by_bot(conversation_history)
    )


def on_turn_start(turn_id="", platform="", conversation_history=None, **_) -> None:
    """Remembers whether what the Bot says on the way to its reply should notify too."""
    if not turn_id or not _is_loud(platform, conversation_history):
        return
    with _LOUD_TURNS_LOCK:
        _LOUD_TURNS[turn_id] = None
        while len(_LOUD_TURNS) > _LOUD_TURNS_LIMIT:
            _LOUD_TURNS.popitem(last=False)


def _internal() -> bool:
    """Hermes's own work in the chat: a helper's (`delegate_task`) turn, or a detached fork's, such as
    a background review or a side question. Hermes 0.23.6 runs neither through these hooks with a
    chat's platform; this keeps them quiet if one ever does. An older Hermes can't say: not internal."""
    # Imported by name: Hermes publishes these two, not the module.
    try:
        from hermes_cli.plugin_session import in_delegated_child

        if in_delegated_child():
            return True
    except Exception:  # noqa: BLE001 - can't tell: the chat's own turn, as before
        pass
    try:
        from hermes_cli.plugin_session import fork_origin

        return bool(fork_origin())
    except Exception:  # noqa: BLE001 - can't tell: the chat's own turn, as before
        return False


def on_interim(text="", surface="", turn_id="", **_) -> None:
    """What a Bot says before it's done, such as "On it, looking now". A turn `pre_llm_call` didn't
    see start, like a side question's fork, stays quiet."""
    with _LOUD_TURNS_LOCK:
        loud = bool(turn_id) and turn_id in _LOUD_TURNS
    if loud and not _internal():
        _notify(text, surface, interim=True)


def on_reply(assistant_response="", platform="", conversation_history=None, **_) -> None:
    if _is_loud(platform, conversation_history) and not _internal():
        _notify(assistant_response, platform)


def _notify(response, platform: str, interim: bool = False) -> None:
    # A Bot that chose not to reply (`[SILENT]`, often a routine or a finished process) has no news.
    words = said(response)
    if not isinstance(words, str) or not words.strip():
        return
    text = words
    if platform in _CHAT_PLATFORMS:
        _push_unless_hidden("message", "{name}", text, _profile(), interim)
    elif platform == _ROOM_PLATFORM:
        threading.Thread(target=_safely, args=(_deliver_room_reply, _profile(), text, interim), daemon=True).start()


# A local session's launch label, as Hermes's `session_source()` says it, and the app it means.
_SOURCE_SURFACE = {"tui": "tui", "gui": "desktop", "cli": "cli", "acp": "acp", "tool": "cli", "oneshot": "cli"}


def _surface() -> str:
    """The app a gateway chat's turn runs for: ``tui``, ``desktop``, ``cli`` or ``acp``. From Hermes's
    public `session_source()` where it says; its private `session_surface()` covers the rest, such as
    a session another gateway handed over, which is labelled ``local``."""
    try:
        from hermes_cli.plugin_session import session_source

        if surface := _SOURCE_SURFACE.get(session_source()):
            return surface
    except Exception:  # noqa: BLE001 - a Hermes from before it
        pass
    try:
        from hermes_cli.plugin_session import session_surface

        return session_surface()
    except Exception:  # A Hermes without either: notify, as for any chat.
        return "tui"


# No "sudo" in a sentence: Hermes's install scan takes it for a command and stops (tests/test_install_scan.py).
_ASKS = {"approval": "Wants to run “{}”", "sudo": "Asks for the administrator password", "secret": "Asks for a secret"}


def on_request(kind="", platform="", prompt="", **_) -> None:
    if platform == _GATEWAY_PLATFORM:
        if kind in _PROMPT_KINDS and prompt_hooks():
            return  # `on_prompt` tells you, and takes it down once it's answered.
        platform = _surface()
    if platform not in _CHAT_PLATFORMS:
        return
    asks = _ASKS[kind].format(prompt) if kind in _ASKS else plain(prompt)
    _push_unless_hidden("needs_you", "{name} needs you", asks, _profile())


# What `on_request` also hears in a gateway chat, and leaves to `on_prompt` where Hermes has it. The
# password manager's prompts reach only `on_prompt`; a kind it doesn't know stays quiet.
_PROMPT_KINDS = {"approval", "clarify", "sudo", "secret"}
_VAULT_ASKS = {
    "vault.unlock_prompt": "Asks to unlock your password manager",
    "vault.code": "Asks for a one-time code",
    "vault.save_login": "Asks to save a login",
}


def prompt_hooks() -> bool:
    """Whether this Hermes has `on_session_prompt` (0.23.4 and later)."""
    try:
        return importlib.util.find_spec("gateway.session_prompt_hooks") is not None
    except (ImportError, ValueError):  # Not inside Hermes.
        return False


def _asks(kind: str, params: dict) -> str | None:
    if kind == "approval":
        return _ASKS["approval"].format(params.get("command") or "a command")
    if kind == "clarify":
        # An event carries one question; a request frame, a list of them.
        questions = params.get("questions")
        if isinstance(questions, list):
            words = "\n".join(str(q.get("question") or "") for q in questions if isinstance(q, dict))
        else:
            words = str(params.get("question") or "")
        return plain(words) or "Has a question for you"
    return _ASKS.get(kind) or _VAULT_ASKS.get(kind)


def on_prompt(session_id="", kind="", prompt_id="", params=None, **_) -> None:
    """A gateway chat waits for your answer. Runs on Hermes's own worker, in the profile that owns
    the chat, so `_profile()` is that Bot's."""
    params = params if isinstance(params, dict) else {}
    asks = _asks(kind, params)
    if not asks or not prompt_id or _surface() not in _CHAT_PLATFORMS:
        return
    chat = _profile()
    prompts.opened(prompt_id, chat)
    # Only the app's own Bot Chat shows the request there; one asked in another app's chat is
    # answered in that app, so its notification offers no answers.
    ask = ask_for(kind, params) if store.is_app_chat(session_id) else None
    _push_unless_hidden("needs_you", "{name} needs you", asks, chat, prompt=prompt_id, ask=ask)


def on_prompt_settled(prompt_id="", **_) -> None:
    """Answered, timed out or withdrawn, on any device or none: the devices told take it down."""
    if (told := prompts.settle(prompt_id)) is not None:
        chat, device_ids = told
        if device_ids:
            threading.Thread(target=_safely, args=(_clear_prompt, device_ids, chat, prompt_id), daemon=True).start()


def on_room_activity(room_id="", member_id="", kind="", payload=None, **_) -> None:
    store.note_room(member_id, room_id)
    if kind == "request.opened":
        command = (payload or {}).get("command") or "a command"
        _push("needs_you", "{name} needs you", f"{member_id} wants to run “{command}”", f"room:{room_id}")
