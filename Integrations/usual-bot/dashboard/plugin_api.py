"""The routes Usual Bot calls: its devices, the chats it opened, a Bot's browser (``browser_api.py``)
and a shell for its terminal drawer (``terminal_api.py``). The dashboard's own sign-in guards them all."""

from __future__ import annotations

import base64
import functools
import importlib.util
import logging
import math
import os
import re
import sys
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel


def _load(name: str, path: Path, package: Path | None = None):
    # By path: the dashboard imports this file on its own, outside the plugin's package.
    spec = importlib.util.spec_from_file_location(
        name, path, submodule_search_locations=[str(package)] if package else None
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


_PACKAGE = "usual_bot_plugin"
log = logging.getLogger(__name__)


def _load_package(path: Path):
    """The plugin's package, every module of it from the files on disk now. Hermes 1.0.3 and later
    import this file again after an update without a restart, forgetting only the modules it named
    itself: a submodule left from before would be the old code under the new `__init__`, which takes
    it from `sys.modules` (`from . import push`), and a route calling something new in it would fail."""
    for name in [n for n in list(sys.modules) if n == _PACKAGE or n.startswith(_PACKAGE + ".")]:
        sys.modules.pop(name, None)
    return _load(_PACKAGE, path / "__init__.py", path)


_here = Path(__file__).resolve().parent
# Before the package loads: a module whose file changed after this moment is older than its file.
_loaded_at = time.time()
plugin = _load_package(_here.parent)
store = plugin.store
webpush = plugin.webpush
router = APIRouter()
STALE = "Restart Hermes to finish the update."
_FAILED = "The Usual Bot plugin failed. Hermes's log says why."
_told_stale = False
_told_failed: set[tuple[str, str]] = set()


def _older_than_its_file(module) -> bool:
    """The module was loaded before its file last changed: an update this process hasn't run yet."""
    try:
        return os.path.getmtime(module.__file__) > _loaded_at
    except (AttributeError, TypeError, OSError):
        return False


def _whole(route):
    """The last resort if a route still meets older code than its own: a plain 409 that says what to
    do, and one line in the log, rather than a traceback on every report. Only when the module the
    route called changed on disk after it loaded: any other missing attribute is a bug, logged in
    full, and a 500."""

    @functools.wraps(route)
    def run(*args, **kwargs):
        global _told_stale
        try:
            return route(*args, **kwargs)
        except AttributeError as error:
            owner = getattr(error, "obj", None)
            if not str(getattr(owner, "__name__", "")).startswith(_PACKAGE):
                raise
            if not _older_than_its_file(owner):
                # The traceback once per distinct error: reports come about every 3 seconds.
                key = (route.__name__, str(error))
                if key in _told_failed:
                    log.error("usual-bot: %s failed again: %s", route.__name__, error)
                else:
                    _told_failed.add(key)
                    log.exception("usual-bot: %s failed", route.__name__)
                raise HTTPException(status_code=500, detail=_FAILED) from None
            if not _told_stale:
                _told_stale = True
                log.warning("usual-bot: routes newer than the code they call (%s); restart Hermes", error)
            raise HTTPException(status_code=409, detail=STALE) from None

    return run


try:
    router.include_router(_load("usual_bot_browser_api", _here / "browser_api.py").router)
except ImportError as error:  # No aiohttp: everything but the browser view still works.
    logging.getLogger(__name__).warning("usual-bot: no browser view: %s", error)
router.include_router(_load("usual_bot_terminal_api", _here / "terminal_api.py").router)

# What Hermes names sessions with, and no more: the ID becomes a key in a file.
_SESSION = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")


class Keys(BaseModel):
    p256dh: str
    auth: str


class Subscription(BaseModel):
    """A browser's `PushSubscription.toJSON()`; its `expirationTime` isn't kept."""

    endpoint: str
    keys: Keys


class Device(BaseModel):
    """What a device says about itself. Left out, a field stays as it was. A Mac or iPhone gives
    its relay and keys; a browser gives its push subscription instead."""

    relay: str | None = None
    name: str | None = None
    platform: str | None = None
    send_key: str | None = None
    seal_key: str | None = None
    message: bool | None = None
    needs_you: bool | None = None
    previews: bool | None = None
    sound: bool | None = None
    muted: list[str] | None = None
    # Which of the device's gateways this is: its own ID for it, sealed into each notification.
    gateway: str | None = None
    subscription: Subscription | None = None
    # A browser's: it hears even while a Mac or iPhone is signed up. Off, it hears only while it's
    # in use or when none is.
    always: bool | None = None
    # Whether this device answers phone tools for the Bot (profile) this request is for. App 0.20.0+.
    phone: bool | None = None


class Presence(BaseModel):
    device: str
    # The chat in front of you on that device, or none.
    chat: str | None = None
    # You're using that device: it hears first, and the others a little later. An app from before
    # this leaves it out.
    active: bool | None = None
    names: dict[str, str] | None = None


class Test(BaseModel):
    device: str


class Alerts(BaseModel):
    """A chat's notification level and mute, for every device."""

    level: str = "all"
    muted: bool = False
    # When a mute ends, in seconds since 1970; none for one that lasts until it's turned off.
    until: float | None = None


@router.get("/settings")
@_whole
def read_settings() -> dict:
    return {
        "version": plugin.VERSION,
        # Its code changed under the running Hermes (`restart_owed`), and which Hermes process this
        # is, so the app knows when it has restarted.
        "restart_owed": plugin.restart_owed(),
        "process": plugin.PROCESS.token,
        "devices": [store.public(key, value, plugin.phone.bot()) for key, value in store.devices().items()],
        # A list: the app's decoder would rewrite a dictionary's keys.
        "alerts": [{"chat": chat} | entry for chat, entry in store.alerts().items()],
    }


@router.put("/alerts/{chat}")
@_whole
def put_alerts(chat: str, new: Alerts) -> dict:
    """How much a Bot's chat (its profile) or a room (`room:<id>`) notifies, on every device."""
    if not _SESSION.match(chat):
        raise HTTPException(status_code=400, detail="That isn't a chat Usual Bot knows.")
    if new.until is not None and not math.isfinite(new.until):
        raise HTTPException(status_code=400, detail="A mute's end has to be a time.")
    if new.level not in store.LEVELS:
        raise HTTPException(status_code=400, detail="Choose All, Only When It Needs Me or Nothing.")
    return store.put_alerts(chat, new.model_dump())


@router.get("/web-push")
@_whole
def web_push() -> dict:
    """The key a browser subscribes with (`applicationServerKey`): base64url, 65 bytes."""
    return {"key": webpush.public_key()}


_RELAYED = ("relay", "send_key", "seal_key")


@router.put("/devices/{device_id}")
@_whole
def put_device(device_id: str, new: Device) -> dict:
    changes = new.model_dump(exclude_none=True)
    known = store.devices().get(device_id)
    if webpush.forgotten(changes, known):
        raise HTTPException(status_code=404, detail="This browser isn’t signed up here any more. Open Usual Bot to sign it up again.")
    if "subscription" in changes or (known is not None and webpush.is_web(known)):
        return _put_browser(device_id, changes, known)
    if known is None and not all(changes.get(key) for key in _RELAYED):
        raise HTTPException(status_code=400, detail="A new device needs its relay and both keys.")
    if "relay" in changes and not changes["relay"].startswith("https://"):
        raise HTTPException(status_code=400, detail="The push relay needs an address starting with https://.")
    if "seal_key" in changes:
        try:
            if len(base64.b64decode(changes["seal_key"], validate=True)) != 32:
                raise ValueError
        except ValueError:
            raise HTTPException(status_code=400, detail="That seal key isn't 32 bytes of base64.") from None
    bot = plugin.phone.bot()
    return store.public(device_id, store.put_device(device_id, changes, bot), bot)


def _put_browser(device_id: str, changes: dict, known: dict | None) -> dict:
    if any(key in changes or key in (known or {}) for key in _RELAYED):
        raise HTTPException(
            status_code=400, detail="A device signs up through Usual's push relay or as a browser, not both."
        )
    if known is None and "subscription" not in changes:
        raise HTTPException(status_code=400, detail="A new browser needs its push subscription.")
    if "phone" in changes:
        # Phone tools wake a device through Usual's relay, which a browser isn't signed up to.
        raise HTTPException(status_code=400, detail="Phone access is for the iPhone app, not a browser.")
    if "subscription" in changes and (problem := webpush.check(changes["subscription"])):
        raise HTTPException(status_code=400, detail=problem)
    if known is None:
        changes = {"platform": "web", webpush.ALWAYS: False} | changes
    bot = plugin.phone.bot()
    return store.public(device_id, store.put_device(device_id, changes, bot), bot)


@router.delete("/devices/{device_id}")
@_whole
def delete_device(device_id: str) -> dict:
    store.remove_device(device_id)
    store.set_open(device_id, None)
    return {"ok": True}


@router.put("/presence")
@_whole
def presence(new: Presence) -> dict:
    plugin.push.present(new.device, new.chat, new.active)
    if new.names is not None:
        store.set_names(new.names)
    return {"ok": True}


@router.post("/test")
@_whole
def test(new: Test) -> dict:
    browser = webpush.is_web(store.devices().get(new.device) or {})
    fate = plugin.push.send_test(new.device)
    if fate == "gone":
        raise HTTPException(status_code=404, detail="Your gateway doesn’t know this device. Open Usual Bot again.")
    if fate != "sent":
        service = "Your browser’s push service" if browser else "The push relay"
        raise HTTPException(status_code=502, detail=f"{service} couldn’t deliver it. Try again in a moment.")
    return {"ok": True}


@router.put("/chats/{session_id}")
@_whole
def put_chat(session_id: str) -> dict:
    """The app opened this chat, so its Bot is told it's talking through Usual Bot."""
    if not _SESSION.match(session_id):
        raise HTTPException(status_code=400, detail="That isn't a chat's session ID.")
    store.note_chat(session_id)
    return {"ok": True}


@router.post("/links")
@_whole
def link_profiles() -> dict:
    """Makes every other Bot's usual-bot a link to the main Bot's copy. Answered only as the main Bot
    (the default profile): from another, it would relink its siblings."""
    root = plugin.links.main_root()
    if root is None:
        raise HTTPException(status_code=403, detail="Only the main Bot links the others.")
    answer = plugin.links.link_profiles(root)
    if "error" in answer:
        raise HTTPException(status_code=409, detail=answer["error"])
    return answer
