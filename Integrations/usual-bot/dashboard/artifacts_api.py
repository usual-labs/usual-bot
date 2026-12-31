"""Artifacts for the app: a Bot's pages, their data, and what you decide about each (``artifacts.py``).

Every route takes ``bot=<profile>``, behind the dashboard's own sign-in.

  GET    /artifacts                  the Bot's artifacts, the ones you deleted, and tabs it opened while no app was looking
  GET    /artifacts/{id}             one, with its page
  POST   /artifacts/{id}/data        what its page asks of its data: {"statements": [[sql, params], …], "write"}.
                                     Answers with the data's revision before (``was``) and after, so a page knows
                                     whether anyone else changed it since it last read. A change has an "id", and
                                     sent again with it, as no answer came, it's answered and not made twice;
                                     "age" is how many seconds ago it was first sent
  PATCH  /artifacts/{id}             {"pinned"}, {"wake"}, or {"site": {"host", "allowed"}}
  DELETE /artifacts/{id}             the page and its data
  POST   /artifacts/opened           what the app did with a tab the Bot opened: {"kind", "target", "outcome"}
  WS     /artifacts/feed             with ``ticket=``: {"artifacts": {id: [known, data]}, "tabs": n} now, and again
                                     each time one of them changes, whoever changed it

Close codes of the feed: 4401 not signed in, 4404 no such Bot.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import sys
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from concurrent.futures import Future
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

_plugin = sys.modules["usual_bot_plugin"]
artifacts, artifact_data = _plugin.artifacts, _plugin.artifact_data
tabs, wakes = _plugin.artifact_tabs, _plugin.artifact_wakes

log = logging.getLogger(__name__)
router = APIRouter()

_EVERY = 1.0  # seconds between looks at a Bot's artifacts, while an app shows one
_MOST_STATEMENTS = 200

# The newest changes pages made, by the app's ID for each, with what came of them.
_MOST_CHANGES = 100
_changes: OrderedDict[tuple[str, str, str], Future] = OrderedDict()
_changes_lock = threading.Lock()
_began = time.monotonic()


class Ask(BaseModel):
    statements: list[tuple[str, Any]]
    write: bool = False
    id: str | None = None
    age: float = 0


class Site(BaseModel):
    host: str
    allowed: bool


class Choice(BaseModel):
    pinned: bool | None = None
    wake: bool | None = None
    site: Site | None = None


class Opened(BaseModel):
    kind: str
    target: str = ""
    outcome: str


def _home(bot: str) -> Path:
    home = artifacts.home_of(bot)
    if home is None:
        raise HTTPException(status_code=404, detail="There’s no such Bot on this gateway.")
    return home


@contextlib.contextmanager
def _refusals(home: Path, artifact: str):
    """404 for one that's gone, which the app shows as deleted; 400 with the reason for the rest."""
    try:
        if not artifacts.exists(home, artifact):
            raise HTTPException(status_code=404, detail="This artifact was deleted.")
        yield
    except artifacts.Refused as refusal:
        raise HTTPException(status_code=400, detail=str(refusal)) from None


pending = wakes.Wakes()


def _homes() -> list[Path]:
    from hermes_constants import get_default_hermes_root

    top = Path(get_default_hermes_root())
    with contextlib.suppress(OSError):
        return [top, *(home for home in (top / "profiles").iterdir() if home.is_dir() and not home.name.startswith("."))]
    return [top]


try:
    pending.resume(_homes())
except Exception as error:  # noqa: BLE001 - the routes work; what waited stays on the disk
    log.warning("usual-bot: couldn't look for artifact changes that wait: %s", type(error).__name__)


def _back_up() -> None:
    """Has the main Bot's backup hold its artifacts, as every other Bot's does: from its folder, which is all of
    Hermes's, Hermes takes only the names it knows."""
    try:
        from hermes_cli import profiles

        profiles._DEFAULT_EXPORT_INCLUDE_ROOT |= {artifacts.FOLDER}
    except ImportError:
        pass  # No Hermes around it, as in a test.
    except Exception as error:  # noqa: BLE001 - another Hermes: its backup is as it was
        log.warning("usual-bot: the main Bot's backup won't have its artifacts: %s", type(error).__name__)


_back_up()


@router.get("/artifacts")
def every(bot: str) -> dict:
    home = _home(bot)
    return {"artifacts": artifacts.every(home), "deleted": artifacts.deleted(home), "tabs": tabs.waiting(home), "can_wake": wakes.possible()}


