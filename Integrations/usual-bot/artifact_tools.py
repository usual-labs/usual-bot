"""What a Bot makes and changes artifacts with, and opens a tab with.

``make_artifact`` writes the page, ``artifact_data`` its data, and ``open_in_side_pane`` shows something
beside the chat. Every session has them, routines included, as they work on the Bot's own folder; a Bot
can't reach another's. The guide is the skill in ``skills/artifacts``, so that every request doesn't carry it.
"""

from __future__ import annotations

import contextlib
import json
import logging
import time
from collections import OrderedDict
from pathlib import Path

from . import artifact_data, artifact_tabs, artifacts, push, store
from .artifact_data import BOT, Refused

log = logging.getLogger(__name__)

MAKE, DATA, OPEN = "make_artifact", "artifact_data", "open_in_side_pane"
SKILL = "artifacts"
_ROOM = "bot_room"

_ARTIFACT = {"type": "string", "description": "Its id: lower case, dashes, e.g. launch-board."}
_SQL = {"type": "string", "description": "SQLite SQL. Several statements are all kept or none."}

MAKE_SCHEMA = {
    "name": MAKE,
    "description": (
        "Make or change an artifact: a page you write, with a small SQLite database of its own, that opens beside the "
        "chat in Usual Bot and stays. For what the user will come back to or change: a dashboard, board, tracker, form "
        "or chart kept up to date. For something they only look at once, answer in the chat. Before your first one, "
        "load the skill usual-bot:artifacts: it has the page's rules. A new id makes one; a known id changes it."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "id": _ARTIFACT,
            "name": {"type": "string", "description": "What the user sees, e.g. Launch board. Needed for a new one."},
            "icon": {"type": "string", "enum": list(artifacts.ICONS)},
            "page": {"type": "string", "description": "The whole HTML page. Needed for a new one."},
            "edits": {
                "type": "array",
                "description": "Instead of page: small changes to the page there is. Each old text must be in it once.",
                "items": {"type": "object", "properties": {"old": {"type": "string"}, "new": {"type": "string"}}, "required": ["old", "new"]},
            },
            "sql": _SQL | {"description": "Run on its data first: its tables and first rows, or a change the page needs."},
            "sites": {
                "type": "array",
                "description": "Only if the page itself must load from a site: the user is asked to allow each. Better: bring the data in with sql.",
                "items": {
                    "type": "object",
                    "properties": {"host": {"type": "string"}, "why": {"type": "string", "description": "A few words, e.g. the forecast."}},
                    "required": ["host", "why"],
                },
            },
            # Nothing else decides it: the app reads this as the call starts, and has it open while you write.
            "open": {"type": "boolean", "description": "Open it beside the chat now: true for one the user just asked for or wants to see, false for one you keep up to date by yourself."},
        },
        "required": ["id", "open"],
        "additionalProperties": False,
    },
}

DATA_SCHEMA = {
    "name": DATA,
    "description": (
        "Read or change the data of an artifact you made, with SQL. A page that's open updates by itself, so change its "
        "data here rather than its page. Without sql: your artifacts, or for an id its tables, and its page with page: true."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "id": _ARTIFACT,
            "sql": _SQL,
            "params": {"type": "array", "items": {}, "description": "One value for each ? of a single statement."},
            "page": {"type": "boolean", "description": "Also its page's HTML."},
        },
        "additionalProperties": False,
    },
}

OPEN_SCHEMA = {
    "name": OPEN,
    "description": (
        "Open a tab beside the chat in Usual Bot, when the user asks to see something: an artifact you made, a file, or "
        "your browser or computer to watch. The result says whether they see it: don't say it's open when it isn't."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "what": {"type": "string", "enum": list(artifact_tabs.KINDS)},
            "target": {"type": "string", "description": "The artifact's id, or the file's absolute path."},
        },
        "required": ["what"],
        "additionalProperties": False,
    },
}

# Which platform each session is on, as its turn began (`note_turn`): a tool isn't told.
_platforms: OrderedDict[str, str] = OrderedDict()
# Hermes's `ctx.current_cron_execution`: the routine the tool runs in, with its name.
_running_routine = None


def note_turn(session_id: str, platform: str) -> None:
    _platforms[session_id] = platform
    _platforms.move_to_end(session_id)
    while len(_platforms) > 500:
        _platforms.popitem(last=False)


