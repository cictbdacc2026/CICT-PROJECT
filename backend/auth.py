"""
User accounts and sign-in for the Classical Tamil Epigraphy Suite.

Storage  : SQLite (see db.py).
Passwords: scrypt (N=2^14, r=8, p=1) with a 16-byte random salt per user.
Sessions : signed JWT (HS256) bearer tokens, valid for $JWT_TTL_HOURS (default 168 h).
           Each token carries the account's token_version; raising it (a new
           password, "sign out everywhere", an administrator's reset) ends every
           session that was open before.
Two-step : optional authenticator-app codes (totp.py), with ten one-time
           recovery codes. With it on, a correct password gives a short-lived
           "mfa" token that only /auth/login/2fa accepts.
Roles    : 'user'  — the 3D journey and the reading chamber (upload → reading).
           'admin' — the full verification workstation and memory/dataset tools.
           Public sign-up only ever creates 'user' accounts; the owner's admin
           account is created on startup from $ADMIN_EMAIL / $ADMIN_PASSWORD.
Access   : administrators manage accounts (/auth/users): create them, change a
           role, block or restore sign-in, set a new password, turn off two-step
           sign-in, delete. Nobody can change their own access, the owner account
           ($ADMIN_EMAIL) always stays an active administrator and only the owner
           sets its password, and at least one active administrator always
           remains. A role or a block takes effect on the account's next request
           (the role is read from the database each time, not from the token).
Throttle : failed sign-ins are counted in the database, so the limits hold
           across restarts and across several server processes.
Google   : optional "Sign in with Google" when $GOOGLE_CLIENT_ID is set. The
           browser gets an ID token from Google; the server checks its
           signature against Google's published keys, that it was made for this
           site's client ID and that the email is confirmed. An account with
           that email is joined to the Google account (and its other sessions
           end); otherwise a new reader's account is made, with no password
           until its owner sets one. Two-step sign-in still asks for its code.
           An account without a password confirms serious changes with Google
           instead of the password.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import sqlite3
import time
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

import jwt
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

import activity
import mailer
import totp
from db import DATA_DIR as _DATA_DIR, DB_PATH, connect as _db, db_lock as _db_lock, init_db, now_iso as _now  # noqa: F401

log = logging.getLogger("epigraphy.auth")

JWT_TTL_HOURS = int(os.environ.get("JWT_TTL_HOURS", "168"))
JWT_ALG = "HS256"
MFA_TTL_MINUTES = 5
RESET_TTL_MINUTES = 30
ISSUER = os.environ.get("TOTP_ISSUER", "Tamil Inscriptions").strip() or "Tamil Inscriptions"
GOOGLE_CERTS = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_ISSUERS = ("accounts.google.com", "https://accounts.google.com")
GOOGLE_FRESH_SECONDS = 10 * 60  # a Google confirmation for a serious change is this recent
NO_PASSWORD = "!"  # password_hash of an account that has none yet (verify_password never matches it)


# ── Passwords ───────────────────────────────────────────────────────────────

_SCRYPT = dict(n=2 ** 14, r=8, p=1, dklen=32)

# Passwords that are guessed first; refused even though they are 8+ characters.
_COMMON = {
    "password", "password1", "password123", "passw0rd", "12345678", "123456789", "1234567890",
    "11111111", "00000000", "87654321", "qwertyui", "qwerty123", "iloveyou", "abcd1234",
    "abc12345", "admin123", "welcome1", "welcome123", "letmein1", "sunshine", "princess",
    "football", "baseball", "superman", "trustno1", "1q2w3e4r", "zaq12wsx", "asdfghjk",
}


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


def check_new_password(password: str, *, email: str = "", name: str = "") -> None:
    """Refuse a new password that is too easy to guess."""
    p = password.strip().lower()
    if len(password) < 8:
        raise HTTPException(422, "Use at least 8 characters for the password.")
    if p in _COMMON or len(set(p)) < 3:
        raise HTTPException(422,
                            "That password is too easy to guess. Choose a longer or less common one.")
    if email and p == email.strip().lower() or (email and p == email.split("@")[0].strip().lower()):
        raise HTTPException(422, "Don't use your email address as the password.")
    if name and p == name.strip().lower():
        raise HTTPException(422, "Don't use your name as the password.")


# A fixed hash checked when the email is unknown, so a failed sign-in takes the
# same time whether or not the account exists.
_DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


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


def _token(user_id: int, version: int, typ: str, ttl: timedelta, **extra) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user_id), "ver": int(version or 0), "typ": typ, "iat": now, "exp": now + ttl, **extra}
    return jwt.encode(payload, _secret(), algorithm=JWT_ALG)


def issue_token(user: Dict) -> str:
    return _token(user["id"], user.get("token_version", 0), "session", timedelta(hours=JWT_TTL_HOURS),
                  role=user["role"])


def _decode(token: str, typ: str) -> Optional[Dict]:
    try:
        payload = jwt.decode(token, _secret(), algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        return None
    # tokens from before token types existed are sessions
    if payload.get("typ", "session") != typ:
        return None
    return payload


def _row(user: sqlite3.Row | Dict, key: str, default=None):
    try:
        return user[key]
    except (KeyError, IndexError):
        return default


def _public(user: sqlite3.Row | Dict) -> Dict:
    return {"id": user["id"], "name": user["name"], "email": user["email"], "role": user["role"],
            "two_factor": bool(_row(user, "totp_enabled", 0)),
            "has_password": bool(_row(user, "password_set", 1)),
            "google": bool(_row(user, "google_sub")),
            "token_version": int(_row(user, "token_version", 0) or 0)}


def _visible(user: Dict) -> Dict:
    """What the browser is told about the account."""
    return {k: user[k] for k in ("id", "name", "email", "role", "two_factor", "has_password", "google")}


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
        return {"id": cur.lastrowid, "name": name.strip(), "email": email.strip().lower(), "role": role,
                "two_factor": False, "has_password": True, "google": False, "token_version": 0}


# ── Google ──────────────────────────────────────────────────────────────────

def google_client_id() -> str:
    return os.environ.get("GOOGLE_CLIENT_ID", "").strip()


_JWKS = None


def _google_keys():
    """Google's signing keys, fetched when first needed and kept for six hours."""
    global _JWKS
    if _JWKS is None:
        _JWKS = jwt.PyJWKClient(GOOGLE_CERTS, cache_keys=True, lifespan=6 * 3600, timeout=10)
    return _JWKS


