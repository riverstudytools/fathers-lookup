"""
printed_refs.py — find the Bible references a translator printed ('Isa. xxxiv. 4', '(1 Cor. ix. 19)', 'Ps. xlv. 6f.;
xlvi. 2', 'Ecclus. 3:21') in plain text, for texts that have no <scripRef> markup: Roger Pearse's Additional Texts
and the archive.org books. pearse_to_thml.py and archive_to_thml.py wrap each in a <scripRef> with CCEL's
parsed="|Book|ch|v|ch2|v2" (OSIS book codes), so import_ccel_thml.py indexes them like CCEL's own.

A match needs a known book name or abbreviation, a chapter within that book's chapter count, and a verse; a
chapter alone counts only in lower-case Roman numerals ('Jer. ii.'), as these translators print it. The Esdras
books are as in English Bibles: 1 Esdras (the Vulgate's 3 Esdras), 2 Esdras (4 Ezra).

    python3 printed_refs.py "as Isaiah says (Isa. xxxiv. 4; xl. 12), and Ecclus. 3:21"
"""
import re
import sys

# OSIS code -> (chapters, names as printed: abbreviations without their full stop, lower case)
BOOKS = {
    "Gen": (50, "genesis gen gn"), "Exod": (40, "exodus exod ex exo"), "Lev": (27, "leviticus lev"),
    "Num": (36, "numbers num numb"), "Deut": (34, "deuteronomy deut dt"), "Josh": (24, "joshua josh jos"),
    "Judg": (21, "judges judg jdg"), "Ruth": (4, "ruth"), "1Sam": (31, "1samuel 1sam 1sa 1kingdoms"),
    "2Sam": (24, "2samuel 2sam 2sa 2kingdoms"), "1Kgs": (22, "1kings 1kgs 1ki 1k 3kingdoms"),
    "2Kgs": (25, "2kings 2kgs 2ki 2k 4kingdoms"), "1Chr": (29, "1chronicles 1chron 1chr 1ch 1paralipomenon 1par"),
    "2Chr": (36, "2chronicles 2chron 2chr 2ch 2paralipomenon 2par"), "Ezra": (10, "ezra ezr"),
    "Neh": (13, "nehemiah neh"), "Esth": (16, "esther esth est"), "Job": (42, "job"),
    "Ps": (151, "psalm psalms ps pss psa psal"), "Prov": (31, "proverbs prov pr prv"),
    "Eccl": (12, "ecclesiastes eccl eccles ecc qoh"), "Song": (8, "song songs cant canticles cantic"),
    "Isa": (66, "isaiah isa is esaias esai"), "Jer": (52, "jeremiah jer jerem"), "Lam": (5, "lamentations lam"),
    "Ezek": (48, "ezekiel ezek ezech ez"), "Dan": (14, "daniel dan"), "Hos": (14, "hosea hos osee"),
    "Joel": (3, "joel"), "Amos": (9, "amos am"), "Obad": (1, "obadiah obad ob"), "Jonah": (4, "jonah jon"),
    "Mic": (7, "micah mic"), "Nah": (3, "nahum nah"), "Hab": (3, "habakkuk hab"), "Zeph": (3, "zephaniah zeph"),
    "Hag": (2, "haggai hag agg"), "Zech": (14, "zechariah zech zach zec"), "Mal": (4, "malachi mal"),
    "Tob": (14, "tobit tob tobias"), "Jdt": (16, "judith judith jdt"), "Wis": (19, "wisdom wisd wis sap"),
    "Sir": (51, "ecclesiasticus ecclus sirach sir"), "Bar": (6, "baruch bar"), "Sus": (1, "susanna sus"),
    "Bel": (1, "bel"), "1Macc": (16, "1maccabees 1macc 1mac"), "2Macc": (15, "2maccabees 2macc 2mac"),
    "1Esd": (9, "1esdras 1esdr 1esd 3esdras 3esdr 3esd"), "2Esd": (16, "2esdras 2esdr 2esd 4esdras 4esdr 4esd 4ezra"),
    "Matt": (28, "matthew matt mat mt"), "Mark": (16, "mark mk mar"), "Luke": (24, "luke lk luk"),
    "John": (21, "john jn joh jo"), "Acts": (28, "acts act"), "Rom": (16, "romans rom"),
    "1Cor": (16, "1corinthians 1cor 1co"), "2Cor": (13, "2corinthians 2cor 2co"), "Gal": (6, "galatians gal"),
    "Eph": (6, "ephesians eph"), "Phil": (4, "philippians phil php"), "Col": (4, "colossians col"),
    "1Thess": (5, "1thessalonians 1thess 1th"), "2Thess": (3, "2thessalonians 2thess 2th"),
    "1Tim": (6, "1timothy 1tim 1ti"), "2Tim": (4, "2timothy 2tim 2ti"), "Titus": (3, "titus tit"),
    "Phlm": (1, "philemon philem phlm"), "Heb": (13, "hebrews heb"), "Jas": (5, "james jas jam"),
    "1Pet": (5, "1peter 1pet 1pe"), "2Pet": (3, "2peter 2pet 2pe"), "1John": (5, "1john 1jn 1jo 1joh"),
    "2John": (1, "2john 2jn 2jo"), "3John": (1, "3john 3jn 3jo"), "Jude": (1, "jude"),
    "Rev": (22, "revelation revelations rev apoc apocalypse"),
}
NAMES = {n: osis for osis, (_, names) in BOOKS.items() for n in names.split()}
ONE_CHAPTER = {"Obad", "Phlm", "2John", "3John", "Jude", "Sus", "Bel"}
ORDINAL = {"1": "1", "i": "1", "first": "1", "2": "2", "ii": "2", "second": "2", "3": "3", "iii": "3",
           "third": "3", "4": "4", "iv": "4", "fourth": "4"}

