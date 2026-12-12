"""Seals a notification for each device and hands it to Usual's push relay.

Each device made its own seal key and gave it only to this gateway, so the relay and Apple carry
text they can't read. The app's notification extension opens it on the device.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import urllib.request

logger = logging.getLogger(__name__)
_TIMEOUT = 15
_BATCH = 20  # The relay takes this many pushes at once.


def seal(seal_key: str, payload: dict) -> str:
    """AES-GCM, as nonce, then ciphertext and tag: what CryptoKit's `SealedBox(combined:)` reads."""
    # Here, not at the top, so the tests run where `cryptography` isn't installed.
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    nonce = os.urandom(12)
    sealed = AESGCM(base64.b64decode(seal_key)).encrypt(nonce, json.dumps(payload).encode(), None)
    return base64.b64encode(nonce + sealed).decode()


def thread(seal_key: str, chat: str, gateway: str | None = None) -> str:
    """Groups a chat's notifications without telling Apple which chat it is. Every gateway has a
    `default` chat, so a device that told us which of its gateways this is groups by both."""
    named = f"{gateway}\n{chat}" if gateway else chat
    return hmac.new(base64.b64decode(seal_key), named.encode(), hashlib.sha256).hexdigest()[:32]


def _tagged(device: dict, payload: dict) -> dict:
    """With the ID the device gave this gateway, so it can tell this gateway's notifications from
    another's. Sealed with the rest: no one else learns it."""
    return payload | {"gateway": device["gateway"]} if device.get("gateway") else payload


def push(device_id: str, device: dict, kind: str, payload: dict, chat: str | None) -> dict:
    sealed = seal(device["seal_key"], _tagged(device, payload))
    entry = {"device": device_id, "key": device["send_key"], "kind": kind, "sealed": sealed}
    if chat:
        entry["thread"] = thread(device["seal_key"], chat, device.get("gateway"))
    return entry


def clear(device_id: str, device: dict, chat: str) -> dict:
    """A silent push that takes down what the device shows about a chat. `kind` is sealed too, so
    no one can pass a message's sealed text off as one of these."""
    return _silent(device_id, device, {"kind": "read", "chat": chat})


def settled(device_id: str, device: dict, chat: str, prompt: str) -> dict:
    """A silent push that takes down the notification that asked you to answer `prompt`: it's been
    answered, timed out or gone. The rest of the chat's notifications stay."""
    return _silent(device_id, device, {"kind": "settled", "chat": chat, "prompt": prompt})


def phone(device_id: str, device: dict, profile: str) -> dict:
    """A silent push that wakes the app to answer `profile`'s waiting phone tool calls (`phone.py`)."""
    return _silent(device_id, device, {"kind": "phone", "profile": profile})


def _silent(device_id: str, device: dict, payload: dict) -> dict:
    """For the relay's `clear` route, which sends whatever is sealed as a silent push."""
    return {"device": device_id, "key": device["send_key"], "sealed": seal(device["seal_key"], _tagged(device, payload))}


def send(pushes: list[tuple[str, dict]], route: str = "send") -> dict[str, str]:
    """Sends `(relay, push)` pairs and answers each device's fate: `gone` means forget that device.

    `route` is the relay's `send`, for notifications, or `clear`, for silent pushes."""
    by_relay: dict[str, list[dict]] = {}
    for relay, entry in pushes:
        by_relay.setdefault(relay.rstrip("/"), []).append(entry)
    fates: dict[str, str] = {}
    for relay, entries in by_relay.items():
        for start in range(0, len(entries), _BATCH):
            batch = entries[start : start + _BATCH]
            try:
                results = _post(f"{relay}/v1/{route}", {"pushes": batch})["results"]
            except Exception as error:  # Named only: an error can quote the request.
                logger.warning("usual-bot: couldn't reach the relay: %s", type(error).__name__)
                fates |= {entry["device"]: "failed" for entry in batch}
                continue
            for result in results:
                fates[result["device"]] = result["status"]
                if result["status"] not in ("sent", "gone"):
                    logger.warning("usual-bot: the relay said %s: %s", result["status"], result.get("reason"))
    return fates


def _post(url: str, body: dict) -> dict:
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "User-Agent": "usual-bot"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=_TIMEOUT) as response:
        return json.loads(response.read())