def verify_google(credential: str) -> Dict:
    """Who a Google ID token says signed in, once it is checked: signed by Google,
    made for this site, not expired, with a confirmed email."""
    cid = google_client_id()
    if not cid:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Google sign-in is not set up on this server.")
    try:
        key = _google_keys().get_signing_key_from_jwt(credential)
        claims = jwt.decode(credential, key.key, algorithms=["RS256"], audience=cid, issuer=GOOGLE_ISSUERS,
                            leeway=60, options={"require": ["exp", "iat", "iss", "aud", "sub"]})
    except jwt.PyJWKClientConnectionError:
        log.warning("Google's signing keys could not be fetched.", exc_info=True)
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                            "Google could not be reached to confirm the sign-in. Please try again.")
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Google sign-in could not be confirmed. Please try again.")
    email = str(claims.get("email") or "").strip().lower()
    if not EMAIL_RE.match(email) or claims.get("email_verified") not in (True, "true"):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "That Google account has no confirmed email address.")
    return {"sub": str(claims["sub"]), "email": email, "name": str(claims.get("name") or "").strip()[:80],
            "iat": int(claims["iat"])}


def ensure_admin() -> None:
    """Create the admin account from the environment if it does not exist yet."""
    email = os.environ.get("ADMIN_EMAIL", "").strip().lower()
    password = os.environ.get("ADMIN_PASSWORD", "")
    name = os.environ.get("ADMIN_NAME", "Administrator").strip() or "Administrator"
    if not email or not password:
        log.warning("ADMIN_EMAIL / ADMIN_PASSWORD not set: no admin account created.")
        return
    existing = _get_user_by_email(email)
    if existing is None:
        create_user(name, email, password, role="admin")
        log.info("Owner's admin account created.")
    elif existing["role"] != "admin" or existing["disabled"]:
        with _db_lock, _db() as conn:
            conn.execute("UPDATE users SET role = 'admin', disabled = 0 WHERE id = ?", (existing["id"],))
        log.info("Owner's account promoted to admin.")
    # The way back in for an owner who lost the authenticator phone and the
    # recovery codes: start the server once with ADMIN_RESET_2FA=1.
    if existing is not None and os.environ.get("ADMIN_RESET_2FA", "").strip() in ("1", "true", "yes"):
        with _db_lock, _db() as conn:
            conn.execute("UPDATE users SET totp_enabled = 0, totp_secret = NULL, recovery_codes = NULL, "
                         "token_version = token_version + 1 WHERE id = ?", (existing["id"],))
        log.warning("ADMIN_RESET_2FA: two-step sign-in turned off for the owner's account. "
                    "Remove ADMIN_RESET_2FA from the configuration now.")


def _owner_email() -> str:
    """The owner's account ($ADMIN_EMAIL): always an active administrator."""
    return os.environ.get("ADMIN_EMAIL", "").strip().lower()


def _bump_version(conn, user_id: int) -> None:
    conn.execute("UPDATE users SET token_version = token_version + 1 WHERE id = ?", (user_id,))


# ── Throttling ──────────────────────────────────────────────────────────────
# Failed attempts are counted over 15 minutes, three ways, each with its own limit:
#   one account from one address     5   (someone guessing at one account)
#   one account from any address    10   (the same, spread over addresses)
#   any account from one address    30   (one address trying many accounts)
# Past a limit, that key is refused for 5 minutes after its latest failure.
# Behind a proxy or tunnel every visitor shares one address unless the server
# is started with --proxy-headers (see docs/production.md), so the per-address
# limit is kept high enough that one person's typing mistakes lock out only
# their own account, briefly, and never everyone else.
# Keys are stored hashed, so the table holds no email addresses.

_FAIL_WINDOW, _LOCK_SECONDS = 15 * 60, 5 * 60


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "?"


def _throttle_keys(email: str, request: Request):
    ip = client_ip(request)
    e = email.strip().lower()
    return [(f"p:{e}|{ip}", 5), (f"e:{e}", 10), (f"i:{ip}", 30)]


def _when(wait: int) -> str:
    return f"{-(-wait // 60)} minutes" if wait > 60 else f"{wait} seconds"


