"""
Time-based one-time codes (RFC 6238), as made by authenticator apps
(Google Authenticator, Microsoft Authenticator, Aegis, 2FAS, ...):
SHA-1, 6 digits, a new code every 30 seconds.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import time
import urllib.parse
from typing import Optional

STEP_SECONDS = 30
DIGITS = 6


def new_secret() -> str:
    """A fresh 160-bit secret, in the base32 form authenticator apps take."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _key(secret: str) -> bytes:
    s = secret.strip().replace(" ", "").upper()
    return base64.b32decode(s + "=" * (-len(s) % 8))


def code_at(secret: str, step: int) -> str:
    digest = hmac.new(_key(secret), struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(value % 10 ** DIGITS).zfill(DIGITS)


def current_step(at: Optional[float] = None) -> int:
    return int((time.time() if at is None else at) // STEP_SECONDS)


def verify(secret: str, code: str, last_step: int = 0, window: int = 1, at: Optional[float] = None) -> Optional[int]:
    """
    The time step the code belongs to, if it is right for now (give or take
    `window` steps, for a phone clock a little off) and newer than last_step,
    so the same code cannot be used twice. None otherwise.
    """
    code = "".join(ch for ch in str(code) if ch.isdigit())
    if len(code) != DIGITS:
        return None
    now = current_step(at)
    for step in range(now - window, now + window + 1):
        if step > last_step and hmac.compare_digest(code_at(secret, step), code):
            return step
    return None


def otpauth_uri(secret: str, account: str, issuer: str) -> str:
    label = urllib.parse.quote(f"{issuer}:{account}")
    query = urllib.parse.urlencode({"secret": secret, "issuer": issuer, "digits": DIGITS, "period": STEP_SECONDS})
    return f"otpauth://totp/{label}?{query}"


def qr_svg(text: str) -> Optional[str]:
    """The text as a QR code in SVG, or None if the segno package is missing."""
    try:
        import segno
    except ImportError:
        return None
    import io
    buf = io.BytesIO()
    segno.make(text, error="m").save(buf, kind="svg", scale=5, border=2, dark="#1d2433", light="#ffffff",
                                    xmldecl=False, svgns=True, title="QR code for your authenticator app")
    return buf.getvalue().decode("utf-8")
