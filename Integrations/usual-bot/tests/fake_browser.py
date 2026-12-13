"""A browser's side of Web Push, written apart from the plugin's so the tests check one against the
other: a subscription, opening what it's sent, and a push service on 127.0.0.1 that checks who sent
it. Needs `cryptography`."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def point(private) -> bytes:
    return private.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )


class Browser:
    """What `PushManager.subscribe` makes: a P-256 key pair and an auth secret."""

    def __init__(self, endpoint: str = "https://push.example.com/send/abc"):
        self.private = ec.generate_private_key(ec.SECP256R1())
        self.auth = bytes(range(16))
        self.endpoint = endpoint

    def subscription(self) -> dict:
        return {"endpoint": self.endpoint, "keys": {"p256dh": b64(point(self.private)), "auth": b64(self.auth)}}

    def open(self, body: bytes) -> bytes:
        """RFC 8188's `aes128gcm` with RFC 8291's keys, one record."""
        salt, size, length = body[:16], int.from_bytes(body[16:20], "big"), body[20]
        sender, sealed = body[21 : 21 + length], body[21 + length :]
        assert size >= len(sealed), "one record"
        shared = self.private.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), sender))

        def expand(key: bytes, material: bytes, info: bytes) -> bytes:
            prk = hmac.new(key, material, hashlib.sha256).digest()
            return hmac.new(prk, info + b"\x01", hashlib.sha256).digest()

        ikm = expand(self.auth, shared, b"WebPush: info\x00" + point(self.private) + sender)
        cek = expand(salt, ikm, b"Content-Encoding: aes128gcm\x00")[:16]
        nonce = expand(salt, ikm, b"Content-Encoding: nonce\x00")[:12]
        record = AESGCM(cek).decrypt(nonce, sealed, None).rstrip(b"\x00")
        assert record.endswith(b"\x02"), "the last record"
        return record[:-1]


def verify_vapid(header: str) -> tuple[dict, str]:
    """The claims of a `vapid t=…, k=…` header whose token the key `k` signed, and `k`."""
    assert header.startswith("vapid "), header
    parts = dict(part.strip().split("=", 1) for part in header[len("vapid ") :].split(","))
    head, claims, signature = parts["t"].split(".")
    assert json.loads(unb64(head)) == {"typ": "JWT", "alg": "ES256"}
    raw = unb64(signature)
    public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64(parts["k"]))
    der = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
    public.verify(der, f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))  # Raises if not.
    return json.loads(unb64(claims)), parts["k"]


class PushService:
    """A push service on 127.0.0.1 for one browser: checks each POST's VAPID header and encryption
    and keeps what the browser would show. Answers `status` (201 unless a test changes it)."""

    def __init__(self):
        self.status = 201
        self.received: list[dict] = []
        self.problems: list[str] = []
        self.headers: list[dict] = []
        service = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                service.headers.append(dict(self.headers))
                try:
                    claims, _ = verify_vapid(self.headers["Authorization"])
                    assert claims["aud"] == service.origin, claims
                    assert 0 < claims["exp"] - time.time() <= 24 * 3600, claims
                    assert claims["sub"].startswith(("https://", "mailto:")), claims
                    assert self.headers["Content-Encoding"] == "aes128gcm"
                    assert int(self.headers["TTL"]) > 0
                    assert len(body) <= 4096
                    service.received.append(json.loads(service.browser.open(body)))
                except Exception as error:  # noqa: BLE001 - the test reads it
                    service.problems.append(f"{type(error).__name__}: {error}")
                    self.send_response(400)
                else:
                    self.send_response(service.status)
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, *_):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.origin = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.browser = Browser(f"{self.origin}/push/abc")
        self.thread = threading.Thread(target=self.server.serve_forever, args=(0.05,), daemon=True)
        self.thread.start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()
