"""Readable Turkish names for market products.

The municipality writes product names like a stock list: the noun first, the kind after it, in
capitals and often without Turkish letters ("KABAK TAZE", "ÜZÜM SİYAH", "CILEK", "HAMSI (DENİZ)").
The database keeps these names as they come, so every day's bulletin still matches the same
product. The website shows display_name() instead: natural word order and spelling, checked
against the TDK dictionary (sozluk.gov.tr) in December 2026.
"""
import re

# Names the general rule below cannot get right: the kind goes before the noun ("Taze Kabak"),
# sometimes with a suffix ("Amasya Elması"), or TDK writes them as one word ("Kırmızılahana").
# Keys are the municipality's names after normalize().
NAMES = {
    # Fruit and vegetables
    "ARMUT AKÇA": "Akçaarmut",
    "ARMUT DEVECI": "Deveci Armudu",
    "ARMUT DİĞER": "Armut (Diğer)",
    "ARMUT S.MARIA": "Santa Maria Armut",
    "AVAKADO": "Avokado",
    "BADEM-ÇAĞLA": "Çağla Badem",
    "BARBUNYA TAZE": "Taze Barbunya",
    "BİBER CİN": "Cin Biber",
    "BİBER ÇARLİSTON": "Çarliston Biber",
    "BİBER ÇARLİSTON (İYİ TARIM)": "Çarliston Biber (İyi Tarım)",
    "BİBER ÇARLİSTON (DİĞER)": "Çarliston Biber (Diğer)",
    "BİBER DOLMA": "Dolmalık Biber",
    "BİBER KALİFORNİYA": "Kaliforniya Biberi",
    "BİBER KIL ACI": "Acı Kıl Biber",
    "BİBER KIRMIZI": "Kırmızıbiber",
    "BİBER KIRMIZI (TARLA)": "Kırmızıbiber (Tarla)",
    "BİBER KÖY (MAZO)": "Köy Biberi (Mazo)",
    "BİBER MEKSİKA": "Meksika Biberi",
    "BİBER SALÇALIK": "Salçalık Biber",
    "BİBER SİVRİ": "Sivri Biber",
    "BİBER SİVRİ (DİĞER)": "Sivri Biber (Diğer)",
    "BİBER ŞİLİ": "Şili Biberi",
    "BORULCE": "Börülce",
    "BROKOLI": "Brokoli",
    "CILEK": "Çilek",
    "DARI (ADET)": "Darı",
    "DENIZ BÖRÜLCESİ": "Deniz Börülcesi",
    "DOMATES (DİĞER)": "Domates (Diğer)",
    "DOMATES (KOKTEYL)": "Kokteyl Domates",
    "DOMATES AYAŞ": "Ayaş Domatesi",
    "DOMATES BEEF": "Beef Domates",
    "DOMATES BEEF (İYİ TARIM)": "Beef Domates (İyi Tarım)",
    "DOMATES CHERRY": "Çeri Domates",
    "DOMATES DİĞER (İYİ TARIM)": "Domates (Diğer, İyi Tarım)",
    "DOMATES PEMBE": "Pembe Domates",
    "DOMATES PEMBE (İYİ TARIM)": "Pembe Domates (İyi Tarım)",
    "DOMATES SALÇALIK (RİO)": "Salçalık Domates (Rio)",
    "DOMATES SALKIM": "Salkım Domates",
    "DOMATES SALKIM (İYİ TARIM)": "Salkım Domates (İyi Tarım)",
    "DOMATES SERA": "Sera Domatesi",
    "DOMATES TARLA": "Tarla Domatesi",
    "ELMA AMASYA": "Amasya Elması",
    "ELMA ARJANTİN": "Arjantin Elması",
    "ELMA DİĞER": "Elma (Diğer)",
    "ELMA FUJİ": "Fuji Elma",
    "ELMA GALA": "Gala Elma",
    "ELMA GOLDEN": "Golden Elma",
    "ELMA GSMİT": "Granny Smith Elma",
    "ELMA GSMIT (İYİ TARIM)": "Granny Smith Elma (İyi Tarım)",
    "ELMA STARKING": "Starking Elma",
    "ELMA STARKING (İTHAL)": "İthal Starking Elma",
    "ENGINAR": "Enginar",
    "ENGİNAR (CANAK)": "Çanak Enginar",
    "ERİK ANJELIKA": "Anjelika Erik",
    "ERİK CAN": "Can Eriği",
    "ERİK DİĞER": "Erik (Diğer)",
    "ERIK MURDUM": "Mürdüm Eriği",
    "ERİK PAPAZ": "Papaz Eriği",
    "FASULYE AYSE": "Ayşekadın Fasulye",
    "FASULYE CALI": "Çalı Fasulyesi",
    "FASULYE CİNO": "Cino Fasulye",
    "HAVUÇ BEYPAZARI": "Beypazarı Havucu",
    "HAVUÇ (TAKOZ)": "Takoz Havuç",
    "HINDISTAN CEVIZI": "Hindistan Cevizi",
    "INCIR": "İncir",
    "INCIR BEYAZ": "Beyaz İncir",
    "INCIR SİYAH": "Siyah İncir",
    "KABAK BAL": "Bal Kabağı",
    "KABAK TAZE": "Taze Kabak",
    "KAVUN DİĞER": "Kavun (Diğer)",
    "KAVUN DİĞER (İYİ TARIM)": "Kavun (Diğer, İyi Tarım)",
    "KAVUN KIRKAĞAÇ": "Kırkağaç Kavunu",
    "KAVUN SERA": "Sera Kavunu",
    "KAYISI IGDIR": "Iğdır Kayısısı",
    "KAYISI MALATYA": "Malatya Kayısısı",
    "KAYISI ŞEKERPARE": "Şekerpare Kayısı",
    "KAYISI TOKALI": "Tokalı Kayısı",
    "KEREVIZ": "Kereviz",
    "KIRAZ": "Kiraz",
    "KIRAZ SALIHLI": "Salihli Kirazı",
    "KIVI": "Kivi",
    "KIVI İTHAL": "İthal Kivi",
    "LAHANA BEYAZ": "Beyaz Lahana",
    "LAHANA BURUKSEL": "Brüksel Lahanası",
    "LAHANA KARA": "Karalahana",
    "LAHANA KIRMIZI": "Kırmızılahana",
    "LİMON DİĞER": "Limon (Diğer)",
    "LİMON LAMAS": "Lamas Limonu",
    "LİMON YENİ (MAYER)": "Mayer Limonu (Yeni)",
    "MANDALİNA DİĞER": "Mandalina (Diğer)",
    "MANDALİNA MURKOT": "Murkot Mandalina",
    "MANDALİNA SATSUMA": "Satsuma Mandalina",
    "MANTAR (İSTİRİDYE)": "İstiridye Mantarı",
    "MARUL AYSBERG": "Aysberg Marul",
    "MARUL KIVIRCIK": "Kıvırcık Marul",
    "MARUL LOLOROSSO": "Lolorosso Marul",
    "MUZ ITHAL": "İthal Muz",
    "MUZ YERLI": "Yerli Muz",
    "NEKTARIN BEYAZ": "Beyaz Nektarin",
    "NEKTARIN KIRMIZI": "Kırmızı Nektarin",
    "PATATES DİĞER": "Patates (Diğer)",
    "PATATES TAZE": "Taze Patates",
    "PATLICAN TOPAN": "Top Patlıcan",
    "PATLICAN UZUN": "Uzun Patlıcan",
    "PİTAHAYA": "Pitaya",
    "PORTAKAL DİĞER": "Portakal (Diğer)",
    "PORTAKAL FINIKE": "Finike Portakalı",
    "PORTAKAL SIKMALIK": "Sıkmalık Portakal",
    "PORTAKAL VALENCIA": "Valencia Portakal",
    "PORTAKAL WASHINGTON": "Washington Portakal",
    "SALATALIK ÇENGELKÖY": "Çengelköy Salatalığı",
    "SALATALIK DİĞER": "Salatalık (Diğer)",
    "SALATALIK KORNİŞON": "Kornişon Salatalık",
    "SALATALIK SİLOR": "Silor Salatalık",
    "SARIMSAK İTHAL": "İthal Sarımsak",
    "SARIMSAK KURU": "Kuru Sarımsak",
    "SARIMSAK TAZE": "Taze Sarımsak",
    "SEMIZ OTU": "Semizotu",
    "SOĞAN KIRMIZI": "Kırmızı Soğan",
    "SOĞAN KURU": "Kuru Soğan",
    "SOĞAN MOR": "Mor Soğan",
    "SOĞAN TAZE": "Taze Soğan",
    "ŞEFTALI": "Şeftali",
    "TURP DİĞER": "Turp (Diğer)",
    "TURP FINDIK": "Fındık Turp",
    "TURP KIRMIZI": "Kırmızıturp",
    "TURP SIYAH": "Karaturp",
    "ÜZÜM BEYAZ": "Beyaz Üzüm",
    "ÜZÜM KAVACIK": "Kavacık Üzümü",
    "ÜZÜM RED GLOBE": "Red Globe Üzüm",
    "ÜZÜM SİYAH": "Siyah Üzüm",
    "ÜZÜM SULTANİYE": "Sultaniye Üzümü",
    "VISNE": "Vişne",
    "Y.DEREOTU": "Dereotu",
    "Y.MAYDONOZ": "Maydanoz",
    "Y.NANE": "Nane",
    "Y.REYHAN": "Reyhan",
    "Y.ROKA": "Roka",
    "Y.TERE": "Tere",
    "YAPRAK SALAMURA": "Salamura Yaprak",
    "YAPRAK TAZE": "Taze Yaprak",
    "YERELMASI": "Yer Elması",
    # Fish
    "BARBUN KAYA (DONUK)": "Donuk Barbun (Kaya)",
    "DENİZ PATLICANI": "Denizpatlıcanı",
    "DİL (CANGIDEZ)": "Dil (Cangıdez)",
    "DONUK (KALAMAR)": "Donuk Kalamar",
    "İSTAVRİT (SARI KANAT)": "İstavrit (Sarıkanat)",
    "MASKO DENİZ": "Masko (Deniz)",
    "YAZILIORKINOS (DENİZ)": "Yazılı Orkinos (Deniz)",
}

