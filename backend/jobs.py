"""
Readings that carry on without the page.

A photo is sent once (POST /reading-jobs) and the answer comes back at once
with the reading's job number. The server then reads the letters, has them
translated, and saves the result to the reader's account, while the page only
asks how far it has got (GET /reading-jobs/{id}). The reader can leave, reload
or close the page: the reading finishes all the same and waits in "My
readings".

    queued       waiting for its turn (the models read one photo at a time)
    finding      finding the letters on the photo
    reading      reading each letter
    translating  the letters set in today's Tamil and in English
    done         saved to the account (reading_id)
    error        could not be read: {status, code, detail}
    cancelled    stopped by the reader: nothing is translated or saved

The photo itself is held in memory only while it is read. With keep_photo the
reader asks to keep a small copy with the reading (at most 640 pixels on its
longer side, its camera details and location removed); otherwise nothing of
the photo is kept. A finished job is answered for KEEP_FINISHED seconds, then
forgotten (the reading stays in the account). The registry lives in the one
server process (the Dockerfile runs a single worker); a restart forgets the
readings under way, and the page then says so.

main.py hands over the model calls (configure): the reading itself, the
translation, and the photo's size check. Tests hand over stand-ins.
"""

from __future__ import annotations

import asyncio
import io
import json
import logging
import os
import secrets
import time
from typing import Any, Awaitable, Callable, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

import activity
import usage
from db import connect, db_lock, now_iso

log = logging.getLogger("epigraphy.jobs")

ACTIVE = ("queued", "finding", "reading", "translating")
KEEP_FINISHED = 2 * 60 * 60          # a finished job is answered for two hours
PER_USER = 3                         # readings one account may have under way at once
QUEUE = max(1, int(os.environ.get("INFERENCE_QUEUE", "6")))  # readings waiting at once, everyone's
MAX_KEPT = 1000                      # jobs remembered in all, the oldest finished ones forgotten first
BUSY_WAIT = 120                      # how long a queued reading waits for the models to be free (seconds)
THUMB_SIDE = 640

BUSY = "Many people are reading inscriptions right now. Please try again in a minute."


class Cancelled(Exception):
    """The reader stopped the reading."""


class Job:
    def __init__(self, user: Dict, filename: Optional[str], keep_photo: bool,
                 choice: str, labels: Optional[List[int]]):
        self.id = secrets.token_urlsafe(12)
        self.user_id = user["id"]
        self.filename = (filename or "")[:255] or None
        self.keep_photo = keep_photo
        self.choice = choice
        self.labels = labels
        self.created = time.time()
        self.finished: Optional[float] = None
        self.stage = "queued"
        self.error: Optional[Dict] = None
        self.result: Optional[Dict] = None
        self.reading_id: Optional[int] = None
        self.has_photo = False
        self.cancelled = False
        self.task: Optional[asyncio.Task] = None

    def progress(self, stage: str) -> None:
        """Called by the reading as it goes (in the models' thread)."""
        if self.cancelled:
            raise Cancelled()
        if stage in ("finding", "reading"):
            self.stage = stage

    def finish(self, stage: str, error: Optional[Dict] = None) -> None:
        self.stage = stage
        self.error = error
        self.finished = time.time()

    def public(self) -> Dict:
        out: Dict[str, Any] = {
            "id": self.id, "stage": self.stage, "filename": self.filename,
            "choice": self.choice, "labels": self.labels, "keep_photo": self.keep_photo,
            "started_at": int(self.created), "seconds": round((self.finished or time.time()) - self.created, 1),
        }
        if self.stage == "queued":
            out["ahead"] = sum(1 for j in _jobs.values()
                               if j is not self and j.stage in ("queued", "finding", "reading") and j.created < self.created)
        if self.error:
            out["error"] = self.error
        if self.stage == "done":
            out["reading_id"] = self.reading_id
            out["has_photo"] = self.has_photo
            out["result"] = self.result
        return out


_jobs: Dict[str, Job] = {}


# ── What main.py hands over ────────────────────────────────────────────────

async def _no_reader(raw, filename, selection, progress):  # pragma: no cover - replaced by main.py
    raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Reading is not available on this server right now.")


async def _no_translation(raw_characters, alternatives, line_groups, user):  # pragma: no cover
    raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Translation is not available on this server right now.")


async def _read_upload(file: UploadFile) -> bytes:
    data = await file.read(30 * 1024 * 1024 + 1)
    if len(data) > 30 * 1024 * 1024:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "The photo is too large.")
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The photo is empty. Choose it again.")
    return data


