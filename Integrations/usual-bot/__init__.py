"""usual-bot: what Usual Bot needs from your gateway, in one plugin.

  push.py                   tells your devices what Bots do, through Usual's push relay
  prompts.py                which devices were asked to answer a prompt, to take it down once it's answered
  flags.py                  the Chrome flags a Bot's headless real-profile browser launches with
  browsers.py               which of Hermes's own browsers is a chat's, for the browser feed
  context.py                tells a Bot, in the app's chats only, that it's talking through Usual Bot
  secret_prompt.py          request_secret: a Bot asks for a credential and Hermes saves it, unseen
  phone.py                  wakes the iPhones that answer a Bot's phone tools (Hermes Mobile's)
  artifacts.py              the pages a Bot wrote, each with data of its own (artifact_data.py); what it makes
                            them with (artifact_tools.py), the tabs it opens beside the chat
                            (artifact_tabs.py) and hearing what you changed (artifact_wakes.py)
  synced.py                 the app's settings that are the same on all of a person's devices
  links.py                  one copy of this plugin, in the main Bot, linked into every other Bot
  dashboard/                the routes the app calls: devices, the chats it opened, the browser feed

Hooks never stop a turn: anything going wrong here is logged and the turn goes on without it.
"""

from __future__ import annotations

import logging
import secrets
import sys
import types
from pathlib import Path


def _older_ran() -> bool:
    """Modules of this package's folder are loaded already, under other names (the hooks' and the
    routes' copies): an older plugin, from before `PROCESS` (0.22.0), ran in this process. Read before
    this package loads its own. `dashboard/` is left out: the route loading this is there."""
    here = Path(__file__).resolve().parent
    for name, module in list(sys.modules.items()):
        origin = getattr(module, "__file__", None)
        if not origin or name == __name__ or name.startswith(__name__ + "."):
            continue
        try:
            if Path(str(origin)).resolve().parent == here:
                return True
        except (OSError, RuntimeError, ValueError):
            continue
    return False


_OLDER_RAN = _older_ran()

from . import (  # noqa: E402 - after `_older_ran`
    artifact_data,  # noqa: F401 - the routes read these from here
    artifact_tabs,  # noqa: F401
    artifact_tools,
    artifact_wakes,  # noqa: F401
    artifacts,  # noqa: F401
    browsers,
    context,
    flags,
    links,
    phone,
    push,
    secret_prompt,
    store,
    synced,  # noqa: F401
)

log = logging.getLogger(__name__)

# As in plugin.yaml. The app reads it to offer an update.
VERSION = "0.23.0"

# Outside the package, so a live reload after an update keeps it and only a restart starts it again:
# which version this Hermes process first ran, and a token for the process, so the app can tell
# that code changed under a running Hermes and when it has restarted (`GET /settings`).
PROCESS = sys.modules.setdefault("usual_bot_process", types.ModuleType("usual_bot_process"))
if not hasattr(PROCESS, "token"):
    PROCESS.first_version = None if _OLDER_RAN else VERSION
    PROCESS.token = secrets.token_hex(8)


def restart_owed() -> bool:
    """This plugin's code changed under the running Hermes: it finishes updating when Hermes restarts."""
    return PROCESS.first_version != VERSION

# Where a person talks to the agent. Leaves out helpers ("subagent"), routines ("cron") and rooms
# ("bot_room"), whose sessions continue no chat of the app's. A gateway's own chats can say "local".
_CHAT_PLATFORMS = {"tui", "desktop", "dashboard", "local"}
_ROOM_PLATFORM = "bot_room"


