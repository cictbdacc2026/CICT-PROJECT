"""
meaning.py: the meaning of a reading, in everyday Tamil and in plain English,
always given and always in whole sentences.

The language model is asked (gemini_engine.py) for what the inscription says,
in both languages, as whole sentences, even when only a short stretch is
readable. This is the check that follows:

  · whole_sentences(): the strict pass. A sentence is dropped when it shows a
    break (…, a hanging hyphen, a stray bracket, a question mark), says only
    that something could not be read, holds the wrong script (Latin letters in
    the Tamil), or is a single word. A visitor never sees a cut word.
  · tidy(): the lenient pass, for when nothing whole is left: the break marks
    are taken out and the text is kept, ending with a full stop.
  · best_meaning(): the first source that gives whole sentences (the meaning
    itself, then the lines' own meanings, then the note on the inscription),
    or else the first that gives anything once tidied. So a translation that
    came back always has a meaning to show.

No side effects on import, so the tests can use it without the model's setup.
"""

import re
from typing import Any, Iterable, List

# signs that a sentence is broken off
_BREAK = re.compile(r"…|\.\.|[\[\]{}()<>?*_\\|—–]|(?:^|\s)-|-(?:\s|$)")
_LATIN = re.compile(r"[A-Za-z]")
# sentences that only say something could not be read: they are no meaning
_NOTHING = {
    "ta": ("தெரியவில்லை", "தெளிவில்லை", "தெளிவாக இல்லை", "புரியவில்லை", "முடியவில்லை", "இயலவில்லை",
           "சிதைந்துள்ளது", "சிதைந்துவிட்டது", "படிக்க இயலாது"),
    "en": ("could not be read", "cannot be read", "illegible", "not legible", "unreadable", "could not be understood",
           "cannot be understood", "is unclear", "are unclear", "not clear", "cannot be determined", "could not be determined"),
}
_END = re.compile(r"[.!?](?=\s|$)")


def _text(value: Any) -> str:
    if isinstance(value, list):
        value = " ".join(str(t) for t in value if isinstance(t, str))
    return value if isinstance(value, str) else ""


def _prepare(text: str, lang: str) -> str:
    if lang == "ta":
        text = re.sub(r"\([^()]*\)", " ", text)  # transliteration or notes in brackets
    text = text.replace("...", "…")
    text = " ".join(text.split())
    return re.sub(r"\s+([.,!?;:])", r"\1", text)


def _split(text: str) -> List[str]:
    """Sentences, each with its full stop. An initial such as கி.பி., பொ.ஆ.
    or A.D. (a short part before the stop) does not end a sentence."""
    parts, start = [], 0
    for m in _END.finditer(text):
        chunk = text[start:m.end()]
        words = chunk.split()
        if m.group() == "." and words and len(words[-1][:-1].split(".")[-1]) <= 2:
            continue
        parts.append(chunk.strip())
        start = m.end()
    rest = text[start:].strip()
    if rest:
        parts.append(rest)
    return parts


def _finish(sentences: Iterable[str]) -> str:
    kept: List[str] = []
    for s in sentences:
        if s and s[-1] not in ".!?":
            s += "."
        if s not in kept:
            kept.append(s)
    return " ".join(kept)


def whole_sentences(value: Any, lang: str = "ta") -> str:
    """The whole sentences of `value`, joined; "" when there are none."""
    text = _prepare(_text(value), lang)
    nothing = _NOTHING.get(lang, ())
    kept = []
    for s in _split(text):
        low = s.lower()
        probe = re.sub(r"\([^()]*\)", "", s)  # a gloss in brackets is no break; a stray bracket is
        if _BREAK.search(probe) or any(w in low for w in nothing):
            continue
        if lang == "ta" and _LATIN.search(s):
            continue
        if len(s.split()) < 2 or s[-1] in ",;:":
            continue
        kept.append(s)
    return _finish(kept)


def tidy(value: Any, lang: str = "ta") -> str:
    """`value` with its break marks taken out, ending with a full stop."""
    text = _text(value)
    if lang == "ta":
        text = re.sub(r"\([^()]*\)", " ", text)
        text = re.sub(r"[A-Za-z]+", " ", text)
    text = re.sub(r"\.{2,}|…|[\[\]{}()<>*_\\|]", " ", text)
    text = re.sub(r"\s[-—–/]+\s|\s[-—–]+|[-—–]+(?=\s|$)", " ", text)
    text = " ".join(text.split())
    text = re.sub(r"\s+([.,!?;:])", r"\1", text).strip(" ,;:")
    if len(text.split()) < 2:
        return ""
    return _finish(_split(text))


def best_meaning(sources: Iterable[Any], lang: str = "ta") -> str:
    """The first source that gives whole sentences, else the first that gives
    anything once tidied, else ""."""
    sources = [s for s in sources if _text(s).strip()]
    for s in sources:
        out = whole_sentences(s, lang)
        if out:
            return out
    for s in sources:
        out = tidy(s, lang)
        if out:
            return out
    return ""


def complete_sentences(value: Any) -> str:
    """The whole sentences of a Tamil text (kept for earlier callers)."""
    return whole_sentences(value, "ta")