# Single words the municipality spells without Turkish letters or differently from TDK.
WORDS = {
    "AHTOPOT": "Ahtapot",
    "ÇIPURA": "Çipura",
    "DIL": "Dil",
    "FANGRI": "Fangri",
    "HAMSI": "Hamsi",
    "ISKORPIT": "İskorpit",
    "İSTAKOZ": "Istakoz",
    "ISTAVRIT": "İstavrit",
    "ISTAVRİT": "İstavrit",
    "ITHAL": "İthal",
    "IZMARIT": "İzmarit",
    "KUPEZ": "Kupes",
    "MINEKOP": "Minekop",
    "ORKİNOZ": "Orkinos",
    "TIRSI": "Tirsi",
    "TOMBIK": "Tombik",
}

# What the words in brackets mean in the fish bulletin.
QUALIFIERS = {
    "BÜYÜKBOY": "Büyük Boy",
    "KÜÇÜKBOY": "Küçük Boy",
    "TATLI": "Tatlısu",
}


def turkish_upper(text: str) -> str:
    """'biber' -> 'BİBER'. Python's upper() would give 'BIBER', which does not match the data."""
    return text.replace("i", "İ").replace("ı", "I").upper()


def turkish_lower(text: str) -> str:
    return text.replace("İ", "i").replace("I", "ı").lower()


