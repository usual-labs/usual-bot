"""How much room Hermes and each Bot take on the gateway's disk, for Settings › Storage.

``GET /storage`` answers at once with the last measurement, and starts a new one when there's none or
it's older than ``FRESH``. Walking a big Hermes folder takes a minute or two (38 GB took 100 seconds), so
it's done on a thread that leaves the gateway its turn, and the app asks again until ``measuring`` is
false. The first time, the Bots are there before Hermes itself, which is ``None`` until it's measured.

A Bot's room is what its profile's home holds. The main Bot's home is Hermes's own folder, where the
program, its tools and its backups are too: there only the entries a Bot has count as the main Bot's
(``KINDS``), and the rest is Hermes itself.

Only names and sizes are read, never what's in a file, and no name leaves the gateway but a Bot's.
"""

from __future__ import annotations

import logging
import os
import shutil
import threading
import time
from pathlib import Path

from fastapi import APIRouter

log = logging.getLogger(__name__)
router = APIRouter()

FRESH = 600.0  # seconds a measurement stands before opening the page measures again
_WORK, _REST = 0.02, 0.01  # seconds measured, then left to the gateway, which runs in this process

# What a Bot's home has, by the first part of each entry's name before a dot ("state.db-wal" is "state").
KINDS = {
    "chats": {"state", "sessions", "memories", "hindsight"},
    "files": {"workspace", "home", "attachments", "hosted-room-attachments", "images", "assets", "vault", "sandboxes", "plans", "composer-pastes", "scripts", "usual-artifacts"},
    "skills": {"skills"},
    "temporary": {"cache", "logs", "image_cache", "audio_cache", "models_dev_cache", "provider_models_cache"},
}
_KIND_OF = {name: kind for kind, names in KINDS.items() for name in names}


class _Walk:
    """One measurement. A file with several names counts once, where it's met first, as ``du`` does."""

    def __init__(self, rest=time.sleep):
        self._seen: set[tuple[int, int]] = set()
        self._rest = rest
        self._since = time.monotonic()

    def _size(self, stat) -> int:
        if stat.st_nlink > 1:
            key = (stat.st_dev, stat.st_ino)
            if key in self._seen:
                return 0
            self._seen.add(key)
        # What it takes on the disk, which a sparse or tiny file's length doesn't say. Windows has only that.
        blocks = getattr(stat, "st_blocks", None)
        return stat.st_size if blocks is None else blocks * 512

    def room(self, path: str | Path) -> int:
        """The bytes ``path`` takes. Links aren't followed, nor another disk mounted inside."""
        try:
            top = os.lstat(path)
        except OSError:
            return 0
        total = 0 if os.path.isdir(path) else self._size(top)
        folders = [str(path)] if os.path.isdir(path) and not os.path.islink(path) else []
        while folders:
            try:
                with os.scandir(folders.pop()) as entries:
                    for entry in entries:
                        try:
                            stat = entry.stat(follow_symlinks=False)
                            if not entry.is_dir(follow_symlinks=False):
                                total += self._size(stat)
                            elif stat.st_dev == top.st_dev:
                                folders.append(entry.path)
                        except OSError:
                            continue  # Gone since, or not ours to read.
            except OSError:
                continue
            if time.monotonic() - self._since > _WORK:
                self._rest(_REST)
                self._since = time.monotonic()
        return total


def _entries(folder: Path) -> list[Path]:
    try:
        return sorted(folder.iterdir())
    except OSError:
        return []


def _kind(name: str) -> str | None:
    return _KIND_OF.get(name.split(".", 1)[0])


def measure(root: Path, tell=lambda found: None, rest=time.sleep) -> dict:
    """``{"bots": [{"bot", "bytes", "chats", "files", "skills", "temporary", "other"}], "hermes": bytes}``.
    The Bots come first, and ``tell`` hears them with ``hermes`` still ``None``: the program's
    folders have most of the files, and take most of the time."""
    walk = _Walk(rest)
    bots = []

    def add(bot: str, entries: list[Path]) -> None:
        parts = dict.fromkeys((*KINDS, "other"), 0)
        for entry in entries:
            parts[_kind(entry.name) or "other"] += walk.room(entry)
        bots.append({"bot": bot, "bytes": sum(parts.values()), **parts})

    entries = [entry for entry in _entries(root) if entry.name != "profiles"]
    add("default", [entry for entry in entries if _kind(entry.name)])
    rest_of_hermes = [entry for entry in entries if not _kind(entry.name)]
    for home in _entries(root / "profiles"):
        # `.deleted` holds Hermes's tombstones, not a Bot.
        if home.name.startswith(".") or not home.is_dir():
            rest_of_hermes.append(home)
        else:
            add(home.name, _entries(home))
    tell({"bots": list(bots), "hermes": None})
    return {"bots": bots, "hermes": sum(walk.room(entry) for entry in rest_of_hermes)}


class Storage:
    """The last measurement, and at most one running."""

    def __init__(self, root, measure=measure, now=time.time):
        self._root = root
        self._measure = measure
        self._now = now
        self._lock = threading.Lock()
        self._last: dict | None = None
        self._at: float | None = None
        self._tried: float | None = None
        self._running: threading.Thread | None = None

    def read(self) -> dict:
        with self._lock:
            if self._running is None and (self._tried is None or self._now() - self._tried >= FRESH):
                self._running = threading.Thread(target=self._run, name="usual-bot-storage", daemon=True)
                self._running.start()
            answer = {"measuring": self._running is not None, "measured_at": self._at, **(self._last or {"bots": [], "hermes": None})}
        try:
            answer["free"] = shutil.disk_usage(self._root()).free
        except OSError:
            answer["free"] = None
        return answer

    def _first(self, found: dict) -> None:
        """The Bots of the first measurement, while the rest is measured. A later one shows once it's whole."""
        with self._lock:
            if self._at is None:
                self._last = found

    def _run(self) -> None:
        found = None
        try:
            found = self._measure(Path(self._root()), self._first)
        except Exception:  # noqa: BLE001 - the thread's last stop: said in the log, and tried again later
            log.exception("usual-bot: couldn't measure storage")
        with self._lock:
            self._tried = self._now()
            if found is not None:
                self._last, self._at = found, self._tried
            self._running = None


def _hermes_root():
    from hermes_constants import get_default_hermes_root

    return get_default_hermes_root()


storage = Storage(_hermes_root)


@router.get("/storage")
def read_storage() -> dict:
    return storage.read()
