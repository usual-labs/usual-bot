"""Which of Hermes's own browsers is a chat's.

Without your real browser profile, Hermes opens a fresh Chromium for each chat and closes it as the reply
ends. Its folder is named with a hash of the Bot's home and Hermes's key for that browser: the chat's
session, or the name the Bot gave the browser (``browser_exec``'s ``session``). A name says nothing of the
chat, so it's noted here as the tool starts, for the feed, which runs in another process.

A chat whose browser can't be told gets none: never another chat's page.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
from pathlib import Path

# What Hermes names sessions with, and no more.
SESSION = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
_CHATS = 50  # how many chats' names are kept: a browser is gone by the end of its reply
_NAMES = 8  # and how many for each

_lock = threading.Lock()


def _file(home: Path) -> Path:
    return home / "usual-browser" / "chats.json"


def _read(home: Path) -> dict[str, list[str]]:
    try:
        kept = json.loads(_file(home).read_text())
    except (OSError, ValueError):
        return {}
    return {str(chat): [str(key) for key in keys] for chat, keys in kept.items() if isinstance(keys, list)} \
        if isinstance(kept, dict) else {}


def note(home: Path, session_id: str, task_id: str = "", name: str = "") -> None:
    """The chat ``session_id`` is about to use a browser. Written down only when the chat's own ID
    doesn't lead to it."""
    key = f"bu-named-{name}" if name else task_id
    if not SESSION.match(session_id) or not key or key == session_id:
        return
    with _lock:
        chats = _read(home)
        keys = chats.pop(session_id, [])
        if keys[-1:] == [key]:
            return
        chats[session_id] = [*(old for old in keys if old != key), key][-_NAMES:]
        path = _file(home)
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        temporary = path.with_suffix(".tmp")
        temporary.touch(mode=0o600)
        temporary.write_text(json.dumps(dict(list(chats.items())[-_CHATS:])))
        os.replace(temporary, path)


def markers(home: Path, session_id: str) -> list[Path]:
    """The ``DevToolsActivePort`` files of the browsers Hermes opened for this chat."""
    if not SESSION.match(session_id):
        return []
    home_key = os.path.realpath(home)
    folder = home / "cache" / "browser" / "chromium"
    found: list[Path] = []
    for key in [session_id, *_read(home).get(session_id, [])]:
        # With the Bot's home after it in a gateway that serves several Bots (`_backend_cache_key`), and
        # `::local` for an address on your own network when the Bot otherwise browses in the cloud.
        for spelled in (key, f"{key}@{home_key}", f"{key}::local", f"{key}@{home_key}::local"):
            digest = hashlib.sha256(f"{home_key}\0{spelled}".encode()).hexdigest()[:16]
            found += folder.glob(f"{digest}-*/DevToolsActivePort")
    return found