_hooks: Dict[str, Callable[..., Awaitable[Any]]] = {
    "read": _no_reader,            # (raw, filename, selection, progress) -> {"words": [...], "alternative_sentences": [...]}
    "translate": _no_translation,  # (raw_characters, alternatives, line_groups, user) -> the /refine-ai answer
    "read_photo": _read_upload,    # (UploadFile) -> bytes, refusing a photo too large (413) or empty (400)
}


def configure(**hooks: Callable[..., Awaitable[Any]]) -> None:
    for name, fn in hooks.items():
        if name not in _hooks:
            raise KeyError(name)
        _hooks[name] = fn


# ── The letters read, as the page shows them ───────────────────────────────

def letters(words: List[Dict]) -> Dict:
    """The letters in reading order, all together and line by line (as the page used to make them)."""
    def line_of(w):
        return w.get("line") if w.get("line") is not None else 1
    ordered = sorted(words or [], key=lambda w: (line_of(w), w.get("x") or 0))
    raw: List[str] = []
    by_line: Dict[int, List[str]] = {}
    for w in ordered:
        c = w.get("modern_tamil")
        if not c or c == "?":
            continue
        raw.append(c)
        by_line.setdefault(int(line_of(w)), []).append(c)
    return {"raw": raw, "lines": [{"line": n, "text": "".join(by_line[n])} for n in sorted(by_line)]}


def _text(v) -> str:
    return v.strip() if isinstance(v, str) else ""


def saved_fields(raw_text: str, refined: Optional[Dict]) -> Dict:
    """What goes into the account: the same fields the page saved itself before."""
    if not refined:
        return {"reading": raw_text, "modern_tamil": None, "meaning_ta": None, "english": None}
    meaning_en = _text(refined.get("plain_english")) or _text(refined.get("english_translation"))
    return {
        "reading": _text(refined.get("ai_refined_sentence")) or raw_text,
        "modern_tamil": _text(refined.get("modern_tamil_sentence")) or None,
        "meaning_ta": _text(refined.get("tamil_meaning")) or None,
        "english": meaning_en or None,
    }


def thumbnail(raw: bytes) -> Optional[bytes]:
    """A small JPEG of the photo, upright, without its camera details or location; None if it can't be made."""
    try:
        from PIL import Image, ImageOps
        with Image.open(io.BytesIO(raw)) as im:
            im = ImageOps.exif_transpose(im)
            im = im.convert("RGB")
            im.thumbnail((THUMB_SIDE, THUMB_SIDE))
            out = io.BytesIO()
            im.save(out, "JPEG", quality=74, optimize=True, progressive=True)
            return out.getvalue()
    except Exception:
        log.warning("A photo's small copy could not be made.", exc_info=True)
        return None


def _save(job: Job, fields: Dict, photo: Optional[bytes]) -> int:
    with db_lock, connect() as conn:
        cur = conn.execute(
            "INSERT INTO readings (user_id, created_at, filename, reading, modern_tamil, meaning_ta, english, photo) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (job.user_id, now_iso(), job.filename, fields["reading"], fields["modern_tamil"],
             fields["meaning_ta"], fields["english"], photo),
        )
        return cur.lastrowid


def _status_error(exc: HTTPException) -> Dict:
    return {"status": exc.status_code, "detail": exc.detail if isinstance(exc.detail, str) else "The reading failed."}


# ── One reading, start to end ──────────────────────────────────────────────

