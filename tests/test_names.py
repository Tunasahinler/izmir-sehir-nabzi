"""Readable product names (nabiz/names.py). No database needed."""
import pytest

from nabiz.names import NAMES, display_name, fold, normalize, turkish_upper


@pytest.mark.parametrize("raw, shown", [
    # The kind goes before the noun, as in everyday Turkish.
    ("KABAK TAZE", "Taze Kabak"),
    ("ÜZÜM SİYAH", "Siyah Üzüm"),
    ("SOĞAN KURU", "Kuru Soğan"),
    ("MUZ ITHAL", "İthal Muz"),
    # A place or a noun before the noun takes a suffix.
    ("ELMA AMASYA", "Amasya Elması"),
    ("DOMATES SERA", "Sera Domatesi"),
    ("KAVUN KIRKAĞAÇ", "Kırkağaç Kavunu"),
    # TDK writes these as one word.
    ("LAHANA KIRMIZI", "Kırmızılahana"),
    ("TURP SIYAH", "Karaturp"),
    ("SEMIZ OTU", "Semizotu"),
    # Missing Turkish letters and misspellings.
    ("CILEK", "Çilek"),
    ("VISNE", "Vişne"),
    ("Y.MAYDONOZ", "Maydanoz"),
    ("AVAKADO", "Avokado"),
    # Odd spacing in the municipality's names does not matter.
    ("BİBER ÇARLİSTON(DİĞER)", "Çarliston Biber (Diğer)"),
])
def test_produce_names(raw, shown):
    assert display_name(raw) == shown


@pytest.mark.parametrize("raw, shown", [
    ("HAMSI (DENİZ)", "Hamsi (Deniz)"),
    ("ISTAVRIT (DENİZ)", "İstavrit (Deniz)"),
    ("AHTOPOT (DENİZ)", "Ahtapot (Deniz)"),
    ("İSTAKOZ (DENİZ)", "Istakoz (Deniz)"),
    ("SAZAN ( TATLI )", "Sazan (Tatlısu)"),
    ("LEVREK ( KÜLTÜR )", "Levrek (Kültür)"),
    ("BAKALYARO(BÜYÜKBOY)", "Bakalyaro (Büyük Boy)"),
    # "Donuk" (frozen) is an adjective: it goes first, wherever the municipality put it.
    ("AHTAPOT(DONUK)", "Donuk Ahtapot"),
    ("MİDYE DONUK", "Donuk Midye"),
    ("DONUK HAMSİ", "Donuk Hamsi"),
    # A missing closing bracket is added.
    ("PALAMUT-TORİK (DENİZ", "Palamut-Torik (Deniz)"),
])
def test_fish_names(raw, shown):
    assert display_name(raw) == shown


def test_unknown_names_get_turkish_capitals():
    """A product that appears in a later bulletin is still shown tidily."""
    assert display_name("YENİ ÜRÜN") == "Yeni Ürün"
    assert display_name("ISPANAK") == "Ispanak"            # I stays dotless in Turkish


def test_every_listed_name_is_already_normalized():
    """A key with odd spacing would never match, because names are normalized first."""
    assert [k for k in NAMES if normalize(k) != k] == []


def test_fold_ignores_turkish_letters_and_case():
    assert fold("çilek") == fold("CILEK") == fold("Çilek") == "CILEK"
    assert len(fold("Şeftali İğdır")) == len("Şeftali İğdır")     # positions stay the same


def test_turkish_upper():
    assert turkish_upper("biber ılık") == "BİBER ILIK"
