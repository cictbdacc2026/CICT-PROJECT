"""
gemini_engine.py: the reading and translation of the letters read, by Google Gemini.

The model reconstructs each line (word division, old spelling, measures),
then gives the whole reading, a note on the inscription in Tamil and English,
and its meaning in everyday Tamil and plain English (meaning.py keeps that
in whole sentences). Uses GEMINI_API_KEY (Google AI Studio); without a key,
or when no model answers, it returns None and the visitor gets the letters.
"""

import os
import json
import logging
import time
import urllib.request
import urllib.error
import re
from typing import Any, List, Optional, Dict

from meaning import best_meaning, tidy

log = logging.getLogger("epigraphy.gemini")

# Attempt to load dotenv if available
try:
    from dotenv import load_dotenv
    # Load .env file from project root or backend folder
    env_backend = os.path.join(os.path.dirname(__file__), ".env")
    env_root = os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env")
    if os.path.exists(env_backend):
        load_dotenv(env_backend)
    elif os.path.exists(env_root):
        load_dotenv(env_root)
except ImportError:
    pass


def get_gemini_api_key() -> str:
    """Return GEMINI_API_KEY from environment or .env file."""
    return os.environ.get("GEMINI_API_KEY", "").strip()


def is_gemini_enabled() -> bool:
    """Return True if a valid GEMINI_API_KEY is configured."""
    return len(get_gemini_api_key()) > 5


# ── The request ─────────────────────────────────────────────────────────────
# The instructions go in as a system instruction, and the answer's shape as a
# response schema (the model then always returns these fields, as valid JSON).
# The fields are asked for in the order an epigraphist works: each line first,
# then the whole reading, the note on it, and last the meaning, so the meaning
# is written with the lines already understood. A model that refuses either
# part (HTTP 400) is asked again the older way: everything in one message,
# the shape described in words.

