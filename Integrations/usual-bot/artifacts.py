"""Artifacts: the pages a Bot wrote, each with a SQLite database of its own.

They're in the Bot's Hermes folder, not in the folder its commands run in, which Bots can share:

    <the Bot's home>/usual-artifacts/<id>/
      artifact.json   its name, who changed it last, the sites you let it load from, pinned, wake
      page.html       the page
      data.db         its data (`artifact_data.py`)
    <the Bot's home>/usual-artifacts/.deleted.json   the newest that are gone, by name

Usual Bot shows the page; there's no server for it. The gateway writes here (the Bot's tools) and so does
the dashboard (you, in the app). Those can be two processes, so ``artifact.json`` changes under a file lock.
"""

from __future__ import annotations

import contextlib
import json
import logging
import os
import re
import secrets
import shutil
import threading
import time
from pathlib import Path

try:
    import fcntl
except ImportError:  # Windows: the lock then holds only within one process.
    fcntl = None

from . import artifact_data
from .artifact_data import Refused

log = logging.getLogger(__name__)

FOLDER = "usual-artifacts"
ICONS = ("page", "board", "chart", "table", "list", "calendar", "form", "map")
MAX_PAGE = 2 * 1024 * 1024
MAX_ARTIFACTS = 200
MAX_DELETED = 200
# What a page may load without asking: code libraries and fonts. The app's policy is what holds
# (`Web/shared/artifactFrame.ts`, which a test keeps the same as this); here it only warns a Bot early.
LIBRARIES = ("cdn.jsdelivr.net", "cdnjs.cloudflare.com", "unpkg.com", "esm.sh", "fonts.googleapis.com", "fonts.gstatic.com")

_ID = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$")
_BOT = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
# A public name. Not an address or a name on your own network: the page runs on your devices.
_SITE = re.compile(r"^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$")
_OWN_NETWORK = (".local", ".localhost", ".internal", ".lan", ".home", ".test", ".arpa")
_LOADED = re.compile(
    r"""(?:src\s*=\s*|<link\b[^>]*?href\s*=\s*|fetch\(\s*|url\(\s*|@import\s+|from\s+|import\(\s*|EventSource\(\s*|WebSocket\(\s*)["'`]?(?:https?|wss?)://([\w.-]+)""",
    re.IGNORECASE)
# An event attribute with code in it, in the page's HTML or in HTML its script puts together. Not `onClick=${…}`, which
# a library's template takes for a function.
_EVENTS = (r"abort|(?:dbl|aux)?click|contextmenu|change|(?:before)?input|submit|reset|invalid|select|focus(?:in|out)?|blur|key(?:down|up|press)|"
           r"(?:mouse|pointer)(?:down|up|move|over|out|enter|leave|cancel)|touch(?:start|end|move|cancel)|drag(?:start|end|enter|leave|over)?|drop|"
           r"wheel|scroll(?:end)?|load(?:start|end|eddata|edmetadata)?|error|(?:before)?toggle|close|cancel|copy|cut|paste|play(?:ing)?|pause|ended|"
           r"canplay(?:through)?|timeupdate|animation(?:start|end|iteration)|transition(?:start|run|end)|begin|end|repeat")
_ATTRIBUTE = re.compile(rf"""<[a-z][\w:-]*(?=\s)(?:[^<>"']|"[^"]*"|'[^']*'){{0,400}}?\s(on(?:{_EVENTS}))\s*=\s*(?!["']?\$?\{{)""", re.IGNORECASE)
_lock = threading.Lock()


def home_of(bot: str) -> Path | None:
    """The Bot's profile home, or None for a name that isn't a profile."""
    if not _BOT.match(bot):
        return None
    from hermes_constants import get_default_hermes_root

    top = Path(get_default_hermes_root())
    home = top if bot == "default" else top / "profiles" / bot
    return home if home.is_dir() else None


def root(home: Path) -> Path:
    return Path(home) / FOLDER


def folder(home: Path, artifact: str) -> Path:
    if not _ID.fullmatch(artifact):
        raise Refused(f"{artifact!r} can't be an artifact's id: use lower case letters, digits and dashes, like launch-board.")
    return root(home) / artifact


