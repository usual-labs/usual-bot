"""Web Push: notifications for Usual Bot in a browser, sent by the gateway straight to that browser's
push service (Google's, Mozilla's, Apple's…). Usual's relay isn't involved.

Each notification is encrypted for one browser with the keys it subscribed with (`aes128gcm`, RFC
8291 and RFC 8188), so the push service carries text it can't read, and signed with this gateway's
own key (VAPID, RFC 8292), which the browser subscribed with, so only this gateway can push to it.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import struct
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from . import store

logger = logging.getLogger(__name__)
_TIMEOUT = 10
# How long a push service keeps a notification for a browser that's offline.
TTL = 24 * 3600
# What every push service takes (RFC 8030), salt, key and tag included.
LIMIT = 4096
_RECORD_SIZE = 4096
# The encrypted header (salt, record size, key) and the tag around the text.
_OVERHEAD = 16 + 4 + 1 + 65 + 16
# A VAPID token lives at most 24 hours; well under, as clocks drift.
_TOKEN_LIFETIME = 12 * 3600
# VAPID asks who sends, so a push service can reach them. This names the software, not the person
# whose gateway it is; Apple's service refuses a `mailto:` it can't use.
SUBJECT = "https://github.com/usual-labs/usual-bot"
# After a 429 without `Retry-After`, and the longest one is believed.
_BACKOFF = 60
_BACKOFF_LIMIT = 3600
# Device ID → when its push service takes notifications again.
_resting: dict[str, float] = {}
_resting_lock = threading.Lock()
# A browser's own choice: it hears even while a Mac or iPhone is signed up.
ALWAYS = "always"


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64url(text: str) -> bytes:
    """Unpadded base64url, as browsers give a subscription's keys; padded or standard base64 too."""
    text = text.strip().replace("+", "-").replace("/", "_").rstrip("=")
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def is_web(device: dict) -> bool:
    return isinstance(device.get("subscription"), dict)


def heard(device_ids: list[str], devices: dict[str, dict], in_use: set[str]) -> list[str]:
    """The devices a notification may reach, less the browsers that stay quiet: a browser hears when
    you're using it, when no Mac or iPhone is signed up, or when its choice is to hear always."""
    apple = any(not is_web(device) for device in devices.values())
    return [
        device_id
        for device_id in device_ids
        if not is_web(devices[device_id]) or not apple or devices[device_id].get(ALWAYS) or device_id in in_use
    ]


def forgotten(changes: dict, known: dict | None) -> bool:
    """A browser's update for a device this gateway doesn't have: the service worker renewing a
    subscription (no `gateway`), or the page saving a choice (`always`, a browser's own). Only the
    page has the browser's name and choices, so it's told to sign up again instead (404)."""
    if known is not None:
        return False
    if "subscription" in changes:
        return "gateway" not in changes
    return ALWAYS in changes


def check(subscription: dict) -> str | None:
    """What's wrong with a browser's push subscription, said for the person, or None."""
    endpoint = subscription.get("endpoint") or ""
    keys = subscription.get("keys") or {}
    if not endpoint.startswith("https://") or not urllib.parse.urlsplit(endpoint).hostname:
        return "The push subscription needs an endpoint starting with https://."
    try:
        point = unb64url(keys.get("p256dh") or "")
        secret = unb64url(keys.get("auth") or "")
    except ValueError:
        return "The push subscription's keys aren't base64url."
    if len(point) != 65 or point[0] != 4 or len(secret) != 16:
        return "The push subscription needs a P-256 key (p256dh) and a 16-byte auth secret."
    try:
        _public(point)
    except ValueError:
        return "The push subscription's key isn't a point on P-256."
    return None


# ── The gateway's own key ────────────────────────────────────────────────────────────────────────


def _new_key() -> dict:
    # Here, not at the top, so the tests that don't encrypt run where `cryptography` isn't installed.
    from cryptography.hazmat.primitives.asymmetric import ec

    private = ec.generate_private_key(ec.SECP256R1())
    return {
        "private": b64url(private.private_numbers().private_value.to_bytes(32, "big")),
        "public": b64url(_point(private.public_key())),
    }


def key() -> dict:
    """This gateway's VAPID key pair, made the first time anything asks."""
    return store.vapid_key(_new_key)


def public_key() -> str:
    """What a page passes as `applicationServerKey` to subscribe: base64url, 65 bytes."""
    return key()["public"]


def _point(public) -> bytes:
    from cryptography.hazmat.primitives import serialization

    return public.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def _public(point: bytes):
    from cryptography.hazmat.primitives.asymmetric import ec

    return ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point)


def _private(value: str):
    from cryptography.hazmat.primitives.asymmetric import ec

    return ec.derive_private_key(int.from_bytes(unb64url(value), "big"), ec.SECP256R1())


def audience(endpoint: str) -> str:
    parts = urllib.parse.urlsplit(endpoint)
    return f"{parts.scheme}://{parts.netloc}"