def _check_throttle(keys, *, window: int = _FAIL_WINDOW, lock: int = _LOCK_SECONDS,
                    message: str = "Too many sign-in attempts. Please wait {when} and try again.") -> None:
    now = time.time()
    with _db() as conn:
        for k, limit in keys:
            row = conn.execute("SELECT COUNT(*) AS n, MAX(at) AS last FROM login_fails WHERE key = ? AND at > ?",
                               (_sha256(k), now - window)).fetchone()
            if row["n"] >= limit and now - row["last"] < lock:
                wait = int(lock - (now - row["last"])) + 1
                raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, message.format(when=_when(wait)),
                                    headers={"Retry-After": str(wait)})


def _record_fail(keys) -> None:
    now = time.time()
    with _db_lock, _db() as conn:
        conn.executemany("INSERT INTO login_fails (key, at) VALUES (?, ?)", [(_sha256(k), now) for k, _ in keys])
        conn.execute("DELETE FROM login_fails WHERE at < ?", (now - 86400,))


def _clear_fails(keys) -> None:
    # a correct password clears that account's count, not the whole address's
    with _db_lock, _db() as conn:
        conn.executemany("DELETE FROM login_fails WHERE key = ?",
                         [(_sha256(k),) for k, _ in keys if not k.startswith("i:")])


def _password_guard(user: Dict, password: Optional[str], what: str, google: Optional[str] = None) -> None:
    """Ask for the account's password again before a serious change, or, for an
    account joined to Google, a fresh confirmation from that Google account."""
    keys = [(f"c:{user['id']}", 5)]
    _check_throttle(keys, message="Too many wrong passwords. Please wait {when} and try again.")
    row = _get_user_by_id(user["id"])
    if google:
        who = verify_google(google)
        if row is None or not row["google_sub"] or who["sub"] != row["google_sub"]:
            _record_fail(keys)
            raise HTTPException(status.HTTP_403_FORBIDDEN,
                                f"That is not the Google account joined to this account, so {what}.")
        if time.time() - who["iat"] > GOOGLE_FRESH_SECONDS:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"That Google confirmation is too old, so {what}. Confirm with Google again.")
        _clear_fails(keys)
        return
    if row is not None and not row["password_set"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"This account has no password yet, so {what}. Confirm with Google instead.")
    if row is None or not password or not verify_password(password, row["password_hash"]):
        _record_fail(keys)
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"The password is not right, so {what}.")
    _clear_fails(keys)


# ── FastAPI dependencies ────────────────────────────────────────────────────

_bearer = HTTPBearer(auto_error=False)


def current_user(creds: Optional[HTTPAuthorizationCredentials] = Depends(_bearer)) -> Dict:
    if creds is None or creds.scheme.lower() != "bearer":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in to continue.",
                            headers={"WWW-Authenticate": "Bearer"})
    payload = _decode(creds.credentials, "session")
    user = None
    if payload is not None:
        try:
            user = _get_user_by_id(int(payload["sub"]))
        except (KeyError, ValueError):
            user = None
        if user is not None and int(payload.get("ver", 0)) != int(user["token_version"] or 0):
            user = None  # signed out everywhere, or the password changed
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


class CodeIn(BaseModel):
    mfa_token: str = Field(min_length=10, max_length=2000)
    code: str = Field(min_length=6, max_length=20)


class ReadingIn(BaseModel):
    filename: Optional[str] = Field(default=None, max_length=255)
    reading: Optional[str] = Field(default=None, max_length=20000)
    modern_tamil: Optional[str] = Field(default=None, max_length=20000)
    meaning_ta: Optional[str] = Field(default=None, max_length=20000)
    english: Optional[str] = Field(default=None, max_length=20000)


class ReadingChange(BaseModel):
    """What a reader may change in a saved reading: only the fields sent are changed."""
    title: Optional[str] = Field(default=None, max_length=120)
    place: Optional[str] = Field(default=None, max_length=160)
    notes: Optional[str] = Field(default=None, max_length=4000)
    # a translation made again (the first one failed)
    reading: Optional[str] = Field(default=None, max_length=20000)
    modern_tamil: Optional[str] = Field(default=None, max_length=20000)
    meaning_ta: Optional[str] = Field(default=None, max_length=20000)
    english: Optional[str] = Field(default=None, max_length=20000)


# A serious change is confirmed with the account's password, or, for an account
# joined to Google, with a fresh Google ID token (google_credential).
GoogleToken = Optional[str]


class GoogleIn(BaseModel):
    credential: str = Field(min_length=20, max_length=4096)


class PasswordChangeIn(BaseModel):
    current_password: Optional[str] = Field(default=None, min_length=1, max_length=128)
    google_credential: GoogleToken = Field(default=None, min_length=20, max_length=4096)
    new_password: str = Field(min_length=8, max_length=128)


class PasswordIn(BaseModel):
    password: Optional[str] = Field(default=None, min_length=1, max_length=128)
    google_credential: GoogleToken = Field(default=None, min_length=20, max_length=4096)


class ForgotIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class ResetCheckIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)


class ResetIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    new_password: str = Field(min_length=8, max_length=128)


class EnableTwoStepIn(BaseModel):
    code: str = Field(min_length=6, max_length=20)