def database(home: Path, artifact: str) -> Path:
    return folder(home, artifact) / "data.db"


@contextlib.contextmanager
def locked(home: Path):
    with _lock:
        top = root(home)
        top.mkdir(mode=0o700, parents=True, exist_ok=True)
        if fcntl is None:
            yield
            return
        with open(top / ".lock", "a") as handle:
            fcntl.flock(handle, fcntl.LOCK_EX)
            yield


def read_json(path: Path, default):
    try:
        found = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default
    return found if isinstance(found, type(default)) else default


def write_whole(path: Path, text: str) -> None:
    """The new file or the old one, never half of it: the app may be reading, or the power may go. It's on the disk
    before it takes the old one's place, or a power cut could leave an empty file there."""
    temporary = path.with_name(f".{path.name}.{secrets.token_hex(4)}")
    try:
        temporary.touch(mode=0o600)
        with open(temporary, "w", encoding="utf-8") as file:
            file.write(text)
            file.flush()
            os.fsync(file.fileno())
        temporary.replace(path)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


def _kept(home: Path, artifact: str) -> dict:
    return read_json(folder(home, artifact) / "artifact.json", {})


def _keep(home: Path, artifact: str, kept: dict) -> None:
    write_whole(folder(home, artifact) / "artifact.json", json.dumps(kept, ensure_ascii=False, indent=1))


def exists(home: Path, artifact: str) -> bool:
    return (folder(home, artifact) / "artifact.json").is_file()


def ids(home: Path) -> list[str]:
    try:
        return sorted(entry.name for entry in root(home).iterdir() if _ID.fullmatch(entry.name) and (entry / "artifact.json").is_file())
    except OSError:
        return []


def _deleted_file(home: Path) -> Path:
    return root(home) / ".deleted.json"


def deleted(home: Path) -> list[dict]:
    """The newest that are gone: ``{"id", "name", "at"}``, for the cards and tabs that still name them."""
    return [gone for gone in read_json(_deleted_file(home), []) if isinstance(gone, dict) and isinstance(gone.get("id"), str)]


def _others_deleted(home: Path, artifact: str) -> list[dict]:
    return [gone for gone in deleted(home) if gone["id"] != artifact]


def _keep_deleted(home: Path, gone: list[dict]) -> None:
    write_whole(_deleted_file(home), json.dumps(gone[-MAX_DELETED:], ensure_ascii=False))


@contextlib.contextmanager
def new_data(home: Path):
    """A database for an artifact that isn't there yet: `save` moves it in with the page. Its tables are made
    first, and half an artifact would stand in the way of the next try."""
    root(home).mkdir(mode=0o700, parents=True, exist_ok=True)
    made = root(home) / f".new-{secrets.token_hex(4)}.db"
    made.touch(mode=0o600)
    try:
        yield made
    finally:
        made.unlink(missing_ok=True)


@contextlib.contextmanager
def kept_already(what: str):
    """After a change is saved. What fails here is only logged: whoever hears that it failed makes the change again."""
    try:
        yield
    except Exception as error:  # noqa: BLE001 - as above
        log.warning("usual-bot: an artifact changed, but %s: %s", what, type(error).__name__)


def missing(home: Path, artifact: str) -> str:
    # A routine that updates one mustn't bring it back.
    if any(gone["id"] == artifact for gone in deleted(home)):
        return f"The user deleted {artifact!r}. Don't make it again unless they ask for it."
    yours = ", ".join(ids(home)[:30])
    return f"There's no artifact {artifact!r}." + (f" Yours: {yours}." if yours else "")


def needed(home: Path, artifact: str) -> None:
    if not exists(home, artifact):
        raise Refused(missing(home, artifact))