SYSTEM = """You are an expert Tamil epigraphist (கல்வெட்டியல் அறிஞர்) who reads Chola, Pandya and Pallava stone inscriptions, and a careful translator into everyday modern Tamil and plain English.

INPUT
The letters an optical reader found on a photograph of a temple inscription, line by line, sometimes with alternative readings. The reader makes mistakes: look-alike letters are confused (ன/ண/ந, ர/ற, ல/ள/ழ, க/ச, த/ட, ப/ம/ய, ை/ன), letters are dropped or doubled, the old script leaves out the dot (புள்ளி) on consonants, and there are no spaces between words.

WORK IN THIS ORDER
1. Reconstruct each line. Correct a letter only where epigraphic Tamil makes the correction clear. Keep the old spelling (குடுத்த, ஸ்ரீ, திருவுண்ணாழிகை) and put a space between words: 'செய்து குடுத்த திருப்பட்டம் ஒன்று பொன்', never 'செய்துகுடுத்ததிருப்பட்டம்'.
2. Understand it as an epigraphist: who acts, what is given or ordered, to whom, when (the regnal year), and in what measure.
3. Write the meaning for a present-day visitor, in Tamil and in English.

WHAT INSCRIPTIONS SAY
Gifts and land grants to temples, perpetual lamps (நந்தா விளக்கு) and the sheep, cows or gold given to keep them burning (சாவா மூவாப் பேராடு), temple duties, ornaments, orders of kings and of assemblies (சபையார், ஊரார், நாட்டார்), tax-free land (இறையிலி, தேவதானம்). Common words: ஸ்வஸ்திஸ்ரீ, கோ, ராஜகேசரி, பரகேசரி, திருமேனி, கழஞ்சு, மஞ்சாடி, காசு, கலம், நாழி, பதக்கு, வேலி, மா, குழி, ஆண்டு.

MEASURES AND NUMBERS
Never drop or convert them. 'இ ரு ப த ங் க ழ ஞ் ச ரை' is the gold weight இருபத்தைந்தரைக் கழஞ்சு (25½ kalanju), not a year. 'யா ண் டு இ ரு ப த' is ஆண்டு இருபது, the twentieth regnal year. Keep regnal years and weights apart.

LINES
A photograph shows only a stretch of each line of a long wall inscription, cut off at both edges, so Line 2 usually does not continue Line 1. Read each line on its own and never invent words to join two lines. Return exactly as many items in line_breakdown as there are input lines, in order.

SCRIPT
Tamil fields hold Tamil script only: no Latin letters, no transliteration, no brackets, no emojis. Numbers in the meanings may be digits.

THE MEANING: tamil_meaning and plain_english (what the visitor reads first)
- Always give a meaning. Say what the readable words tell, even when the stretch is short or partly unclear. Never leave these empty, and never write that nothing could be understood.
- tamil_meaning: everyday modern Tamil, as people speak and write today (எளிய, இன்றைய தமிழ்), in 1 to 4 short sentences. Put old words into modern ones: குடுத்த → கொடுத்த, நந்தா விளக்கு → அணையா விளக்கு; name a measure as a measure (கழஞ்சு என்ற பொன் எடை).
- plain_english: the same meaning in plain English, 1 to 4 short sentences, for a visitor who knows no Tamil.
- Every sentence is whole: complete words, ending with a full stop. No '…' or '...', no half words, no dashes marking breaks, no question marks. Where a line breaks off, say only what the words that are there tell ('Someone gave gold to the temple', never 'gave gold …').
- Where the purpose is likely but not certain, say so in a whole sentence: 'இது கோயிலுக்கு அளித்த ஒரு கொடையைப் பற்றியது போலத் தெரிகிறது.' / 'It seems to record a gift to the temple.'

THE OTHER FIELDS
- full_sentence: the reconstructed Tamil of all the lines, in order.
- english_translation: a faithful English translation, the lines in order, separated by ' / '.
- context_tamil and context_english: the same 2 or 3 sentences in each language: what kind of record this is (a gift, an order, a list of ornaments), the period or dynasty if the words show it, and that the photograph shows part of a longer text.
- line_breakdown, for each line: epigraphic_text (that line's reconstructed Tamil), modern_meaning (that line in modern Tamil), english_translation (that line in English), historical_note (1 or 2 sentences), word_breakdown (each word: word, ancient_word if spelled differently, meaning in modern Tamil, english_meaning).
"""

_FIELDS_IN_WORDS = """Return one JSON object with these fields, in this order:
{"line_breakdown": [{"line_num": 1, "epigraphic_text": "", "modern_meaning": "", "english_translation": "", "historical_note": "", "word_breakdown": [{"word": "", "ancient_word": "", "meaning": "", "english_meaning": ""}]}],
 "full_sentence": "", "english_translation": "", "context_tamil": "", "context_english": "", "tamil_meaning": "", "plain_english": ""}"""

_STR = {"type": "STRING"}
_WORD = {"type": "OBJECT", "properties": {"word": _STR, "ancient_word": _STR, "meaning": _STR, "english_meaning": _STR},
         "required": ["word", "meaning", "english_meaning"]}
_LINE = {"type": "OBJECT",
         "properties": {"line_num": {"type": "INTEGER"}, "epigraphic_text": _STR, "modern_meaning": _STR,
                        "english_translation": _STR, "historical_note": _STR,
                        "word_breakdown": {"type": "ARRAY", "items": _WORD}},
         "required": ["line_num", "epigraphic_text", "modern_meaning", "english_translation"],
         "propertyOrdering": ["line_num", "epigraphic_text", "modern_meaning", "english_translation", "historical_note", "word_breakdown"]}
_ORDER = ["line_breakdown", "full_sentence", "english_translation", "context_tamil", "context_english", "tamil_meaning", "plain_english"]
SCHEMA = {"type": "OBJECT",
          "properties": {"line_breakdown": {"type": "ARRAY", "items": _LINE}, "full_sentence": _STR, "english_translation": _STR,
                         "context_tamil": _STR, "context_english": _STR, "tamil_meaning": _STR, "plain_english": _STR},
          "required": _ORDER, "propertyOrdering": _ORDER}