def token(endpoint: str, pair: dict, now: float | None = None) -> str:
    """The VAPID JWT (ES256) that tells the endpoint's push service this gateway sent it."""
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

    now = time.time() if now is None else now
    header = {"typ": "JWT", "alg": "ES256"}
    claims = {"aud": audience(endpoint), "exp": int(now) + _TOKEN_LIFETIME, "sub": SUBJECT}
    signed = ".".join(b64url(json.dumps(part, separators=(",", ":")).encode()) for part in (header, claims))
    r, s = decode_dss_signature(_private(pair["private"]).sign(signed.encode(), ec.ECDSA(hashes.SHA256())))
    return f"{signed}.{b64url(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"


def authorization(endpoint: str, now: float | None = None) -> str:
    pair = key()
    return f"vapid t={token(endpoint, pair, now)}, k={pair['public']}"


# ── Encryption ───────────────────────────────────────────────────────────────────────────────────


def _hkdf(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    """HKDF-SHA-256 for one block, all RFC 8291 needs."""
    prk = hmac.new(salt, ikm, hashlib.sha256).digest()
    return hmac.new(prk, info + b"\x01", hashlib.sha256).digest()[:length]


def encrypt(text: bytes, p256dh: str, auth: str, salt: bytes | None = None, private=None) -> bytes:
    """One `aes128gcm` record for the browser whose subscription has these keys. `salt` and the
    sender's one-off `private` key are fresh each time; the tests pass the RFC's."""
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    browser = unb64url(p256dh)
    salt = salt or os.urandom(16)
    private = private or ec.generate_private_key(ec.SECP256R1())
    sender = _point(private.public_key())
    shared = private.exchange(ec.ECDH(), _public(browser))
    ikm = _hkdf(unb64url(auth), shared, b"WebPush: info\x00" + browser + sender, 32)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    # One record, so it's the last: the delimiter is 2, with no padding after it.
    sealed = AESGCM(cek).encrypt(nonce, text + b"\x02", None)
    return salt + struct.pack("!IB", _RECORD_SIZE, len(sender)) + sender + sealed


# ── What a browser gets ──────────────────────────────────────────────────────────────────────────


def payload(device: dict, fields: dict, chat: str | None) -> bytes:
    """The JSON a browser's service worker gets. `tag` replaces the chat's last notification with
    this one; it's spelled as the Apple apps spell a notification's thread. A text too long for a
    push service loses its preview first."""
    gateway = device.get("gateway")
    fields = fields | ({"gateway": gateway} if gateway else {})
    if chat:
        fields["tag"] = f"{gateway}/{chat}" if gateway else chat
    text = _json(fields)
    if len(text) + 1 + _OVERHEAD > LIMIT:
        text = _json(fields | {"title": fields["title"][:120], "body": ""})
    return text


def _json(fields: dict) -> bytes:
    return json.dumps(fields, ensure_ascii=False, separators=(",", ":")).encode()


def _request(device: dict, text: bytes, urgency: str) -> urllib.request.Request:
    subscription = device["subscription"]
    endpoint = subscription["endpoint"]
    keys = subscription["keys"]
    return urllib.request.Request(
        endpoint,
        data=encrypt(text, keys["p256dh"], keys["auth"]),
        headers={
            "Authorization": authorization(endpoint),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            "TTL": str(TTL),
            "Urgency": urgency,
            "User-Agent": "usual-bot",
        },
        method="POST",
    )


def _post(request: urllib.request.Request) -> tuple[int, str | None]:
    """The push service's status, and its `Retry-After`."""
    try:
        with urllib.request.urlopen(request, timeout=_TIMEOUT) as response:
            return response.status, None
    except urllib.error.HTTPError as error:
        retry_after = error.headers.get("Retry-After") if error.headers else None
        error.close()
        return error.code, retry_after


def _rest(device_id: str, retry_after: str | None) -> None:
    try:
        seconds = float(retry_after) if retry_after else _BACKOFF
    except ValueError:  # An HTTP date: rarer, and the default does as well.
        seconds = _BACKOFF
    with _resting_lock:
        _resting[device_id] = time.time() + min(max(seconds, 1), _BACKOFF_LIMIT)


def _resting_now(device_id: str) -> bool:
    with _resting_lock:
        until = _resting.get(device_id)
        if until is not None and until <= time.time():
            del _resting[device_id]
            until = None
        return until is not None


_FATES = {404: "gone", 410: "gone", 413: "too_big", 429: "later"}


def send(items: list[tuple[str, dict, dict]], chat: str | None) -> dict[str, str]:
    """Sends `(device ID, device, fields)` and answers each device's fate, as `relay.send` does:
    `sent`, `gone` (the subscription ended: forget that browser), or another that's logged."""
    fates: dict[str, str] = {}
    for device_id, device, fields in items:
        if _resting_now(device_id):
            fates[device_id] = "later"
            continue
        urgency = "high" if fields.get("kind") == "needs_you" else "normal"
        try:
            status, retry_after = _post(_request(device, payload(device, fields, chat), urgency))
        except Exception as error:  # Named only: an error can quote the request.
            logger.warning("usual-bot: couldn't reach a browser's push service: %s", type(error).__name__)
            fates[device_id] = "failed"
            continue
        fate = "sent" if 200 <= status < 300 else _FATES.get(status, "failed")
        if fate == "later":
            _rest(device_id, retry_after)
        if fate not in ("sent", "gone"):
            logger.warning("usual-bot: a browser's push service said %d", status)
        fates[device_id] = fate
    return fates
