"""The everyday-Tamil meaning keeps only whole, certain sentences (meaning.py)."""

from meaning import complete_sentences


def test_whole_sentences_are_kept():
    text = "இந்தக் கோயிலுக்கு ஒருவர் பொன் கொடுத்தார். அதைக் கொண்டு விளக்கு எரிக்க வேண்டும்."
    assert complete_sentences(text) == text


def test_cut_sentences_are_dropped():
    text = ("இந்தக் கோயிலுக்கு ஒருவர் பொன் கொடுத்தார். அரசனின் இருபதாவது ஆண்டில் … "
            "நிலம் ஊர்- மக்களுக்கு. இது ஒரு கொடையின் பதிவு.")
    assert complete_sentences(text) == "இந்தக் கோயிலுக்கு ஒருவர் பொன் கொடுத்தார். இது ஒரு கொடையின் பதிவு."
    assert complete_sentences("அரசன் ஆணையிட்டான்... மேலும்") == ""


def test_guesses_and_unreadable_parts_are_dropped():
    text = ("இது ஒருவேளை ஒரு கொடையாக இருக்கலாம். மீதிப் பகுதி சிதைந்துள்ளது. "
            "இதைப் படிக்க முடியவில்லை. பதினைந்து கழஞ்சு பொன் கொடுக்கப்பட்டது. யார் கொடுத்தார்?")
    assert complete_sentences(text) == "பதினைந்து கழஞ்சு பொன் கொடுக்கப்பட்டது."


def test_latin_letters_and_brackets():
    # a note in brackets goes; a sentence with Latin letters in it goes whole, not with a gap
    assert complete_sentences("அரசன் (Rajaraja) நிலம் கொடுத்தான்.") == "அரசன் நிலம் கொடுத்தான்."
    assert complete_sentences("This is a gift. ஊர் மக்கள் நிலம் கொடுத்தனர்.") == "ஊர் மக்கள் நிலம் கொடுத்தனர்."
    assert complete_sentences("அரசன் [நிலம்] கொடுத்தான்.") == ""
    assert complete_sentences("அரசன் (நிலம் கொடுத்தான்.") == ""


def test_initials_do_not_end_a_sentence():
    text = "கி.பி. 1012-ஆம் ஆண்டில் அரசன் இந்த ஆணையைத் தந்தான்."
    assert complete_sentences(text) == text
    assert complete_sentences("பொ.ஆ. 985 முதல் அவர் ஆட்சி செய்தார். கோயில் கட்டப்பட்டது.") == \
        "பொ.ஆ. 985 முதல் அவர் ஆட்சி செய்தார். கோயில் கட்டப்பட்டது."


def test_last_sentence_without_a_stop():
    assert complete_sentences("ஊர் மக்கள் நிலம் கொடுத்தனர்") == "ஊர் மக்கள் நிலம் கொடுத்தனர்."
    assert complete_sentences("ஊர் மக்கள் நிலம் கொடுத்தனர்,") == ""


def test_single_words_repeats_and_odd_input():
    assert complete_sentences("கொடை.") == ""
    assert complete_sentences("கோயில் கட்டப்பட்டது. கோயில் கட்டப்பட்டது.") == "கோயில் கட்டப்பட்டது."
    assert complete_sentences(["கோயில் கட்டப்பட்டது.", "நிலம் கொடுக்கப்பட்டது."]) == \
        "கோயில் கட்டப்பட்டது. நிலம் கொடுக்கப்பட்டது."
    assert complete_sentences(None) == ""
    assert complete_sentences({"x": 1}) == ""
    assert complete_sentences("   ") == ""
    assert complete_sentences("ஊர்   மக்கள் .  நிலம்  கொடுத்தனர் .") == "ஊர் மக்கள். நிலம் கொடுத்தனர்."