def fresh_key() -> str:
    """The key, read again from backend/.env when there is one (a changed key
    or model needs no restart); "" when there is none."""
    key = get_gemini_api_key()
    if not key:
        return ""
    env_file = os.path.join(os.path.dirname(__file__), ".env")
    if os.path.exists(env_file):
        with open(env_file, "r", encoding="utf-8") as f:
            for line in f:
                if line.startswith("GEMINI_API_KEY="):
                    key = line.split("=", 1)[1].strip()
                elif line.startswith("GEMINI_MODEL="):
                    os.environ["GEMINI_MODEL"] = line.split("=", 1)[1].strip()
    return key


def build_prompt(raw_text: str, line_groups: Optional[List[Dict]], variations: Optional[List[str]]) -> str:
    """The reading itself: the letters of each line, and the alternatives."""
    lines = [lg for lg in (line_groups or []) if isinstance(lg, dict)]
    n = len(lines) or 1
    parts = []
    if lines:
        parts.append(f"The photograph has {n} line(s) of text:")
        parts += [f'Line {lg.get("line", i + 1)}: "{str(lg.get("text", "")).strip()}"' for i, lg in enumerate(lines)]
    parts.append(f'All the letters, in reading order: "{raw_text}"')
    if variations:
        parts.append("Other ways the letters may read (alternatives from the reader):")
        parts += [f"- {v}" for v in variations[:30]]
    parts.append(f"Return exactly {n} item(s) in line_breakdown. Give tamil_meaning and plain_english as whole sentences; never leave them empty.")
    return "\n".join(parts)


def build_payload(prompt: str, structured: bool = True) -> Dict:
    """The request body: with a system instruction and a response schema, or
    (structured=False) everything in one message, for a model that refuses them."""
    config = {"temperature": 0.2, "responseMimeType": "application/json"}
    if structured:
        return {"systemInstruction": {"parts": [{"text": SYSTEM}]},
                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                "generationConfig": {**config, "responseSchema": SCHEMA}}
    return {"contents": [{"role": "user", "parts": [{"text": SYSTEM + "\n" + _FIELDS_IN_WORDS + "\n\n" + prompt}]}],
            "generationConfig": config}


def _tamil_only(text: Any) -> str:
    text = re.sub(r"\([^)]*\)", "", text if isinstance(text, str) else "")
    return " ".join(re.sub(r"[a-zA-Z]", "", text).split()).strip()


def _as_sentences(parts) -> str:
    """Each part (a line's meaning) as a sentence of its own."""
    out = []
    for part in parts:
        part = str(part or "").strip()
        if part:
            part = part[0].upper() + part[1:]
            out.append(part if part[-1] in ".!?" else part + ".")
    return " ".join(out)


def clean_result(result: Dict, raw_text: str) -> Dict:
    """Tidy the model's answer: Tamil fields in Tamil script, and a meaning in
    both languages always, in whole sentences (meaning.py)."""
    if not isinstance(result, dict):
        return result
    lines = [l for l in result.get("line_breakdown") or [] if isinstance(l, dict)]
    result["line_breakdown"] = lines
    if isinstance(result.get("full_sentence"), str):
        result["full_sentence"] = _tamil_only(result["full_sentence"])
    if not result.get("full_sentence") and lines:
        result["full_sentence"] = " ".join(_tamil_only(l.get("epigraphic_text")) for l in lines).strip()
    if isinstance(result.get("modern_tamil_sentence"), str):
        result["modern_tamil_sentence"] = _tamil_only(result["modern_tamil_sentence"])
    # the note on the inscription, in both languages (older answers had one "meaning")
    context_ta = result.get("context_tamil") or result.get("meaning") or ""
    context_en = result.get("context_english") or result.get("english_meaning") or ""
    result["context_tamil"] = tidy(context_ta, "ta") if context_ta else ""
    result["context_english"] = tidy(context_en, "en") if context_en else ""
    line_ta = _as_sentences(l.get("modern_meaning") for l in lines)
    line_en = _as_sentences(l.get("english_translation") for l in lines)
    faithful = _as_sentences(str(result.get("english_translation") or "").split(" / "))
    result["tamil_meaning"] = best_meaning([result.get("tamil_meaning"), line_ta, context_ta], "ta")
    result["plain_english"] = best_meaning([result.get("plain_english"), faithful, line_en, context_en], "en")
    raw_clean = raw_text.replace(" ", "")
    if len(raw_clean) <= 7 and result.get("word_breakdown"):
        kept = [w for w in result["word_breakdown"] if isinstance(w, dict) and any(c in raw_clean for c in str(w.get("word", "")))]
        if kept:
            result["word_breakdown"] = kept
            result["full_sentence"] = " ".join(str(w.get("word", "")).strip() for w in kept)
    return result


