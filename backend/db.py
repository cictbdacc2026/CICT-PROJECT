"""
The SQLite database: one file (backend/data/epigraphy.db, or $DATABASE_PATH).

Tables
  users              accounts (see auth.py)
  readings           readings a visitor kept in their account
  login_fails        failed sign-in and reset attempts, for throttling (kept 1 day)
  usage              how many readings / translations each account made each day
  translation_cache  translations already made, reused for the same letters
  reports            "this reading is wrong" reports from visitors, for administrators
  password_resets    one-time password-reset links (only a hash of each is kept)

init_db() creates what is missing and adds columns that came later, so an
existing database is upgraded in place on start-up and nothing in it is lost.
"""

from __future__ import annotations

import os
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

_BACKEND_DIR = Path(__file__).resolve().parent
DATA_DIR = _BACKEND_DIR / "data"
DB_PATH = Path(os.environ.get("DATABASE_PATH", str(DATA_DIR / "epigraphy.db")))

# SQLite allows one writer at a time: writes in this process take this lock.
db_lock = threading.Lock()


@contextmanager
def connect():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


_SCHEMA = """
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

CREATE TABLE IF NOT EXISTS login_fails (
    key  TEXT NOT NULL,
    at   REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_fails ON login_fails(key, at);

CREATE TABLE IF NOT EXISTS usage (
    user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day      TEXT    NOT NULL,
    kind     TEXT    NOT NULL,
    n        INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day, kind)
);

CREATE TABLE IF NOT EXISTS translation_cache (
    key           TEXT PRIMARY KEY,
    created_at    TEXT NOT NULL,
    last_used_at  TEXT NOT NULL,
    hits          INTEGER NOT NULL DEFAULT 0,
    response      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at    TEXT    NOT NULL,
    kind          TEXT    NOT NULL CHECK (kind IN ('letters', 'translation', 'other')),
    message       TEXT    NOT NULL,
    filename      TEXT,
    reading       TEXT,
    modern_tamil  TEXT,
    english       TEXT,
    status        TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
    admin_note    TEXT,
    resolved_at   TEXT,
    resolved_by   INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at DESC);

-- account and security events, and errors from visitors' browsers (activity.py)
CREATE TABLE IF NOT EXISTS activity (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    at           TEXT    NOT NULL,
    action       TEXT    NOT NULL,
    actor_id     INTEGER,
    actor_name   TEXT,
    target_id    INTEGER,
    target_name  TEXT,
    detail       TEXT
);
CREATE INDEX IF NOT EXISTS idx_activity_at ON activity(at DESC);

CREATE TABLE IF NOT EXISTS client_errors (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    key       TEXT    NOT NULL UNIQUE,
    first_at  TEXT    NOT NULL,
    last_at   TEXT    NOT NULL,
    count     INTEGER NOT NULL DEFAULT 1,
    kind      TEXT    NOT NULL,
    message   TEXT    NOT NULL,
    source    TEXT,
    stack     TEXT,
    page      TEXT,
    browser   TEXT,
    release   TEXT
);
CREATE INDEX IF NOT EXISTS idx_client_errors_last ON client_errors(last_at DESC);

CREATE TABLE IF NOT EXISTS password_resets (
    token_hash  TEXT PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TEXT    NOT NULL,
    expires_at  REAL    NOT NULL,
    used        INTEGER NOT NULL DEFAULT 0
);
"""

# Columns added to users after the first release: (name, definition)
_USER_COLUMNS = [
    ("disabled", "INTEGER NOT NULL DEFAULT 0"),        # blocked by an administrator
    ("token_version", "INTEGER NOT NULL DEFAULT 0"),   # raised to sign out every device
    ("totp_secret", "TEXT"),                           # two-step sign-in (authenticator app)
    ("totp_enabled", "INTEGER NOT NULL DEFAULT 0"),
    ("totp_last_step", "INTEGER NOT NULL DEFAULT 0"),  # a code is accepted once only
    ("recovery_codes", "TEXT"),                        # JSON list of hashes of unused codes
    ("google_sub", "TEXT"),                            # the Google account joined to it ("Sign in with Google")
    ("password_set", "INTEGER NOT NULL DEFAULT 1"),    # 0: made with Google, no password yet
]
# Columns added to readings after the first release
_READING_COLUMNS = [
    ("meaning_ta", "TEXT"),                            # what it says, in everyday Tamil
    ("title", "TEXT"),                                 # the reader's own name for it
    ("place", "TEXT"),                                 # where the inscription is (temple, village, district)
    ("notes", "TEXT"),                                 # the reader's notes
    ("photo", "BLOB"),                                 # a small copy of the photo, only when the reader asks (jobs.py)
]


def init_db() -> None:
    with db_lock, connect() as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(_SCHEMA)
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(users)")}
        for name, definition in _USER_COLUMNS:
            if name not in cols:
                conn.execute(f"ALTER TABLE users ADD COLUMN {name} {definition}")
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(readings)")}
        for name, definition in _READING_COLUMNS:
            if name not in cols:
                conn.execute(f"ALTER TABLE readings ADD COLUMN {name} {definition}")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google ON users(google_sub) WHERE google_sub IS NOT NULL")
        # what is only kept for a while: failed sign-ins (a day), unused reset links
        import time
        conn.execute("DELETE FROM login_fails WHERE at < ?", (time.time() - 86400,))
        conn.execute("DELETE FROM password_resets WHERE expires_at < ? OR used = 1", (time.time(),))
        import activity  # its own kept-for-a-while rules
        activity.prune(conn)
