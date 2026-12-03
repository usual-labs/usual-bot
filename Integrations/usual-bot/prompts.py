"""The prompts a notification asked you to answer, and which devices were told, so they can take it
down once it's answered, times out or goes, wherever that happened.

In memory: a gateway restart ends every prompt with it, and Hermes doesn't settle one twice.
"""

from __future__ import annotations

import threading
from collections import OrderedDict

_LIMIT = 256
_lock = threading.Lock()
# Prompt ID → [chat, devices told, settled].
_prompts: OrderedDict[str, list] = OrderedDict()


def opened(prompt: str, chat: str) -> None:
    with _lock:
        _prompts[prompt] = [chat, set(), False]
        while len(_prompts) > _LIMIT:
            _prompts.popitem(last=False)


def sent(prompt: str, device_ids: list[str]) -> list[str]:
    """Notes the devices told. Answers those to take it down at once: it settled while they were sent it."""
    with _lock:
        if (known := _prompts.get(prompt)) is None:
            return []
        if known[2]:
            return list(device_ids)
        known[1].update(device_ids)
        return []


def settled(prompt: str) -> bool:
    with _lock:
        known = _prompts.get(prompt)
        return known is not None and known[2]


def settle(prompt: str) -> tuple[str, list[str]] | None:
    """Marks it settled and answers its chat and the devices told so far, once; None if it was never
    sent here (another kind of chat, a hidden Bot's, or long gone)."""
    with _lock:
        known = _prompts.get(prompt)
        if known is None or known[2]:
            return None
        known[2] = True
        told, known[1] = sorted(known[1]), set()
        return known[0], told
