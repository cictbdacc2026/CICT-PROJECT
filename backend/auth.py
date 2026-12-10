"""
User accounts and sign-in for the Classical Tamil Epigraphy Suite.

Storage : SQLite database file (backend/data/epigraphy.db, or $DATABASE_PATH).
Passwords: scrypt (N=2^14, r=8, p=1) with a 16-byte random salt per user.
Sessions : signed JWT (HS256) bearer tokens, valid for $JWT_TTL_HOURS (default 168 h).
Roles    : 'user'  — the 3D journey and the reading chamber (upload → reading).
           'admin' — the full verification workstation and memory/dataset tools.
           Public sign-up only ever creates 'user' accounts; the owner's admin
           account is created on startup from $ADMIN_EMAIL / $ADMIN_PASSWORD.
Access   : administrators manage accounts (/auth/users): create them, change a
           role, block or restore sign-in, set a new password, delete. Nobody
           can change their own access, the owner account ($ADMIN_EMAIL) always
           stays an active administrator and only the owner sets its password,
           and at least one active administrator always remains. A role or a
           block takes effect on the account's next request (the role is read
           from the database each time, not from the token).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, Optional

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

_BACKEND_DIR = Path(__file__).resolve().parent
_DATA_DIR = _BACKEND_DIR / "data"
DB_PATH = Path(os.environ.get("DATABASE_PATH", str(_DATA_DIR / "epigraphy.db")))
JWT_TTL_HOURS = int(os.environ.get("JWT_TTL_HOURS", "168"))
JWT_ALG = "HS256"

_db_lock = threading.Lock()


# ── Database ────────────────────────────────────────────────────────────────

@contextmanager
def _db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with _db_lock, _db() as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id             INTEGER PRIMARY KEY AUTOINCREMENT,
                name           TEXT    NOT NULL,
                email          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
                password_hash  TEXT    NOT NULL,
                role           TEXT    NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
                created_at     TEXT    NOT NULL,
                last_login_at  TEXT
            );
            CREATE TABLE IF NOT EXISTS readings (
                id             INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at     TEXT    NOT NULL,
                filename       TEXT,
                reading        TEXT,
                modern_tamil   TEXT,
                english        TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_readings_user ON readings(user_id, created_at DESC);
            """
        )
        # added later: a blocked account cannot sign in or use its session
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(users)")}
        if "disabled" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# ── Passwords ───────────────────────────────────────────────────────────────

_SCRYPT = dict(n=2 ** 14, r=8, p=1, dklen=32)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, **_SCRYPT)
    return "scrypt${n}${r}${p}${salt}${hash}".format(
        n=_SCRYPT["n"], r=_SCRYPT["r"], p=_SCRYPT["p"],
        salt=base64.b64encode(salt).decode(), hash=base64.b64encode(digest).decode(),
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt_b64, hash_b64 = stored.split("$")
        if algo != "scrypt":
            return False
        expected = base64.b64decode(hash_b64)
        digest = hashlib.scrypt(
            password.encode("utf-8"), salt=base64.b64decode(salt_b64),
            n=int(n), r=int(r), p=int(p), dklen=len(expected),
        )
        return hmac.compare_digest(digest, expected)
    except Exception:
        return False


# A fixed hash checked when the email is unknown, so a failed sign-in takes the
# same time whether or not the account exists.
_DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


# ── Tokens ──────────────────────────────────────────────────────────────────

def _jwt_secret() -> str:
    env = os.environ.get("JWT_SECRET", "").strip()
    if env:
        return env
    path = _DATA_DIR / "jwt_secret"
    if path.exists():
        return path.read_text(encoding="utf-8").strip()
    _DATA_DIR.mkdir(parents=True, exist_ok=True)
    secret = secrets.token_urlsafe(48)
    path.write_text(secret, encoding="utf-8")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return secret


_SECRET: Optional[str] = None


def _secret() -> str:
    global _SECRET
    if _SECRET is None:
        _SECRET = _jwt_secret()
    return _SECRET


def issue_token(user: Dict) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user["id"]),
        "role": user["role"],
        "iat": now,
        "exp": now + timedelta(hours=JWT_TTL_HOURS),
    }
    return jwt.encode(payload, _secret(), algorithm=JWT_ALG)


def _public(user: sqlite3.Row | Dict) -> Dict:
    return {"id": user["id"], "name": user["name"], "email": user["email"], "role": user["role"]}


# ── Users ───────────────────────────────────────────────────────────────────

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _get_user_by_email(email: str) -> Optional[sqlite3.Row]:
    with _db() as conn:
        return conn.execute("SELECT * FROM users WHERE email = ?", (email.strip(),)).fetchone()


def _get_user_by_id(user_id: int) -> Optional[sqlite3.Row]:
    with _db() as conn:
        return conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()


def create_user(name: str, email: str, password: str, role: str = "user") -> Dict:
    with _db_lock, _db() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
                (name.strip(), email.strip().lower(), hash_password(password), role, _now()),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists.")
        return {"id": cur.lastrowid, "name": name.strip(), "email": email.strip().lower(), "role": role}


