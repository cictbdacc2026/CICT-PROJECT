"""
What administrators may need to look back on, kept in the site's own database
(nothing is sent to any outside service):

  Activity       account and security events: sign-ups, administrators' sign-ins,
                 password and two-step changes, administrators' actions.
                 Kept ACTIVITY_KEEP_DAYS days (default 365).
  Browser errors errors that visitors' browsers ran into, sent by the website
                 itself (POST /client-errors). The same error is kept once, with
                 a count. Kept CLIENT_ERRORS_KEEP_DAYS days (default 30).
  System         GET /admin/system: the state of the server at a glance.

No passwords, codes, photos, email addresses or IP addresses are kept here.
When an account is deleted its name is removed from the activity log too.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import shutil
import sys
import time
from collections import deque
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field

import db
from db import connect, db_lock, now_iso

log = logging.getLogger("epigraphy.activity")


def _int_env(name: str, default: int) -> int:
    try:
        return max(0, int(os.environ.get(name, default)))
    except ValueError:
        return default


ACTIVITY_KEEP_DAYS = _int_env("ACTIVITY_KEEP_DAYS", 365)
CLIENT_ERRORS_KEEP_DAYS = _int_env("CLIENT_ERRORS_KEEP_DAYS", 30)
CLIENT_ERRORS_MAX_ROWS = 300
STARTED_AT = time.time()

# (the tables, activity and client_errors, are made in db.py)


def prune(conn) -> None:
    """Forget what is older than the settings keep (called at start-up)."""
    now = datetime.now(timezone.utc)
    if ACTIVITY_KEEP_DAYS:
        conn.execute("DELETE FROM activity WHERE at < ?",
                     ((now - timedelta(days=ACTIVITY_KEEP_DAYS)).isoformat(timespec="seconds"),))
    if CLIENT_ERRORS_KEEP_DAYS:
        conn.execute("DELETE FROM client_errors WHERE last_at < ?",
                     ((now - timedelta(days=CLIENT_ERRORS_KEEP_DAYS)).isoformat(timespec="seconds"),))


# ── The activity log ────────────────────────────────────────────────────────

# action -> who may read it: the website words these in English and Tamil
ACTIONS = {
    "server.started", "account.created", "admin.signed_in", "admin.signin_failed",
    "password.changed", "password.reset", "signout.everywhere", "account.deleted",
    "twostep.on", "twostep.off",
    "user.created", "user.role", "user.blocked", "user.unblocked", "user.password_set",
    "user.twostep_reset", "user.deleted",
    "report.resolved", "report.dismissed", "report.reopened",
}


def _who(person: Any) -> tuple[Optional[int], Optional[str]]:
    if person is None:
        return None, None
    try:
        name = person["name"]
        return int(person["id"]), (str(name) if name is not None else None)
    except (KeyError, IndexError, TypeError):
        return None, None


def record(action: str, actor: Any = None, target: Any = None, detail: str = "", conn=None) -> None:
    """Add one event. Never fails the request it belongs to. Inside a block that
    already holds db_lock, pass its connection as conn."""
    try:
        actor_id, actor_name = _who(actor)
        target_id, target_name = _who(target)
        row = (now_iso(), action, actor_id, actor_name, target_id, target_name, (detail or "")[:200] or None)
        sql = ("INSERT INTO activity (at, action, actor_id, actor_name, target_id, target_name, detail) "
               "VALUES (?, ?, ?, ?, ?, ?, ?)")
        if conn is not None:
            conn.execute(sql, row)
        else:
            with db_lock, connect() as c:
                c.execute(sql, row)
    except Exception:
        log.warning("Could not add %s to the activity log", action, exc_info=True)


def forget_person(conn, user_id: int) -> None:
    """An account is deleted: its name goes from the log (the events stay, nameless)."""
    conn.execute("UPDATE activity SET actor_name = NULL WHERE actor_id = ?", (user_id,))
    conn.execute("UPDATE activity SET target_name = NULL WHERE target_id = ?", (user_id,))


# ── Errors from visitors' browsers ──────────────────────────────────────────

class ClientErrorIn(BaseModel):
    kind: str = Field(default="error", pattern="^(error|rejection|render|chunk|webgl)$")
    message: str = Field(min_length=1, max_length=2000)
    source: Optional[str] = Field(default=None, max_length=600)
    stack: Optional[str] = Field(default=None, max_length=8000)
    page: Optional[str] = Field(default=None, max_length=600)
    release: Optional[str] = Field(default=None, max_length=40)


# Noise that says nothing about the site: browser extensions, a known harmless
# browser message, scripts the site does not have.
_IGNORE = re.compile(r"ResizeObserver loop|(chrome|moz|safari(-web)?)-extension://|^Script error\.?$", re.I)
_QUERY = re.compile(r"[?#][^\s):'\"]*")


def _clean_url(text: Optional[str]) -> Optional[str]:
    """Addresses without what follows ? or # (reset links carry a secret there)."""
    return _QUERY.sub("", text) if text else text