def _before_tool(tool_name: str = "", args=None, session_id="", task_id="", **_) -> None:
    """Before a phone tool runs, wake the iPhones that answer it. Before a browser tool runs (and so
    before the Bot's browser can launch), bring the flags up to date and note whose browser it is.
    Never blocks the tool: Hermes treats a raising hook as a veto. `pre_tool_call`, as Hermes 0.23 has no `on_tool_start`."""
    try:
        phone.on_tool(str(tool_name))
    except Exception as exc:  # noqa: BLE001 - the tool runs; the phone just isn't woken
        log.warning("usual-bot: couldn't wake a phone: %s", type(exc).__name__)
    if not str(tool_name).startswith("browser"):
        return None
    try:
        flags.sync()
    except Exception as exc:  # noqa: BLE001 - a flag problem must never stop the Bot browsing
        log.warning("usual-bot: could not update the browser flags: %s", exc)
    try:
        from hermes_constants import get_hermes_home

        name = args.get("session") if isinstance(args, dict) else None
        browsers.note(Path(get_hermes_home()), str(session_id or ""), str(task_id or ""), str(name or ""))
    except Exception as exc:  # noqa: BLE001 - the Bot browses; the app just doesn't show it
        log.warning("usual-bot: couldn't note the chat's browser: %s", type(exc).__name__)
    return None


def _before_turn(
    session_id="", parent_session_id="", platform="", conversation_history=None, user_message="", **_
):
    """The chat context, in a chat the app opened that doesn't have it yet, and the part about artifacts
    once the app shows them. Routines' results and other Bots' messages posted into that chat get it too:
    they're turns in it. A turn another Bot started also gets a line saying who its reply goes to, every
    time; any other turn gets the voice line. A room turn gets only the voice line: its members aren't
    told about widgets this way, and the app shows every room on the gateway."""
    try:
        push.on_turn_start(
            platform=platform, conversation_history=conversation_history,
            side=store.is_side_chat(session_id) or store.is_side_chat(parent_session_id), **_)
    except Exception as exc:  # noqa: BLE001 - the turn goes on; only its mid-turn words stay quiet
        log.warning("usual-bot: couldn't note the turn: %s", type(exc).__name__)
    artifact_tools.note_turn(str(session_id or ""), str(platform or ""))
    try:
        if platform == _ROOM_PLATFORM:
            return {"context": context.VOICE}
        if platform not in _CHAT_PLATFORMS:
            return None
        if not store.is_app_chat(str(session_id or ""), str(parent_session_id or "")):
            return None
        sender = context.bot_sender(user_message)
        told = context.told(conversation_history)
        parts = [] if told else [context.TEXT]
        # The text says it replaces what a chat was told before it, so this goes again with it.
        knows = told and context.told(conversation_history, context.ARTIFACTS_MARKER)
        if not knows and store.shows("artifacts", push._profile()):
            parts.append(context.ARTIFACTS)
        # The reply to a Bot goes back to that Bot, so it gets that Bot's line, not the user's voice.
        if sender or told:
            parts.append(context.bot_turn(*sender) if sender else context.VOICE)
        return {"context": "\n\n".join(parts)}
    except Exception as exc:  # noqa: BLE001 - the turn goes on without it
        log.warning("usual-bot: couldn't add the chat context: %s", type(exc).__name__)
        return None


def register(ctx) -> None:
    ctx.register_hook("post_llm_call", push.on_reply)
    ctx.register_hook("on_interim_message", push.on_interim)
    ctx.register_hook("on_human_input_request", push.on_request)
    ctx.register_hook("on_room_member_activity", push.on_room_activity)
    if push.prompt_hooks():  # Hermes 0.23.4 and later. Earlier, `on_request` tells you instead.
        ctx.register_hook("on_session_prompt", push.on_prompt)
        ctx.register_hook("on_session_prompt_settled", push.on_prompt_settled)
    ctx.register_hook("pre_tool_call", _before_tool)
    ctx.register_hook("pre_llm_call", _before_turn)
    ctx.register_tool(
        name=secret_prompt.NAME, toolset="usual_bot", schema=secret_prompt.SCHEMA,
        handler=secret_prompt.request, description="Ask for a secret in a masked field", emoji="🔑",
    )
    artifact_tools.register(ctx)