class DisableTwoStepIn(BaseModel):
    password: Optional[str] = Field(default=None, min_length=1, max_length=128)
    google_credential: GoogleToken = Field(default=None, min_length=20, max_length=4096)
    code: str = Field(min_length=6, max_length=20)


def _session(user: Dict) -> Dict:
    return {"token": issue_token(user), "user": _visible(user)}


def _signed_in(user_id: int, how: str = "") -> Dict:
    with _db_lock, _db() as conn:
        conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (_now(), user_id))
    user = _public(_get_user_by_id(user_id))
    if user["role"] == "admin" and how:
        activity.record("admin.signed_in", actor=user, detail=how)
    return _session(user)


@router.get("/config")
def config():
    """What this server offers at sign-in, for the sign-in screens. (A Google
    client ID is public: it is in every page that shows the Google button.)"""
    return {"password_reset": mailer.enabled(), "google_client_id": google_client_id() or None}


@router.post("/register")
def register(body: RegisterIn, request: Request):
    if not EMAIL_RE.match(body.email.strip()):
        raise HTTPException(422, "Enter a valid email address.")
    if not body.name.strip():
        raise HTTPException(422, "Enter your name.")
    # many accounts from one address in an hour is a script, not people
    keys = [(f"r:{client_ip(request)}", 20)]
    _check_throttle(keys, window=3600, lock=3600,
                    message="Too many new accounts from this network. Please try again in {when}.")
    check_new_password(body.password, email=body.email, name=body.name)
    user = create_user(body.name, body.email, body.password, role="user")
    _record_fail(keys)  # counts sign-ups, not failures
    activity.record("account.created", actor=user)
    return _signed_in(user["id"])


@router.post("/login")
def login(body: LoginIn, request: Request):
    keys = _throttle_keys(body.email, request)
    _check_throttle(keys)
    user = _get_user_by_email(body.email)
    ok = verify_password(body.password, user["password_hash"] if user else _DUMMY_HASH)
    if not user or not ok:
        _record_fail(keys)
        if user and user["role"] == "admin":
            activity.record("admin.signin_failed", target=user)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "The email or password is incorrect.")
    _clear_fails(keys)
    if user["disabled"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            "This account has been blocked. Ask an administrator to restore it.")
    if user["totp_enabled"]:
        token = _token(user["id"], user["token_version"], "mfa", timedelta(minutes=MFA_TTL_MINUTES))
        return {"mfa_required": True, "mfa_token": token}
    return _signed_in(user["id"], "password")


@router.post("/google")
def google_sign_in(body: GoogleIn, request: Request):
    """Sign in (or, the first time, sign up) with a Google ID token."""
    keys = [(f"g:{client_ip(request)}", 30)]
    _check_throttle(keys)
    try:
        who = verify_google(body.credential)
    except HTTPException as e:
        if e.status_code == status.HTTP_401_UNAUTHORIZED:
            _record_fail(keys)
        raise
    with _db_lock, _db() as conn:
        user = conn.execute("SELECT * FROM users WHERE google_sub = ?", (who["sub"],)).fetchone()
        if user is None:
            user = conn.execute("SELECT * FROM users WHERE lower(email) = ?", (who["email"],)).fetchone()
            if user is not None:
                if user["google_sub"]:
                    raise HTTPException(status.HTTP_409_CONFLICT,
                                        "This email's account is joined to a different Google account.")
                # joined: from now on either way signs in; sessions open elsewhere end
                conn.execute("UPDATE users SET google_sub = ?, token_version = token_version + 1 WHERE id = ?",
                             (who["sub"], user["id"]))
    if user is None:
        new = [(f"r:{client_ip(request)}", 20)]
        _check_throttle(new, window=3600, lock=3600,
                        message="Too many new accounts from this network. Please try again in {when}.")
        name = who["name"] or who["email"].split("@")[0]
        with _db_lock, _db() as conn:
            try:
                cur = conn.execute(
                    "INSERT INTO users (name, email, password_hash, role, created_at, google_sub, password_set) "
                    "VALUES (?, ?, ?, 'user', ?, ?, 0)", (name, who["email"], NO_PASSWORD, _now(), who["sub"]))
            except sqlite3.IntegrityError:
                raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists.")
        _record_fail(new)  # counts sign-ups, not failures
        activity.record("account.created", actor={"id": cur.lastrowid, "name": name}, detail="with Google")
        user = {"id": cur.lastrowid, "disabled": 0, "totp_enabled": 0, "token_version": 0}
    else:
        user = _get_user_by_id(user["id"])
    if user["disabled"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            "This account has been blocked. Ask an administrator to restore it.")
    if user["totp_enabled"]:
        token = _token(user["id"], user["token_version"], "mfa", timedelta(minutes=MFA_TTL_MINUTES))
        return {"mfa_required": True, "mfa_token": token}
    return _signed_in(user["id"], "Google")


def _use_recovery_code(conn, user: sqlite3.Row, code: str) -> bool:
    clean = re.sub(r"[^a-z0-9]", "", code.lower())
    if len(clean) != 10:
        return False
    hashes: List[str] = json.loads(user["recovery_codes"] or "[]")
    h = _sha256(clean)
    if h not in hashes:
        return False
    hashes.remove(h)
    conn.execute("UPDATE users SET recovery_codes = ? WHERE id = ?", (json.dumps(hashes), user["id"]))
    return True


