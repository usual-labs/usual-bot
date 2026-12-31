"""The tabs a Bot opens in Usual Bot's side pane.

The app hears of one from its chat's own events, as the tool starts, and answers what it did: slid the pane
open, or added the tab quietly. The tool waits a moment for that, so a Bot never says "it's open" when it
isn't. With no answer, as no app has the chat in front of you, the tab is kept until the app next asks.
"""

from __future__ import annotations

import json
import time
from pathlib import Path

from . import artifacts

# "phone": you're on an iPhone, which has no side pane.
OUTCOMES = ("open", "quiet", "phone")
KINDS = ("artifact", "file", "browser", "computer")
_WAIT, _LONGER, _LOOK = 3.0, 0.7, 0.05
_KEPT_FOR = 7 * 24 * 3600
_ANSWERS, _WAITING = ".opened.json", ".tabs.json"


def _key(kind: str, target: str) -> str:
    return f"{kind}:{target}"


def _write(home: Path, name: str, value) -> None:
    artifacts.write_whole(artifacts.root(home) / name, json.dumps(value, ensure_ascii=False))


def waiting(home: Path) -> list[dict]:
    """Tabs no app has added yet, oldest first. Each device adds the ones since it last looked."""
    since = time.time() - _KEPT_FOR
    kept = artifacts.read_json(artifacts.root(home) / _WAITING, [])
    return [tab for tab in kept if isinstance(tab, dict) and float(tab.get("at") or 0) > since]


def answer(home: Path, kind: str, target: str, outcome: str) -> None:
    """What the app did with a tab. One that comes after the tool gave up still takes the kept tab away."""
    key, now = _key(kind, target), time.time()
    with artifacts.locked(home):
        answers = artifacts.read_json(artifacts.root(home) / _ANSWERS, {})
        fresh = {known: said for known, said in answers.items() if now - float(said.get("at") or 0) < 60}
        # A Mac's answer stands over an iPhone's: the tab is there.
        if not (outcome == "phone" and fresh.get(key, {}).get("outcome") in ("open", "quiet")):
            fresh[key] = {"outcome": outcome, "at": now}
        _write(home, _ANSWERS, fresh)
        kept = waiting(home)
        left = [tab for tab in kept if _key(tab["kind"], tab["target"]) != key]
        if outcome != "phone" and len(left) != len(kept):
            _write(home, _WAITING, left)


def _taken(home: Path, key: str, since: float) -> str | None:
    """The answer to this tab, used once: the next time a Bot opens it, it isn't an answer to that."""
    path = artifacts.root(home) / _ANSWERS
    if key not in artifacts.read_json(path, {}):
        return None
    with artifacts.locked(home):
        answers = artifacts.read_json(path, {})
        said = answers.pop(key, None) or {}
        _write(home, _ANSWERS, answers)
    return said.get("outcome") if float(said.get("at") or 0) >= since else None


def ask(home: Path, kind: str, target: str, live: bool) -> str:
    """Opens the tab and says what became of it. ``live``: the app opened this chat, so it may answer."""
    # The app can hear of the tool, and answer, before the tool itself gets here.
    key, since = _key(kind, target), time.time() - 2
    until = time.monotonic() + (_WAIT if live else 0)
    outcome = None
    while live and time.monotonic() < until and outcome not in ("open", "quiet"):
        said = _taken(home, key, since)
        if said == "phone" and outcome is None:
            until = min(until, time.monotonic() + _LONGER)  # A Mac may have it too.
        outcome = said or outcome
        if outcome not in ("open", "quiet"):
            time.sleep(_LOOK)
    if outcome in ("open", "quiet"):
        return outcome
    with artifacts.locked(home):
        others = [tab for tab in waiting(home) if _key(tab["kind"], tab["target"]) != key]
        _write(home, _WAITING, (others + [{"kind": kind, "target": target, "at": time.time()}])[-20:])
    return outcome or "later"
