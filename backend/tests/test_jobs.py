"""
Readings that carry on without the page (jobs.py), and what a reader can do
with saved readings: search them, name them, say where they are, keep notes,
and keep a small copy of the photo only when they ask. The models are never
loaded: the reading and the translation are stand-ins.
"""

import io
import threading
import time

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from PIL import Image

import auth
import db
import jobs
from guard import RequestGuard
from conftest import bearer, register

LETTERS = ["வ", "ட", "க", "ரை", "ய", "ர", "சு"]
REFINED = {
    "ai_refined_sentence": "வடகரை யரசு", "modern_tamil_sentence": "வடகரையில் அரசு",
    "tamil_meaning": "வடக்குக் கரையில் அரசனின் ஆட்சி இருந்தது.", "plain_english": "The king ruled on the northern bank.",
    "english_translation": "The king, on the northern bank.", "line_breakdown": [],
}


def words(letters=LETTERS, line=1):
    return [{"id": i + 1, "x": 100 + i * 60, "y": 140, "w": 50, "h": 60, "modern_tamil": c, "line": line}
            for i, c in enumerate(letters)]


class StandIns:
    """The reading and the translation, with a gate to hold the reading part-way."""

    def __init__(self):
        self.gate = threading.Event()
        self.gate.set()
        self.answer = {"words": words(), "alternative_sentences": ["வடகரை யரசுப"]}
        self.translation = REFINED
        self.translated = []

    async def read(self, raw, filename, selection, progress):
        import asyncio
        progress("finding")
        while not self.gate.is_set():
            await asyncio.sleep(0.01)
        progress("reading")
        return self.answer

    async def translate(self, raw, alternatives, lines, user):
        self.translated.append((raw, lines))
        if isinstance(self.translation, Exception):
            raise self.translation
        return self.translation


@pytest.fixture()
def stand():
    s = StandIns()
    jobs._jobs.clear()
    jobs.configure(read=s.read, translate=s.translate)
    yield s
    jobs._jobs.clear()


@pytest.fixture()
def client(tmp_path, monkeypatch, stand):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "test.db")
    db.init_db()
    app = FastAPI()
    app.include_router(auth.router)
    app.include_router(jobs.build_router(auth.current_user))
    app.add_middleware(RequestGuard, max_body=5 * 1024 * 1024, too_large="Too large.")
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


def photo(exif_gps=False, size=(1600, 1000)):
    im = Image.new("RGB", size, (156, 138, 112))
    out = io.BytesIO()
    if exif_gps:
        exif = Image.Exif()
        exif[0x010F] = "PhoneMaker"          # camera maker
        exif[0x8825] = {2: (12.0, 30.0, 0.0)}  # a location
        im.save(out, "JPEG", exif=exif.tobytes())
    else:
        im.save(out, "JPEG")
    return out.getvalue()


def start(client, token, keep_photo=False, **form):
    data = {"keep_photo": "true" if keep_photo else "false", **form}
    r = client.post("/reading-jobs", headers=bearer(token), data=data,
                    files={"file": ("stone.jpg", photo(exif_gps=keep_photo), "image/jpeg")})
    assert r.status_code == 200, r.text
    return r.json()


def wait(client, token, job_id, until=("done", "error", "cancelled"), seconds=5):
    end = time.time() + seconds
    while time.time() < end:
        r = client.get(f"/reading-jobs/{job_id}", headers=bearer(token))
        assert r.status_code == 200, r.text
        if r.json()["stage"] in until:
            return r.json()
        time.sleep(0.02)
    raise AssertionError(f"the job stayed at {r.json()['stage']}")


