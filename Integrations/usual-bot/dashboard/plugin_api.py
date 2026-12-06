"""The routes Usual Bot calls: its devices, the chats it opened, a Bot's browser (``browser_api.py``)
and a shell for its terminal drawer (``terminal_api.py``). The dashboard's own sign-in guards them all."""

from __future__ import annotations

import base64
import importlib.util
import logging
import re
import sys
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


_here = Path(__file__).resolve().parent
plugin = _load("usual_bot_plugin", _here.parent / "__init__.py", _here.parent)
store = plugin.store
webpush = plugin.webpush
router = APIRouter()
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


@router.get("/settings")
def read_settings() -> dict:
    return {
        "version": plugin.VERSION,
        "devices": [store.public(key, value) for key, value in store.devices().items()],
    }


@router.get("/web-push")
def web_push() -> dict:
    """The key a browser subscribes with (`applicationServerKey`): base64url, 65 bytes."""
    return {"key": webpush.public_key()}


_RELAYED = ("relay", "send_key", "seal_key")


@router.put("/devices/{device_id}")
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
    return store.public(device_id, store.put_device(device_id, changes))


def _put_browser(device_id: str, changes: dict, known: dict | None) -> dict:
    if any(key in changes or key in (known or {}) for key in _RELAYED):
        raise HTTPException(
            status_code=400, detail="A device signs up through Usual's push relay or as a browser, not both."
        )
    if known is None and "subscription" not in changes:
        raise HTTPException(status_code=400, detail="A new browser needs its push subscription.")
    if "subscription" in changes and (problem := webpush.check(changes["subscription"])):
        raise HTTPException(status_code=400, detail=problem)
    if known is None:
        changes = {"platform": "web", webpush.ALWAYS: False} | changes
    return store.public(device_id, store.put_device(device_id, changes))


@router.delete("/devices/{device_id}")
def delete_device(device_id: str) -> dict:
    store.remove_device(device_id)
    store.set_open(device_id, None)
    return {"ok": True}


@router.put("/presence")
def presence(new: Presence) -> dict:
    store.set_open(new.device, new.chat, new.active)
    if new.chat:
        plugin.push.read_on(new.device, new.chat)
    if new.names is not None:
        store.set_names(new.names)
    return {"ok": True}


@router.post("/test")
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
def put_chat(session_id: str) -> dict:
    """The app opened this chat, so its Bot is told it's talking through Usual Bot."""
    if not _SESSION.match(session_id):
        raise HTTPException(status_code=400, detail="That isn't a chat's session ID.")
    store.note_chat(session_id)
    return {"ok": True}