_FOLD = str.maketrans("ÇĞİÖŞÜÂÎÛ", "CGIOSUAIU")


def fold(text: str) -> str:
    """Upper case without Turkish letters, for searching: 'çilek', 'CILEK' and 'Çilek' all
    become 'CILEK'. Keeps every character in place (one in, one out)."""
    return turkish_upper(text).translate(_FOLD)


def normalize(raw: str) -> str:
    """One spacing for every name: 'ALABALIK ( TATLI )' and 'AHTAPOT(DONUK)' become
    'ALABALIK (TATLI)' and 'AHTAPOT (DONUK)'. Adds a missing closing bracket."""
    text = re.sub(r"\s*\(\s*", " (", raw.strip())
    text = re.sub(r"\s+\)", ")", text)
    text = re.sub(r"\s+", " ", text).strip()
    if text.count("(") > text.count(")"):
        text += ")"
    return text


def title_word(word: str) -> str:
    """'PALAMUT-TORİK' -> 'Palamut-Torik', 'ISPANAK' -> 'Ispanak' (Turkish rules for I and İ)."""
    lower = turkish_lower(word)
    return "-".join(turkish_upper(part[:1]) + part[1:] for part in lower.split("-"))


def _word(word: str) -> str:
    return WORDS.get(word) or title_word(word)


def display_name(raw: str) -> str:
    """The product's name as a person would write it: 'KABAK TAZE' -> 'Taze Kabak',
    'HAMSI (DENİZ)' -> 'Hamsi (Deniz)', 'AHTAPOT(DONUK)' -> 'Donuk Ahtapot'."""
    name = normalize(raw)
    if name in NAMES:
        return NAMES[name]

    # General rule: "NOUN WORDS (QUALIFIER)". "Donuk" (frozen) is an adjective, so it goes first.
    match = re.fullmatch(r"(.*?)(?: \((.*)\))?", name)
    words, qualifier = match.group(1).split(), match.group(2)
    frozen = qualifier == "DONUK" or "DONUK" in words
    words = [w for w in words if w != "DONUK"]
    if qualifier == "DONUK":
        qualifier = None

    parts = (["Donuk"] if frozen else []) + [_word(w) for w in words]
    shown = " ".join(parts)
    if qualifier:
        shown += f" ({QUALIFIERS.get(qualifier) or ' '.join(_word(w) for w in qualifier.split())})"
    return shown