def about(home: Path, artifact: str) -> dict:
    """An artifact without its page, for the app and for its Bot."""
    kept = _kept(home, artifact)
    data = database(home, artifact)
    at, by = float(kept.get("at") or 0), kept.get("by")
    with contextlib.suppress(OSError):
        # Written from outside, as by the Bot's own `sqlite3`: then nobody said who. Two seconds, as the
        # data is written a moment before the note about it.
        if (written := data.stat().st_mtime) > at + 2:
            at, by = written, None
    return {
        "id": artifact,
        "name": kept.get("name") or artifact,
        "icon": kept.get("icon") or "page",
        "made_at": kept.get("made_at") or at,
        "updated_at": at,
        "by": by,
        "page_revision": kept.get("page_revision") or 0,
        # The `window.artifact` its page was written for (`Web/shared/artifactFrame.ts`). An app with an older one says
        # to update instead of running it. Every page needs the first, until a plugin that offers more says otherwise.
        "needs": kept.get("needs") or 1,
        "data_revision": artifact_data.revision(data),
        "pinned": kept.get("pinned") is True,
        "wake": kept.get("wake") is True,
        "sites": [{"host": host, **site} for host, site in (kept.get("sites") or {}).items()],
        "runs": kept.get("runs") or [],
    }


def every(home: Path) -> list[dict]:
    return sorted((about(home, artifact) for artifact in ids(home)), key=lambda found: -found["updated_at"])


def page(home: Path, artifact: str) -> str:
    needed(home, artifact)
    try:
        return (folder(home, artifact) / "page.html").read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        raise Refused("Its page is missing. Write it again.") from None


def edited(text: str, edits) -> str:
    """The page with each ``{"old", "new"}`` changed. ``old`` has to be there once, or it'd change the wrong place."""
    if not isinstance(edits, list) or not edits:
        raise Refused('edits has to be a list of {"old": "…", "new": "…"}.')
    for number, edit in enumerate(edits, 1):
        old, new = (edit.get("old"), edit.get("new")) if isinstance(edit, dict) else (None, None)
        if not isinstance(old, str) or not old or not isinstance(new, str):
            raise Refused(f"Edit {number} needs its old and its new text.")
        if (times := text.count(old)) != 1:
            raise Refused(f"Edit {number}: its old text is in the page {times} times, and it has to be there once. Nothing was changed.")
        text = text.replace(old, new)
    return text


def checked_page(text) -> str:
    if not isinstance(text, str) or "<" not in text:
        raise Refused("page has to be the whole HTML page.")
    if len(text.encode("utf-8")) > MAX_PAGE:
        raise Refused(f"The page is over {MAX_PAGE // 1024 // 1024} MB. Keep what it shows in its data.")
    # A row shown as HTML could bring either in and act for the user, so the app's frame runs neither.
    if attribute := _ATTRIBUTE.search(text):
        raise Refused(f"The page has {attribute[1]}= in its HTML, and such attributes don't run here. Set the element's {attribute[1].lower()} "
                      "in the script, or use addEventListener, and put text from the data in with textContent.")
    if "data-hermes-send" in text:
        raise Refused("data-hermes-send only works in a widget. In the script, call window.hermes.send from the element's onclick.")
    return text


def asked_sites(given) -> dict[str, str]:
    """The sites a Bot's page wants, each with why."""
    if not isinstance(given, list):
        raise Refused('sites has to be a list of {"host": "api.example.com", "why": "the forecast"}.')
    sites = {}
    for site in given[:20]:
        host, why = (site.get("host"), site.get("why")) if isinstance(site, dict) else (site, "")
        host = re.sub(r"^https?://", "", str(host or "").strip().lower()).split("/")[0]
        if not _SITE.match(host) or host.endswith(_OWN_NETWORK):
            raise Refused(f"{host!r} can't be a site for a page: it has to be a public name, such as api.example.com.")
        if host not in LIBRARIES:
            sites[host] = " ".join(str(why or "").split())[:120]
    return sites


def out_of_reach(text: str, sites) -> list[str]:
    """The hosts a page loads from that it can't: neither a library's nor one it asked for."""
    known = {*LIBRARIES, *sites}
    return sorted({host.lower() for host in _LOADED.findall(text)} - known)[:10]


