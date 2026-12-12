"""One copy of this plugin, in the main Bot's (the default profile's) ``plugins/usual-bot``, and in
every other profile a relative link to it. Install and Update then touch that one copy, and a new
Bot needs only a link.

Hermes finds a plugin through a linked folder (discovery asks ``is_dir()``, which follows links). Its
installer refuses to install into, update or remove a slot that's a link, so the app updates the
default profile's copy only, and Hermes's update swaps that folder in place at the same path: the
links keep resolving. Shared code doesn't mean shared state: the plugin keeps everything it writes in
each profile's home, never in its own folder.
"""

from __future__ import annotations

import os
import shutil
import threading
import uuid
from pathlib import Path

NAME = "usual-bot"

# What happened to a profile's slot.
LINKED = "linked"  # it had none, and now links to the main Bot's copy
KEPT = "kept"  # it already linked there
RELINKED = "relinked"  # a dangling link, or one that led elsewhere, now links there
REPLACED = "replaced"  # an older copy of this plugin was there; the link took its place
FOREIGN = "foreign"  # something else by this name is there, and was left alone
FAILED = "failed"

# Two Bots brought over at once each ask for links: one pass at a time.
_lock = threading.Lock()


def _names_us(folder: Path) -> bool:
    """Whether ``folder`` is a copy of this plugin: its manifest names it."""
    try:
        text = (folder / "plugin.yaml").read_text()
    except OSError:
        return False
    for line in text.splitlines():
        key, _, value = line.partition(":")
        if key.strip() == "name":
            return value.strip().strip("\"'") == NAME
    return False


def _place_link(slot: Path, target: str) -> None:
    """Puts a link at ``slot`` in one step, so a profile is never left without the plugin. Over a
    link, ``os.replace`` swaps it; a name Hermes's discovery skips holds the new link meanwhile."""
    temporary = slot.with_name(f".install-{NAME}-{uuid.uuid4().hex[:8]}")
    os.symlink(target, temporary, target_is_directory=True)
    try:
        os.replace(temporary, slot)
    except OSError:
        temporary.unlink(missing_ok=True)
        raise


def link_one(slot: Path, real: Path) -> str:
    """Makes ``slot`` (a profile's ``plugins/usual-bot``) a relative link to ``real``."""
    target = os.path.relpath(real, slot.parent)
    if slot.is_symlink():
        if slot.resolve(strict=False) == real.resolve():
            return KEPT
        _place_link(slot, target)
        return RELINKED
    if slot.is_dir():
        if not _names_us(slot):
            return FOREIGN
        # Aside first, under a name discovery skips, then the link, then the old copy goes.
        aside = slot.with_name(f".update-{NAME}-old-{uuid.uuid4().hex[:8]}")
        os.replace(slot, aside)
        try:
            _place_link(slot, target)
        except OSError:
            os.replace(aside, slot)
            raise
        shutil.rmtree(aside, ignore_errors=True)
        return REPLACED
    if slot.exists():
        return FOREIGN
    slot.parent.mkdir(parents=True, exist_ok=True)
    _place_link(slot, target)
    return LINKED


def link_profiles(root: Path) -> dict:
    """Links every profile under ``root/profiles`` to ``root/plugins/usual-bot``. Says what happened
    to each, as a list (the app's decoder would rewrite a dictionary's keys). A profile that fails
    doesn't stop the others."""
    real = root / "plugins" / NAME
    if real.is_symlink() or not real.is_dir() or not _names_us(real):
        return {"ok": False, "error": "The main Bot doesn't have its own copy of usual-bot.", "profiles": []}
    profiles: dict[str, str] = {}
    folder = root / "profiles"
    with _lock:
        homes = sorted(folder.iterdir()) if folder.is_dir() else []
        for home in homes:
            # `.deleted` holds Hermes's tombstones, not a profile.
            if home.name.startswith(".") or not home.is_dir():
                continue
            try:
                profiles[home.name] = link_one(home / "plugins" / NAME, real)
            except OSError:
                profiles[home.name] = FAILED
    return {
        "ok": FAILED not in profiles.values(),
        "profiles": [{"name": name, "result": result} for name, result in profiles.items()],
    }


def main_root() -> Path | None:
    """The Hermes root, when this runs as its default profile; None in any other profile, whose
    request mustn't relink the others."""
    from hermes_constants import get_default_hermes_root, get_hermes_home

    root = Path(get_default_hermes_root())
    return root if Path(get_hermes_home()).resolve() == root.resolve() else None
