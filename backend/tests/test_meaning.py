"""The meaning, in everyday Tamil and plain English: whole sentences, and always
given when the translation came back (meaning.py)."""

from meaning import best_meaning, complete_sentences, tidy, whole_sentences


def test_whole_sentences_are_kept():
    text = "இந்தக் கோயிலுக்கு ஒருவர் பொன் கொடுத்தார். அதைக் கொண்டு விளக்கு எரிக்க வேண்டும்."
    assert whole_sentences(text) == text
    assert complete_sentences(text) == text


def test_cut_sentences_are_dropped():
    text = ("இந்தக் கோயிலுக்கு ஒருவர் பொன் கொடுத்தார். அரசனின் இருபதாவது ஆண்டில் … "
            "நிலம் ஊர்- மக்களுக்கு. இது ஒரு கொடையின் பதிவு.")
    assert whole_sentences(text) == "இந்தக் கோயிலுக்கு ஒருவர் பொன் கொடுத்தார். இது ஒரு கொடையின் பதிவு."
    assert whole_sentences("அரசன் ஆணையிட்டான்... மேலும்") == ""


def test_a_likely_meaning_is_kept_but_not_reading_failures():
    text = ("இது கோயிலுக்கு அளித்த கொடையைப் பற்றியது போலத் தெரிகிறது. இது ஒருவேளை விளக்குக்கான கொடையாக இருக்கலாம். "
            "மீதிப் பகுதியைப் படிக்க முடியவில்லை. யார் கொடுத்தார்?")
    assert whole_sentences(text) == ("இது கோயிலுக்கு அளித்த கொடையைப் பற்றியது போலத் தெரிகிறது. "
                                     "இது ஒருவேளை விளக்குக்கான கொடையாக இருக்கலாம்.")
    assert whole_sentences("Someone gave gold to the temple. The rest could not be read.", "en") == \
        "Someone gave gold to the temple."


def test_latin_letters_and_brackets():
    # a note in brackets goes; a Tamil sentence with Latin letters in it goes whole, not with a gap
    assert whole_sentences("அரசன் (Rajaraja) நிலம் கொடுத்தான்.") == "அரசன் நிலம் கொடுத்தான்."
    assert whole_sentences("This is a gift. ஊர் மக்கள் நிலம் கொடுத்தனர்.") == "ஊர் மக்கள் நிலம் கொடுத்தனர்."
    assert whole_sentences("அரசன் [நிலம்] கொடுத்தான்.") == ""
    # in English a gloss in brackets stays; a stray bracket is a break
    assert whole_sentences("He gave gold (25½ kalanju) to the temple.", "en") == "He gave gold (25½ kalanju) to the temple."
    assert whole_sentences("He gave gold (25½ kalanju to the temple.", "en") == ""


def test_initials_do_not_end_a_sentence():
    text = "கி.பி. 1012-ஆம் ஆண்டில் அரசன் இந்த ஆணையைத் தந்தான்."
    assert whole_sentences(text) == text
    assert whole_sentences("It was made in 1012 A.D. by the king. Gold was given.", "en") == \
        "It was made in 1012 A.D. by the king. Gold was given."


def test_last_sentence_and_odd_input():
    assert whole_sentences("ஊர் மக்கள் நிலம் கொடுத்தனர்") == "ஊர் மக்கள் நிலம் கொடுத்தனர்."
    assert whole_sentences("ஊர் மக்கள் நிலம் கொடுத்தனர்,") == ""
    assert whole_sentences("கொடை.") == ""
    assert whole_sentences("கோயில் கட்டப்பட்டது. கோயில் கட்டப்பட்டது.") == "கோயில் கட்டப்பட்டது."
    assert whole_sentences(["கோயில் கட்டப்பட்டது.", "நிலம் கொடுக்கப்பட்டது."]) == \
        "கோயில் கட்டப்பட்டது. நிலம் கொடுக்கப்பட்டது."
    assert whole_sentences(None) == "" and whole_sentences({"x": 1}) == "" and whole_sentences("   ") == ""


def test_tidy_takes_out_the_break_marks():
    assert tidy("அரசன் கோயிலுக்கு … பொன் கொடுத்த-") == "அரசன் கோயிலுக்கு பொன் கொடுத்த."
    assert tidy("On the northern bank … the king … gave gold", "en") == "On the northern bank the king gave gold."
    assert tidy("கொடை …") == ""


def test_best_meaning_always_gives_one():
    # the meaning itself when it is whole
    assert best_meaning(["கோயிலுக்குப் பொன் கொடுக்கப்பட்டது.", "வேறு."]) == "கோயிலுக்குப் பொன் கொடுக்கப்பட்டது."
    # else the next source that is whole (the lines' own meanings)
    assert best_meaning(["கொடுத்த …", "வடக்குக் கரையில் அரசன் இருந்தான்."]) == "வடக்குக் கரையில் அரசன் இருந்தான்."
    # else the first source, tidied
    assert best_meaning(["அரசன் … பொன் கொடுத்த", "", None]) == "அரசன் பொன் கொடுத்த."
    assert best_meaning(["", None]) == ""