def save(home: Path, artifact: str, by: dict, *, name=None, icon=None, text: str | None = None, sites: dict[str, str] | None = None, data: Path | None = None) -> dict:
    """Writes what's given and leaves the rest. A site you answered about keeps your answer, and one the Bot
    no longer asks for is forgotten. ``data``: a new one's (`new_data`). It's all there or not at all."""
    place = folder(home, artifact)
    with locked(home):
        known = exists(home, artifact)
        if known and data is not None:
            raise Refused(f"{artifact!r} was made just now, by another call. Look at it with artifact_data before you change it.")
        if not known and len(ids(home)) >= MAX_ARTIFACTS:
            raise Refused(f"There are {MAX_ARTIFACTS} artifacts already. Ask the user to delete some in your Space.")
        now = time.time()
        kept = _kept(home, artifact) if known else {"made_at": now}
        if name:
            kept["name"] = " ".join(str(name).split())[:60]
        if icon in ICONS:
            kept["icon"] = icon
        if sites is not None:
            before = kept.get("sites") or {}
            kept["sites"] = {host: {"why": why, "state": before.get(host, {}).get("state", "asked")} for host, why in sites.items()}
        if not known:
            shutil.rmtree(place, ignore_errors=True)  # Without its artifact.json it's what a power cut left.
        try:
            place.mkdir(mode=0o700, parents=True, exist_ok=True)
            if data is not None:
                data.replace(place / "data.db")
            (place / "data.db").touch(mode=0o600)
            if text is not None:
                write_whole(place / "page.html", text)
                kept["page_revision"] = int(kept.get("page_revision") or 0) + 1
            _keep(home, artifact, _changed(kept, by, now))
        except BaseException:
            if not known:
                shutil.rmtree(place, ignore_errors=True)
            raise
        if not known and any(gone["id"] == artifact for gone in deleted(home)):
            _keep_deleted(home, _others_deleted(home, artifact))
    return about(home, artifact)


def _changed(kept: dict, by: dict, now: float) -> dict:
    """With who changed it. A routine's updates are listed too, one for each run: the chat has a line for them."""
    kept = kept | {"at": now, "by": by}
    if by.get("who") == "routine":
        runs = [run for run in kept.get("runs") or [] if run.get("run") != by.get("run")]
        kept["runs"] = (runs + [{"at": now, "name": by.get("name"), "run": by.get("run")}])[-20:]
    return kept


def touched(home: Path, artifact: str, by: dict) -> None:
    """Its data changed."""
    with kept_already("not who changed it"), locked(home):
        if exists(home, artifact):
            _keep(home, artifact, _changed(_kept(home, artifact), by, time.time()))


def choose(home: Path, artifact: str, *, pinned: bool | None = None, wake: bool | None = None, site: tuple[str, bool] | None = None) -> dict:
    """What you decide about it, in the app. A site can only be let in here, and only one the Bot asked for."""
    with locked(home):
        needed(home, artifact)
        kept = _kept(home, artifact)
        for key, value in (("pinned", pinned), ("wake", wake)):
            if value is not None:
                kept[key] = value
        if site is not None:
            host, allowed = site
            sites = kept.get("sites") or {}
            if host not in sites:
                raise Refused(f"This artifact doesn't ask to load from {host}.")
            sites[host] = sites[host] | {"state": "allowed" if allowed else "refused"}
            kept["sites"] = sites
        _keep(home, artifact, kept)
    return about(home, artifact)


def remove(home: Path, artifact: str) -> None:
    """The page and its data, for good. Moved aside first, so nobody reads half of it."""
    with locked(home):
        needed(home, artifact)
        name = _kept(home, artifact).get("name") or artifact
        aside = root(home) / f".deleted-{artifact}-{secrets.token_hex(4)}"
        folder(home, artifact).rename(aside)
        _keep_deleted(home, [*_others_deleted(home, artifact), {"id": artifact, "name": name, "at": time.time()}])
    shutil.rmtree(aside, ignore_errors=True)


def revisions(home: Path) -> dict[str, list[str]]:
    """Every artifact's two revisions, cheap enough to look at each second: what's known about it (its page's
    included), and its data."""
    found = {}
    for artifact in ids(home):
        with contextlib.suppress(OSError):
            known = (folder(home, artifact) / "artifact.json").stat().st_mtime_ns
            found[artifact] = [str(known), artifact_data.revision(database(home, artifact))]
    return found
