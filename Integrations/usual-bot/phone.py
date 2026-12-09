"""Phone access: wakes the iPhones that answer a Bot's phone tools.

Hermes Mobile (Nous's phone connector) gives Bots tools that read the iPhone's Calendar, Reminders,
Contacts and location. It queues each request and wakes Nous's own app through Nous's relay, which
can't reach Usual Bot. So when a Bot calls one of those tools, this sends a silent push through
Usual's relay to each device that gave that Bot Phone access, and the app claims the request.
"""

from __future__ import annotations

import logging
import threading
import time

from . import push, relay, store

logger = logging.getLogger(__name__)

# Hermes Mobile's tools that ask the device for something. These two only read Hermes's own records.
_PREFIX = "mobile_"
_NOT_ON_DEVICE = {"mobile_devices", "mobile_request_result"}

# A Bot calling several phone tools in a row wakes each device once. iOS budgets silent pushes.
WAKE_GAP = 10.0
_woken: dict[tuple[str, str], float] = {}
_lock = threading.Lock()


def is_device_tool(name: str) -> bool:
    return name.startswith(_PREFIX) and name not in _NOT_ON_DEVICE


def bot() -> str:
    """The Bot (profile) whose hook or request is running."""
    return push._profile()


def on_tool(tool_name: str) -> None:
    """From `pre_tool_call`. Returns at once: the push goes on a thread of its own."""
    if not is_device_tool(tool_name):
        return
    # Here, not on the thread: a gateway serving several profiles sets the home per call.
    profile = bot()
    threading.Thread(target=_wake, args=(profile,), daemon=True).start()


def _due(profile: str, device_ids: list[str]) -> list[str]:
    """Of these devices, the ones not woken for this Bot in the last `WAKE_GAP` seconds. Marks them.
    Per Bot too: the app claims only the Bot its push names."""
    now = time.monotonic()
    with _lock:
        due = [
            key for key in device_ids
            if (last := _woken.get((key, profile))) is None or now - last >= WAKE_GAP
        ]
        for key in due:
            _woken[(key, profile)] = now
    return due


def _wake(profile: str) -> None:
    try:
        devices = store.devices()
        due = _due(profile, store.phone_devices(profile))
        pushes = [(devices[key]["relay"], relay.phone(key, devices[key], profile)) for key in due if key in devices]
        if pushes:
            push._forget_gone(relay.send(pushes, route="clear"))
    except Exception as error:  # Named only, like the rest of push.
        logger.warning("usual-bot: couldn't wake a phone: %s", type(error).__name__)