NUM = r"(?:[1-4]|I{1,3}|IV|i{1,3}|iv|First|Second|Third|Fourth)"
VERSES = r"\d{1,3}(?:\s*[-–]\s*\d{1,3})?(?:\s*ff?\.?)?(?:\s*,\s*\d{1,3}(?:\s*[-–]\s*\d{1,3})?(?:\s*ff?\.?)?)*"
CHAP = r"(?:[ivxlc]{1,8}|[IVXLC]{1,8}|\d{1,3})"
REF_RE = re.compile(
    r"(?<![\w.])(?:(?P<num>" + NUM + r")\.?\s*)?(?:S(?:t|aint)?\.?\s+)?(?P<name>[A-Z][a-z]{1,13})\.?"
    r"(?:\s+of\s+(?:Songs|Solomon|Sirach|the\s+Dragon))?"
    r"\s*(?P<ch>" + CHAP + r")(?:(?:\.?\s*\(" + CHAP + r"\.?\)\s*|\.\s*|:\s*|,\s*)(?P<vs>" + VERSES + r"))?"
    r"(?P<dot>\.)?(?![\w])")   # 'Ps. lxxxix. (lxxxviii.) 30': the second number is the Greek Psalter's
MORE_RE = re.compile(r"\s*;\s*(?P<ch>" + CHAP + r")(?:\.\s*|:\s*|,\s*)(?P<vs>" + VERSES + r")(?![\w])")


def roman(s):
    vals = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100}
    s = s.lower()
    if not s or any(c not in vals for c in s):
        return None
    total = 0
    for a, b in zip(s, s[1:] + " "):
        total += -vals[a] if b != " " and vals[a] < vals[b] else vals[a]
    return total


def chapter(s):
    return int(s) if s.isdigit() else roman(s)


def book_of(num, name):
    key = (ORDINAL.get((num or "").lower(), "") + name.lower())
    return NAMES.get(key)


