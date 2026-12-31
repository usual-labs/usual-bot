"""The devices Usual Bot pushes to, which chat each has open, and which chats are the app's. Shared by
every profile on this gateway."""

from __future__ import annotations

import json
import threading
import time
from collections.abc import Iterable
from contextlib import contextmanager
from pathlib import Path

try:
    import fcntl
except ImportError:  # Windows: the lock then holds only within one process.
    fcntl = None

_lock = threading.Lock()
_rooms_seen: dict[str, str] = {}
# Usual Bot repeats this while a chat is open, so a crashed app can't silence pushes for long.
PRESENCE_LIFETIME = 15

# Chats a device remembers being notified about. Older ones just stay up when read elsewhere.
TOLD_LIMIT = 200

# A device's choices. Everything is on until its owner turns it off on that device.
CHOICES = {"message": True, "needs_you": True, "previews": True, "sound": True}
# Kept here, never shown back: the relay's key to push to the device, and the key that seals for it.
SECRETS = ("send_key", "seal_key")
# The Bots this device answers phone tools for. Each Bot's request says only its own, as `phone`.
PHONE_BOTS = "phone_bots"

# A chat the app hasn't opened, nor a Bot used, in this long is forgotten: it gets no chat context.
CHAT_LIFETIME = 30 * 24 * 3600
# How old a chat's last use can get before a turn writes it down again, so most turns write nothing.
_CHAT_REFRESH = 24 * 3600


def _root() -> Path:
    from hermes_constants import get_default_hermes_root

    # Named for the plugin push came from, so devices added before the plugins merged stay.
    return get_default_hermes_root() / "usual-push"


def _read(name: str) -> dict:
    try:
        return json.loads((_root() / name).read_text())
    except (OSError, ValueError):
        return {}


def _write(name: str, value: dict) -> None:
    root = _root()
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    temporary = root / f".{name}.tmp"
    temporary.touch(mode=0o600)
    temporary.write_text(json.dumps(value, indent=2))
    temporary.replace(root / name)


def settings() -> dict:
    """What's kept, less the browsers earlier versions signed up: no relay reaches them, and saving
    anything drops them from the file."""
    kept = {"devices": {}, "names": {}, "alerts": {}} | _read("settings.json")
    return kept | {"devices": {key: device for key, device in kept["devices"].items() if "subscription" not in device}}


def devices() -> dict[str, dict]:
    return settings()["devices"]


def put_device(device_id: str, changes: dict, bot: str = "default") -> dict:
    """Adds a device or changes it. Fields left out stay as they were. `phone` says whether it gives
    `bot` Phone access: the file is every Bot's, so it's kept as a list of them (`PHONE_BOTS`)."""
    changes = dict(changes)
    phone = changes.pop("phone", None)
    with _shared("settings"):
        values = settings()
        device = CHOICES | {"muted": []} | values["devices"].get(device_id, {}) | changes
        if isinstance(phone, bool):
            others = [known for known in _phone_bots(device) if known != bot]
            device[PHONE_BOTS] = others + [bot] if phone else others
        values["devices"][device_id] = device
        _write("settings.json", values)
        return device


def remove_device(device_id: str) -> None:
    with _shared("settings"):
        values = settings()
        if values["devices"].pop(device_id, None) is not None:
            _write("settings.json", values)
    with _shared():
        for name in ("told.json", "cleared.json"):
            entries = _read(name)
            if entries.pop(device_id, None) is not None:
                _write(name, entries)


def set_names(names: dict[str, str]) -> None:
    with _shared("settings"):
        _write("settings.json", settings() | {"names": names})


# How much a chat or room notifies, the same on every device. "needs_you" lets through only
# approvals, questions and the like, and a run that failed; "none" lets nothing through. A mute
# silences everything until `until` (seconds since 1970), or until it's turned off when that's None.
LEVELS = ("all", "needs_you", "none")
# The kinds of push a "needs_you" level lets through.
NEEDS_YOU_KINDS = {"needs_you", "failed"}


def _alerts_entry(value) -> dict | None:
    """An entry as kept, or None for one that changes nothing (everything notifies)."""
    if not isinstance(value, dict):
        return None
    level = value.get("level") if value.get("level") in LEVELS else "all"
    until = value.get("until")
    until = float(until) if isinstance(until, (int, float)) and not isinstance(until, bool) else None
    muted = value.get("muted") is True and (until is None or until > time.time())
    if level == "all" and not muted:
        return None
    return {"level": level, "muted": muted, "until": until if muted else None}


def alerts() -> dict[str, dict]:
    """Every chat's level and mute that holds now, by chat: a profile, or `room:<id>`."""
    kept = settings().get("alerts")
    entries = {chat: _alerts_entry(value) for chat, value in (kept.items() if isinstance(kept, dict) else [])}
    return {chat: entry for chat, entry in entries.items() if entry}


