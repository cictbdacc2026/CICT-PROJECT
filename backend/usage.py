"""
Fair use: how much one account may do in a day, and reuse of translations
already made.

Daily limits (administrators have none). Set in backend/.env, 0 for no limit:
    READINGS_PER_DAY=60           letters read from photos (/translate)
    AI_TRANSLATIONS_PER_DAY=30    translations by the language model (/refine-ai)
    REPORTS_PER_DAY=20            "this reading is wrong" reports
A day runs midnight to midnight in India (UTC+05:30; LIMIT_TZ_OFFSET_MINUTES
changes it).

Translations are kept by the letters they were made from: the same letters
again get the same translation at once, without asking the language model and
without counting towards the limit. Only the letters are kept, never photos or
who asked.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import random
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional

from fastapi import HTTPException, status

from db import connect, db_lock, now_iso

log = logging.getLogger("epigraphy.usage")


def _int_env(name: str, default: int) -> int:
    try:
        return max(0, int(os.environ.get(name, default)))
    except ValueError:
        return default


LIMITS = {
    "read": _int_env("READINGS_PER_DAY", 60),
    "ai": _int_env("AI_TRANSLATIONS_PER_DAY", 30),
    "report": _int_env("REPORTS_PER_DAY", 20),
}
_TZ = timezone(timedelta(minutes=_int_env("LIMIT_TZ_OFFSET_MINUTES", 330)))

_MESSAGES = {
    "read": "You have read {limit} inscriptions today, the most for one day. You can read more tomorrow.",
    "ai": "You have had {limit} translations today, the most for one day. The letters are still read; "
          "translations start again tomorrow.",
    "report": "You have sent {limit} reports today. Thank you! You can send more tomorrow.",
}


def _today() -> str:
    return datetime.now(_TZ).date().isoformat()


def _seconds_to_midnight() -> int:
    now = datetime.now(_TZ)
    midnight = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return max(60, int((midnight - now).total_seconds()))


def used(user_id: int, kind: str) -> int:
    with connect() as conn:
        row = conn.execute("SELECT n FROM usage WHERE user_id = ? AND day = ? AND kind = ?",
                           (user_id, _today(), kind)).fetchone()
    return row["n"] if row else 0


def check(user: Dict, kind: str) -> None:
    """Refuse (429) when the account has reached today's limit for this kind."""
    limit = LIMITS.get(kind, 0)
    if user.get("role") == "admin" or limit <= 0:
        return
    if used(user["id"], kind) >= limit:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, _MESSAGES[kind].format(limit=limit),
                            headers={"Retry-After": str(_seconds_to_midnight()), "X-Limit": f"daily-{kind}"})


def add(user: Dict, kind: str) -> None:
    with db_lock, connect() as conn:
        conn.execute("INSERT INTO usage (user_id, day, kind, n) VALUES (?, ?, ?, 1) "
                     "ON CONFLICT(user_id, day, kind) DO UPDATE SET n = n + 1",
                     (user["id"], _today(), kind))
        if random.random() < 0.01:  # now and then, forget old days
            cutoff = (datetime.now(_TZ).date() - timedelta(days=90)).isoformat()
            conn.execute("DELETE FROM usage WHERE day < ?", (cutoff,))


# ── Translations already made ───────────────────────────────────────────────

CACHE_MAX_ROWS = _int_env("TRANSLATION_CACHE_ROWS", 5000)
_CACHE_VERSION = 2  # raise when the translation prompt changes, so old answers are not reused (2: the everyday-Tamil meaning)


def cache_key(payload: Dict) -> str:
    text = json.dumps({"v": _CACHE_VERSION, **payload}, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def cache_get(key: str) -> Optional[Dict]:
    if CACHE_MAX_ROWS <= 0:
        return None
    with connect() as conn:
        row = conn.execute("SELECT response FROM translation_cache WHERE key = ?", (key,)).fetchone()
    if row is None:
        return None
    try:
        data = json.loads(row["response"])
    except ValueError:
        return None
    with db_lock, connect() as conn:
        conn.execute("UPDATE translation_cache SET hits = hits + 1, last_used_at = ? WHERE key = ?", (now_iso(), key))
    return data


def cache_put(key: str, response: Dict) -> None:
    if CACHE_MAX_ROWS <= 0:
        return
    stamp = now_iso()
    with db_lock, connect() as conn:
        conn.execute("INSERT OR REPLACE INTO translation_cache (key, created_at, last_used_at, hits, response) "
                     "VALUES (?, ?, ?, 0, ?)", (key, stamp, stamp, json.dumps(response, ensure_ascii=False)))
        if random.random() < 0.05:
            conn.execute("DELETE FROM translation_cache WHERE key NOT IN "
                         "(SELECT key FROM translation_cache ORDER BY last_used_at DESC LIMIT ?)", (CACHE_MAX_ROWS,))
