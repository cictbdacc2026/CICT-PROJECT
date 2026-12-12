"""The translation request (gemini_engine.py): its shape, the retry for a model
that refuses the structured request, and the tidying of the answer. No call
leaves the machine, and backend/.env is not read."""

import io
import json
import sys
import types
import urllib.error

import pytest

# gemini_engine loads backend/.env through python-dotenv when it is imported:
# a stand-in keeps the real file out of the tests
_real_dotenv = sys.modules.get("dotenv")
sys.modules["dotenv"] = types.SimpleNamespace(load_dotenv=lambda *a, **k: None)
import gemini_engine  # noqa: E402
if _real_dotenv is not None:
    sys.modules["dotenv"] = _real_dotenv
else:
    del sys.modules["dotenv"]

LINES = [{"line": 1, "text": "வடகரையரசு"}, {"line": 2, "text": "கழஞ்சுபொன்"}]
ANSWER = {
    "line_breakdown": [
        {"line_num": 1, "epigraphic_text": "வடகரை யரசு (vadakarai)", "modern_meaning": "வடக்குக் கரையில் அரசு.", "english_translation": "On the northern bank, the king"},
        {"line_num": 2, "epigraphic_text": "கழஞ்சு பொன்", "modern_meaning": "கழஞ்சு பொன்.", "english_translation": "gold, in kalanju"},
    ],
    "full_sentence": "வடகரை யரசு கழஞ்சு பொன்",
    "english_translation": "On the northern bank, the king / gold, in kalanju",
    "context_tamil": "இது ஒரு கொடைக் கல்வெட்டின் பகுதி.",
    "context_english": "This is part of a record of a gift.",
    "tamil_meaning": "வடக்குக் கரையில் உள்ள கோயிலுக்கு அரசன் பொன் கொடுத்தான். அதன் எடை …",
    "plain_english": "The king gave gold to the temple on the northern bank.",
}


class Reply(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def reply(answer):
    body = {"candidates": [{"content": {"parts": [{"text": json.dumps(answer, ensure_ascii=False)}]}}]}
    return Reply(json.dumps(body).encode())


@pytest.fixture()
def no_env(monkeypatch):
    monkeypatch.setattr(gemini_engine, "fresh_key", lambda: "stand-in-key")


def test_the_request_has_its_instructions_and_answer_shape():
    prompt = gemini_engine.build_prompt("வடகரையரசுகழஞ்சுபொன்", LINES, ["வடகரை யரசு"])
    assert 'Line 1: "வடகரையரசு"' in prompt and "exactly 2 item(s)" in prompt
    body = gemini_engine.build_payload(prompt)
    assert "plain_english" in body["systemInstruction"]["parts"][0]["text"]
    schema = body["generationConfig"]["responseSchema"]
    assert schema["propertyOrdering"][0] == "line_breakdown"  # the lines first, the meaning last
    assert schema["propertyOrdering"][-2:] == ["tamil_meaning", "plain_english"]
    assert set(schema["required"]) >= {"tamil_meaning", "plain_english", "context_tamil", "context_english"}
    older = gemini_engine.build_payload(prompt, structured=False)
    assert "systemInstruction" not in older and "responseSchema" not in older["generationConfig"]
    assert "plain_english" in older["contents"][0]["parts"][0]["text"]


def test_the_answer_is_tidied(no_env, monkeypatch):
    sent = []
    monkeypatch.setattr(gemini_engine.urllib.request, "urlopen", lambda req, timeout=None: (sent.append(json.loads(req.data)), reply(ANSWER))[1])
    out = gemini_engine.gemini_epigraphic_refine(list("வடகரையரசுகழஞ்சுபொன்"), [], LINES)
    assert len(sent) == 1 and "responseSchema" in sent[0]["generationConfig"]
    assert out["tamil_meaning"] == "வடக்குக் கரையில் உள்ள கோயிலுக்கு அரசன் பொன் கொடுத்தான்."  # the cut sentence goes
    assert out["plain_english"] == "The king gave gold to the temple on the northern bank."
    assert out["context_tamil"] == "இது ஒரு கொடைக் கல்வெட்டின் பகுதி."
    assert out["full_sentence"] == "வடகரை யரசு கழஞ்சு பொன்"


def test_a_meaning_is_made_when_the_model_gives_none(no_env, monkeypatch):
    bare = {**ANSWER, "tamil_meaning": "", "plain_english": "… gave …"}
    monkeypatch.setattr(gemini_engine.urllib.request, "urlopen", lambda req, timeout=None: reply(bare))
    out = gemini_engine.gemini_epigraphic_refine(list("வடகரையரசு"), [], LINES)
    assert out["tamil_meaning"] == "வடக்குக் கரையில் அரசு. கழஞ்சு பொன்."  # from the lines' own meanings
    assert out["plain_english"] == "On the northern bank, the king. Gold, in kalanju."  # from the faithful translation, a line a sentence


def test_a_model_that_refuses_the_structured_request_is_asked_the_older_way(no_env, monkeypatch):
    sent = []

    def urlopen(req, timeout=None):
        body = json.loads(req.data)
        sent.append(body)
        if "responseSchema" in body["generationConfig"]:
            raise urllib.error.HTTPError(req.full_url, 400, "Bad Request", {}, None)
        return reply(ANSWER)

    monkeypatch.setattr(gemini_engine.urllib.request, "urlopen", urlopen)
    out = gemini_engine.gemini_epigraphic_refine(list("வடகரையரசு"), [], LINES)
    assert len(sent) == 2 and "systemInstruction" not in sent[1]
    assert out["plain_english"].startswith("The king gave gold")


def test_a_bad_key_stops_at_once(no_env, monkeypatch):
    calls = []

    def urlopen(req, timeout=None):
        calls.append(1)
        raise urllib.error.HTTPError(req.full_url, 403, "Forbidden", {}, None)

    monkeypatch.setattr(gemini_engine.urllib.request, "urlopen", urlopen)
    assert gemini_engine.gemini_epigraphic_refine(list("வடகரையரசு"), [], LINES) is None
    assert len(calls) == 1