def gemini_epigraphic_refine(raw_characters: List[str], top_variations: Optional[List[str]] = None, line_groups: Optional[List[Dict]] = None) -> Optional[Dict]:
    """
    Word division, reading and translation of the letters read, by Google
    Gemini: each line, the whole reading, a note on it, and its meaning in
    everyday Tamil and plain English. None when no model answers.
    """
    key = fresh_key()
    if not key:
        return None

    raw_text = "".join(raw_characters).strip()
    if not raw_text:
        return None
    prompt = build_prompt(raw_text, line_groups, top_variations)

    models_to_try = [
        os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite").strip(),
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-flash-lite-latest",
        "gemini-3.5-flash",
        "gemini-flash-latest",
    ]
    models_to_try = list(dict.fromkeys(models_to_try))
    # When every model is busy (HTTP 503 "high demand"), wait briefly and go round once more.
    attempts = models_to_try + models_to_try
    structured = True

    attempt = 0
    while attempt < len(attempts):
        model_name = attempts[attempt]
        if attempt == len(models_to_try):
            log.info("All models busy; retrying after a short pause")
            time.sleep(2.5)
        # the key travels in a header, never in the address (addresses end up in logs)
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
        try:
            req = urllib.request.Request(
                url,
                data=json.dumps(build_payload(prompt, structured)).encode("utf-8"),
                headers={"Content-Type": "application/json", "x-goog-api-key": key},
                method="POST"
            )
            log.info("Sending the reading to %s", model_name)
            with urllib.request.urlopen(req, timeout=60) as response:
                res_data = json.loads(response.read().decode("utf-8"))

            candidates = res_data.get("candidates", [])
            if not candidates:
                attempt += 1
                continue
            parts = candidates[0].get("content", {}).get("parts", [])
            text_content = "".join(p.get("text", "") for p in parts if not p.get("thought")).strip()
            if not text_content:
                log.warning("%s returned an empty reply; trying the next model", model_name)
                attempt += 1
                continue
            json_match = re.search(r'\{.*\}', text_content, re.DOTALL)
            result = json.loads(json_match.group(0) if json_match else text_content)
            if not isinstance(result, dict):
                attempt += 1
                continue
            log.info("Translation received from %s", model_name)
            return clean_result(result, raw_text)
        except urllib.error.HTTPError as e:
            if e.code == 400 and structured:
                # the model may not take a system instruction or a schema: ask it the older way
                log.warning("HTTP 400 on %s with the structured request; asking again without the schema", model_name)
                structured = False
                continue
            if e.code == 429:
                log.warning("Rate limit (429) on %s; trying the next model", model_name)
            elif e.code in (400, 401, 403):
                # Bad request / invalid or unauthorized key: other models will fail the same way
                log.error("HTTP %s on %s: %s (check the key)", e.code, model_name, e.reason)
                break
            else:
                log.warning("HTTP %s on %s: %s; trying the next model", e.code, model_name, e.reason)
        except Exception as e:
            log.warning("%s call failed (%s); trying the next model", model_name, type(e).__name__)
        attempt += 1

    log.warning("Gemini unavailable or rate-limited; the visitor gets the letters only")
    return None