def parsed_for(osis, ch, vs):
    """CCEL's parsed= for one reference: '|Isa|34|4|0|0', one group per verse or range."""
    if not vs:
        return f"|{osis}|{ch}|0|0|0"
    groups = []
    for part in vs.split(","):
        nums = [int(x) for x in re.findall(r"\d+", part)]
        if not nums:
            continue
        v1, v2 = nums[0], (nums[1] if len(nums) > 1 else 0)
        groups.append(f"|{osis}|{ch}|{v1}|{ch if v2 else 0}|{v2}")
    return ";".join(groups)


def find_refs(text):
    """-> [(start, end, label as printed, parsed)] for each reference in text, in order. 'Isa. xxxiv. 4; xl. 12'
    gives two: the second keeps the book."""
    out = []
    pos = 0
    while True:
        m = REF_RE.search(text, pos)
        if not m:
            return out
        pos = m.end()
        osis = book_of(m.group("num"), m.group("name"))
        ch = chapter(m.group("ch")) if osis else None
        if not osis or not ch or ch > BOOKS[osis][0]:
            pos = m.start() + 1
            continue
        vs = m.group("vs")
        if not vs and not (re.fullmatch(r"[ivxlc]+", m.group("ch")) and m.group("dot")):
            pos = m.start() + 1   # a chapter alone only as 'Jer. ii.'
            continue
        if vs and max(int(x) for x in re.findall(r"\d+", vs)) > 200:
            continue
        end = m.end("vs") if vs else m.end("ch") + 1
        out.append((m.start(), end, text[m.start():end].strip(), parsed_for(osis, ch, vs)))
        while True:   # '; xl. 12' goes on in the same book
            mm = MORE_RE.match(text, end)
            if not mm:
                break
            c2 = chapter(mm.group("ch"))
            if not c2 or c2 > BOOKS[osis][0]:
                break
            s = mm.start("ch")
            out.append((s, mm.end("vs"), text[s:mm.end("vs")], parsed_for(osis, c2, mm.group("vs"))))
            end = mm.end("vs")
        pos = end


def wrap_scriprefs(root):
    """Wrap each printed reference in the <p> elements under root (an lxml element) in <scripRef passage parsed>.
    Text already inside a <scripRef> is left alone. Returns how many were wrapped."""
    from lxml import etree
    n = 0

    def slots(el):
        """el's text, then each child's own text (not a note's: its <p> are visited themselves) and its tail."""
        yield el, "text"
        for ch in el:
            if isinstance(ch.tag, str) and ch.tag not in ("pb", "note", "scripRef"):
                yield from slots(ch)
            yield ch, "tail"

    for p in list(root.iter("p")):
        for el, attr in list(slots(p)):
            text = getattr(el, attr)
            if not text:
                continue
            refs = find_refs(text)
            if not refs:
                continue
            parent, idx = (el, 0) if attr == "text" else (el.getparent(), el.getparent().index(el) + 1)
            setattr(el, attr, text[:refs[0][0]])
            for i, (s, e, label, parsed) in enumerate(refs):
                r = etree.Element("scripRef", passage=label, parsed=parsed)
                r.text = text[s:e]
                r.tail = text[e:refs[i + 1][0]] if i + 1 < len(refs) else text[e:]
                parent.insert(idx + i, r)
                n += 1
    return n


def mark_xml(xml):
    """The ThML document xml (a string) with its printed references wrapped in <scripRef>; and how many."""
    from lxml import etree
    root = etree.fromstring(xml.encode("utf-8"), etree.XMLParser(huge_tree=True))
    n = wrap_scriprefs(root.find("ThML.body"))
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + etree.tostring(root, encoding="unicode") + "\n", n


if __name__ == "__main__":
    for s, e, label, parsed in find_refs(" ".join(sys.argv[1:])):
        print(f"{label!r:40} {parsed}")