def readings(client, token, **params):
    r = client.get("/auth/readings", headers=bearer(token), params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_a_reading_runs_on_the_server_and_is_saved(client, stand):
    token = register(client)["token"]
    job = start(client, token, choice="lines", labels_json="[2, 3]")
    assert job["stage"] in ("queued", "finding", "reading", "translating", "done")
    assert job["labels"] == [2, 3] and job["choice"] == "lines"
    done = wait(client, token, job["id"])
    assert done["stage"] == "done", done
    res = done["result"]
    assert res["raw"] == " ".join(LETTERS)
    assert res["lines"] == [{"line": 1, "text": "".join(LETTERS)}]
    assert res["refined"]["tamil_meaning"] == REFINED["tamil_meaning"]
    assert res["refine_error"] is None
    assert stand.translated[0][0] == LETTERS
    saved = readings(client, token)["readings"]
    assert len(saved) == 1 and saved[0]["id"] == done["reading_id"]
    assert saved[0]["reading"] == "வடகரை யரசு"
    assert saved[0]["meaning_ta"] == REFINED["tamil_meaning"]
    assert saved[0]["english"] == REFINED["plain_english"]
    assert saved[0]["filename"] == "stone.jpg"
    assert saved[0]["has_photo"] is False  # nothing of the photo, unless asked
    with db.connect() as conn:
        assert conn.execute("SELECT photo FROM readings").fetchone()["photo"] is None


def test_the_letters_are_put_in_reading_order(client, stand):
    stand.answer = {"words": [
        {"x": 300, "modern_tamil": "ம", "line": 2}, {"x": 100, "modern_tamil": "அ", "line": 1},
        {"x": 100, "modern_tamil": "?", "line": 1}, {"x": 50, "modern_tamil": "க", "line": 2},
        {"x": 200, "modern_tamil": "ர", "line": None},
    ]}
    token = register(client)["token"]
    done = wait(client, token, start(client, token)["id"])
    assert done["result"]["raw"] == "அ ர க ம"
    assert done["result"]["lines"] == [{"line": 1, "text": "அர"}, {"line": 2, "text": "கம"}]


def test_the_stages_are_shown_and_a_reading_can_be_stopped(client, stand):
    stand.gate.clear()
    token = register(client)["token"]
    job = start(client, token)
    now = wait(client, token, job["id"], until=("finding",))
    assert now["stage"] == "finding"
    r = client.delete(f"/reading-jobs/{job['id']}", headers=bearer(token))
    assert r.status_code == 200
    stand.gate.set()
    done = wait(client, token, job["id"])
    assert done["stage"] == "cancelled"
    assert stand.translated == []                       # not translated
    assert readings(client, token)["readings"] == []    # nor saved


def test_a_failed_translation_still_keeps_the_letters(client, stand):
    stand.translation = HTTPException(429, "You have had 30 translations today.")
    token = register(client)["token"]
    done = wait(client, token, start(client, token)["id"])
    assert done["stage"] == "done"
    assert done["result"]["refined"] is None
    assert done["result"]["refine_error"]["status"] == 429
    saved = readings(client, token)["readings"][0]
    assert saved["reading"] == " ".join(LETTERS) and saved["meaning_ta"] is None
    # translated again later: the same reading takes the translation
    r = client.patch(f"/auth/readings/{saved['id']}", headers=bearer(token),
                     json={"reading": "வடகரை யரசு", "meaning_ta": "பொருள்", "english": "Meaning"})
    assert r.status_code == 200, r.text
    again = readings(client, token)["readings"]
    assert len(again) == 1 and again[0]["meaning_ta"] == "பொருள்" and again[0]["english"] == "Meaning"


def test_no_letters_is_an_error_and_nothing_is_saved(client, stand):
    stand.answer = {"words": [{"x": 1, "modern_tamil": "?", "line": 1}]}
    token = register(client)["token"]
    done = wait(client, token, start(client, token)["id"])
    assert done["stage"] == "error" and done["error"]["status"] == 422 and done["error"]["code"] == "empty"
    assert readings(client, token)["readings"] == []


def test_a_reading_that_fails_says_why(client, stand):
    async def broken(raw, filename, selection, progress):
        raise HTTPException(400, "This file could not be opened as a photo.")
    jobs.configure(read=broken)
    token = register(client)["token"]
    done = wait(client, token, start(client, token)["id"])
    assert done["error"] == {"status": 400, "detail": "This file could not be opened as a photo."}


def test_only_the_reader_sees_their_reading(client, stand):
    stand.gate.clear()
    meena = register(client)["token"]
    ravi = register(client, name="Ravi", email="ravi@example.test")["token"]
    job = start(client, meena)
    assert client.get(f"/reading-jobs/{job['id']}", headers=bearer(ravi)).status_code == 404
    assert client.delete(f"/reading-jobs/{job['id']}", headers=bearer(ravi)).status_code == 404
    assert client.get("/reading-jobs", headers=bearer(ravi)).json()["jobs"] == []
    assert [j["id"] for j in client.get("/reading-jobs", headers=bearer(meena)).json()["jobs"]] == [job["id"]]
    assert client.get(f"/reading-jobs/{job['id']}").status_code in (401, 403)
    stand.gate.set()
    wait(client, meena, job["id"])


def test_one_reader_has_three_readings_under_way_at_most(client, stand):
    stand.gate.clear()
    token = register(client)["token"]
    ids = [start(client, token)["id"] for _ in range(3)]
    r = client.post("/reading-jobs", headers=bearer(token), files={"file": ("s.jpg", photo(), "image/jpeg")})
    assert r.status_code == 409
    stand.gate.set()
    for i in ids:
        wait(client, token, i)
    assert len(readings(client, token)["readings"]) == 3
    assert client.get("/reading-jobs/x", headers=bearer(token)).headers["cache-control"] == "no-store"


def test_a_photo_is_kept_small_and_without_its_location_only_when_asked(client, stand):
    token = register(client)["token"]
    done = wait(client, token, start(client, token, keep_photo=True)["id"])
    assert done["has_photo"] is True
    rid = done["reading_id"]
    saved = readings(client, token)["readings"][0]
    assert saved["has_photo"] is True and "photo" not in saved
    r = client.get(f"/auth/readings/{rid}/photo", headers=bearer(token))
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
    im = Image.open(io.BytesIO(r.content))
    assert max(im.size) == 640
    assert not im.getexif()  # no camera details, no location
    # nobody else's
    ravi = register(client, name="Ravi", email="ravi@example.test")["token"]
    assert client.get(f"/auth/readings/{rid}/photo", headers=bearer(ravi)).status_code == 404
    # in the download of everything kept
    export = client.get("/auth/readings/export", headers=bearer(token)).json()
    assert export["readings"][0]["photo_jpeg_base64"]
    # deleted, the reading stays
    assert client.delete(f"/auth/readings/{rid}/photo", headers=bearer(token)).status_code == 200
    assert client.get(f"/auth/readings/{rid}/photo", headers=bearer(token)).status_code == 404
    assert readings(client, token)["readings"][0]["has_photo"] is False


def save(client, token, **fields):
    r = client.post("/auth/readings", headers=bearer(token), json=fields)
    assert r.status_code == 200, r.text
    return r.json()["id"]


def test_readings_are_named_placed_noted_and_found_again(client):
    token = register(client)["token"]
    a = save(client, token, filename="a.jpg", reading="கோயில் நிலம்", english="Temple land")
    b = save(client, token, filename="b.jpg", reading="வடகரை", english="Northern bank")
    r = client.patch(f"/auth/readings/{a}", headers=bearer(token),
                     json={"title": "  Gift of land ", "place": "Uthirakosamangai, Ramanathapuram", "notes": "West wall, third course"})
    assert r.status_code == 200, r.text
    assert r.json()["title"] == "Gift of land" and r.json()["notes"] == "West wall, third course"
    assert [x["id"] for x in readings(client, token, q="ramanathapuram")["readings"]] == [a]
    assert [x["id"] for x in readings(client, token, q="northern")["readings"]] == [b]
    assert [x["id"] for x in readings(client, token, q="வடகரை")["readings"]] == [b]
    assert [x["id"] for x in readings(client, token, q="west wall")["readings"]] == [a]
    assert readings(client, token, q="gift nowhere")["readings"] == []   # every word must match
    assert readings(client, token, q="%")["readings"] == []              # % is only a character
    # only the fields sent change; an empty one is cleared
    r = client.patch(f"/auth/readings/{a}", headers=bearer(token), json={"notes": ""})
    assert r.json()["notes"] is None and r.json()["title"] == "Gift of land"
    # nobody else's
    ravi = register(client, name="Ravi", email="ravi@example.test")["token"]
    assert client.patch(f"/auth/readings/{a}", headers=bearer(ravi), json={"title": "x"}).status_code == 404
    assert client.get(f"/auth/readings/{a}", headers=bearer(ravi)).status_code == 404
    assert readings(client, ravi, q="land")["readings"] == []
    assert client.get(f"/auth/readings/{a}", headers=bearer(token)).json()["place"].startswith("Uthirakosamangai")


def test_older_readings_come_a_page_at_a_time(client):
    token = register(client)["token"]
    ids = [save(client, token, reading=f"r{i}") for i in range(7)]
    first = readings(client, token, limit=3)
    assert [x["id"] for x in first["readings"]] == ids[::-1][:3] and first["more"] is True
    rest = readings(client, token, limit=3, before=first["readings"][-1]["id"])
    assert [x["id"] for x in rest["readings"]] == ids[::-1][3:6] and rest["more"] is True
    last = readings(client, token, limit=3, before=rest["readings"][-1]["id"])
    assert [x["id"] for x in last["readings"]] == ids[:1] and last["more"] is False