def _check_code(conn, user: sqlite3.Row, code: str) -> bool:
    """An authenticator code (once only) or an unused recovery code."""
    if not user["totp_secret"]:
        return False
    step = totp.verify(user["totp_secret"], code, last_step=user["totp_last_step"] or 0)
    if step is not None:
        conn.execute("UPDATE users SET totp_last_step = ? WHERE id = ?", (step, user["id"]))
        return True
    return _use_recovery_code(conn, user, code)


@router.post("/login/2fa")
def login_second_step(body: CodeIn):
    payload = _decode(body.mfa_token, "mfa")
    if payload is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "That took too long. Sign in again.")
    user_id = int(payload["sub"])
    keys = [(f"m:{user_id}", 5)]
    _check_throttle(keys, message="Too many wrong codes. Please wait {when} and try again.")
    with _db_lock, _db() as conn:
        user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if user is None or user["disabled"] or int(payload.get("ver", 0)) != user["token_version"]:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "That took too long. Sign in again.")
        ok = bool(user["totp_enabled"]) and _check_code(conn, user, body.code)
    if not ok:
        _record_fail(keys)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "That code is not right. Try the newest code in the app.")
    _clear_fails(keys)
    return _signed_in(user_id, "password and code")


@router.get("/me")
def me(user: Dict = Depends(current_user)):
    return {"user": _visible(user)}


@router.post("/password")
def change_password(body: PasswordChangeIn, user: Dict = Depends(current_user)):
    """A new password (or a first one, for an account made with Google). Every
    other device is signed out; this one gets a new session."""
    _password_guard(user, body.current_password, "the password was not changed", body.google_credential)
    check_new_password(body.new_password, email=user["email"], name=user["name"])
    if body.current_password and body.new_password == body.current_password:
        raise HTTPException(422, "The new password is the same as the old one.")
    with _db_lock, _db() as conn:
        conn.execute("UPDATE users SET password_hash = ?, password_set = 1 WHERE id = ?",
                     (hash_password(body.new_password), user["id"]))
        _bump_version(conn, user["id"])
    activity.record("password.changed", actor=user)
    return _session(_public(_get_user_by_id(user["id"])))


@router.post("/logout-all")
def sign_out_everywhere(user: Dict = Depends(current_user)):
    """End every session of this account, on every device, this one included."""
    with _db_lock, _db() as conn:
        _bump_version(conn, user["id"])
    activity.record("signout.everywhere", actor=user)
    return {"ok": True}


@router.post("/me/delete")
def delete_my_account(body: PasswordIn, user: Dict = Depends(current_user)):
    """Delete the account and everything kept for it (readings, reports)."""
    _password_guard(user, body.password, "the account was not deleted", body.google_credential)
    with _db_lock, _db() as conn:
        if user["email"].lower() == _owner_email():
            raise HTTPException(status.HTTP_409_CONFLICT,
                                "This is the owner's account, set in the server's configuration, "
                                "so it can't be deleted here.")
        if user["role"] == "admin":
            others = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin' AND disabled = 0 AND id != ?",
                                  (user["id"],)).fetchone()[0]
            if others == 0:
                raise HTTPException(status.HTTP_409_CONFLICT,
                                    "You are the only active administrator. Make someone else an administrator first.")
        conn.execute("DELETE FROM users WHERE id = ?", (user["id"],))
        activity.forget_person(conn, user["id"])
        activity.record("account.deleted", target={"id": user["id"], "name": None}, detail="by its owner", conn=conn)
    log.info("An account was deleted by its owner (id %s).", user["id"])
    return {"deleted": True}


@router.post("/readings")
def save_reading(body: ReadingIn, user: Dict = Depends(current_user)):
    with _db_lock, _db() as conn:
        cur = conn.execute(
            "INSERT INTO readings (user_id, created_at, filename, reading, modern_tamil, meaning_ta, english) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (user["id"], _now(), body.filename, body.reading, body.modern_tamil, body.meaning_ta, body.english),
        )
    return {"id": cur.lastrowid}


_READING_FIELDS = ("id, created_at, filename, reading, modern_tamil, meaning_ta, english, title, place, notes, "
                   "photo IS NOT NULL AS has_photo")
_SEARCHED = ("title", "place", "notes", "filename", "reading", "modern_tamil", "meaning_ta", "english")


def _reading_out(row) -> Dict:
    out = dict(row)
    out["has_photo"] = bool(out.get("has_photo"))
    return out


@router.get("/readings")
def list_readings(q: Optional[str] = None, before: Optional[int] = None, limit: int = 50,
                  user: Dict = Depends(current_user)):
    """The reader's readings, newest first, 50 at a time (before: older than that reading).
    q finds the readings with those words in their title, place, notes, file name or text."""
    limit = max(1, min(limit, 100))
    where, args = ["user_id = ?"], [user["id"]]
    if before:
        where.append("id < ?")
        args.append(before)
    words = (q or "").strip()[:200].split()[:8]
    for word in words:
        like = "%" + word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        where.append("(" + " OR ".join(f"{c} LIKE ? ESCAPE '\\'" for c in _SEARCHED) + ")")
        args.extend([like] * len(_SEARCHED))
    with _db() as conn:
        rows = conn.execute(
            f"SELECT {_READING_FIELDS} FROM readings WHERE {' AND '.join(where)} "
            "ORDER BY id DESC LIMIT ?", (*args, limit + 1)).fetchall()
    return {"readings": [_reading_out(r) for r in rows[:limit]], "more": len(rows) > limit}