def _platform(session_id: str) -> str:
    return _platforms.get(session_id, "")


def _home() -> Path:
    from hermes_constants import get_hermes_home

    return Path(get_hermes_home())


def _say(**fields) -> str:
    return json.dumps(fields, ensure_ascii=False)


def _by(session_id: str) -> dict:
    try:
        routine = _running_routine() if _running_routine else None
    except Exception:  # noqa: BLE001 - it just isn't named
        routine = None
    if routine is not None:
        return {"who": "routine", "name": str(routine.job_name)[:80], "run": str(routine.execution_id)}
    # An older Hermes doesn't say which, and a routine's helper isn't told.
    return {"who": "routine", "name": "A routine", "run": session_id} if _platform(session_id) == "cron" else {"who": "bot"}


def _is_older() -> bool:
    """The Usual Bot the user has this Bot open in, or used last, is from before artifacts. The plugin is every
    device's, so one with a newer app can have brought it here."""
    return not store.shows("artifacts", push._profile())


def _opened(home: Path, session_id: str, kind: str, target: str) -> str:
    if _platform(session_id) != _ROOM and _is_older():
        artifact_tabs.ask(home, kind, target, live=False)
        return "They don't see it: their Usual Bot is an older version. It's there once they update it."
    if _platform(session_id) == _ROOM:
        # A tab would land in the Bot's own chat, where nobody asked for it.
        return "A room has no side pane of yours." + (" Everyone opens it from its card." if kind == "artifact" else "")
    outcome = artifact_tabs.ask(home, kind, target, live=store.is_app_chat(session_id))
    if outcome == "open":
        return "The user sees it now, beside the chat."
    if outcome == "quiet":
        return "It's a new tab in the side pane, which the user isn't looking at. Don't say it's open."
    if outcome == "phone":
        return "The user is on their iPhone, which has no side pane" + (": there its card opens it." if kind == "artifact" else ". It's a tab on their Mac.")
    return "It isn't open: no Usual Bot window shows this chat now. Its tab is there when the user comes back."


def _card(session_id: str, artifact: str) -> str:
    line = f'::artifact{{id="{artifact}"}} alone on its own line'
    platform = _platform(session_id)
    if (platform in (_ROOM, "cron") or store.is_app_chat(session_id)) and _is_older():
        return "The user's Usual Bot is an older version, which shows no artifacts. Tell them it's there once they update Usual Bot."
    if platform == _ROOM:
        return f"Write {line} in your reply, so everyone in the room sees its card."
    if platform == "cron":
        return f"If your result goes to the chat, {line} shows its card there."
    if store.is_app_chat(session_id):
        return "Its card shows under your reply by itself."
    return "The user finds it in Usual Bot, in your Space."


def _iso(at: float) -> str:
    return time.strftime("%Y-%m-%d %H:%M", time.localtime(at))


def _sites(known: dict) -> dict:
    said = {"asked": "the user is being asked", "allowed": "allowed", "refused": "the user said no: do without it"}
    return {site["host"]: said.get(site.get("state"), "the user is being asked") for site in known["sites"]}


def make(args: dict, session_id: str = "", **_) -> str:
    session_id = str(session_id or "")
    try:
        return _make(_home(), args, session_id)
    except Refused as refusal:
        return _say(ok=False, error=str(refusal))


def _make(home: Path, args: dict, session_id: str) -> str:
    artifact = str(args.get("id") or "").strip()
    known = artifacts.exists(home, artifact)
    page, edits, sql = args.get("page"), args.get("edits"), args.get("sql")
    if page is not None and edits:
        raise Refused("Send the whole page or edits to it, not both.")
    if not known and (page is None or not str(args.get("name") or "").strip()):
        # More often a mistyped id than a new one without its page.
        raise Refused(f"{artifacts.missing(home, artifact)} A new one needs its name and page.")
    text = artifacts.checked_page(page) if page is not None else None
    if edits:
        text = artifacts.checked_page(artifacts.edited(artifacts.page(home, artifact), edits))
    sites = artifacts.asked_sites(args["sites"]) if args.get("sites") is not None else None
    statements = [(statement, None) for statement in artifact_data.split(sql)] if isinstance(sql, str) else []
    # The SQL first: a page it doesn't fit isn't saved.
    with contextlib.nullcontext(artifacts.database(home, artifact)) if known else artifacts.new_data(home) as database:
        if statements:
            artifact_data.run(database, statements, BOT, write=True)
        found = artifacts.save(home, artifact, _by(session_id), name=args.get("name"), icon=args.get("icon"), text=text, sites=sites, data=None if known else database)
    answer = {"ok": True, "id": artifact, "made" if not known else "changed": found["name"], "card": _card(session_id, artifact)}
    if args.get("open") is True:
        answer["shown"] = _opened(home, session_id, "artifact", artifact)
    if found["sites"]:
        answer["sites"] = _sites(found)
    if text is not None and (blocked := artifacts.out_of_reach(text, [site["host"] for site in found["sites"]])):
        answer["blocked"] = blocked
        answer["warning"] = "The page can't load from these hosts. Bring the data in with sql, or ask for them in sites."
    return _say(**answer)