def _browser(ua: str) -> str:
    """The browser and system in a word or two, never the full user-agent."""
    name = "Other browser"
    for pattern, label in ((r"Edg/(\d+)", "Edge"), (r"SamsungBrowser/(\d+)", "Samsung Internet"),
                           (r"OPR/(\d+)", "Opera"), (r"Firefox/(\d+)", "Firefox"),
                           (r"CriOS/(\d+)", "Chrome"), (r"Chrome/(\d+)", "Chrome"),
                           (r"Version/(\d+)[\d.]* (Mobile/\S+ )?Safari", "Safari")):
        m = re.search(pattern, ua)
        if m:
            name = f"{label} {m.group(1)}"
            break
    system = next((label for pattern, label in ((r"iPhone|iPod", "iPhone"), (r"iPad", "iPad"),
                                                 (r"Android", "Android"), (r"Windows", "Windows"),
                                                 (r"Mac OS X|Macintosh", "Mac"), (r"CrOS", "ChromeOS"),
                                                 (r"Linux", "Linux")) if re.search(pattern, ua)), "")
    return f"{name}, {system}" if system else name


class _Rate:
    """At most `limit` events per `window` seconds for each key (memory only)."""

    def __init__(self, limit: int, window: float):
        self.limit, self.window, self.seen = limit, window, {}

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        q = self.seen.setdefault(key, deque())
        while q and now - q[0] > self.window:
            q.popleft()
        if len(self.seen) > 5000:  # forget idle addresses
            for k in [k for k, v in self.seen.items() if not v][:2500]:
                self.seen.pop(k, None)
        if len(q) >= self.limit:
            return False
        q.append(now)
        return True


_per_visitor = _Rate(10, 600)    # one visitor: 10 reports in 10 minutes
_everyone = _Rate(120, 3600)     # the whole site: 120 an hour


def add_client_error(body: ClientErrorIn, ip: str, user_agent: str) -> bool:
    if _IGNORE.search(body.message) or _IGNORE.search(body.stack or "") or _IGNORE.search(body.source or ""):
        return False
    if not (_per_visitor.allow(ip) and _everyone.allow("all")):
        return False
    message = body.message.strip()[:500]
    source = _clean_url(body.source)
    stack = _clean_url(body.stack)
    first_frame = next((ln.strip() for ln in (stack or "").splitlines()[1:] if ln.strip()), "")
    key = hashlib.sha256(f"{body.kind}|{message}|{source or first_frame}".encode()).hexdigest()[:32]
    now = now_iso()
    with db_lock, connect() as conn:
        conn.execute(
            "INSERT INTO client_errors (key, first_at, last_at, kind, message, source, stack, page, browser, release) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
            "ON CONFLICT(key) DO UPDATE SET count = count + 1, last_at = excluded.last_at, "
            "page = excluded.page, browser = excluded.browser, release = excluded.release",
            (key, now, now, body.kind, message, (source or "")[:300] or None, (stack or "")[:4000] or None,
             (_clean_url(body.page) or "")[:200] or None, _browser(user_agent or "")[:60], body.release))
        extra = conn.execute("SELECT COUNT(*) FROM client_errors").fetchone()[0] - CLIENT_ERRORS_MAX_ROWS
        if extra > 0:
            conn.execute("DELETE FROM client_errors WHERE id IN "
                         "(SELECT id FROM client_errors ORDER BY last_at LIMIT ?)", (extra,))
    return True


# ── What main.py tells this module about the reading models ─────────────────

_reading_times: deque = deque(maxlen=50)
_reading_counts = {"done": 0, "failed": 0}
model_status: Callable[[], Dict] = lambda: {}


def reading_done(seconds: float, ok: bool) -> None:
    if ok:
        _reading_times.append(seconds)
        _reading_counts["done"] += 1
    else:
        _reading_counts["failed"] += 1


# ── Routes ──────────────────────────────────────────────────────────────────