def put_alerts(chat: str, value: dict) -> dict:
    """Sets a chat's level and mute for every device. Answers what's kept now."""
    entry = _alerts_entry(value)
    # Under the file lock: the gateway drops gone devices while the dashboard saves, and two
    # devices can save at once.
    with _shared("settings"):
        values = settings()
        kept = values["alerts"] if isinstance(values.get("alerts"), dict) else {}
        # Mutes that ended go as anything is saved, so the file doesn't grow.
        kept = {key: old for key, old in kept.items() if key != chat and _alerts_entry(old)}
        if entry:
            kept[chat] = entry
        values["alerts"] = kept
        _write("settings.json", values)
    return entry or {"level": "all", "muted": False, "until": None}


def allows(chat: str, kind: str) -> bool:
    """Whether the chat's level and mute let a push of this kind through. A test always goes."""
    if kind == "test":
        return True
    kept = settings().get("alerts")
    entry = _alerts_entry(kept.get(chat)) if isinstance(kept, dict) else None
    if entry is None:
        return True
    if entry["muted"] or entry["level"] == "none":
        return False
    return entry["level"] == "all" or kind in NEEDS_YOU_KINDS


def public(device_id: str, device: dict, bot: str = "default") -> dict:
    """A device without its keys, for the app to show, and whether it gives `bot` Phone access."""
    shown = {key: value for key, value in device.items() if key not in SECRETS and key != PHONE_BOTS}
    return {"id": device_id} | shown | {"phone": bot in _phone_bots(device)}


def _phone_bots(device: dict) -> list[str]:
    """A device from before Phone access has none."""
    bots = device.get(PHONE_BOTS)
    return [known for known in bots if isinstance(known, str)] if isinstance(bots, list) else []


def phone_devices(bot: str) -> list[str]:
    """The devices that answer this Bot's phone tools."""
    return [device_id for device_id, device in devices().items() if bot in _phone_bots(device)]


def note_room(member: str, room: str) -> None:
    """Remembers where a member last spoke. A file, as each profile loads this plugin apart."""
    if _rooms_seen.get(member) == room:
        return
    _rooms_seen[member] = room
    with _lock:
        _write("rooms.json", _read("rooms.json") | {member: room})


def room_of(member: str) -> str | None:
    return _read("rooms.json").get(member)


def _presence() -> dict[str, dict]:
    # Only devices' entries: version 0.1 kept a single {"focused", "at"} here.
    return {key: value for key, value in _read("presence.json").items() if isinstance(value, dict)}


def set_open(device_id: str, chat: str | None, active: bool | None = None, shows: Iterable[str] = ()) -> None:
    """The chat a device has in front of you, or `None` once it has none. `active` says you're
    using that device; an app from before it said so is in use whenever it has a chat open. A chat
    on a device you aren't using (a Mac you walked away from) isn't being read: it holds no push
    and doesn't count as read. `shows`: what its app can show that an older one can't (`shows`)."""
    now = time.time()
    with _lock:
        presence = _presence()
        if chat is None:
            presence.pop(device_id, None)
        else:
            presence[device_id] = {"chat": chat, "at": now} | ({} if active is None else {"active": active}) | ({"shows": [*shows]} if shows else {})
        _write("presence.json", presence)
        in_use = active or (active is None and chat is not None)
        if not (in_use or chat):
            return
        seen = _read("seen.json")
        used = seen.get("devices", {}) | ({device_id: now} if in_use else {})
        showing = {key: what for key, what in seen.get("shows", {}).items() if key != device_id} | ({device_id: [*shows]} if shows else {})
        read = seen.get("chats", {})
        if chat and active is not False:
            read = {key: at for key, at in read.items() if key != chat} | {chat: now}
        _write("seen.json", {"devices": used, "chats": dict(list(read.items())[-TOLD_LIMIT:]), "shows": showing})


def _used(device_ids: list[str]) -> dict[str, float]:
    used = _read("seen.json").get("devices", {})
    return {key: used[key] for key in device_ids if isinstance(used.get(key), (int, float))}


def in_use_now(device_ids: list[str]) -> set[str]:
    """Of these devices, the ones you're using now."""
    now = time.time()
    return {key for key, at in _used(device_ids).items() if now - at < PRESENCE_LIFETIME}


def first_to_hear(device_ids: list[str], signed_up: Iterable[str]) -> list[str]:
    """Of these devices, the ones a notification goes to straight away: those you're using, or else
    the one you used last. The others hear later, if you haven't read it by then. None of them, while
    you're using one that isn't `signed_up`: the Mac app tells you by itself. With no device ever seen
    in use, as with apps from before this, all of them hear at once."""
    if using := in_use_now(device_ids):
        return [key for key in device_ids if key in using]
    if in_use_now([key for key in _read("seen.json").get("devices", {}) if key not in signed_up]):
        return []
    known = _used(device_ids)
    return [max(known, key=known.get)] if known else list(device_ids)


def read_since(chat: str, since: float) -> bool:
    """Whether you've had this chat open on any device since then."""
    at = _read("seen.json").get("chats", {}).get(chat)
    return isinstance(at, (int, float)) and at >= since