def data(args: dict, session_id: str = "", **_) -> str:
    try:
        return _data(_home(), args, str(session_id or ""))
    except Refused as refusal:
        return _say(ok=False, error=str(refusal))


def _data(home: Path, args: dict, session_id: str) -> str:
    artifact, sql, parameters = str(args.get("id") or "").strip(), args.get("sql"), args.get("params")
    if not artifact:
        if sql:
            raise Refused("Say which artifact, with its id.")
        return _say(ok=True, artifacts=[{"id": one["id"], "name": one["name"], "updated": _iso(one["updated_at"])} for one in artifacts.every(home)])
    artifacts.needed(home, artifact)
    database = artifacts.database(home, artifact)
    if not sql:
        known = artifacts.about(home, artifact)
        answer = {"ok": True, "id": artifact, "name": known["name"], "updated": _iso(known["updated_at"]), "tables": artifact_data.tables(database)}
        if known["sites"]:
            answer["sites"] = _sites(known)
        return _say(**answer, **({"page": artifacts.page(home, artifact)} if args.get("page") else {}))
    statements = artifact_data.split(str(sql))
    if parameters and len(statements) != 1:
        raise Refused("params go with a single statement.")
    ran = artifact_data.run(database, [(statement, parameters if len(statements) == 1 else None) for statement in statements], BOT, write=True)
    if ran.now != ran.was:
        artifacts.touched(home, artifact, _by(session_id))
    told = [{key: value for key, value in answer.items() if value not in (None, []) or key == "rows" and answer["columns"]} for answer in ran.answers]
    return _say(ok=True, **told[0]) if len(told) == 1 else _say(ok=True, answers=told)


def open_tab(args: dict, session_id: str = "", **_) -> str:
    kind, target = str(args.get("what") or ""), str(args.get("target") or "").strip()
    home = _home()
    try:
        if kind not in artifact_tabs.KINDS:
            raise Refused(f"what has to be one of {', '.join(artifact_tabs.KINDS)}.")
        if kind == "artifact":
            artifacts.needed(home, target)
        elif kind == "file" and not target.startswith("/"):
            raise Refused("A file needs its absolute path as target.")
        return _say(ok=True, shown=_opened(home, str(session_id or ""), kind, target if kind in ("artifact", "file") else ""))
    except Refused as refusal:
        return _say(ok=False, error=str(refusal))


def register(ctx) -> None:
    global _running_routine
    _running_routine = getattr(ctx, "current_cron_execution", None)
    for name, schema, handler, words, emoji in (
        (MAKE, MAKE_SCHEMA, make, "Make a page with its own data, beside the chat", "🗂️"),
        (DATA, DATA_SCHEMA, data, "Read or change an artifact's data", "🗃️"),
        (OPEN, OPEN_SCHEMA, open_tab, "Open a tab beside the chat", "🪟"),
    ):
        ctx.register_tool(name=name, toolset="usual_bot", schema=schema, handler=handler, description=words, emoji=emoji)
    try:
        ctx.register_skill(SKILL, Path(__file__).resolve().parent / "skills" / SKILL / "SKILL.md",
                           description="How to write an artifact for Usual Bot: a page with its own data, such as a dashboard, board, tracker or form. Load it before make_artifact.")
    except Exception as error:  # noqa: BLE001 - an older Hermes has no plugin skills: the tools work without the guide
        log.warning("usual-bot: no guide for artifacts: %s", error)
