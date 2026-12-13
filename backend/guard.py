"""
The layer every request passes through (see RequestGuard).
"""

from __future__ import annotations

import logging
import re
import uuid
from typing import Optional

from fastapi.responses import JSONResponse

log = logging.getLogger("epigraphy")


class RequestGuard:
    """
    Every request: an id (X-Request-ID) to find it in the log, a size limit
    checked before the body is read, a few security headers, and for anything
    that goes wrong a plain message with that id instead of the error's details.
    It sits inside the CORS layer, so even an error reaches the website as an
    answer it can read rather than as a blocked request.
    """

    _ID_RE = re.compile(r"^[A-Za-z0-9._-]{6,64}$")
    _HEADERS = [
        (b"x-content-type-options", b"nosniff"),
        (b"referrer-policy", b"no-referrer"),
        (b"x-frame-options", b"DENY"),
        (b"permissions-policy", b"camera=(), microphone=(), geolocation=()"),
    ]

    def __init__(self, app, max_body: int, too_large: str = "The upload is too large."):
        self.app = app
        self.max_body = max_body
        self.too_large = too_large

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        rid = headers.get("x-request-id", "")
        if not self._ID_RE.match(rid):
            rid = uuid.uuid4().hex[:12]
        scope.setdefault("state", {})["request_id"] = rid
        path = scope.get("path", "")
        started = False

        async def send_wrapped(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                extra = [(b"x-request-id", rid.encode())] + self._HEADERS
                if path.startswith(("/auth", "/reading-jobs")):
                    extra.append((b"cache-control", b"no-store"))
                if scope.get("scheme") == "https":
                    extra.append((b"strict-transport-security", b"max-age=31536000"))
                have = {k.lower() for k, _ in message.get("headers", [])}
                message["headers"] = list(message.get("headers", [])) + [(k, v) for k, v in extra if k not in have]
            await send(message)

        async def answer(status_code: int, detail: str, extra_headers: Optional[dict] = None):
            response = JSONResponse({"detail": detail, "request_id": rid}, status_code=status_code,
                                    headers=extra_headers or {})
            await response(scope, receive, send_wrapped)

        try:
            length = int(headers.get("content-length", "0") or 0)
        except ValueError:
            length = 0
        if length > self.max_body:
            return await answer(413, self.too_large)

        try:
            await self.app(scope, receive, send_wrapped)
        except Exception:
            log.exception("Unhandled error [%s] %s %s", rid, scope.get("method"), path)
            if not started:
                await answer(500, "Something went wrong on our side. Please try again. "
                                  f"If it keeps happening, tell us this code: {rid}")