def ensure_admin() -> None:
    """Create the admin account from the environment if it does not exist yet."""
    email = os.environ.get("ADMIN_EMAIL", "").strip().lower()
    password = os.environ.get("ADMIN_PASSWORD", "")
    name = os.environ.get("ADMIN_NAME", "Administrator").strip() or "Administrator"
    if not email or not password:
        print("[AUTH] ADMIN_EMAIL / ADMIN_PASSWORD not set: no admin account created.")
        return
    existing = _get_user_by_email(email)
    if existing is None:
        create_user(name, email, password, role="admin")
        print(f"[AUTH] Admin account created for {email}.")
    elif existing["role"] != "admin" or existing["disabled"]:
        with _db_lock, _db() as conn:
            conn.execute("UPDATE users SET role = 'admin', disabled = 0 WHERE id = ?", (existing["id"],))
        print(f"[AUTH] Existing account {email} promoted to admin.")


def _owner_email() -> str:
    """The owner's account ($ADMIN_EMAIL): always an active administrator."""
    return os.environ.get("ADMIN_EMAIL", "").strip().lower()


# ── Sign-in throttling ──────────────────────────────────────────────────────
# Failed attempts are counted over 15 minutes, three ways, each with its own limit:
#   one account from one address     5   (someone guessing at one account)
#   one account from any address    10   (the same, spread over addresses)
#   any account from one address    30   (one address trying many accounts)
# Past a limit, that key is refused for 5 minutes after its latest failure.
# Behind a proxy or tunnel every visitor shares one address, so the per-address
# limit is kept high enough that one person's typing mistakes lock out only
# their own account, briefly, and never everyone else.

_FAILS: Dict[str, list] = {}
_FAIL_WINDOW, _LOCK_SECONDS = 15 * 60, 5 * 60
_fail_lock = threading.Lock()


def _throttle_keys(email: str, request: Request):
    ip = request.client.host if request.client else "?"
    e = email.strip().lower()
    return [(f"p:{e}|{ip}", 5), (f"e:{e}", 10), (f"i:{ip}", 30)]


def _check_throttle(keys) -> None:
    now = time.time()
    with _fail_lock:
        for k, limit in keys:
            stamps = [t for t in _FAILS.get(k, []) if now - t < _FAIL_WINDOW]
            _FAILS[k] = stamps
            if len(stamps) >= limit and now - stamps[-1] < _LOCK_SECONDS:
                wait = int(_LOCK_SECONDS - (now - stamps[-1])) + 1
                when = f"{-(-wait // 60)} minute{'s' if wait > 60 else ''}" if wait > 60 else f"{wait} seconds"
                raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                                    f"Too many sign-in attempts. Please wait {when} and try again.",
                                    headers={"Retry-After": str(wait)})


def _record_fail(keys) -> None:
    with _fail_lock:
        for k, _ in keys:
            _FAILS.setdefault(k, []).append(time.time())


def _clear_fails(keys) -> None:
    # a correct password clears that account's count, not the whole address's
    with _fail_lock:
        for k, _ in keys:
            if not k.startswith("i:"):
                _FAILS.pop(k, None)


# ── FastAPI dependencies ────────────────────────────────────────────────────

_bearer = HTTPBearer(auto_error=False)


def current_user(creds: Optional[HTTPAuthorizationCredentials] = Depends(_bearer)) -> Dict:
    if creds is None or creds.scheme.lower() != "bearer":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in to continue.",
                            headers={"WWW-Authenticate": "Bearer"})
    try:
        payload = jwt.decode(creds.credentials, _secret(), algorithms=[JWT_ALG])
        user = _get_user_by_id(int(payload["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError):
        user = None
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Your session has expired. Sign in again.",
                            headers={"WWW-Authenticate": "Bearer"})
    if user["disabled"]:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "This account has been blocked by an administrator.",
                            headers={"WWW-Authenticate": "Bearer"})
    return _public(user)


def require_admin(user: Dict = Depends(current_user)) -> Dict:
    if user["role"] != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This action needs an administrator account.")
    return user


# ── Routes ──────────────────────────────────────────────────────────────────

router = APIRouter(prefix="/auth", tags=["auth"])


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)


class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class ReadingIn(BaseModel):
    filename: Optional[str] = Field(default=None, max_length=255)
    reading: Optional[str] = Field(default=None, max_length=20000)
    modern_tamil: Optional[str] = Field(default=None, max_length=20000)
    english: Optional[str] = Field(default=None, max_length=20000)


def _session(user: Dict) -> Dict:
    return {"token": issue_token(user), "user": _public(user)}


@router.post("/register")
def register(body: RegisterIn):
    if not EMAIL_RE.match(body.email.strip()):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter a valid email address.")
    if not body.name.strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter your name.")
    user = create_user(body.name, body.email, body.password, role="user")
    with _db_lock, _db() as conn:
        conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (_now(), user["id"]))
    return _session(user)