@router.get("/readings/export")
def export_my_data(user: Dict = Depends(current_user)):
    """Everything kept for this account, to download (with any photos kept, as base64 JPEG)."""
    with _db() as conn:
        account = conn.execute("SELECT name, email, role, created_at, last_login_at FROM users WHERE id = ?",
                               (user["id"],)).fetchone()
        readings = conn.execute(
            "SELECT id, created_at, filename, reading, modern_tamil, meaning_ta, english, title, place, notes, photo "
            "FROM readings WHERE user_id = ? ORDER BY created_at DESC, id DESC", (user["id"],)).fetchall()
        reports = conn.execute(
            "SELECT id, created_at, kind, message, filename, reading, modern_tamil, english, status "
            "FROM reports WHERE user_id = ? ORDER BY created_at DESC", (user["id"],)).fetchall()
    def kept(r) -> Dict:
        out = dict(r)
        photo = out.pop("photo", None)
        out["photo_jpeg_base64"] = base64.b64encode(photo).decode("ascii") if photo else None
        return out
    return {"exported_at": _now(), "account": dict(account),
            "readings": [kept(r) for r in readings], "reports": [dict(r) for r in reports]}


@router.get("/readings/{reading_id}")
def get_reading(reading_id: int, user: Dict = Depends(current_user)):
    with _db() as conn:
        row = conn.execute(f"SELECT {_READING_FIELDS} FROM readings WHERE id = ? AND user_id = ?",
                           (reading_id, user["id"])).fetchone()
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That reading is no longer in your account.")
    return _reading_out(row)


@router.patch("/readings/{reading_id}")
def change_reading(reading_id: int, body: ReadingChange, user: Dict = Depends(current_user)):
    """Name a reading, say where it is, add notes; or put in a translation made again."""
    sent = {k: getattr(body, k) for k in body.model_fields_set}
    # an empty title, place or notes clears it
    sent = {k: (v.strip() or None) if isinstance(v, str) else None for k, v in sent.items()}
    with _db_lock, _db() as conn:
        if sent:
            cols = ", ".join(f"{k} = ?" for k in sent)
            cur = conn.execute(f"UPDATE readings SET {cols} WHERE id = ? AND user_id = ?",
                               (*sent.values(), reading_id, user["id"]))
            if cur.rowcount == 0:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "That reading is no longer in your account.")
        row = conn.execute(f"SELECT {_READING_FIELDS} FROM readings WHERE id = ? AND user_id = ?",
                           (reading_id, user["id"])).fetchone()
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That reading is no longer in your account.")
    return _reading_out(row)