def _reading(chat: str) -> list[dict]:
    """What the devices you're reading this chat on said. Not a device that said you aren't using it;
    one that doesn't say (an older app) counts."""
    now = time.time()
    return [
        entry
        for entry in _presence().values()
        if entry.get("chat") == chat
        and entry.get("active") is not False
        and now - entry.get("at", 0) < PRESENCE_LIFETIME
    ]


def is_open(chat: str) -> bool:
    """Whether you're reading this chat on any device: then none of them hears about it."""
    return bool(_reading(chat))


def shows(what: str, chat: str) -> bool:
    """Whether the app you're reading this chat in can show `what`, or with it open nowhere, the app you
    used last. The plugin is every device's, and one of them can have a newer app than the others."""
    if reading := _reading(chat):
        return any(what in entry.get("shows", []) for entry in reading)
    seen = _read("seen.json")
    used = _used(list(seen.get("devices", {})))
    return bool(used) and what in seen.get("shows", {}).get(max(used, key=used.get), [])


@contextmanager
def _shared(name: str = "told"):
    """For a file both the gateway and the dashboard write: `told.json`, which the gateway writes as
    it notifies and the dashboard as you read, `chats.json`, and `settings.json`."""
    with _lock:
        if fcntl is None:
            yield
            return
        root = _root()
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        with open(root / f".{name}.lock", "a") as handle:
            fcntl.flock(handle, fcntl.LOCK_EX)
            yield


def note_told(device_ids: list[str], chat: str) -> None:
    """These devices now show a notification about this chat. The push carried this chat's clear
    first, so none is owed for it any more: a later one would take down this notification."""
    if not device_ids:
        return
    with _shared():
        told = _read("told.json")
        for device_id in device_ids:
            chats = [known for known in told.get(device_id, []) if known != chat] + [chat]
            told[device_id] = chats[-TOLD_LIMIT:]
        _write("told.json", told)
        _drop_cleared(device_ids, [chat])


def take_told(chat: str, reader: str) -> list[str]:
    """You're reading `chat` on `reader`: the other devices that still show a notification about it.

    Forgets them, so each is cleared once, and `reader`'s own, which it clears itself. Each of the
    others is also owed the clear in its next notification (`owed_clears`), as iOS can drop the
    silent push.
    """
    with _shared():
        _drop_cleared([reader], [chat])
        told = _read("told.json")
        showing = [device_id for device_id, chats in told.items() if chat in chats]
        if not showing:
            return []
        for device_id in showing:
            told[device_id] = [known for known in told[device_id] if known != chat]
            if not told[device_id]:
                del told[device_id]
        _write("told.json", told)
        others = [device_id for device_id in showing if device_id != reader]
        cleared = _read("cleared.json")
        for device_id in others:
            chats = [known for known in cleared.get(device_id, []) if known != chat] + [chat]
            cleared[device_id] = chats[-TOLD_LIMIT:]
        if others:
            _write("cleared.json", cleared)
    return others


def owed_clears(device_id: str) -> list[str]:
    """Chats read elsewhere since this device was last notified, newest first. Its next
    notification carries them, so its extension takes those down even when the app can't run."""
    with _shared():
        return list(reversed(_read("cleared.json").get(device_id, [])))


def paid_clears(device_id: str, chats: list[str]) -> None:
    """A notification carrying these clears reached the relay."""
    with _shared():
        _drop_cleared([device_id], chats)


def _drop_cleared(device_ids: list[str], chats: list[str]) -> None:
    """Under `_shared()`."""
    cleared = _read("cleared.json")
    changed = False
    for device_id in device_ids:
        kept = [known for known in cleared.get(device_id, []) if known not in chats]
        if kept != cleared.get(device_id, []):
            changed = True
            if kept:
                cleared[device_id] = kept
            else:
                del cleared[device_id]
    if changed:
        _write("cleared.json", cleared)


def _fresh_chats(now: float, name: str = "chats.json") -> dict[str, float]:
    return {
        key: used
        for key, used in _read(name).items()
        if isinstance(used, (int, float)) and now - used < CHAT_LIFETIME
    }


def note_chat(session_id: str, side: bool = False) -> None:
    """The app opened this chat: its turns get the chat context. ``side``: it's a side chat."""
    now = time.time()
    with _shared("chats"):
        _write("chats.json", _fresh_chats(now) | {session_id: now})
        if side:
            _write("sides.json", _fresh_chats(now, "sides.json") | {session_id: now})


def is_app_chat(session_id: str, parent_session_id: str = "") -> bool:
    """Whether the app opened this chat, or the one it continues: compression can move a chat to a
    new session, whose parent is the old one. Each use keeps it from being forgotten."""
    if not session_id:
        return False
    now = time.time()
    chats = _fresh_chats(now)
    used = chats.get(session_id)
    if used is None and not (parent_session_id and parent_session_id in chats):
        return False
    if used is None or now - used > _CHAT_REFRESH:
        note_chat(session_id, side=is_side_chat(session_id) or is_side_chat(parent_session_id))
    return True


def is_side_chat(session_id: str) -> bool:
    return bool(session_id) and str(session_id) in _read("sides.json")
