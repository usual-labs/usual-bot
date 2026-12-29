#!/usr/bin/env python3
"""Writes the demo's long Bot Chats into Web/src/demo/chats, which both apps' demos load.

The chats are real conversations, anonymized by the maintainer outside this repository. Each becomes
a list of history rows, the shape `session.resume` returns.

Usage: scripts/demo-chats.py <dir with scribe.json, ops.json, forge.json, tutor.json>
"""
import json
import pathlib
import sys

OUT = pathlib.Path(__file__).resolve().parent.parent / "Web/src/demo/chats"
KEYS = ("role", "text", "name", "context", "tool_call_id", "timestamp", "display_kind", "args")


def without_twins(rows: list) -> list:
    """Each row once. The exports hold a compacted chat's archived copy of a row and the copy kept
    after the compaction, side by side with the same time; the kept one can have lost its
    `display_kind`. The app shows both, so the one with a kind stays."""
    kept: list = []
    for row in rows:
        twin = next((i for i in range(len(kept) - 1, -1, -1) if kept[i].get("timestamp") == row.get("timestamp")
                     and _same(kept[i], row)), None) if row.get("timestamp") is not None else None
        if twin is None:
            kept.append(row)
        elif "display_kind" not in kept[twin] and "display_kind" in row:
            kept[twin] = row
    return kept


def _same(a: dict, b: dict) -> bool:
    return {k: v for k, v in a.items() if k != "display_kind"} == {k: v for k, v in b.items() if k != "display_kind"}


def main(source: pathlib.Path) -> None:
    for path in sorted(source.glob("*.json")):
        rows = [{k: m[k] for k in KEYS if m.get(k) is not None} for m in json.loads(path.read_text())["messages"]]
        rows = without_twins(rows)
        (OUT / path.name).write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
        print(f"{path.stem}: {len(rows)} rows")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(pathlib.Path(sys.argv[1]))