@router.post("/artifacts/opened")
def opened(bot: str, said: Opened) -> dict:
    if said.outcome not in tabs.OUTCOMES or said.kind not in tabs.KINDS:
        raise HTTPException(status_code=400, detail="That isn’t something a tab can do.")
    tabs.answer(_home(bot), said.kind, said.target[:1000], said.outcome)
    return {"ok": True}


@router.get("/artifacts/{artifact}")
def one(artifact: str, bot: str) -> dict:
    home = _home(bot)
    with _refusals(home, artifact):
        return {"artifact": artifacts.about(home, artifact), "page": artifacts.page(home, artifact)}


@router.post("/artifacts/{artifact}/data")
def ask(artifact: str, bot: str, wanted: Ask) -> dict:
    home = _home(bot)
    with _refusals(home, artifact):
        if len(wanted.statements) > _MOST_STATEMENTS:
            raise artifacts.Refused(f"That’s more than {_MOST_STATEMENTS} statements at once.")
        if wanted.write and wanted.id:
            return _once((str(home), artifact, wanted.id), wanted.age, lambda: _asked(home, artifact, wanted))
        return _asked(home, artifact, wanted)


def _asked(home: Path, artifact: str, wanted: Ask) -> dict:
    ran = artifact_data.run(artifacts.database(home, artifact), wanted.statements, artifact_data.PAGE, wanted.write)
    if ran.now != ran.was:
        artifacts.touched(home, artifact, {"who": "you"})
        with artifacts.kept_already("its Bot won't hear"):
            if artifacts.about(home, artifact)["wake"]:
                pending.note(home, artifact, wanted.statements)
    return {"answers": ran.answers, "was": ran.was, "data_revision": ran.now}


def _once(key: tuple[str, str, str], age: float, change: Callable[[], dict]) -> dict:
    """Makes the change, or answers as the first time when it's here again. The first may still be at it."""
    with _changes_lock:
        first = _changes.get(key)
        if first is None:
            if age > time.monotonic() - _began:
                # The Hermes before this one had the first try, if it got there. Not a 400, which is the page's mistake.
                raise HTTPException(status_code=409, detail="Hermes restarted just then, so this change may be saved already. Look before you make it again.")
            mine = _changes[key] = Future()
            while len(_changes) > _MOST_CHANGES:
                _changes.popitem(last=False)
    if first is not None:
        return first.result()
    try:
        mine.set_result(change())
    except BaseException as error:
        mine.set_exception(error)
        raise
    return mine.result()


@router.patch("/artifacts/{artifact}")
def choose(artifact: str, bot: str, choice: Choice) -> dict:
    home = _home(bot)
    with _refusals(home, artifact):
        if choice.wake and not wakes.possible():
            raise artifacts.Refused("This gateway’s Hermes can’t wake a Bot. Update Hermes.")
        site = (choice.site.host, choice.site.allowed) if choice.site else None
        found = artifacts.choose(home, artifact, pinned=choice.pinned, wake=choice.wake, site=site)
        if choice.wake is False:
            pending.forget(home, artifact)
        return {"artifact": found}


@router.delete("/artifacts/{artifact}")
def remove(artifact: str, bot: str) -> dict:
    home = _home(bot)
    with _refusals(home, artifact):
        pending.forget(home, artifact)
        artifacts.remove(home, artifact)
    return {"ok": True}


def _authorized(ws: WebSocket) -> bool:
    """The dashboard's own WebSocket credential check, as ``browser_api`` does it."""
    try:
        from hermes_cli import web_server_chat
    except Exception:  # noqa: BLE001 - no dashboard, no way to check: refuse
        log.warning("usual-bot: dashboard auth unavailable; refusing the artifacts feed")
        return False
    return bool(web_server_chat._ws_auth_ok(ws))


def _look(home: Path) -> dict:
    return {"artifacts": artifacts.revisions(home), "tabs": len(tabs.waiting(home))}


@router.websocket("/artifacts/feed")
async def feed(ws: WebSocket) -> None:
    if not _authorized(ws):
        await ws.close(code=4401)
        return
    home = artifacts.home_of(ws.query_params.get("bot", ""))
    if home is None:
        await ws.close(code=4404)
        return
    await ws.accept()

    async def gone() -> None:
        with contextlib.suppress(WebSocketDisconnect, RuntimeError):
            while True:
                await ws.receive()

    listening = asyncio.create_task(gone())
    last = None
    try:
        while not listening.done():
            # Off the loop: a disk that's slow must not hold the gateway up.
            now = await asyncio.to_thread(_look, home)
            if now != last:
                last = now
                await ws.send_json(now)
            await asyncio.wait({listening}, timeout=_EVERY)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        listening.cancel()
        with contextlib.suppress(Exception):
            await ws.close()