@router.get("/readings/{reading_id}/photo")
def reading_photo(reading_id: int, user: Dict = Depends(current_user)):
    """The small copy of the photo kept with a reading (only the reader's own)."""
    with _db() as conn:
        row = conn.execute("SELECT photo FROM readings WHERE id = ? AND user_id = ?",
                           (reading_id, user["id"])).fetchone()
    if not row or row["photo"] is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No photo is kept with this reading.")
    return Response(content=bytes(row["photo"]), media_type="image/jpeg",
                    headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@router.delete("/readings/{reading_id}/photo")
def forget_reading_photo(reading_id: int, user: Dict = Depends(current_user)):
    """Delete the photo kept with a reading; the reading stays."""
    with _db_lock, _db() as conn:
        cur = conn.execute("UPDATE readings SET photo = NULL WHERE id = ? AND user_id = ?", (reading_id, user["id"]))
    if cur.rowcount == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That reading is no longer in your account.")
    return {"has_photo": False}


@router.delete("/readings/{reading_id}")
def delete_reading(reading_id: int, user: Dict = Depends(current_user)):
    """Delete one of the signed-in visitor's own readings (never anyone else's)."""
    with _db_lock, _db() as conn:
        cur = conn.execute("DELETE FROM readings WHERE id = ? AND user_id = ?", (reading_id, user["id"]))
    if cur.rowcount == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That reading is no longer in your account.")
    return {"deleted": reading_id}


# ── Forgotten password (needs email: see mailer.py) ─────────────────────────

_GENERIC_FORGOT = {"ok": True, "message": "If that email has an account here, a link to set a new password "
                                          "is on its way. It works for 30 minutes."}


def _reset_email(name: str, link: str) -> str:
    return (
        f"வணக்கம் {name},\n\n"
        "இந்தக் கணக்கிற்குப் புதிய கடவுச்சொல் அமைக்கக் கேட்கப்பட்டது. கீழுள்ள இணைப்பைத் திறந்து அமைக்கலாம்.\n"
        "இந்த இணைப்பு 30 நிமிடங்கள் மட்டுமே செல்லும், ஒரு முறை மட்டுமே பயன்படும்.\n\n"
        f"Hello {name},\n\n"
        "Someone asked to set a new password for this account. Open the link below to choose one.\n"
        "The link works once, for 30 minutes.\n\n"
        f"{link}\n\n"
        "நீங்கள் கேட்கவில்லை என்றால் இந்த மின்னஞ்சலை விட்டுவிடுங்கள்; உங்கள் கடவுச்சொல் மாறாது.\n"
        "If you didn't ask, ignore this email: your password stays as it is.\n"
    )


@router.post("/forgot")
def forgot_password(body: ForgotIn, request: Request, background: BackgroundTasks):
    """Email a one-time link. The answer is the same whether or not the account exists."""
    if not mailer.enabled():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                            "Password reset by email is not set up on this server. Ask an administrator.")
    email = body.email.strip().lower()
    keys = [(f"f:{email}", 3), (f"fi:{client_ip(request)}", 10)]
    _check_throttle(keys, window=3600, lock=3600,
                    message="Too many reset requests. Please wait {when} and try again.")
    _record_fail(keys)  # every request counts towards the hourly limit
    user = _get_user_by_email(email)
    if user is None or user["disabled"]:
        return _GENERIC_FORGOT
    token = secrets.token_urlsafe(32)
    with _db_lock, _db() as conn:
        conn.execute("DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?", (user["id"], time.time()))
        conn.execute("INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                     (_sha256(token), user["id"], _now(), time.time() + RESET_TTL_MINUTES * 60))
    link = f"{mailer.app_url()}/?reset={token}"
    background.add_task(mailer.send, user["email"], "Set a new password · புதிய கடவுச்சொல்",
                        _reset_email(user["name"], link))
    return _GENERIC_FORGOT


def _reset_row(conn, token: str) -> Optional[sqlite3.Row]:
    return conn.execute(
        "SELECT r.*, u.email, u.name, u.disabled FROM password_resets r JOIN users u ON u.id = r.user_id "
        "WHERE r.token_hash = ? AND r.used = 0 AND r.expires_at > ?", (_sha256(token), time.time())).fetchone()


@router.post("/reset/check")
def check_reset_link(body: ResetCheckIn):
    with _db() as conn:
        row = _reset_row(conn, body.token)
    return {"valid": bool(row and not row["disabled"])}


@router.post("/reset")
def reset_password(body: ResetIn):
    """Set a new password from an emailed link. Every session of the account ends."""
    with _db_lock, _db() as conn:
        row = _reset_row(conn, body.token)
        if row is None or row["disabled"]:
            raise HTTPException(status.HTTP_400_BAD_REQUEST,
                                "This link has expired or was already used. Ask for a new one.")
        check_new_password(body.new_password, email=row["email"], name=row["name"])
        conn.execute("UPDATE users SET password_hash = ?, password_set = 1 WHERE id = ?",
                     (hash_password(body.new_password), row["user_id"]))
        _bump_version(conn, row["user_id"])
        conn.execute("DELETE FROM password_resets WHERE user_id = ?", (row["user_id"],))
        conn.execute("DELETE FROM login_fails WHERE key IN (?, ?)",
                     (_sha256(f"e:{row['email'].lower()}"), _sha256(f"f:{row['email'].lower()}")))
        activity.record("password.reset", target={"id": row["user_id"], "name": row["name"]},
                        detail="from an emailed link", conn=conn)
    return {"ok": True}


# ── Two-step sign-in ────────────────────────────────────────────────────────

_CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"


def _new_recovery_codes() -> List[str]:
    codes = ["".join(secrets.choice(_CODE_ALPHABET) for _ in range(10)) for _ in range(10)]
    return [f"{c[:5]}-{c[5:]}" for c in codes]


@router.post("/2fa/setup")
def two_step_setup(user: Dict = Depends(current_user)):
    """A new secret for the authenticator app. Nothing changes until /2fa/enable gets a right code."""
    if user["two_factor"]:
        raise HTTPException(status.HTTP_409_CONFLICT, "Two-step sign-in is already on.")
    secret = totp.new_secret()
    with _db_lock, _db() as conn:
        conn.execute("UPDATE users SET totp_secret = ?, totp_last_step = 0 WHERE id = ?", (secret, user["id"]))
    uri = totp.otpauth_uri(secret, user["email"], ISSUER)
    return {"secret": secret, "uri": uri, "qr_svg": totp.qr_svg(uri)}


@router.post("/2fa/enable")
def two_step_enable(body: EnableTwoStepIn, user: Dict = Depends(current_user)):
    keys = [(f"m:{user['id']}", 5)]
    _check_throttle(keys, message="Too many wrong codes. Please wait {when} and try again.")
    with _db_lock, _db() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        if row["totp_enabled"]:
            raise HTTPException(status.HTTP_409_CONFLICT, "Two-step sign-in is already on.")
        if not row["totp_secret"]:
            raise HTTPException(status.HTTP_409_CONFLICT, "Start the setup again.")
        step = totp.verify(row["totp_secret"], body.code, last_step=0)
        if step is not None:
            codes = _new_recovery_codes()
            hashes = [_sha256(c.replace("-", "")) for c in codes]
            conn.execute("UPDATE users SET totp_enabled = 1, totp_last_step = ?, recovery_codes = ? WHERE id = ?",
                         (step, json.dumps(hashes), user["id"]))
    if step is None:
        _record_fail(keys)
        raise HTTPException(422,
                            "That code is not right. Check the phone's clock and try the newest code.")
    _clear_fails(keys)
    activity.record("twostep.on", actor=user)
    return {"enabled": True, "recovery_codes": codes}


@router.post("/2fa/disable")
def two_step_disable(body: DisableTwoStepIn, user: Dict = Depends(current_user)):
    _password_guard(user, body.password, "two-step sign-in is still on", body.google_credential)
    keys = [(f"m:{user['id']}", 5)]
    _check_throttle(keys, message="Too many wrong codes. Please wait {when} and try again.")
    with _db_lock, _db() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        ok = bool(row["totp_enabled"]) and _check_code(conn, row, body.code)
        if ok:
            conn.execute("UPDATE users SET totp_enabled = 0, totp_secret = NULL, recovery_codes = NULL WHERE id = ?",
                         (user["id"],))
    if not ok:
        _record_fail(keys)
        raise HTTPException(422, "That code is not right.")
    _clear_fails(keys)
    activity.record("twostep.off", actor=user)
    return {"enabled": False}


# ── Access control (administrators only) ────────────────────────────────────

_USER_COLS = (
    "SELECT u.id, u.name, u.email, u.role, u.disabled, u.created_at, u.last_login_at, "
    "u.totp_enabled AS two_factor, "
    "(SELECT COUNT(*) FROM readings r WHERE r.user_id = u.id) AS readings FROM users u"
)


def _listed(row: sqlite3.Row) -> Dict:
    d = dict(row)
    d["disabled"] = bool(d["disabled"])
    d["two_factor"] = bool(d["two_factor"])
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
    reset_two_factor: Optional[bool] = None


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
def admin_create_user(body: UserCreateIn, admin: Dict = Depends(require_admin)):
    if not EMAIL_RE.match(body.email.strip()):
        raise HTTPException(422, "Enter a valid email address.")
    if not body.name.strip():
        raise HTTPException(422, "Enter the person's name.")
    check_new_password(body.password, email=body.email, name=body.name)
    user = create_user(body.name, body.email, body.password, role=body.role)
    activity.record("user.created", actor=admin, target=user, detail=body.role)
    with _db() as conn:
        row = conn.execute(f"{_USER_COLS} WHERE u.id = ?", (user["id"],)).fetchone()
    return {"user": _listed(row)}


@router.patch("/users/{user_id}")
def admin_update_user(user_id: int, body: UserUpdateIn, admin: Dict = Depends(require_admin)):
    if body.role is None and body.disabled is None and body.password is None and not body.reset_two_factor:
        raise HTTPException(422, "Nothing to change.")
    with _db_lock, _db() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "That account no longer exists.")
        if body.role is not None or body.disabled is not None:
            loses = (body.role == "user" and target["role"] == "admin") or (body.disabled is True and not target["disabled"])
            _guard_change(conn, admin, target, loses_access=loses, what="change the access of")
        if body.password is not None and target["id"] != admin["id"] and target["email"].lower() == _owner_email():
            raise HTTPException(status.HTTP_409_CONFLICT, "Only the owner can change the owner's password.")
        if body.reset_two_factor:
            if target["id"] == admin["id"]:
                raise HTTPException(status.HTTP_409_CONFLICT, "Turn off your own two-step sign-in from your account.")
            if target["email"].lower() == _owner_email():
                raise HTTPException(status.HTTP_409_CONFLICT,
                                    "Only the owner can turn off the owner's two-step sign-in.")
        if body.password is not None:
            check_new_password(body.password, email=target["email"], name=target["name"])
        if body.role is not None:
            conn.execute("UPDATE users SET role = ? WHERE id = ?", (body.role, user_id))
        if body.disabled is not None:
            conn.execute("UPDATE users SET disabled = ? WHERE id = ?", (1 if body.disabled else 0, user_id))
        if body.password is not None:
            conn.execute("UPDATE users SET password_hash = ?, password_set = 1 WHERE id = ?",
                         (hash_password(body.password), user_id))
            if target["id"] != admin["id"]:
                _bump_version(conn, user_id)  # their open sessions end with the old password
        if body.reset_two_factor:
            conn.execute("UPDATE users SET totp_enabled = 0, totp_secret = NULL, recovery_codes = NULL WHERE id = ?",
                         (user_id,))
        events = []
        if body.role is not None and body.role != target["role"]:
            events.append(("user.role", body.role))
        if body.disabled is not None and bool(body.disabled) != bool(target["disabled"]):
            events.append(("user.blocked" if body.disabled else "user.unblocked", ""))
        if body.password is not None:
            events.append(("user.password_set", ""))
        if body.reset_two_factor and target["totp_enabled"]:
            events.append(("user.twostep_reset", ""))
        for action, detail in events:
            activity.record(action, actor=admin, target=target, detail=detail, conn=conn)
        row = conn.execute(f"{_USER_COLS} WHERE u.id = ?", (user_id,)).fetchone()
    return {"user": _listed(row)}


@router.delete("/users/{user_id}")
def admin_delete_user(user_id: int, admin: Dict = Depends(require_admin)):
    with _db_lock, _db() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "That account no longer exists.")
        _guard_change(conn, admin, target, loses_access=True, what="delete")
        # its readings and reports go with it (ON DELETE CASCADE)
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        activity.forget_person(conn, user_id)
        activity.record("user.deleted", actor=admin, target={"id": user_id, "name": None}, conn=conn)
    return {"deleted": user_id}
