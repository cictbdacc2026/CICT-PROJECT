"""
meaning.py: keeps only whole, certain sentences of the everyday-Tamil meaning.

The language model is asked (gemini_engine.py) for what the inscription says,
in plain present-day Tamil, as complete sentences about what the stone surely
records. This is the check that follows. A sentence is dropped when it shows a
break (…, a hanging hyphen, a stray bracket), a guess (ஒருவேளை, இருக்கலாம்…),
Latin letters, or is a single word. What is left is whole sentences, or nothing:
a visitor never sees a cut word or half a meaning.

No side effects on import, so the tests can use it without the model's setup.
"""

import re
from typing import Any, List

# signs that a sentence is broken off or unsure
_BREAK = re.compile(r"…|\.\.|[\[\]{}()<>?*_/\\|—–]|(?:^|\s)-|-(?:\s|$)")
_LATIN = re.compile(r"[A-Za-z]")
# words that make a sentence a guess, or about what could not be read
_UNSURE = (
    "ஒருவேளை", "இருக்கலாம்", "இருக்கக்கூடும்", "தெரியவில்லை", "தெளிவில்லை", "தெளிவாக இல்லை",
    "புரியவில்லை", "முடியவில்லை", "இயலவில்லை", "சிதைந்", "உடைந்து", "விடுபட்ட",
)
_END = re.compile(r"[.!](?=\s|$)")


def _split(text: str) -> List[str]:
    """Sentences, each with its full stop. An initial such as கி.பி. or
    பொ.ஆ. (a short part before the stop) does not end a sentence."""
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


def complete_sentences(text: Any) -> str:
    """The whole, certain sentences of `text`, joined; "" when there are none."""
    if isinstance(text, list):
        text = " ".join(str(t) for t in text if isinstance(t, str))
    if not isinstance(text, str):
        return ""
    text = re.sub(r"\([^()]*\)", " ", text)  # transliteration or notes in brackets
    text = text.replace("...", "…")
    text = " ".join(text.split())
    text = re.sub(r"\s+([.,!;:])", r"\1", text)
    kept: List[str] = []
    for s in _split(text):
        if _BREAK.search(s) or _LATIN.search(s) or any(w in s for w in _UNSURE):
            continue
        if len(s.split()) < 2:
            continue
        if s[-1] in ",;:":
            continue  # stops mid-sentence
        if s[-1] not in ".!":
            s += "."
        if s not in kept:
            kept.append(s)
    return " ".join(kept)