async def _run(job: Job, raw: bytes, selection: Optional[Dict], user: Dict) -> None:
    started = time.perf_counter()
    try:
        # 1-2. the letters: found, then read (the models report each step)
        waited = 0.0
        while True:
            try:
                answer = await _hooks["read"](raw, job.filename, selection, job.progress)
                break
            except HTTPException as exc:
                # the models' queue is full (other readings, or lines being found):
                # still waiting for its turn, so wait a little longer
                if exc.status_code == 503 and job.stage == "queued" and waited < BUSY_WAIT and not job.cancelled:
                    await asyncio.sleep(3)
                    waited += 3
                    continue
                raise
        if job.cancelled:
            raise Cancelled()
        activity.reading_done(time.perf_counter() - started, ok=True)
        usage.add(user, "read")

        found = letters(answer.get("words") or [])
        if not found["raw"]:
            job.finish("error", {"status": 422, "code": "empty",
                                 "detail": "No characters could be found here."})
            return
        photo = await asyncio.to_thread(thumbnail, raw) if job.keep_photo else None
        raw = b""  # the photo is not needed any more

        # 3. the meaning, in Tamil and in English
        job.stage = "translating"
        alternatives = [a for a in (answer.get("alternative_sentences") or []) if isinstance(a, str)][:50]
        refined, refine_error = None, None
        try:
            refined = await _hooks["translate"](found["raw"][:4000], alternatives, found["lines"][:400], user)
        except HTTPException as exc:
            refine_error = _status_error(exc)
        except Exception:
            log.exception("A reading's translation failed")
            refine_error = {"status": 503, "detail": "Translation is busy right now."}
        if job.cancelled:
            raise Cancelled()

        raw_text = " ".join(found["raw"])
        job.reading_id = await asyncio.to_thread(_save, job, saved_fields(raw_text, refined), photo)
        job.has_photo = photo is not None
        job.result = {"raw": raw_text, "lines": found["lines"], "alternatives": alternatives,
                      "refined": refined, "refine_error": refine_error}
        job.finish("done")
    except Cancelled:
        job.finish("cancelled")
    except HTTPException as exc:
        job.finish("error", _status_error(exc))
    except Exception:
        log.exception("A reading failed")
        activity.reading_done(time.perf_counter() - started, ok=False)
        job.finish("error", {"status": 500, "detail": "The inscription could not be read."})


def _forget_old() -> None:
    now = time.time()
    for jid in [j.id for j in _jobs.values() if j.finished and now - j.finished > KEEP_FINISHED]:
        _jobs.pop(jid, None)
    if len(_jobs) > MAX_KEPT:
        done = sorted((j for j in _jobs.values() if j.finished), key=lambda j: j.finished)
        for j in done[: len(_jobs) - MAX_KEPT]:
            _jobs.pop(j.id, None)


def _parse_selection(selection_json: Optional[str]) -> Optional[Dict]:
    if not selection_json:
        return None
    try:
        selection = json.loads(selection_json)
    except ValueError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The selection could not be read.")
    if not isinstance(selection, dict) or not (selection.get("lines") or selection.get("regions")):
        return None
    return selection


def _parse_labels(labels_json: Optional[str]) -> Optional[List[int]]:
    try:
        labels = json.loads(labels_json) if labels_json else None
    except ValueError:
        return None
    if not isinstance(labels, list):
        return None
    return [int(x) for x in labels[:400] if isinstance(x, (int, float))]


def active_count() -> int:
    return sum(1 for j in _jobs.values() if j.stage in ACTIVE)


def build_router(current_user) -> APIRouter:
    router = APIRouter(prefix="/reading-jobs", tags=["reading jobs"])

    def own(job_id: str, user: Dict) -> Job:
        job = _jobs.get(job_id)
        if not job or job.user_id != user["id"]:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "This reading is no longer under way.")
        return job

    @router.post("")
    async def start(file: UploadFile = File(...), selection_json: str = Form(None),
                    choice: str = Form("whole"), labels_json: str = Form(None),
                    keep_photo: str = Form("false"), user: Dict = Depends(current_user)):
        _forget_old()
        selection = _parse_selection(selection_json)
        mine = sum(1 for j in _jobs.values() if j.user_id == user["id"] and j.stage in ACTIVE)
        if mine >= PER_USER:
            raise HTTPException(status.HTTP_409_CONFLICT,
                                f"You have {mine} readings under way. When one has finished, start the next.")
        if active_count() >= QUEUE:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, BUSY, headers={"Retry-After": "30"})
        usage.check(user, "read")
        raw = await _hooks["read_photo"](file)
        job = Job(user, getattr(file, "filename", None), str(keep_photo).lower() in ("true", "1", "yes"),
                  choice if choice in ("whole", "lines", "regions") else "whole", _parse_labels(labels_json))
        _jobs[job.id] = job
        job.task = asyncio.create_task(_run(job, raw, selection, user))
        return job.public()

    @router.get("")
    def mine(user: Dict = Depends(current_user)):
        _forget_old()
        jobs = sorted((j for j in _jobs.values() if j.user_id == user["id"]), key=lambda j: j.created, reverse=True)
        return {"jobs": [j.public() for j in jobs]}

    @router.get("/{job_id}")
    def one(job_id: str, user: Dict = Depends(current_user)):
        return own(job_id, user).public()

    @router.delete("/{job_id}")
    def cancel(job_id: str, user: Dict = Depends(current_user)):
        """Stop a reading: what is not yet done is skipped, and nothing is saved."""
        job = own(job_id, user)
        if job.stage in ACTIVE:
            job.cancelled = True
            if job.stage == "queued" and job.task:
                job.task.cancel()
                job.finish("cancelled")
        return job.public()

    return router
