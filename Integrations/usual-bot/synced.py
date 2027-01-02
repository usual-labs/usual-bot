"""The app's settings a person chose to have the same on all their devices, for every device on this gateway.

The plugin keeps names and values and knows none of them, so a setting the app adds needs no new plugin. Each
setting is an entry of its own, with when it was last changed: the newest change wins. Keys (``secrets``) go with a
setting, and are only ever in the answer to ``secrets()``.

An entry is there while a device follows it. The last one to stop takes it away, its keys too.
"""

from __future__ import annotations

import math
import re
import time

from . import store

_FILE = "synced.json"
# A device that hasn't connected for this long no longer keeps an entry here on its own.
FOLLOWS_FOR = 90 * 24 * 3600

_NAME = re.compile(r"^[A-Za-z][A-Za-z0-9._-]{0,63}$")
_DEVICE = re.compile(r"^[A-Za-z0-9-]{8,64}$")
_MOST_SETTINGS, _MOST_PARTS, _LONGEST = 100, 20, 2000
# Milliseconds since 1970. Past this, adding one to a time no longer changes it.
_LATEST = 10**15


def _kept() -> dict:
    kept = store._read(_FILE)
    settings = kept.get("settings")
    return {"rev": int(kept.get("rev") or 0), "settings": settings if isinstance(settings, dict) else {}}


def _keep(kept: dict, changed: bool = True) -> None:
    """`changed`: there's something for the other devices to read."""
    if changed:
        # A time, so a file that was lost doesn't count from the start again and look unchanged to an app.
        kept["rev"] = max(kept["rev"] + 1, int(time.time() * 1000))
    store._write(_FILE, kept)


def _is_time(at) -> bool:
    return isinstance(at, (int, float)) and not isinstance(at, bool) and math.isfinite(at) and 0 <= at < _LATEST


def _parts(value) -> dict:
    """A setting's value, or a setting's keys by name: a few short texts, `None` for one that isn't set."""
    if not isinstance(value, dict) or len(value) > _MOST_PARTS:
        raise ValueError("That isn't a setting's value.")
    for name, text in value.items():
        if not _NAME.match(str(name)) or not (text is None or isinstance(text, str) and len(text) <= _LONGEST):
            raise ValueError("That isn't a setting's value.")
    return value


def rev() -> int:
    """Changes whenever anything here does."""
    return _kept()["rev"]


def public() -> dict:
    """Everything but the keys, and who follows what."""
    kept = _kept()
    return {
        "rev": kept["rev"],
        # A list: the app's decoder would rewrite a dictionary's keys.
        "settings": [
            {"id": name, "value": entry["value"], "at": entry["at"], "since": entry["since"]}
            for name, entry in kept["settings"].items()
        ],
    }


def change(device: str, follow: dict, leave: list[str]) -> dict:
    """`device` follows these settings, each with its own value where that's newer, and stops following those."""
    if not _DEVICE.match(device):
        raise ValueError("That isn't a device.")
    for name, entry in follow.items():
        if not _NAME.match(name) or not isinstance(entry, dict) or not _is_time(entry.get("at")):
            raise ValueError("That isn't a setting.")
        _parts(entry.get("value"))
    now = time.time()
    with store._shared("synced"):
        kept = _kept()
        settings, changed = kept["settings"], False
        for name, new in follow.items():
            entry = settings.get(name)
            if entry is None:
                if len(settings) >= _MOST_SETTINGS:
                    raise ValueError("That's more settings than fit.")
                # When it began: a device that stopped following an earlier one follows this one again.
                entry = settings[name] = {"value": new["value"], "at": new["at"], "since": max(kept["rev"] + 1, int(now * 1000)), "followers": {}}
                changed = True
            elif new["at"] > entry["at"]:
                # An older app knows fewer parts of a setting, and leaves the others.
                entry["value"], entry["at"] = entry["value"] | new["value"], new["at"]
                changed = True
            entry["followers"][device] = now
        for name in leave:
            entry = settings.get(name)
            if entry is None:
                continue
            entry["followers"].pop(device, None)
            if not any(now - seen < FOLLOWS_FOR for seen in entry["followers"].values()):
                del settings[name]
                changed = True
        _keep(kept, changed)
    return public()


def forget(device: str) -> dict:
    """A device that signed out follows nothing here."""
    return change(device, {}, [name for name, entry in _kept()["settings"].items() if device in entry["followers"]])


def secrets(name: str) -> dict[str, dict]:
    """A setting's keys by name, each ``{"at", "value"}``: `None` for one that was removed."""
    entry = _kept()["settings"].get(name)
    return dict(entry.get("secrets") or {}) if entry else {}


def put_secrets(name: str, new: dict) -> dict[str, dict]:
    """Keeps each key that's newer than the one here. Nothing for a setting nobody follows."""
    _parts({key: value.get("value") if isinstance(value, dict) else 0 for key, value in new.items()})
    if not all(_is_time(value.get("at")) for value in new.values()):
        raise ValueError("That isn't a key.")
    with store._shared("synced"):
        kept = _kept()
        entry = kept["settings"].get(name)
        if entry is None:
            return {}
        secrets_ = entry.setdefault("secrets", {})
        newer = {
            key: {"at": value["at"], "value": value["value"]}
            for key, value in new.items()
            if key not in secrets_ or value["at"] > secrets_[key]["at"]
        }
        if newer:
            secrets_.update(newer)
            _keep(kept)
        return dict(secrets_)