def build_router(current_user, require_admin, client_ip) -> APIRouter:
    router = APIRouter()

    @router.post("/client-errors", status_code=status.HTTP_204_NO_CONTENT)
    def client_error(body: ClientErrorIn, request: Request):
        """An error a visitor's browser ran into. Anyone may send one (it can
        happen before signing in); a few per visitor are kept, the rest ignored."""
        try:
            add_client_error(body, client_ip(request), request.headers.get("user-agent", ""))
        except Exception:
            log.warning("A browser error report could not be kept", exc_info=True)

    @router.get("/admin/activity")
    def list_activity(limit: int = Query(100, ge=1, le=500), before: Optional[int] = Query(None, ge=1),
                      _: Dict = Depends(require_admin)):
        with connect() as conn:
            rows = conn.execute(
                "SELECT id, at, action, actor_id, actor_name, target_id, target_name, detail FROM activity "
                + ("WHERE id < ? " if before else "") + "ORDER BY id DESC LIMIT ?",
                ((before, limit) if before else (limit,))).fetchall()
        return {"events": [dict(r) for r in rows]}

    @router.get("/admin/client-errors")
    def list_client_errors(_: Dict = Depends(require_admin)):
        with connect() as conn:
            rows = conn.execute("SELECT id, first_at, last_at, count, kind, message, source, stack, page, browser, "
                                "release FROM client_errors ORDER BY last_at DESC LIMIT 200").fetchall()
        return {"errors": [dict(r) for r in rows]}

    @router.delete("/admin/client-errors")
    def clear_client_errors(admin: Dict = Depends(require_admin)):
        with db_lock, connect() as conn:
            n = conn.execute("DELETE FROM client_errors").rowcount
        return {"cleared": n}

    @router.get("/admin/system")
    def system(_: Dict = Depends(require_admin)):
        return system_status()

    return router


def _today_in_india():
    from usage import _today  # the same day boundary as the daily limits
    return datetime.fromisoformat(_today()).date()


def _last_backup() -> Optional[Dict]:
    path = db.DB_PATH.parent / "last_backup.json"
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def system_status() -> Dict:
    import mailer
    from gemini_engine import is_gemini_enabled

    today = _today_in_india()
    first = today - timedelta(days=29)
    month_ago = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat(timespec="seconds")
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat(timespec="seconds")
    with connect() as conn:
        one = lambda sql, *a: conn.execute(sql, a).fetchone()[0]
        counts = {
            "accounts": one("SELECT COUNT(*) FROM users"),
            "admins": one("SELECT COUNT(*) FROM users WHERE role = 'admin'"),
            "blocked": one("SELECT COUNT(*) FROM users WHERE disabled = 1"),
            "two_step": one("SELECT COUNT(*) FROM users WHERE totp_enabled = 1"),
            "new_30d": one("SELECT COUNT(*) FROM users WHERE created_at >= ?", month_ago),
            "active_30d": one("SELECT COUNT(*) FROM users WHERE last_login_at >= ?", month_ago),
            "saved_readings": one("SELECT COUNT(*) FROM readings"),
            "open_reports": one("SELECT COUNT(*) FROM reports WHERE status = 'open'"),
            "browser_errors_7d": one("SELECT COALESCE(SUM(count), 0) FROM client_errors WHERE last_at >= ?", week_ago),
            "cached_translations": one("SELECT COUNT(*) FROM translation_cache"),
        }
        per_day = {(r["day"], r["kind"]): r["n"] for r in conn.execute(
            "SELECT day, kind, SUM(n) AS n FROM usage WHERE day >= ? GROUP BY day, kind", (first.isoformat(),))}
    days = []
    for i in range(30):
        d = (first + timedelta(days=i)).isoformat()
        days.append({"day": d, "read": per_day.get((d, "read"), 0), "ai": per_day.get((d, "ai"), 0)})

    data_dir = db.DB_PATH.parent
    try:
        disk = shutil.disk_usage(data_dir)
        free, total = disk.free, disk.total
    except OSError:
        free = total = None
    db_bytes = sum(p.stat().st_size for p in data_dir.glob(db.DB_PATH.name + "*") if p.is_file())

    times = sorted(_reading_times)
    models = dict(model_status())
    models.update({
        "readings_since_start": _reading_counts["done"],
        "failed_since_start": _reading_counts["failed"],
        "typical_seconds": round(times[len(times) // 2], 1) if times else None,
        "slowest_seconds": round(times[-1], 1) if times else None,
    })
    return {
        "version": os.environ.get("APP_VERSION", "").strip() or None,
        "started_at": datetime.fromtimestamp(STARTED_AT, timezone.utc).isoformat(timespec="seconds"),
        "uptime_seconds": int(time.time() - STARTED_AT),
        "python": ".".join(map(str, sys.version_info[:3])),
        "environment": os.environ.get("APP_ENV", "development"),
        "models": models,
        "services": {
            "translation": is_gemini_enabled(),
            "email": mailer.enabled(),
            "error_tracking": bool(os.environ.get("SENTRY_DSN", "").strip()),
        },
        "storage": {"database_bytes": db_bytes, "disk_free_bytes": free, "disk_total_bytes": total},
        "backup": _last_backup(),
        "counts": counts,
        "usage_30d": days,
    }