@router.post("/login")
def login(body: LoginIn, request: Request):
    keys = _throttle_keys(body.email, request)
    _check_throttle(keys)
    user = _get_user_by_email(body.email)
    ok = verify_password(body.password, user["password_hash"] if user else _DUMMY_HASH)
    if not user or not ok:
        _record_fail(keys)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "The email or password is incorrect.")
    _clear_fails(keys)
    if user["disabled"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            "This account has been blocked. Ask an administrator to restore it.")
    with _db_lock, _db() as conn:
        conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (_now(), user["id"]))
    return _session(_public(user))


@router.get("/me")
def me(user: Dict = Depends(current_user)):
    return {"user": user}


@router.post("/readings")
def save_reading(body: ReadingIn, user: Dict = Depends(current_user)):
    with _db_lock, _db() as conn:
        cur = conn.execute(
            "INSERT INTO readings (user_id, created_at, filename, reading, modern_tamil, english) VALUES (?, ?, ?, ?, ?, ?)",
            (user["id"], _now(), body.filename, body.reading, body.modern_tamil, body.english),
        )
    return {"id": cur.lastrowid}


@router.get("/readings")
def list_readings(user: Dict = Depends(current_user)):
    with _db() as conn:
        rows = conn.execute(
            "SELECT id, created_at, filename, reading, modern_tamil, english FROM readings "
            "WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 50",
            (user["id"],),
        ).fetchall()
    return {"readings": [dict(r) for r in rows]}


# ── Access control (administrators only) ────────────────────────────────────

_USER_COLS = (
    "SELECT u.id, u.name, u.email, u.role, u.disabled, u.created_at, u.last_login_at, "
    "(SELECT COUNT(*) FROM readings r WHERE r.user_id = u.id) AS readings FROM users u"
)


def _listed(row: sqlite3.Row) -> Dict:
    d = dict(row)
    d["disabled"] = bool(d["disabled"])
    d["owner"] = d["email"].lower() == _owner_email()
    return d


class UserCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)
    role: str = Field(default="user", pattern="^(user|admin)$")


class UserUpdateIn(BaseModel):
    role: Optional[str] = Field(default=None, pattern="^(user|admin)$")
    disabled: Optional[bool] = None
    password: Optional[str] = Field(default=None, min_length=8, max_length=128)


def _guard_change(conn, admin: Dict, target: sqlite3.Row, *, loses_access: bool, what: str) -> None:
    """Refuse a change that would lock someone out who must keep access."""
    if target["id"] == admin["id"]:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            f"You can't {what} your own account. Ask another administrator.")
    if not loses_access:
        return
    if target["email"].lower() == _owner_email():
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "This is the owner's account, set in the server's configuration. "
                            "It always stays an active administrator.")
    if target["role"] == "admin" and not target["disabled"]:
        others = conn.execute(
            "SELECT COUNT(*) FROM users WHERE role = 'admin' AND disabled = 0 AND id != ?", (target["id"],)
        ).fetchone()[0]
        if others == 0:
            raise HTTPException(status.HTTP_409_CONFLICT, "At least one active administrator must remain.")


@router.get("/users")
def list_users(_: Dict = Depends(require_admin)):
    with _db() as conn:
        rows = conn.execute(f"{_USER_COLS} ORDER BY u.created_at DESC").fetchall()
    return {"users": [_listed(r) for r in rows]}


@router.post("/users", status_code=status.HTTP_201_CREATED)
def admin_create_user(body: UserCreateIn, _: Dict = Depends(require_admin)):
    if not EMAIL_RE.match(body.email.strip()):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter a valid email address.")
    if not body.name.strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter the person's name.")
    user = create_user(body.name, body.email, body.password, role=body.role)
    with _db() as conn:
        row = conn.execute(f"{_USER_COLS} WHERE u.id = ?", (user["id"],)).fetchone()
    return {"user": _listed(row)}


@router.patch("/users/{user_id}")
def admin_update_user(user_id: int, body: UserUpdateIn, admin: Dict = Depends(require_admin)):
    if body.role is None and body.disabled is None and body.password is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Nothing to change.")
    with _db_lock, _db() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "That account no longer exists.")
        if body.role is not None or body.disabled is not None:
            loses = (body.role == "user" and target["role"] == "admin") or (body.disabled is True and not target["disabled"])
            _guard_change(conn, admin, target, loses_access=loses, what="change the access of")
        if body.password is not None and target["id"] != admin["id"] and target["email"].lower() == _owner_email():
            raise HTTPException(status.HTTP_409_CONFLICT, "Only the owner can change the owner's password.")
        if body.role is not None:
            conn.execute("UPDATE users SET role = ? WHERE id = ?", (body.role, user_id))
        if body.disabled is not None:
            conn.execute("UPDATE users SET disabled = ? WHERE id = ?", (1 if body.disabled else 0, user_id))
        if body.password is not None:
            conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(body.password), user_id))
        row = conn.execute(f"{_USER_COLS} WHERE u.id = ?", (user_id,)).fetchone()
    return {"user": _listed(row)}


@router.delete("/users/{user_id}")
def admin_delete_user(user_id: int, admin: Dict = Depends(require_admin)):
    with _db_lock, _db() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "That account no longer exists.")
        _guard_change(conn, admin, target, loses_access=True, what="delete")
        # its readings go with it (ON DELETE CASCADE)
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
    return {"deleted": user_id}
