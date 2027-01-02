#!/usr/bin/env python3
"""
import_ccel_thml.py — import a CCEL ThML volume (ANF / NPNF) into fathers.sqlite.

Usage:
    python3 import_ccel_thml.py anf01.xml [--db fathers.sqlite] [--aliases work_aliases.json]
    python3 import_ccel_thml.py --set-eras [--db fathers.sqlite]   # each volume's era (ANF/NPNF) from the aliases file
    python3 import_ccel_thml.py --set-context [--db fathers.sqlite]   # each work's date and place from work_context.json

What it records:
  * every paragraph with the printed page it starts on, the page it ends on, and
    the character offsets of any page break that falls inside it
  * which division (work / book / chapter) and numbered section it belongs to
  * a `kind` for every paragraph so editorial material is never mistaken for the
    Father's own words:
        text       – the ancient author's text
        editorial  – introductory notes, elucidations, the volume preface, etc.
        note       – a footnote (translator's or American editor's); `bracketed`=1
                     when the whole note is in [square brackets] (Coxe's convention)
  * Scripture references (from <scripRef>), flagged when they come from a footnote
  * the printed subject-index page numbers (<index title="49">), kept only for checking

Re-running for the same volume replaces that volume's rows.
"""
import argparse
import json
import os
import re
import sqlite3
import sys
import unicodedata

from lxml import etree

CCEL = "https://ccel.org"

# ---------------------------------------------------------------- helpers

ROMAN = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100, "D": 500, "M": 1000}


def roman_to_int(s):
    s = s.upper()
    if not s or any(ch not in ROMAN for ch in s):
        return None
    total = 0
    for i, ch in enumerate(s):
        v = ROMAN[ch]
        if i + 1 < len(s) and ROMAN[s[i + 1]] > v:
            total -= v
        else:
            total += v
    return total


def normalize_search(s):
    """Same idea as River Bible's search index: lowercase, strip diacritics, fold final sigma."""
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = s.replace("ς", "σ").lower()
    s = s.replace("æ", "ae").replace("œ", "oe")
    return s


def slugify(s):
    s = normalize_search(s)
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def clean_ws(s):
    return re.sub(r"\s+", " ", s).strip()


CHAPTER_RE = re.compile(r"^(?:(?:Chap(?:ter)?\.?|Canon|Topic|Section)\s+)?([IVXLC]+)\s*(?:[.—\-:]|$)", re.I)   # 'Canon I.' (Peter of Alexandria)
BOOK_RE = re.compile(r"\bBook\s+([IVXLC]+)\b", re.I)
# a division that is only a book of its work: 'Book I', 'Book IV.' (ANF 2: Stromata, Instructor, To Autolycus)
BOOK_DIV_RE = re.compile(r"^(?:Book|Part|Homily|Version)\s+([IVXLC]+)(?:\.|$)", re.I)   # 'Part I.' (Methodius, Resurrection)   # also 'Book I. Wherein is described…' (ANF 3)
# Hermas: 'Vision Third.', 'Commandment Twelfth.', 'Similitude Ninth.'
ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
            "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth",
            "nineteenth", "twentieth", "twenty-first", "twenty-second"]
ORDINAL_TITLE_RE = re.compile(r"^(?:Vision|Commandment|Mandate|Similitude)\s+(" + "|".join(ORDINALS) + r")\b", re.I)
# Victorinus on the Apocalypse: 'From the first chapter', 'From the twenty-first and twenty-second chapters'
FROM_CHAPTER_RE = re.compile(r"^From the (" + "|".join(sorted(ORDINALS, key=len, reverse=True)) + r")\b.*\bchapters?$", re.I)
# a chapter given only as a heading inside the division: <h5>Chap. IV.</h5>
INLINE_CHAPTER_RE = re.compile(r"^(?:Chap(?:ter)?\.?|Caput)\s+([IVXLC]+)\.?(?:\s*[—–-].*)?$", re.I)
# a collection printed inside another work's division that is a work of its own
# ('Fragments of Clemens Alexandrinus', under the Stromata in ANF 2)
NESTED_WORK_RE = re.compile(r"^(?:Fragments\b|The Epitome of\b)", re.I)   # Lactantius's Epitome sits inside the Institutes
# a bare 'Appendix' division whose children are separate works (ANF 4: the pseudo-Tertullian poems)
APPENDIX_GROUP_RE = re.compile(r"^Appendix\.?$", re.I)
# a chapter given only as the paragraph's opening numeral: 'IV. May the Saviour…' (Who is the Rich Man)
LEAD_NUMERAL_RE = re.compile(r"^([IVXLC]+)\.\s+[A-Z“‘\"]")
# top-level back matter: printed subject indexes and CCEL's generated indexes
BACK_MATTER_RE = re.compile(r"^(?:Subject\s+)?Ind(?:ex|exes|ices)\b", re.I)
# a chapter heading printed as a paragraph of its own: 'Chapter II.—The Heathen Perverted Judgment…' (ANF 3)
CHAPTER_HEADING_PARA_RE = re.compile(r"^(?:Chapter\s+([IVXLC]+)\.?\s*(?:[—–-]|$|Argument\b)|([IVXLC]+)\.\s*[—–]|Preface\.?\s*(?:[—–-]|$)"
                                     r"|Epistle\s+([IVXLC]+)\.?$"     # 'Epistle LXII.' (Cyprian)
                                     r"|(?:Argument|Topic|Canon)\s+([IVXLC]+)\.?\s*(?:[—–]|$)"   # Gregory Thaumaturgus, Peter
                                     r"|Chap(?:ter|\.)\s+(\d{1,3})(?:\s*\(\d+\))?\.?\s*(?:[—–-]|$))")   # 'Chapter 1.', 'Chapter 1 (17).' (apocrypha)
# the translator's summary ('Argument.—The Roman Clergy Had Learnt…') or a collection's label ('Treatise I.')
EDITORIAL_PARA_RE = re.compile(r"^(?:Argument\.?\s*[—–]|(?:Balsamon|Zonaras|Aristenus)\s*\.\s|\[a\.\s?d\.\s|Treatise\s+[IVXLC]+\.?$|(?:First|Second|Third|Fourth|Fifth)\s+Book\.?$|Explication\.?$)")
# 'Book I.—Of the Divine Unity…' as a paragraph (ANF 4, the verse Against Marcion)
BOOK_HEADING_PARA_RE = re.compile(r"^(?:Book|Discourse)\s+([IVXLC]+)\.?\s*(?:[—–-]|$)")   # 'Discourse I.—Marcella.' (Methodius)
# 'Part I.—Of the Divine Unity.': a heading inside a book; not numbered
PART_HEADING_PARA_RE = re.compile(r"^Part\s+[IVXLC]+\.?\s*[—–]")
# '2. You begin by saying…': the paragraph number of a work with no chapter divisions (Origen's letters)
LEAD_ARABIC_RE = re.compile(r"^(\d{1,3})\.\s+\S")
# a paragraph that is only a numeral, 'I.', 'II.': numbers what follows (Caius, pseudo-Hippolytus)
BARE_NUMERAL_RE = re.compile(r"^([IVXLC]+)\.$")
# a source note in brackets: '(Preserved in Eusebius' Eccles. Hist., ii. 25.)', '(Author Uncertain.)'
BRACKET_NOTE_RE = re.compile(r"^\((?:Preserved|In the same|Author Uncertain|See |The translation|Translated|Extant in|Quoted)[^()]{0,150}\)\.?$")
# a printed rule ('————————————'): ends a work's title block (ANF 3)
RULE_PARA_RE = re.compile(r"^[—–\-_\s]+$")
# div1 titles that are not the author's name
DIV1_AUTHOR = {"the pastor of hermas": "Hermas"}
SECTION_RE = re.compile(r"^\s*(?:(\d{1,3})\.\s|\[(\d{1,3})(?:,\s*\d{1,3})*\]\s)")   # '3. …', or '[5] And after…' (Diatessaron)
# '1 But of the Jews…': a number with no point, counted only in divisions the volume settings name (bare_arabic_divs)
BARE_ARABIC_RE = re.compile(r"^(\d{1,3})\s+[A-Z“‘]")

EDITORIAL_TITLE_RE = re.compile(
    r"^(Introductory Note|Introductory Notice|Elucidation|Preface$|Title Page|Second Title Page|Note by the American Editor"
    r"|Introduction,? by the American Editor|Prefatory Not(?:e|ice)|Translator[’']s (?:Introduction|Introductory Notice|Biographical Notice|Preface|Note)|General Note|Note\.?$|Dr\.?\s+\w+[’']s?\s+Note|Additional Note|Postscript\.?$)",
    re.I,
)


# ---- NPNF ('typed' volumes): CCEL marks the structure with type= and n= on each division
# (<div3 type="Chapter" n="12">, <div2 type="Book" n="VIII">), so numbers come from there, not from titles.
TYPED_BOOK_TYPES = {"Book"}
TYPED_CHAPTER_TYPES = {"Chapter", "Letter", "Letters", "Sermon", "Tractate", "Homily", "Lecture", "Oration", "Dialogue",
                       "Epistle", "Hymn", "Demonstration", "Conference", "Canon", "Anathematism"}
TYPED_LETTER_TYPES = {"Letter", "Letters", "Epistle"}
# a sermon's, tractate's or psalm's heading lines run down to its first numbered paragraph ('1. I Have not…'):
# title, Scripture lesson, summary, the psalm's own title ('To the end, a psalm of David himself.')
TYPED_HEADED_TYPES = {"Sermon", "Tractate", "Homily", "Part", "Lecture", "Oration", "Demonstration"}
TYPED_RESTART_EXTRA = {"Extract"}   # with the book types and every chapter type but Chapter: section numbers start again
TYPED_PSALM_RE = re.compile(r"^Psalm\s+([IVXLC]+)\.?$")      # NPNF1 8: untyped 'Psalm LI' divisions
# translator's and editor's material: title pages, prefaces, introductions, arguments, Retractations extracts
TYPED_EDITORIAL_RE = re.compile(
    r"^(?:Title Page|Second Title Page|(?:Table of )?Contents|Credits|Prolegomena|Literature|Chief Events|Introduct|Argument"
    r"|Advertisement|Dedication|Extract from Augustin|Retractations|A Select Bibliography|Note on|The Opinion of"
    r"|(?:Editor|Translator)[’']s|Preface(?! to (?:the|his) Gospel)|Preliminary|Biographical|Index|Series Title"
    r"|Comparative Table|Excursus|Additional Notes?\b|Appendix|Appended Note|(?:General|Special|Historical|Introductory)\s+"
    r"(?:Prolegomena|Introduction|Note|Excursus|Dissertation|Essay)|Supplementary|Chronolog|Genealogical|Manuscripts"
    r"|Bibliograph|Warning to the Reader|Prefatory|Memoir|Testimonies|Life and (?:Writings|Works)|General Literature"
    r"|.{0,80}\(Notes\)\.?$|Editorial|List of|Summary\.?$|About This Book|Dates of|Works on|Epitome of)", re.I)
# the heading lines at the top of a chapter, letter, sermon…: 'Chapter 1.—…', 'Letter I.', 'Sermon II.', 'Psalm LI.'
TYPED_HEAD_RE = re.compile(
    r"^(?:(?:Chapter|Chap\.|Letters?|Epistle|Sermon|Tractate|Lecture|Homily|Psalm|Book|Part|Section|Extract)\s+(?:\d+|[IVXLC]+)\b"
    r"|Preface\.?\s*(?:[—–]|$)|(?:An?\s+)?(?:Homily|Treatise|Sermon|Discourse)\.?$)", re.I)
# the editor's argument before a homily (NPNF1 9's Statues: 'The Argument.' and a summary, however long)
TYPED_ARGUMENT_RE = re.compile(r"^(?:The\s+)?Argument\.?$", re.I)
# the Scripture a homily or commentary is on, as its own line: 'John i. 1', '2 Cor. i. 6, 7', 'Ephesians iv. 32 and
# v. 1, 2', 'Hebrews 1.1,2', 'Verse 1–3' (NPNF1 11–14); not 'Ver. 7. “And our hope…”', which is the commentary's
TYPED_SCRIPTURE_HEAD_RE = re.compile(
    r"^(?:(?:[123]\s)?[A-Z][a-z]+\.?(?:\s+of\s+Sol\.)?\s+(?:[IVXLC]+|[ivxlc]+|\d+)(?:[.:]\s*\d+"
    r"(?:[\d,;\s–—-]|\band\b|(?:[IVXLC]+|[ivxlc]+)\.\s*\d)*)?|Verses?\s+\d+(?:[\d,\s–—-]|\band\b)*)\.?$")
# a section number in brackets at the start of a paragraph: '[2.] This fisherman then…' (NPNF1 12, 14); section 1
# is the homily's start. 'Ver. 14. [3.] Then since…' too.
TYPED_BRACKET_RE = re.compile(r"^\s*(?:Ver(?:se)?s?\.\s*[\d,\s–-]+\.\s*)?\[(\d{1,3})\.\]\s")
# a line of the title block over a commentary ('Homilies of St. John Chrysostom, / Archbishop of Constantinople, /
# on the / epistle of St. Paul the apostle / to the / romans.')
TYPED_TITLE_BLOCK_RE = re.compile(
    r"^(?:(?:the\s+)?homilies(?:\s+of)?(?:\s+st\.?\s+john\s+chrysostom,?)?|of|on(?:\s+the)?|to(?:\s+the)?"
    r"|(?:st\.?|saint)\s+john\s+chrysostom,?|archbishop\s+of\s+constantinople,?"
    r"|(?:the\s+)?(?:first\s+|second\s+)?epistle\b.{0,50}|(?:the\s+)?gospel\b.{0,40}|[a-z]+(?:\s+[a-z]+)?\.)$", re.I)
TYPED_OWN_HEAD_RE = re.compile(r"^(Homily|Sermon|Tractate|Letter)\s+(\d+|[IVXLC]+)\.?$")
TYPED_BRACKET_INLINE_RE = re.compile(r"\S\s+\[(\d{1,3})\.\]\s")
TYPED_HEAD_WITH_TEXT_RE = re.compile(r"^Chap(?:ter|\.)\s+\S+?\.?\s*(?:\[[^\]]*\]\s*)?[—–]\s*(?:(\d{1,3})\.\s|[a-z])")   # 'Chapter 1.—1. Ye know…', 'Chap. VII.—but in those…'
# NPNF1 5 heads its chapters 'Chapter 5 [III.]' and 'Chapter II.—(1.)': the Benedictine chapter is the Roman
# numeral, the Arabic one (the division's n=) the Benedictine section (settings: "benedictine")
BENEDICTINE_HEAD_RE = re.compile(r"^Chapter\s+(?:\d+\s*\[([IVXLC]+)\.?\]|([IVXLC]+)\b)")
TYPED_MINOR_HEAD_RE = re.compile(
    r"^(?:\(\d+\.?\)\s.{0,200}|\[[^\]]{1,160}\]\.?(?:\s*(?:c\.\s*)?a\.\s?d\.\s*\d+\.?)?|\([^()]{0,200}\)\.?|On the \w+ Part of the Psalm\.?|The \w+ Part\.?|Delivered\b.{0,150}|Published\b.{0,150}|(?-i:[a-z]).{0,100}|.{0,80}\blib\.\s.{0,40}|(?-i:(?:[123]\s)?[A-Z][a-z]+\.?(?:\s+of\s+Sol\.)?\s+[IVXLC]+\.\s*\d).{0,60}|(?:First|Second|Third|Fourth|Fifth) Division\.?)$", re.I)
# a letter's opening salutation ('To Nebridius Augustin Sends Greeting.', 'From Maximus of Madaura to Augustin.')
TYPED_SALUTATION_RE = re.compile(r"^\[?(?:To|From)\s|\bSends?\s+(?:Greeting|Salutation)")
# the editor's note on a letter, however long: 'This letter, written in 394 to Alypius…', '[Hitherto the order…]'
TYPED_LETTER_NOTE_RE = re.compile(r"^(?:This letter|These letters|An? (?:short )?letter|The following letter|[a-z]|\[.*\]\.?$)", re.S)


def typed_num(s):
    s = (s or "").strip().rstrip(".")
    if s.isdigit():
        return int(s)
    return roman_to_int(s) if s else None


TYPED_TITLE_RE = re.compile(r"^(Book|Homily|Letter|Epistle|Chapter|Sermon|Tractate|Lecture|Oration|Dialogue|Conference"
                            r"|Discourse|Demonstration|Hymn|Canon)\s+(\d+|[IVXLC]+)\b[.:]?")


def text_without_notes(el):
    """An element's text, leaving out its footnotes."""
    out = [el.text or ""]
    for ch in el:
        if ch.tag != "note":
            out.append(text_without_notes(ch))
        out.append(ch.tail or "")
    return clean_ws("".join(out))


def typed_from_title(el):
    """(type, n) for a division CCEL left untyped, from its title: 'Book III', 'Homily XI on Acts iv. 23.'
    (NPNF1 9, 11). ('', None) if the title is not of that form."""
    title = clean_ws(el.get("title") or "")
    m = re.match(r"^§\s*(\d+)\b", title)
    if m:
        return "Section", int(m.group(1))   # '§14. He did wrong…' (NPNF2 5, Against Eunomius)
    m = TYPED_TITLE_RE.match(title)
    if not m or (m.group(1) not in ("Book", "Discourse", "Conference") and any(re.fullmatch(r"div\d", str(c.tag)) for c in el)):
        # a chapter titled only by its subject, whose first line prints the number: 'II. Why man appeared last…'
        # under the title 'Why man appeared last, after the creation.' (NPNF2 5, On the Making of Man)
        fp = el.find("p")
        if title and fp is not None and not any(re.fullmatch(r"div\d", str(c.tag)) for c in el):
            t = text_without_notes(fp)
            m = re.match(r"^([IVXLC]+)\.\s", t)
            k = lambda x: re.sub(r"[^a-z0-9]+", " ", normalize_search(x)).strip()
            rest = k(t[len(m.group(0)):]) if m else ""
            if m and (same_title(t, title) or (len(k(title)) >= 30 and rest.startswith(k(title)[:30]))) \
                    and t[len(m.group(0)):len(m.group(0)) + 1] in "ABCDEFGHIJKLMNOPQRSTUVWXYZ“\"‘'":
                return "Chapter", roman_to_int(m.group(1))
        return "", None
    return m.group(1), typed_num(m.group(2))


def typed_missing_n(el, typ):
    """A typed division without n= (three books and a chapter in NPNF1 4): the number its first paragraph prints
    ('Book III.'), or else one more than the previous division of the same type."""
    p = el.find("p")
    m = re.match(rf"^{typ}\s+(\d+|[IVXLC]+)\b", clean_ws("".join(p.itertext())) if p is not None else "")
    if m:
        return typed_num(m.group(1))
    # count on from the nearest earlier division of the type that has a number (n=, or its first paragraph's)
    prev, steps = el.getprevious(), 1
    while prev is not None:
        if prev.get("type") == typ:
            n = typed_num(prev.get("n"))
            if n is None:
                fp = prev.find("p")
                m = re.match(rf"^{typ}\s+(\d+|[IVXLC]+)\b", clean_ws("".join(fp.itertext())) if fp is not None else "")
                n = typed_num(m.group(1)) if m else None
            if n is not None:
                return n + steps
            steps += 1
        prev = prev.getprevious()
    return None


def parse_chapter(title):
    t = title.strip()
    if re.match(r"^Preface\b", t, re.I):
        return 0
    m = CHAPTER_RE.match(t)
    if m:
        return roman_to_int(m.group(1))
    m = ORDINAL_TITLE_RE.match(t) or FROM_CHAPTER_RE.match(t)
    if m:
        return ORDINALS.index(m.group(1).lower()) + 1
    return None


def work_title_from_div2(title):
    t = re.sub(r":\s*Book\s+[IVXLC]+\s*$", "", title, flags=re.I)
    t = re.sub(r"^Book\s+\w+\.?\s*[—–-]\s*", "", t, flags=re.I)   # 'Book First.—Visions' -> 'Visions'
    t = re.sub(r"(?<![.?!][A-Z])(?<!\bv)\.\s*$", "", t.strip())     # 'Apology.' -> 'Apology'
    return t.strip()


# ---------------------------------------------------------------- scripture

# CCEL's parsed="|Book|ch|v|ch2|v2" uses OSIS book codes; River Bible uses USFM codes.
OSIS_TO_USFM = {
    "Gen": "GEN", "Exod": "EXO", "Lev": "LEV", "Num": "NUM", "Deut": "DEU", "Josh": "JOS", "Judg": "JDG",
    "Ruth": "RUT", "1Sam": "1SA", "2Sam": "2SA", "1Kgs": "1KI", "2Kgs": "2KI", "1Chr": "1CH", "2Chr": "2CH",
    "Ezra": "EZR", "Neh": "NEH", "Esth": "EST", "Job": "JOB", "Ps": "PSA", "Prov": "PRO", "Eccl": "ECC",
    "Song": "SNG", "Isa": "ISA", "Jer": "JER", "Lam": "LAM", "Ezek": "EZK", "Dan": "DAN", "Hos": "HOS",
    "Joel": "JOL", "Amos": "AMO", "Obad": "OBA", "Jonah": "JON", "Mic": "MIC", "Nah": "NAM", "Hab": "HAB",
    "Zeph": "ZEP", "Hag": "HAG", "Zech": "ZEC", "Mal": "MAL",
    "Tob": "TOB", "Jdt": "JDT", "AddEsth": "ESG", "Wis": "WIS", "Sir": "SIR", "Bar": "BAR", "EpJer": "LJE",
    "PrAzar": "S3Y", "Sus": "SUS", "Bel": "BEL", "1Macc": "1MA", "2Macc": "2MA", "1Esd": "1ES", "2Esd": "2ES",
    "PrMan": "MAN",
    "Matt": "MAT", "Mark": "MRK", "Luke": "LUK", "John": "JHN", "Acts": "ACT", "Rom": "ROM", "1Cor": "1CO",
    "2Cor": "2CO", "Gal": "GAL", "Eph": "EPH", "Phil": "PHP", "Col": "COL", "1Thess": "1TH", "2Thess": "2TH",
    "1Tim": "1TI", "2Tim": "2TI", "Titus": "TIT", "Phlm": "PHM", "Heb": "HEB", "Jas": "JAS", "1Pet": "1PE",
    "2Pet": "2PE", "1John": "1JN", "2John": "2JN", "3John": "3JN", "Jude": "JUD", "Rev": "REV",
}
# for the few <scripRef> elements CCEL left unparsed, e.g. passage="Ps. 139. 7-10". The Esdras books are named
# as in English Bibles or by the Vulgate's numbers: 3 Esdras is 1 Esdras (Greek Esdras A), 4 Esdras is 2 Esdras.
# A bare 'Esdras' could be either: a volume's scripture_labels setting (work_aliases.json) names the book.
LABEL_BOOKS = {"ps": "Ps", "psa": "Ps", "psalm": "Ps", "psalms": "Ps", "gen": "Gen", "isa": "Isa",
               "matt": "Matt", "john": "John", "rom": "Rom", "susanna": "Sus",
               "1esd": "1Esd", "1esdr": "1Esd", "1esdras": "1Esd", "3esd": "1Esd", "3esdr": "1Esd", "3esdras": "1Esd",
               "2esd": "2Esd", "2esdr": "2Esd", "2esdras": "2Esd", "4esd": "2Esd", "4esdr": "2Esd", "4esdras": "2Esd"}
EZRA_CHAPTERS = 10   # CCEL parses 'Ezra xiv. 44' (the fourth book of Ezra) as Ezra: past chapter 10 it is 2 Esdras


def verse_key(ch, v):
    return ch * 1000 + v


def parse_scripref(parsed, label):
    """-> list of (osis_book, start_key, end_key); key = chapter*1000 + verse, verse 0 = whole chapter."""
    out = []
    for grp in (parsed or "").split(";"):
        f = grp.strip("|").split("|")
        if len(f) < 5 or not f[0]:
            continue
        book = f[0]
        c1, v1, c2, v2 = (int(x) if x.isdigit() else 0 for x in f[1:5])
        if not c1:
            out.append((book, 0, 999999))           # whole book
            continue
        start = verse_key(c1, v1)
        if v1 == 0:                                  # whole chapter(s)
            end = verse_key(c2 or c1, 999)
        elif c2 and v2:
            end = verse_key(c2, v2)
        elif c2 and not v2:
            end = verse_key(c1, c2) if c2 >= v1 else verse_key(c2, 999)  # same-chapter shorthand
        else:
            end = start
        if book == "Ezra" and c1 > EZRA_CHAPTERS:
            book = "2Esd"
        out.append((book, start, max(start, end)))
    if out or not label:
        return out
    m = re.match(r"^\s*([1-4]?\s?[A-Za-z]+)\.?\s+(\d+|[ivxlc]+)[.:,]?\s*(\d+)?((?:\s*[-–,]\s*\d+)*)", label, re.I)
    if m and m.group(1).lower().replace(" ", "") in LABEL_BOOKS:
        book = LABEL_BOOKS[m.group(1).lower().replace(" ", "")]
        ch = roman_to_int(m.group(2)) if not m.group(2).isdigit() else int(m.group(2))
        if not m.group(3):
            out.append((book, verse_key(ch, 0), verse_key(ch, 999)))
            return out
        # 'iv. 38-40', 'iv. 37, 41, 47': one passage for each verse or range
        for rng in (m.group(3) + m.group(4)).split(","):
            v = [int(x) for x in re.findall(r"\d+", rng)]
            if v:
                out.append((book, verse_key(ch, v[0]), verse_key(ch, max(v))))
    elif re.sub(r"\s+", "", label.lower()) in LABEL_BOOKS:   # 'Susanna', '1 Esdr'; not 'Rom.', a fragment of 'Rom. xiii. 1'
        out.append((LABEL_BOOKS[re.sub(r"\s+", "", label.lower())], 0, 999999))
    return out


QUOTE_PAIRS = {"”": "“", "’": "‘", '"': '"'}
COMPARE_RE = re.compile(r"\b(comp|cf|compare|comparing|see|vide)\b\.?", re.I)


def cited_snippet(text, anchor, max_len=300):
    """The words a citation marker applies to: the quotation just before the marker if there is
    one, otherwise the clause/sentence leading up to it."""
    before = text[:anchor]
    t = before.rstrip(" ,;:.!?)]")
    if t and t[-1] in QUOTE_PAIRS:
        open_q = QUOTE_PAIRS[t[-1]]
        start = t.rfind(open_q, 0, len(t) - 1)
        if start != -1 and len(t) - start <= 1500:
            return t[start:].strip(), "quotation"
    cut = max(before.rfind(ch, 0, len(before) - 1) for ch in ".;:?!")
    snippet = before[cut + 1:] if cut != -1 else before
    snippet = snippet.lstrip(" ”’\"),]").strip()
    if len(snippet) > max_len:
        snippet = "…" + snippet[-max_len:].lstrip()
    return snippet, "clause"


def note_relation(note_text, ref_offset, ref_texts):
    """How one Scripture reference in a footnote relates to the passage, judged from the words
    that come before it in the note:
        reference – nothing but other citations precede it ('Rom. ix. 10–13; Gen. xxv. 23',
                    'Jer. ix. 2. [editor's remark]'): the Father is quoting or alluding here
        compare   – introduced by Comp. / cf. / See
        other     – mentioned inside a longer remark by the translator or editor"""
    prefix = note_text[:ref_offset]
    if COMPARE_RE.search(prefix):
        return "compare"
    for t in ref_texts:
        prefix = prefix.replace(t, " ")
    residue = re.sub(r"\b(?:and|also|etc|ff|ver|vers|ch|chap|LXX|St|S)\b|[\W\d_]", "", prefix)
    return "reference" if len(residue) <= 2 else "other"


# ---------------------------------------------------------------- schema

SCHEMA = """
CREATE TABLE IF NOT EXISTS volumes (
    vol_id      TEXT PRIMARY KEY,      -- 'anf01'
    series      TEXT NOT NULL,         -- 'ANF', 'NPNF1', 'NPNF2', 'Pearse' (Roger Pearse's Additional Texts), 'Archive' (books scanned at archive.org), 'Web' (transcribed on other websites)
    vol_num     INTEGER NOT NULL,
    title       TEXT,
    ccel_base   TEXT NOT NULL,         -- 'https://ccel.org/ccel/schaff/anf01'; for a Pearse volume, its page on tertullian.org
    label       TEXT,                  -- how a citation names the volume when not '<series> <vol_num>': 'Crafer 1919'
    era         TEXT                   -- 'ANF' (written before the Council of Nicaea, 325) or 'NPNF' (after it): see volume_era()
);
CREATE TABLE IF NOT EXISTS works (
    work_id     INTEGER PRIMARY KEY,
    vol_id      TEXT NOT NULL,
    slug        TEXT NOT NULL,         -- 'against-heresies'
    author      TEXT,                  -- 'Irenaeus'
    title       TEXT NOT NULL,
    editorial   INTEGER NOT NULL DEFAULT 0,
    first_page  TEXT, last_page TEXT,
    UNIQUE (vol_id, slug)
);
CREATE TABLE IF NOT EXISTS work_authorship (   -- works whose authorship is spurious, disputed or pseudepigraphal
    work_id     INTEGER PRIMARY KEY,
    status      TEXT NOT NULL,         -- spurious | pseudepigraphal | misattributed | disputed | anonymous | mixed | revised
    note        TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_context (     -- when and where a work was written, roughly (work_context.json)
    work_id         INTEGER PRIMARY KEY,
    year_from       INTEGER,               -- years AD, BC negative: the range it was written in
    year_to         INTEGER,
    date_uncertain  INTEGER NOT NULL DEFAULT 0,   -- the dating is seriously disputed
    place           TEXT,                  -- 'Carthage', 'Antioch; Constantinople' (moved, or more than one proposed)
    region          TEXT,                  -- 'North Africa', 'Syria; Constantinople'
    place_uncertain INTEGER NOT NULL DEFAULT 0,   -- the place is proposed, not known
    note            TEXT
);
CREATE TABLE IF NOT EXISTS work_notes (       -- a note every lookup of the work carries (numbering that differs from modern editions)
    work_id     INTEGER PRIMARY KEY,
    note        TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chapter_notes (    -- a note a lookup of one chapter carries (text CCEL lost there)
    work_id     INTEGER NOT NULL,
    chapter     INTEGER NOT NULL,
    note        TEXT NOT NULL,
    PRIMARY KEY (work_id, chapter)
);
CREATE TABLE IF NOT EXISTS chapter_numbers (  -- another numbering of a work's chapters, used by the aliases that cite it
    work_id     INTEGER NOT NULL,
    scheme      TEXT NOT NULL,         -- 'ben' (Benedictine sermon numbers), 'lxx' (Greek and Latin psalm numbers)
    number      INTEGER NOT NULL,      -- the chapter's number in that scheme: Serm. 52, En. Ps. 50
    chapter     INTEGER NOT NULL,      -- paragraphs.chapter: NPNF's Sermon 2, Psalm 51
    PRIMARY KEY (work_id, scheme, number, chapter)
);
CREATE TABLE IF NOT EXISTS work_aliases (
    alias_norm  TEXT NOT NULL,         -- normalized: 'adv haer'
    work_id     INTEGER NOT NULL,
    numbering   TEXT,                  -- a chapter_numbers scheme: this alias cites the work by that numbering ('en ps')
    PRIMARY KEY (alias_norm, work_id)
);
CREATE TABLE IF NOT EXISTS author_aliases (
    alias_norm  TEXT NOT NULL,         -- 'iren', 'irenaeus of lyons'
    author      TEXT NOT NULL,         -- matches works.author
    default_work TEXT,                 -- work slug used when a citation names only the author ('Irenaeus 3.3.2')
    PRIMARY KEY (alias_norm, author)
);
CREATE TABLE IF NOT EXISTS divisions (
    div_id      TEXT NOT NULL,         -- CCEL id, e.g. 'ix.iv.iii'
    vol_id      TEXT NOT NULL,
    work_id     INTEGER,
    parent_id   TEXT,
    level       INTEGER NOT NULL,
    ord         INTEGER NOT NULL,
    title       TEXT,
    book        INTEGER,               -- e.g. Against Heresies Book 3
    chapter     INTEGER,               -- 0 = preface
    first_page  TEXT, last_page TEXT,
    PRIMARY KEY (vol_id, div_id)
);
CREATE TABLE IF NOT EXISTS paragraphs (
    para_rowid  INTEGER PRIMARY KEY,
    vol_id      TEXT NOT NULL,
    para_id     TEXT NOT NULL,         -- CCEL id, e.g. 'ix.iv.iii-p3'
    ord         INTEGER NOT NULL,      -- document order within the volume
    div_id      TEXT,
    work_id     INTEGER,
    book        INTEGER, chapter INTEGER, section INTEGER,
    kind        TEXT NOT NULL,         -- text | editorial | note
    note_n      INTEGER,               -- footnote number (kind='note')
    note_id     TEXT,                  -- CCEL <note> id; CCEL HTML anchors it as #fna_<note_id>
    note_parent INTEGER,               -- para_rowid the note is anchored in
    note_anchor INTEGER,               -- char offset of the footnote marker in the parent's text
    bracketed   INTEGER NOT NULL DEFAULT 0,
    recension   TEXT,                  -- Ignatius: 'shorter' (= the middle recension cited today) | 'longer'; NULL elsewhere
    page_start  TEXT NOT NULL,
    page_end    TEXT NOT NULL,
    page_breaks TEXT,                  -- JSON [[char_offset, page], ...] for breaks inside the paragraph
    text        TEXT NOT NULL,
    text_search TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS paragraphs_loc ON paragraphs (work_id, book, chapter, section);
CREATE INDEX IF NOT EXISTS paragraphs_page ON paragraphs (vol_id, page_start);
CREATE TABLE IF NOT EXISTS pages (
    vol_id      TEXT NOT NULL,
    page        TEXT NOT NULL,         -- printed page label: 'vii', '398'
    ord         INTEGER NOT NULL,
    div_id      TEXT,                  -- division the page break sits in
    anchor_id   TEXT,                  -- CCEL element id: 'ix.iii.xxvii-Page_398'
    scan_url    TEXT,
    PRIMARY KEY (vol_id, page)
);
CREATE TABLE IF NOT EXISTS scripture_refs (
    ref_id      INTEGER PRIMARY KEY,
    vol_id      TEXT NOT NULL,
    scrip_id    TEXT,                  -- CCEL <scripRef> id
    source      TEXT NOT NULL,         -- 'text' (in the Father's own words) | 'note' (in a footnote)
    relation    TEXT,                  -- notes only: reference | compare | other
    cited_para  INTEGER,               -- para_rowid of the paragraph the citation applies to
    note_rowid  INTEGER,               -- para_rowid of the footnote, when source='note'
    anchor_offset INTEGER,             -- char offset in cited_para's text of the marker / inline ref
    anchor_page TEXT,                  -- printed page the marker is on
    cited_text  TEXT,                  -- words the citation applies to (quotation or clause before the marker)
    cited_kind  TEXT,                  -- quotation | clause
    osis_book   TEXT, usfm_book TEXT,
    start_key   INTEGER,               -- chapter*1000 + verse (verse 0 = whole chapter)
    end_key     INTEGER,
    label       TEXT,                  -- as printed: '1 Pet. v. 1-5'
    osis        TEXT
);
CREATE INDEX IF NOT EXISTS scripture_refs_loc ON scripture_refs (usfm_book, start_key, end_key);
CREATE TABLE IF NOT EXISTS index_checks (  -- printed subject index entries, used only to check pagination
    vol_id TEXT, index_page TEXT, pb_page TEXT, para_id TEXT
);
CREATE VIRTUAL TABLE IF NOT EXISTS paragraphs_fts USING fts5(
    text_search, content='paragraphs', content_rowid='para_rowid', tokenize='unicode61 remove_diacritics 2'
);
"""


# ---------------------------------------------------------------- walker

class Importer:
    def __init__(self, vol_id, series, vol_num, ccel_base):
        self.vol_id = vol_id
        self.series = series
        self.vol_num = vol_num
        self.ccel_base = ccel_base

        self.page = None
        self.page_ord = 0
        self.pages = []           # (page, ord, div_id, anchor_id, scan_url)
        self.para_ord = 0
        self.paragraphs = []      # dicts
        self.divisions = []       # dicts
        self.div_stack = []       # dicts
        self.works = {}           # slug -> dict
        self.scrip = []
        self.index_checks = []
        self.buffers = []         # stack of open paragraph buffers
        self.note_depth = 0
        self.last_text_para = None  # index into self.paragraphs (for anchoring notes)
        self.section = None
        self.inline_chapter = None  # from a 'Chap. IV.' heading or an opening 'IV.' (see close_para)
        self.volume_author = None   # for volumes whose div1s are Parts, not authors (ANF 3: Tertullian)
        self.collections = {}       # div_id -> author or None: a division whose children are separate works
        self.div1_authors = {}      # div1 title -> author, for a div1 that is not an author ('Appendix.')
        self.editorial_divs = set() # div_ids that are the translator's though their titles do not say so
        self.work_titles = {}       # div_id -> the work's title, where the division's own is not one (settings)
        self.pieces = {}            # div_id -> type its untitled children are numbered as, in order (settings)
        self.headed = False         # every division's lines above its first numbered paragraph are headings
        self.argument_editorial = False  # 'The Argument.' over a homily and what follows it are the editor's
        self.chapter_starts = {}    # paragraph id -> the chapter that starts there, its heading lost (settings)
        self.div_authors = {}       # div_id -> the author of the work that division is (settings: div_authors)
        self.scripture_labels = {}  # a <scripRef> label as printed -> the label to read it as (settings)
        # div_id -> [[heading's opening words, work title]]: works printed under headings inside one division, with no
        # division of their own (Clement's Adumbrations among his Fragments, ANF 2); they keep the division's page
        self.heading_works = {}
        self.book_types = set(TYPED_BOOK_TYPES)        # settings: book_types, chapter_types
        self.chapter_types = set(TYPED_CHAPTER_TYPES)
        self._contents = {}
        self._numbered_inside = {}
        self.canon_notes = False
        self.roman_heads = False     # short 'II. Summary.' lines head sections (settings; Leo the Great)
        self.roman_sections = False  # paragraphs numbered 'I.', 'II.' are sections (settings; Gregory Nazianzen)
        self.para_heads = True      # a division's opening '§N. summary' line is the editor's heading of section N
        self.section_divs = False   # type="Section" n= numbers its paragraphs, or is a chapter (settings; NPNF2)
        self.short_heads = False    # short unpunctuated lines above a division's text are its title (NPNF2)
        self.psalm_parts = False    # type="Part" is one psalm's later sermon, numbered from 1 again (NPNF1 8)
        self.bare_runs = {}         # work slug -> last 'I.', 'II.' numeral seen (see close_para)
        self.lead_runs = {}         # (work, book) -> (last opening numeral 'IV. For if…', its division) (see close_para)
        self.prev_text_div = None
        self.editorial_paras = []   # openings of text paragraphs that are an editor's remark
        self.bare_arabic_divs = set()   # divisions where '1 But…' (no point) numbers the chapter   # the division of the last text paragraph closed
        self.div1_works = {}        # div1 id -> author: a top division that is one work (Apostolic Constitutions)
        self.typed = False          # NPNF: structure from the divisions' type= and n= (see handle_div_typed)
        self.text_divs = set()      # typed: divisions whose titles look editorial but are the author's ('Preface')
        self.work_divs = set()      # typed: a division inside a work that is a work of its own (Gift of Perseverance)
        self.benedictine = False    # typed: chapter headings give the Benedictine chapter, n= the section (NPNF1 5)
        self.bchap = None           # benedictine: the chapter of the last heading

    # --- context helpers
    def cur_div(self):
        return self.div_stack[-1] if self.div_stack else None

    @property
    def restart_types(self):
        return self.book_types | (self.chapter_types - {"Chapter"}) | TYPED_RESTART_EXTRA

    def context(self):
        work = book = chapter = None
        editorial = False
        for d in self.div_stack:
            if d["work_slug"]:
                work = d["work_slug"]
            if d["book"] is not None:
                book = d["book"]
            if d["chapter"] is not None:
                chapter = d["chapter"]
            if d["editorial"]:
                editorial = True
        return work, book, chapter, editorial

    # --- text plumbing
    def emit(self, s):
        if s and self.buffers:
            self.buffers[-1]["parts"].append(s)

    def buf_len(self, buf):
        return sum(len(p) for p in buf["parts"])

    def open_para(self, el):
        buf = {
            "el_id": el.get("id") or "",
            "cls": el.get("class") if el.get("class") in ("text", "editorial") else None,   # pearse_to_thml.py marks every paragraph
            "sec": int(el.get("section")) if (el.get("section") or "").isdigit() else None,   # and its section, if any
            "parts": [],
            "page_start": self.page,
            "breaks": [],
            "in_note": self.note_depth > 0,
            "scrip": [],
            "note_info": self.cur_note if self.note_depth > 0 else None,
            "children_notes": [],
        }
        self.buffers.append(buf)
        return buf

    def refile_title_block(self, div):
        """Text paragraphs in this division before its chapter heading are the work's title block."""
        for prev in self.paragraphs[div["first_para"]:]:
            if prev["div_id"] == div["div_id"] and prev["kind"] == "text":
                prev["kind"] = "editorial"
                if prev.get("arabic_chapter"):
                    prev["chapter"], prev["arabic_chapter"] = None, False
        div.pop("last_arabic", None)   # a '5.' in the title block was the work's number, not a chapter

    def close_para(self):
        buf = self.buffers.pop()
        raw = "".join(buf["parts"])
        # collapse whitespace while keeping page-break offsets valid
        text, breaks, remap = collapse_with_offsets(raw, buf["breaks"])
        if not text:
            return None
        if self.typed:
            work, book, chapter, section, kind = self.classify_typed(buf, text)
            div = self.cur_div()
            arabic_chapter = False
        else:
            work, book, chapter, editorial = self.context()
            div = self.cur_div()
            if buf["in_note"]:
                kind = "note"
            elif editorial or (div and div["editorial"]):
                kind = "editorial"
            else:
                kind = "text"
            section = None
            if kind == "text" and chapter is None and div and (self.inline_chapter is None or div.get("last_bare")):
                m = CHAPTER_HEADING_PARA_RE.match(text)
                if m and heading_num(m) == 0 and not re.match(r"^Preface\b", div["title"], re.I):
                    m = None   # 'Preface.' counts as a heading only in a division titled Preface
                if m and any(same_title(text, x["title"]) for x in self.div_stack if x.get("_work")):
                    m = None   # 'I.—The Epistle to Aristides.': the work's number and title, not a chapter
                if m:
                    # the translator's heading, not the author's words; it gives the chapter number.
                    # Anything before it in this division is the work's title block ('VI.', 'Ad Nationes.',
                    # 'Book I.', '[Translated by …]'): refile that as editorial too.
                    self.inline_chapter = heading_num(m)
                    kind = "editorial"
                    self.refile_title_block(div)
                    if div.pop("last_bare", None):   # an 'I.' before it was the work's number, not a run
                        for q in self.paragraphs[div.pop("bare_from"):]:
                            if q["div_id"] == div["div_id"]:
                                q["chapter"] = None
            elif kind == "text" and chapter is not None and div:
                m = CHAPTER_HEADING_PARA_RE.match(text)
                n = heading_num(m) if m else None
                if m and chapter == 0 and n and div["chapter"] == 0:
                    # CCEL titled it 'Preface. Reason for a New Work…' but ANF prints 'Chapter I.—Preface…'
                    div["chapter"] = chapter = n
                if m and n == chapter:
                    kind = "editorial"   # the heading of a division already titled 'Chapter N.' (Apology)
                    self.refile_title_block(div)

            if kind == "text" and div and RULE_PARA_RE.match(text):
                kind = "editorial"
                earlier = [q for q in self.paragraphs[div["first_para"]:] if q["div_id"] == div["div_id"] and q["kind"] == "text"]
                if len(earlier) <= 6 and all(len(q["text"]) < 100 for q in earlier):   # not a poem's lines
                    self.refile_title_block(div)     # 'Appendix.' / 'A Fragment Concerning…' / '————'
            if kind == "text" and div and chapter is None and BARE_NUMERAL_RE.match(text):
                # counts only as a run I., II., III. … in this division; a lone 'VI.' is a work's number in its title block
                n = roman_to_int(BARE_NUMERAL_RE.match(text).group(1))
                # the run may go on across divisions of the same work (pseudo-Hippolytus: one per chapter)
                prev = div.get("last_bare") or (self.bare_runs.get(work) if n > 1 else None) or 0
                if n == prev + 1:
                    div["last_bare"] = self.bare_runs[work] = n
                    div.setdefault("bare_from", len(self.paragraphs))
                    kind = "editorial"
                    self.inline_chapter = chapter = n
            elif kind == "text" and chapter is not None and BARE_NUMERAL_RE.match(text) \
                    and roman_to_int(BARE_NUMERAL_RE.match(text).group(1)) == chapter:
                kind = "editorial"   # 'I.' at the head of a division titled 'Chapter I.' (Africanus)
            elif kind == "text" and any(text.startswith(x) for x in self.editorial_paras):
                kind = "editorial"   # an editor's remark with nothing to mark it (settings: editorial_paras)
            elif kind == "text" and BRACKET_NOTE_RE.match(text):
                kind = "editorial"
            if kind == "text" and div:
                m = BOOK_HEADING_PARA_RE.match(text)
                if m and div["book"] is None and book is None:
                    # printed in the first chapter's division, it numbers the division above it (the discourse),
                    # unless that is the work's own division
                    up = self.div_stack[-2] if len(self.div_stack) >= 2 else None
                    target = up if up is not None and not up.get("_work") and up["level"] > 1 else div
                    target["book"] = book = roman_to_int(m.group(1))
                    kind = "editorial"
                    self.refile_title_block(div)
                elif PART_HEADING_PARA_RE.match(text) or EDITORIAL_PARA_RE.match(text) \
                        or any(same_title(text, x["title"]) for x in self.div_stack):
                    kind = "editorial"
                    m = LEAD_ARABIC_RE.match(text)
                    if m and chapter is None and self.inline_chapter is None and not div.get("_work") \
                            and same_title(text, div["title"]):   # a head's own division, not the work's ('1. A Strain of Jonah')
                        # '1. That the Jews have fallen…' repeats the title but is the only place the number is
                        div["last_arabic"] = chapter = int(m.group(1))   # 'Part I.—…', or '1. A Strain of Jonah the Prophet.' repeating the title
            arabic_chapter = False
            if kind == "text" and chapter is None and div and self.inline_chapter is None \
                    and not div.get("arabic_off") and not (work and work.startswith("fragments")) \
                    and not re.match(r"^Heads\.?$", div["title"]):   # Cyprian's list of heads repeats their numbers
                # no chapter divisions or headings: '2. You begin by saying…' numbers the chapter
                m = LEAD_ARABIC_RE.match(text) or (div["div_id"] in self.bare_arabic_divs and BARE_ARABIC_RE.match(text))
                if m and div.get("last_arabic") is not None and int(m.group(1)) <= div["last_arabic"]:
                    # the numbering restarts: these are not chapters of one work; undo it for this division
                    div["arabic_off"] = True
                    for q in self.paragraphs[div["first_para"]:]:
                        if q["div_id"] == div["div_id"] and q.get("arabic_chapter"):
                            q["chapter"] = None
                    m = None
                if m:
                    if div.get("last_arabic") is None and int(m.group(1)) == 2:
                        # 'Origen to Africanus, a beloved brother…' then '2. You begin…': the opening is §1
                        for q in self.paragraphs[div["first_para"]:]:
                            if q["div_id"] == div["div_id"] and q["kind"] == "text" and q["chapter"] is None:
                                q["chapter"], q["arabic_chapter"] = 1, True
                    div["last_arabic"] = int(m.group(1))
                if div.get("last_arabic") is not None and not div.get("arabic_off"):
                    chapter = div["last_arabic"]   # an unnumbered paragraph continues the numbered one
                    arabic_chapter = True
            m = LEAD_NUMERAL_RE.match(text) if kind == "text" and chapter is None and div else None
            n = roman_to_int(m.group(1)) if m else None
            # below the work's level, only a run counts: one that starts at 'I.' or goes on from the last numeral in
            # this book of the work (Apostolic Constitutions: IV., V. … continue across 'Sec. II.' divisions)
            if m and (div["level"] == 2 or div.get("lead_roman") or n == 1 or 0 < n - self.lead_runs.get((work, book), (n,))[0] <= 2):   # one numeral may be missing (Const. 1.3)
                self.inline_chapter = n
                div["lead_roman"] = True
                self.lead_runs[(work, book)] = (n, div["div_id"])
            elif kind == "text" and chapter is None and div and not div.get("lead_roman") and self.inline_chapter is None \
                    and (work, book) in self.lead_runs and self.lead_runs[(work, book)][1] == self.prev_text_div:
                # an unnumbered paragraph opening the next division continues the run's last chapter
                self.inline_chapter = self.lead_runs[(work, book)][0]
            if self.inline_chapter is not None:
                if chapter is None:
                    chapter = self.inline_chapter          # Rich Man: the numeral is the chapter
                elif kind == "text":
                    self.section = self.inline_chapter     # Hermas: Vision 3, Chap. 4 -> 3.4
            if kind == "text" and not arabic_chapter:
                m = SECTION_RE.match(text)
                if m and chapter is not None:
                    self.section = int(m.group(1) or m.group(2))
                section = self.section
        rec = {
            "para_id": buf["el_id"],
            "ord": self.para_ord,
            "div_id": div["div_id"] if div else None,
            "work_slug": work,
            "book": book,
            "chapter": chapter,
            "section": section,
            "kind": kind,
            "arabic_chapter": arabic_chapter,
            "note_n": buf["note_info"]["n"] if buf["note_info"] else None,
            "note_id": buf["note_info"]["id"] if buf["note_info"] else None,
            "note_anchor": None,
            "note_parent_idx": buf["note_info"]["parent_idx"] if buf["note_info"] else None,
            "bracketed": 1 if (kind == "note" and text.startswith("[") and text.rstrip().endswith("]")) else 0,
            "page_start": buf["page_start"],
            "page_end": breaks[-1][1] if breaks else buf["page_start"],
            "breaks": breaks,
            "text": text,
        }
        self.para_ord += 1
        self.paragraphs.append(rec)
        if kind == "text" and div:
            self.prev_text_div = div["div_id"]
        idx = len(self.paragraphs) - 1
        for s in buf["scrip"]:
            s["para_idx"] = idx
            s["offset"] = remap(s.pop("raw_off"))
            self.scrip.append(s)
        # notes are closed before their parent paragraph; point them at it now,
        # with the character offset of the footnote marker in the parent's text
        for note_idx, raw_off in buf["children_notes"]:
            self.paragraphs[note_idx]["note_parent_idx"] = idx
            self.paragraphs[note_idx]["note_anchor"] = remap(raw_off)
        if buf["in_note"] and self.buffers:
            # nearest open non-note paragraph holds the footnote marker; the note's text never
            # enters that buffer, so its current length is the marker's position
            for outer in reversed(self.buffers):
                if not outer["in_note"]:
                    outer["children_notes"].append((idx, self.buf_len(outer)))
                    break
        return idx

    # --- the walk
    def walk(self, el):
        tag = el.tag if isinstance(el.tag, str) else ""
        if tag == "pb":
            self.handle_pb(el)
        elif re.fullmatch(r"div[1-6]", tag):
            self.handle_div(el)
        elif tag == "p" or (tag in ("verse", "table", "blockquote") and not self.buffers):
            self.open_para(el)
            self.emit(el.text)
            for ch in el:
                self.walk(ch)
                self.emit(ch.tail)
            self.close_para()
        elif tag == "note":
            self.note_depth += 1
            prev = getattr(self, "cur_note", None)
            self.cur_note = {"n": int(el.get("n")) if (el.get("n") or "").isdigit() else None,
                             "id": el.get("id"), "parent_idx": None}
            # notes contain their own <p>; text outside <p> inside a note is ignored
            for ch in el:
                self.walk(ch)
            self.cur_note = prev
            self.note_depth -= 1
        elif tag == "index":
            if el.get("type") == "subject" and el.get("title"):
                self.index_checks.append((el.get("title"), self.page, el.get("id")))
        elif tag in ("hr", "style", "ThML.head"):
            pass
        elif tag in ("h1", "h2", "h3", "h4", "h5", "h6") and not self.buffers:
            # heading text comes from division titles; still walk it for footnotes anchored in it
            # a chapter heading counts only inside a division that is not itself a chapter
            # (a 'Chapter IV.—…' division repeats its own title as a heading)
            div = self.cur_div()
            for opening, wtitle in (self.heading_works.get(div["div_id"], []) if div else []):
                if clean_ws("".join(el.itertext())).startswith(opening) and div.get("_work"):
                    old = div["_work"]
                    old["last_page"] = self.page
                    slug = slugify(wtitle)
                    div["work_slug"] = slug
                    div["_work"] = self.works.setdefault(slug, {
                        "slug": slug, "title": wtitle, "author": old["author"], "editorial": False,
                        "first_page": self.page, "last_page": self.page,
                    })
                    self.section = None
                    break
            m = INLINE_CHAPTER_RE.match(clean_ws("".join(el.itertext())))
            if m and div and not CHAPTER_RE.match(div["title"]):
                self.inline_chapter = roman_to_int(m.group(1))
            for ch in el:
                self.walk(ch)
        elif tag == "scripRef":
            self.handle_scripref(el)
            self.emit(el.text)
            for ch in el:
                self.walk(ch)
                self.emit(ch.tail)
        elif tag == "br":
            self.emit(" ")
        else:
            # inline / container element: i, span, l, li, q, ...
            if tag in ("l", "li"):
                self.emit(" ")
            self.emit(el.text)
            for ch in el:
                self.walk(ch)
                self.emit(ch.tail)

    def handle_pb(self, el):
        self.page = el.get("n")
        self.page_ord += 1
        div = self.cur_div()
        href = el.get("href")
        # a Pearse page mark may carry its own page's URL (a volume of works on separate pages): kept as the anchor
        self.pages.append((self.page, self.page_ord, div["div_id"] if div else None,
                           el.get("link") or el.get("id"), el.get("scan") or (CCEL + href if href else None)))
        # record the break in every open paragraph (a note may be open inside a paragraph)
        for buf in self.buffers:
            buf["breaks"].append((self.buf_len(buf), self.page))
        for d in self.div_stack:
            d["last_page"] = self.page
            if d["first_page"] is None:
                d["first_page"] = self.page
                if d.get("_work") and d["_work"]["first_page"] is None:
                    d["_work"]["first_page"] = self.page

    def handle_div(self, el):
        if self.typed:
            return self.handle_div_typed(el)
        level = int(el.tag[3])
        title = clean_ws(el.get("title") or "")
        div_id = el.get("id")
        parent = self.cur_div()
        d = {
            "div_id": div_id, "level": level, "title": title,
            "parent_id": parent["div_id"] if parent else None,
            "work_slug": None, "book": None, "chapter": None,
            "editorial": bool(EDITORIAL_TITLE_RE.match(title)) or div_id in self.editorial_divs
                         or (parent["editorial"] if parent else False),
            "first_page": self.page, "last_page": self.page, "ord": len(self.divisions),
            "first_para": len(self.paragraphs),
        }
        if level == 1 and BACK_MATTER_RE.match(title):
            # indexes: keep the page breaks (the pages table), import none of the text
            for pb in el.iter("pb"):
                self.handle_pb(pb)
            return
        if level == 1:
            # div1 = author (or front matter)
            d["author"] = self.div1_authors.get(title) or DIV1_AUTHOR.get(title.lower(), title)
            if el.get("type") == "Part" and self.volume_author:
                d["author"] = self.volume_author     # 'Part I. Apologetic.' groups works; it is not an author
            if div_id == "i" or re.match(r"^Preface\.?$", title, re.I):
                d["editorial"] = True   # front matter; a 'Preface.' inside a work is the author's own (Irenaeus)
            if div_id in self.div1_works:
                d["author"] = self.div1_works[div_id]   # the div1 is one work, not an author (Apostolic Constitutions)
        nested_work = level >= 3 and parent and not d["editorial"] and (
            parent["div_id"] in self.collections or div_id in self.work_divs
            or (level == 3 and parent["level"] == 2 and (NESTED_WORK_RE.match(title) or APPENDIX_GROUP_RE.match(parent["title"]))))
        in_div1_work = level == 2 and parent and parent.get("_work") and not d["editorial"]
        if (level == 2 and not in_div1_work) or nested_work or (level == 1 and div_id in self.div1_works):
            author = d["author"] if level == 1 else parent.get("author") if level == 2 else self.div_stack[0].get("author")
            for x in self.div_stack:   # a collection of works by another hand ('Treatises Attributed to Cyprian')
                a = self.collections.get(x["div_id"])
                author = (x["title"] if a == "=title" else a) or author   # '=title': the division is an author
            author = self.div_authors.get(div_id) or author   # one work of a collection by another hand (Muratorian)
            wtitle = self.work_titles.get(div_id) or work_title_from_div2(title)
            slug = slugify(wtitle)
            if author and slug in self.works and self.works[slug]["author"] != pretty_author(author):
                # e.g. two different 'Epistle to the Philippians'; under a one-work div1, the work names it
                top = self.div_stack[0] if self.div_stack else d
                slug = slugify(top["title"] if top["div_id"] in self.div1_works else author) + "-" + slug
            d["work_slug"] = slug
            m = BOOK_RE.search(title)
            if m:
                d["book"] = roman_to_int(m.group(1))
            w = self.works.setdefault(slug, {
                "slug": slug, "title": wtitle, "author": pretty_author(author) if author else None,
                "editorial": d["editorial"], "first_page": self.page, "last_page": self.page,
            })
            d["_work"] = w
        if (level >= 3 or in_div1_work) and not nested_work and BOOK_DIV_RE.match(title) and parent and parent["book"] is None:
            d["book"] = roman_to_int(BOOK_DIV_RE.match(title).group(1))
        elif level >= 3 and re.fullmatch(r"[IVXLC]+\.?", title) and parent and parent["book"] is None \
                and el.find(f"div{level + 1}") is not None:
            d["book"] = roman_to_int(title.rstrip("."))   # 'To His Wife': books titled just 'I', 'II'
        elif level >= 3:
            ch = parse_chapter(title)
            if ch is not None and re.match(r"^Section\b", title) and el.getparent() is not None and not all(
                    re.match(r"^Section\b", x.get("title", "")) for x in el.getparent() if x.tag == el.tag):
                ch = None   # 'Section IV.' among untitled fragments (Hippolytus) is the fragment's number, not a chapter
            if ch is not None and parent and parent["chapter"] is None:
                d["chapter"] = ch
            elif ch is not None and parent and parent["chapter"] is not None:
                d["chapter"] = ch  # deeper chapter wins
        self.div_stack.append(d)
        self.divisions.append(d)
        saved_section = self.section
        saved_inline = self.inline_chapter
        self.inline_chapter = None
        if d["chapter"] is not None or level <= 2:
            self.section = None
        # div text sits directly in the div element
        for ch in el:
            self.walk(ch)
        self.div_stack.pop()
        self.inline_chapter = saved_inline
        if d["chapter"] is None and level > 2:
            self.section = saved_section
        if parent:
            parent["last_page"] = d["last_page"] or parent["last_page"]
        if "_work" in d:
            d["_work"]["last_page"] = d["last_page"]
        elif in_div1_work:
            parent["_work"]["last_page"] = d["last_page"]

    # --- NPNF: typed divisions
    def handle_div_typed(self, el):
        """A division of a volume whose structure CCEL marks with type= and n= (NPNF).
        Level 1 is a work (or, if named in `collections`, a group of works one level down); inside a work,
        type="Book" numbers the book, and Chapter / Letter / Sermon / Tractate / Homily / Section / Extract the
        chapter (type="Section" is left to the paragraph's own number). Untyped 'Psalm LI' divisions (NPNF1 8) are
        chapters too, and type="Part" a part of one."""
        level = int(el.tag[3])
        title = clean_ws(el.get("title") or "")
        div_id = el.get("id")
        typ = el.get("type") or ""
        title_n = None
        parent = self.cur_div()
        leaf = el.find(f"div{int(el.tag[3]) + 1}") is None
        if not typ and any(x.get("_work") for x in self.div_stack):
            typ, title_n = typed_from_title(el)
            if typ and title_n is not None and parent is not None and parent["div_id"] in self.pieces:
                parent["_npieces"] = title_n   # 'Letter I', then untitled letters: 2, 3…
            if (not typ and leaf and parent is not None and parent["div_id"] in self.pieces
                    and not (TYPED_EDITORIAL_RE.match(title) or EDITORIAL_TITLE_RE.match(title))):
                # untitled letters or homilies, numbered in the edition's order (settings: pieces)
                parent["_npieces"] = parent.get("_npieces", 0) + 1
                typ, title_n = self.pieces[parent["div_id"]], parent["_npieces"]
        if level == 1 and (BACK_MATTER_RE.match(title) or re.search(r"\bInd(?:ex|exes)\b", title, re.I)):
            for pb in el.iter("pb"):   # indexes: keep the page breaks, import none of the text
                self.handle_pb(pb)
            return
        in_work = any(x.get("_work") for x in self.div_stack)
        # the author's own preface: one inside a book (City of God, On the Trinity), or one the settings name
        own_preface = in_work and not typ and (div_id in self.text_divs and re.match(
            r"^(?:Preface|(?:The )?Prologue|(?:The )?Argument|Introductory Discourse)\b", title) or re.match(
            r"^(?:Preface|(?:The )?Prologue)\b", title) and any(x["book"] is not None for x in self.div_stack))
        # under a division the settings name in text_divs, a preface or prologue is the author's (Rufinus', Jerome's)
        text_tree = div_id in self.text_divs or bool(parent and parent.get("text_tree"))
        own_title = text_tree and bool(re.match(
            r"^(?:\w+[’']s?\s+)?(?:The\s+)?(?:Prefaces?|Prologue|Peroration|Epilogue)\b", title))
        editorial = (parent["editorial"] if parent else False) or div_id in self.editorial_divs or (
            div_id not in self.text_divs and div_id not in self.collections and not own_preface and not own_title and not typ
            and bool(TYPED_EDITORIAL_RE.match(title) or EDITORIAL_TITLE_RE.match(title)))
        d = {
            "div_id": div_id, "level": level, "title": title,
            "parent_id": parent["div_id"] if parent else None,
            "work_slug": None, "book": None, "chapter": None, "editorial": editorial,
            "first_page": self.page, "last_page": self.page, "ord": len(self.divisions),
            "first_para": len(self.paragraphs),
            "has_children": el.find(f"div{level + 1}") is not None, "type": typ, "text_tree": text_tree, "el": el,
        }
        d["brackets"] = d["implicit1"] = False
        if leaf and in_work:
            nums = [m for m in ((TYPED_BRACKET_RE.match(t), SECTION_RE.match(t)) for t in
                                (clean_ws("".join(p.itertext())) for p in el.iter("p"))) if m[0] or m[1]]
            d["brackets"] = any(b for b, _ in nums)
            first = nums[0] if nums else None
            # '[2.]' numbering, or a homily whose numbers start at '2.': its first paragraphs are section 1
            d["implicit1"] = d["brackets"] or bool(first and next(g for g in (first[0] or first[1]).groups() if g) == "2")
        if (typ in TYPED_HEADED_TYPES or TYPED_PSALM_RE.match(title) or self.headed and typ not in TYPED_LETTER_TYPES
                and any(x.get("_work") for x in self.div_stack)) and not d["has_children"]:
            first = next((p for p in el.findall("p")[:8] if SECTION_RE.match(clean_ws("".join(p.itertext())))), None)
            # only a '1.': where the numbers start at '2.' the paragraphs above are the homily's own (NPNF1 10)
            m = SECTION_RE.match(clean_ws("".join(first.itertext()))) if first is not None else None
            d["first_numbered"] = first.get("id") if m and next(g for g in m.groups() if g) == "1" else None
        is_work = not editorial and div_id not in self.collections and (div_id in self.work_divs or not in_work and (
            level == 1 or (parent is not None and parent["div_id"] in self.collections)))
        if level == 1 and not is_work and div_id not in self.collections:
            d["editorial"] = True   # front matter: title page, preface, prolegomena, introductory essays
        if is_work:
            author = (self.div_authors.get(div_id) or self.collections.get(d["parent_id"])
                      or self.volume_author)
            wtitle = self.work_titles.get(div_id) or work_title_from_div2(title)
            slug = slugify(wtitle)
            d["work_slug"] = slug
            d["_work"] = self.works.setdefault(slug, {
                "slug": slug, "title": wtitle, "author": author, "editorial": False,
                "first_page": self.page, "last_page": self.page,
            })
            self.section = None
            self.bchap = 1
        elif in_work and not editorial:
            n = typed_num(el.get("n")) if title_n is None else title_n
            m0 = re.match(r"^\s*(\d+)", el.get("n") or "")
            section_n = int(m0.group(1)) if m0 and typ in ("Section", "Sections") and self.section_divs else None
            if n is None and typ in self.book_types | self.chapter_types:
                n = typed_missing_n(el, typ)
            m = TYPED_PSALM_RE.match(title)
            if typ in self.book_types and n is not None:
                d["book"] = n
                self.bchap = 1   # a book's first sections are chapter I even where no '[I.]' is printed
            elif self.benedictine and typ in ("Chapter", "Section") and n is not None:
                d["bsec"] = n   # the chapter comes from the heading paragraph (classify_typed)
            elif typ in self.chapter_types and n is not None:
                d["chapter"] = n
            elif m:
                d["chapter"] = roman_to_int(m.group(1))
            elif own_preface:
                d["chapter"] = 0
            elif typ in ("Section", "Sections") and section_n is not None:
                self.section = section_n   # NPNF2: a numbered section; paragraphs that number themselves override
            elif typ == "Part" and n is not None and self.psalm_parts:
                d["part"] = n   # Expositions on the Psalms: one psalm in several sermons, each numbered from 1
            if typ in self.restart_types or m or d.get("part"):
                self.section = None
        self.div_stack.append(d)
        self.divisions.append(d)
        saved_inline = self.inline_chapter
        self.inline_chapter = None
        for ch in el:
            self.walk(ch)
        self.div_stack.pop()
        self.inline_chapter = saved_inline
        if parent:
            parent["last_page"] = d["last_page"] or parent["last_page"]
        if "_work" in d:
            d["_work"]["last_page"] = d["last_page"]

    def typed_heading(self, text):
        """Is this paragraph, at the top of a chapter, letter or sermon, one of its heading lines?"""
        if RULE_PARA_RE.match(text) or EDITORIAL_PARA_RE.match(text) or TYPED_MINOR_HEAD_RE.match(text):
            return True
        if len(text) < 80 and (TYPED_SCRIPTURE_HEAD_RE.match(text) or TYPED_TITLE_BLOCK_RE.match(text)):
            return True
        if self.short_heads and len(text) < 50 and len(text.split()) <= 5 and not re.search(r"[.!?;:”’\"]$", text):
            return True   # a title block's lines: 'The Oration', 'of', 'Eusebius Pamphilus,' (settings: short_heads)
        if len(text) < 400 and TYPED_HEAD_RE.match(text) and not TYPED_HEAD_WITH_TEXT_RE.match(text):
            return True
        return any(same_title(text, x["title"]) or (x.get("_work") and same_title(text, x["_work"]["title"]))
                   for x in self.div_stack) or any(text.startswith(x) for x in self.editorial_paras)

    def numbered_inside(self, div, head_id):
        """Is this work (one without books) divided by '§N.' headings, so that § is its chapter (Athanasius,
        De Incarnatione 54.3: the paragraphs inside number again from 1, some of them in the running text)?"""
        wdiv = next((x for x in reversed(self.div_stack) if x.get("_work")), None)
        el = (wdiv or div).get("el")
        if el is None:
            return False
        if id(el) not in self._numbered_inside:
            found = False
            for d in [el] + [x for x in el.iter() if isinstance(x.tag, str) and re.fullmatch(r"div\d", x.tag)]:
                texts = [text_without_notes(p) for p in d.findall("p")]
                if any(re.match(r"^§\s*\d+\.\s", t) for t in texts):
                    found = True   # a work without books, in '§N.' sections: § is its chapter (Contra Gentes 2.3)
                    break
            self._numbered_inside[id(el)] = found
        return self._numbered_inside[id(el)]

    def is_contents_line(self, text):
        """Does this numbered line repeat the title of one of the chapters that follow its division?"""
        el = self.cur_div().get("el")
        if el is None:
            return False
        key = id(el)
        if key not in self._contents:
            titles = []
            for sib in el.itersiblings():
                titles.append(sib.get("title") or "")
                fp = sib.find("p")
                if fp is not None:
                    titles.append(re.sub(r"^(?:\d+|[IVXLC]+)\.\s*", "", text_without_notes(fp)))
            self._contents[key] = titles
        return any(same_title(text, t) for t in self._contents[key] if t)

    def classify_typed(self, buf, text):
        """-> work, book, chapter, section, kind for a paragraph of a typed (NPNF) volume."""
        work, book, chapter, editorial = self.context()
        div = self.cur_div()
        if not buf["in_note"] and div is not None:
            n = self.chapter_starts.get(buf["el_id"])
            m = TYPED_OWN_HEAD_RE.match(text) if n is None and div.get("type") in self.chapter_types else None
            if m and m.group(1) == div["type"] and chapter is not None and typed_num(m.group(2)) != chapter:
                n = typed_num(m.group(2))   # 'Homily LV.' over CCEL's n="LIII" (NPNF1 10, after two lost headings)
                if not div.get("heading_done"):
                    div["chapter"] = n
            if n is not None:
                div["chapter_override"] = n
                self.section = None
            chapter = div.get("chapter_override", chapter)
        if buf["in_note"]:
            kind = "note"
        elif buf.get("cls") and work is not None and div is not None:
            # the converter has decided (Pearse volumes), and numbered the sections it found
            if buf["cls"] == "text":
                div["heading_done"] = True
            return work, book, chapter, buf.get("sec"), buf["cls"]
        elif editorial or div is None or work is None:
            kind = "editorial"
        elif div["has_children"]:
            kind = "editorial"   # a work's or a book's own title block and argument, before its chapters
        elif any(text.startswith(x) for x in self.editorial_paras):
            kind = "editorial"   # an editor's remark with nothing to mark it (settings: editorial_paras)
        elif len(text) < 120 and TYPED_HEAD_RE.match(text) and not TYPED_HEAD_WITH_TEXT_RE.match(text):
            kind = "editorial"   # 'Chap. I.' inside a letter
        elif TYPED_MINOR_HEAD_RE.match(text) and text.startswith("("):
            kind = "editorial"   # '(No salutation at the beginning of the letter.)'
        elif RULE_PARA_RE.match(text):
            kind = "editorial"
        elif TYPED_ARGUMENT_RE.match(text) and not div.get("heading_done"):
            kind = "editorial"
            # the editor's argument runs to the first numbered paragraph (settings: argument_editorial); elsewhere
            # 'Argument.' heads the author's own (Chrysostom on 2 Thessalonians)
            div["in_argument"] = self.argument_editorial
        elif div.get("in_argument") and not (SECTION_RE.match(text) or TYPED_BRACKET_RE.match(text)):
            kind = "editorial"
        elif self.section_divs and (
                (self.para_heads and re.match(r"^§\s*\d+\.\s", text) and not div.get("heading_done"))
                or (div.get("type") in ("Section", "Sections") and SECTION_RE.match(text) and same_title(text, div["title"]))):
            kind = "editorial"   # '§54. The Word Incarnate… is known to us by His works.': the editor's summary
            m = re.match(r"^§?\s*(\d+)", text)
            n = int(m.group(1))
            if book is None and self.numbered_inside(div, buf["el_id"]):
                # its paragraphs number again inside it ('2. … 3. But others, including Plato'): the § is a chapter
                # and they are its sections, as Athanasius is cited (De Incarnatione 54.3)
                div["chapter_override"] = n
                self.section = 1
                return work, book, n, None, kind
            self.section = n
            return work, book, chapter, None, kind
        elif self.section_divs and not div.get("heading_done") and div.get("type") in self.chapter_types and (
                (m := re.match(r"^([IVXLC]+)\.\s+[A-Z“]", text)) and roman_to_int(m.group(1)) == chapter and len(text) < 400):
            kind = "editorial"   # 'I. Wherein is a partial inquiry…': the chapter's number and subject
        elif self.section_divs and not div.get("type") and re.match(r"^\d+\.\s", text) and self.is_contents_line(text):
            kind = "editorial"   # a list of the chapters that follow: '2. Why man appeared last, after the creation.'
        elif self.roman_heads and len(text) < 250 and (mh := re.match(r"^([IVXLC]{1,7})\.\s+[A-Z“‘(]", text)) \
                and roman_to_int(mh.group(1)) is not None and div.get("type") in self.chapter_types:
            # 'II. Concerning the twofold nativity and nature of Christ.': the editor's summary heading section 2
            # (settings: roman_heads; Leo the Great)
            kind = "editorial"
            self.section = roman_to_int(mh.group(1))
            div["heading_done"] = True
            return work, book, chapter, None, kind
        elif self.canon_notes and not div.get("type") and (mc := re.match(r"^Canon\s+([IVXLC]+)\.(?:\s*\([IVXLC., and]+\))?$", text)):
            kind = "editorial"   # 'Canon III. (III. and IV.)' heading a canon in a division of canons
            div["chapter_override"] = roman_to_int(mc.group(1))
            div["heading_done"] = False
            self.section = None
            return work, book, div["chapter_override"], None, kind
        elif self.canon_notes and (div.get("canon_notes") or (
                div.get("type") in ("Canon", "Anathematism") and div.get("heading_done")
                and re.match(r"^(?:Notes?|Ancient Epitome|Excursus|Remarks?)\b", text))):
            kind = "editorial"   # a canon's notes: its Ancient Epitome, Balsamon, Hefele… (settings: canon_notes)
            div["canon_notes"] = True
        elif div.get("heading_done"):
            kind = "text"
        elif div.get("first_numbered") and buf["el_id"] != div["first_numbered"] and len(text) < 400:
            kind = "editorial"   # above a sermon's or psalm's first numbered paragraph (TYPED_HEADED_TYPES)
        elif self.typed_heading(text):
            kind = "editorial"
            if re.match(r"^\[(?:From|To)\s", text):
                div["salute_seen"] = True   # '[From Jerome to Augustin.]': the letter itself follows
        elif any(x["type"] in TYPED_LETTER_TYPES for x in self.div_stack) and (TYPED_LETTER_NOTE_RE.match(text) or not (
                SECTION_RE.match(text) or TYPED_SALUTATION_RE.search(text) or len(text) > 300 or div.get("salute_seen"))):
            kind = "editorial"   # the editor's note on a letter ('A short letter to Paulinus…', 'Omitted, as…')
        else:
            kind = "text"
            div["heading_done"] = True
        if kind == "text":
            div["in_argument"] = False
        section = None
        if self.benedictine and kind != "note" and work and not editorial:
            m = BENEDICTINE_HEAD_RE.match(text)
            if m:
                self.bchap = roman_to_int(m.group(1) or m.group(2))
                div["bhead"] = True
            bsec = next((x["bsec"] for x in reversed(self.div_stack) if x.get("bsec") is not None), None)
            if kind == "text" and (bsec is not None or div.get("bhead")):
                return work, book, self.bchap, bsec, kind   # 'Chapter I.' in an untyped division: no section
        if kind == "text":
            m = SECTION_RE.match(text) or TYPED_HEAD_WITH_TEXT_RE.match(text) or TYPED_BRACKET_RE.match(text)
            g = next((g for g in m.groups() if g), None) if m else None
            mr = re.match(r"^([IVXLC]{1,8})\.\s+\S", text) if self.roman_sections and not g else None
            if g:
                self.section = int(g)
            elif mr and roman_to_int(mr.group(1)) is not None:
                self.section = roman_to_int(mr.group(1))   # 'II. The three most ancient opinions…' (settings: roman_sections)
            elif self.section is None and div.get("implicit1"):
                self.section = 1   # '[2.]' numbering: the homily's first paragraphs are section 1
            section = self.section
            m = TYPED_BRACKET_INLINE_RE.search(text) if div.get("brackets") else None
            if m and self.section is not None and int(m.group(1)) == self.section + 1:
                self.section += 1   # '…to refute these things now. [4.] Yet that…': the next paragraph is in 4
            if any((x.get("part") or 1) > 1 for x in self.div_stack):
                section = None   # parts 2, 3 of a psalm number their paragraphs from 1 again: not citable by number
            # a work NPNF numbers only by paragraph ('Section 3', '3. But you say…') keeps them as sections: they are
            # the Benedictine section numbers, the last number of a modern citation ('De bono coniugali 24.32')
        return work, book, chapter, section, kind

    def handle_scripref(self, el):
        if not self.buffers:
            return  # a reference inside a heading; nothing to anchor it to
        label = el.get("passage") or "".join(el.itertext())
        passages = parse_scripref(el.get("parsed"), self.scripture_labels.get(clean_ws(label), label))
        self.buffers[-1]["scrip"].append({
            "scrip_id": el.get("id"), "osis": el.get("osisRef"), "label": clean_ws(el.get("passage") or ""),
            "passages": passages, "in_note": 1 if self.note_depth else 0,
            "raw_off": self.buf_len(self.buffers[-1]),
            "inner": clean_ws("".join(el.itertext())),
        })


def heading_num(m):
    """Chapter number from a CHAPTER_HEADING_PARA_RE match; 0 for 'Preface'."""
    if m.group(5):
        return int(m.group(5))
    r = m.group(1) or m.group(2) or m.group(3) or m.group(4)
    return roman_to_int(r) if r else 0


def same_title(text, title):
    """Does this paragraph only repeat the division's title ('1. A Strain of Jonah the Prophet.')?"""
    t = re.sub(r"^(?:\d+|[IVXLC]+)\.\s*[—–]?\s*", "", text)
    k = lambda x: re.sub(r"[^a-z0-9]+", " ", normalize_search(x)).strip()
    return bool(title) and len(t) < 300 and k(t) == k(title)


def pretty_author(div1_title):
    t = clean_ws(div1_title)
    t = re.sub(r":\s*Part\s+\w+\.?$", "", t, flags=re.I)   # 'Tertullian: Part Fourth.' -> 'Tertullian'
    t = re.sub(r"\.$", "", t)                                 # 'Origen.' -> 'Origen'
    if t.isupper():
        small = {"of", "the", "and", "to", "in"}
        words = [w.capitalize() for w in t.lower().split()]
        t = " ".join(w if i == 0 or w.lower() not in small else w.lower() for i, w in enumerate(words))
    return t


def collapse_with_offsets(raw, breaks):
    """Collapse runs of whitespace and remap page-break offsets into the collapsed string.
    Returns (text, breaks, remap) where remap(raw_offset) -> offset in text."""
    out = []
    mapping = [0] * (len(raw) + 1)
    prev_space = True
    for i, ch in enumerate(raw):
        mapping[i] = len(out)
        if ch.isspace():
            if not prev_space:
                out.append(" ")
                prev_space = True
        else:
            out.append(ch)
            prev_space = False
    mapping[len(raw)] = len(out)
    text = "".join(out)
    stripped = text.rstrip()

    def remap(off):
        return min(mapping[min(max(off, 0), len(raw))], len(stripped))

    new_breaks = [(remap(off), page) for off, page in breaks]
    return stripped, new_breaks, remap


# ---------------------------------------------------------------- write

def migrate(con):
    vcols = {r[1] for r in con.execute("PRAGMA table_info(volumes)")}
    if vcols and "label" not in vcols:
        con.execute("ALTER TABLE volumes ADD COLUMN label TEXT")
    if vcols and "era" not in vcols:
        con.execute("ALTER TABLE volumes ADD COLUMN era TEXT")
        con.execute("UPDATE volumes SET era = CASE series WHEN 'ANF' THEN 'ANF' ELSE 'NPNF' END")
        print("  note: volumes.era added from the series; run --set-eras to apply work_aliases.json's eras")
    cols = {r[1] for r in con.execute("PRAGMA table_info(paragraphs)")}
    for col, typ in (("note_id", "TEXT"), ("note_anchor", "INTEGER"), ("recension", "TEXT")):
        if cols and col not in cols:
            con.execute(f"ALTER TABLE paragraphs ADD COLUMN {col} {typ}")
    acols = {r[1] for r in con.execute("PRAGMA table_info(work_aliases)")}
    if acols and "numbering" not in acols:
        con.execute("ALTER TABLE work_aliases ADD COLUMN numbering TEXT")
    scols = {r[1] for r in con.execute("PRAGMA table_info(scripture_refs)")}
    if scols and "ref_id" not in scols:
        # first-version table; its rows are rebuilt as each volume is re-imported
        con.execute("DROP TABLE scripture_refs")
        print("  note: scripture_refs table upgraded; re-import every volume to repopulate it")


def tag_recensions(imp):
    """ANF prints Ignatius' shorter and longer recensions side by side; CCEL gives them as
    alternating paragraphs, shorter first. Tag them where a chapter has an even number of
    paragraphs; chapters printed in one version only are left untagged."""
    groups = {}
    for i, p in enumerate(imp.paragraphs):
        if p["kind"] == "text" and p["work_slug"] and "shorter-and-longer" in p["work_slug"]:
            groups.setdefault(p["div_id"], []).append(i)
    for idxs in groups.values():
        if len(idxs) % 2 == 0:
            for n, i in enumerate(idxs):
                imp.paragraphs[i]["recension"] = "shorter" if n % 2 == 0 else "longer"


def authorship_for(imp, authorship):
    """work slug -> (status, note): the authorship settings, and a default for works under a Pseudo- author."""
    out = {}
    for slug, w in imp.works.items():
        a = w["author"] or ""
        if not w["editorial"] and a.startswith("Pseudo-"):
            out[slug] = ("spurious", f"ANF prints this among doubtful or spurious works: not by {a[len('Pseudo-'):]}, "
                                     f"and filed here under {a}.")
    for slug, (status, note) in authorship.items():
        if slug.startswith("_"):
            continue
        if slug in imp.works:
            out[slug] = (status, note)
        else:
            print(f"  warning: authorship names unknown work {slug!r}")
    return out


def renumber_divs(imp, book_divs, div_chapters, unnumbered_divs):
    """Settings for groups ANF/NPNF print as one work, each piece numbered from 1 (see tools/numbering_restarts.py).
    book_divs: the division's child divisions are the work's books, numbered in order (editorial ones skipped):
    the Epistles of Pope Callistus, the three Dialogues of Sulpitius Severus. div_chapters: every paragraph of the
    division is that chapter, and its own numbers become sections (Peter of Alexandria's fragment 5).
    unnumbered_divs: the division's numbers are not chapters (a list of headings, a table's rows)."""
    if not (book_divs or div_chapters or unnumbered_divs):
        return
    by_id = {d["div_id"]: d for d in imp.divisions}
    def chain(div_id):   # the division and its ancestors, innermost first
        while div_id:
            yield div_id
            div_id = (by_id.get(div_id) or {}).get("parent_id")
    book_of = {}
    for bd in book_divs:
        kids = [d for d in imp.divisions if d.get("parent_id") == bd and not d["editorial"]]
        if not kids:
            print(f"  warning: book_divs names {bd!r}, which has no child divisions")
        for i, k in enumerate(kids, 1):
            book_of[k["div_id"]] = i
            k["book"] = i
    for r in imp.paragraphs:
        ids = list(chain(r["div_id"]))
        b = next((book_of[i] for i in ids if i in book_of), None)
        if b is not None:
            r["book"] = b
        c = next((div_chapters[i] for i in ids if i in div_chapters), None)
        if c is not None:
            if r["chapter"] is not None and r["chapter"] != c:
                r["section"] = r["chapter"]
            r["chapter"] = c
        if any(i in unnumbered_divs for i in ids):
            r["chapter"] = r["section"] = None
    for d in imp.divisions:
        ids = list(chain(d["div_id"]))
        if d["div_id"] not in book_of:
            b = next((book_of[i] for i in ids if i in book_of), None)
            if b is not None:
                d["book"] = b
        c = next((div_chapters[i] for i in ids if i in div_chapters), None)
        if c is not None:
            d["chapter"] = c
        if any(i in unnumbered_divs for i in ids):
            d["chapter"] = None


def delete_volume(con, v, rebuild=True):
    """Remove volume v and everything that belongs to it (write_db rebuilds the search index itself)."""
    old_rows = [r[0] for r in con.execute("SELECT para_rowid FROM paragraphs WHERE vol_id=?", (v,))]
    if old_rows:
        con.execute("INSERT INTO paragraphs_fts(paragraphs_fts) VALUES('rebuild')")
    for t in ("scripture_refs", "pages", "divisions", "index_checks"):
        con.execute(f"DELETE FROM {t} WHERE vol_id=?", (v,))
    con.execute("DELETE FROM work_aliases WHERE work_id IN (SELECT work_id FROM works WHERE vol_id=?)", (v,))
    con.execute("DELETE FROM work_authorship WHERE work_id IN (SELECT work_id FROM works WHERE vol_id=?)", (v,))
    con.execute("DELETE FROM work_notes WHERE work_id IN (SELECT work_id FROM works WHERE vol_id=?)", (v,))
    if con.execute("SELECT 1 FROM sqlite_master WHERE name='work_context'").fetchone():
        con.execute("DELETE FROM work_context WHERE work_id IN (SELECT work_id FROM works WHERE vol_id=?)", (v,))
    con.execute("DELETE FROM chapter_numbers WHERE work_id IN (SELECT work_id FROM works WHERE vol_id=?)", (v,))
    con.execute("DELETE FROM chapter_notes WHERE work_id IN (SELECT work_id FROM works WHERE vol_id=?)", (v,))
    con.execute("DELETE FROM paragraphs WHERE vol_id=?", (v,))
    con.execute("DELETE FROM works WHERE vol_id=?", (v,))
    con.execute("DELETE FROM volumes WHERE vol_id=?", (v,))
    if rebuild:
        con.execute("INSERT INTO paragraphs_fts(paragraphs_fts) VALUES('rebuild')")


def volume_era(series, volume):
    """'ANF' or 'NPNF': the volume's own "era" in work_aliases.json, else ANF for the ANF series and NPNF for the rest."""
    era = volume.get("era") or ("ANF" if series == "ANF" else "NPNF")
    if era not in ("ANF", "NPNF"):
        sys.exit(f"era must be 'ANF' or 'NPNF', not {era!r}")
    return era


def set_eras(con, volumes):
    """Rewrite every volume's era from work_aliases.json's volumes (no re-import needed)."""
    rows = con.execute("SELECT vol_id, series, era FROM volumes ORDER BY vol_id").fetchall()
    changed = 0
    for vol_id, series, old in rows:
        era = volume_era(series, volumes.get(vol_id, {}))
        if era != old:
            con.execute("UPDATE volumes SET era=? WHERE vol_id=?", (era, vol_id))
            changed += 1
    return len(rows), changed


CONTEXT_FIELDS = ("date", "date_uncertain", "place", "region", "place_uncertain", "note")


def work_context(data, vol_id, slug, author):
    """A work's date and place from work_context.json: the author's defaults, then the work's own entry over them.
    Returns {year_from, year_to, date_uncertain, place, region, place_uncertain, note}, or None if the file says
    nothing about the work; raises ValueError for a region not in the file's list or a malformed date."""
    base = (data.get("authors") or {}).get(author)
    own = ((data.get("works") or {}).get(vol_id) or {}).get(slug)
    if base is None and own is None:
        return None
    c = {}
    for part in (base or {}, own or {}):
        for k in CONTEXT_FIELDS:
            if k in part:
                c[k] = part[k]
    date = c.get("date")
    if date is not None and not (isinstance(date, list) and len(date) == 2 and all(isinstance(y, int) for y in date)
                                 and date[0] <= date[1]):
        raise ValueError(f"{vol_id}/{slug}: date must be [from, to] in years, from <= to, not {date!r}")
    regions = set(data.get("regions") or [])
    for r in (c.get("region") or "").split(";"):
        if r.strip() and regions and r.strip() not in regions:
            raise ValueError(f"{vol_id}/{slug}: unknown region {r.strip()!r} (add it to the regions list)")
    return {
        "year_from": date[0] if date else None, "year_to": date[1] if date else None,
        "date_uncertain": 1 if c.get("date_uncertain") else 0,
        "place": c.get("place") or None, "region": c.get("region") or None,
        "place_uncertain": 1 if c.get("place_uncertain") else 0,
        "note": c.get("note") or None,
    }


def load_context(path):
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def set_context(con, data, vol_id=None):
    """Rewrite work_context for one volume (or all) from work_context.json's data. Returns (works, dated)."""
    con.executescript(SCHEMA)
    rows = con.execute("SELECT work_id, vol_id, slug, author FROM works" + (" WHERE vol_id=?" if vol_id else ""),
                       (vol_id,) if vol_id else ()).fetchall()
    con.executemany("DELETE FROM work_context WHERE work_id=?", [(r[0],) for r in rows])
    dated = 0
    for work_id, v, slug, author in rows:
        c = work_context(data, v, slug, author)
        if not c:
            continue
        con.execute("INSERT INTO work_context VALUES (?,?,?,?,?,?,?,?)",
                    (work_id, c["year_from"], c["year_to"], c["date_uncertain"], c["place"], c["region"],
                     c["place_uncertain"], c["note"]))
        dated += c["year_from"] is not None
    return len(rows), dated


def write_db(imp, db_path, title, aliases, authors, authorship=None, notes=None, numbering=None, chapter_notes=None):
    con = sqlite3.connect(db_path)
    migrate(con)
    con.executescript(SCHEMA)
    v = imp.vol_id
    delete_volume(con, v, rebuild=False)   # replace this volume

    con.execute("INSERT INTO volumes (vol_id, series, vol_num, title, ccel_base, label, era) VALUES (?,?,?,?,?,?,?)",
                (v, imp.series, imp.vol_num, title, imp.ccel_base, getattr(imp, "label", None), imp.era))
    # author aliases are shared by all volumes; rewrite them from the JSON each time
    con.execute("DELETE FROM author_aliases")
    for author, info in authors.items():
        for a in set(info.get("aliases", [])) | {author}:
            con.execute("INSERT OR IGNORE INTO author_aliases VALUES (?,?,?)",
                        (alias_norm(a), author, info.get("default_work")))

    work_ids = {}
    for slug, w in imp.works.items():
        cur = con.execute(
            "INSERT INTO works (vol_id, slug, author, title, editorial, first_page, last_page) VALUES (?,?,?,?,?,?,?)",
            (v, slug, w["author"], w["title"], int(w["editorial"]), w["first_page"], w["last_page"]))
        work_ids[slug] = cur.lastrowid
        names = {w["title"], slug.replace("-", " ")}
        names.update(aliases.get(slug, []))
        for n in names:
            con.execute("INSERT OR IGNORE INTO work_aliases (alias_norm, work_id) VALUES (?,?)", (alias_norm(n), work_ids[slug]))
    for slug, (status, note) in authorship_for(imp, authorship or {}).items():
        con.execute("INSERT INTO work_authorship VALUES (?,?,?)", (work_ids[slug], status, note))
    for slug, spec in (numbering or {}).items():
        if slug.startswith("_"):
            continue
        if slug not in work_ids:
            print(f"  warning: numbering names unknown work {slug!r}")
            continue
        for a in spec.get("aliases", []):
            con.execute("INSERT OR REPLACE INTO work_aliases (alias_norm, work_id, numbering) VALUES (?,?,?)",
                        (alias_norm(a), work_ids[slug], spec["scheme"]))
        for number, chapter in other_numbering(imp, slug, spec):
            con.execute("INSERT OR IGNORE INTO chapter_numbers VALUES (?,?,?,?)", (work_ids[slug], spec["scheme"], number, chapter))
    for slug, by_ch in (chapter_notes or {}).items():
        if slug.startswith("_"):
            continue
        if slug not in work_ids:
            print(f"  warning: chapter_notes names unknown work {slug!r}")
            continue
        for ch, note in by_ch.items():
            if not ch.startswith("_"):
                con.execute("INSERT OR REPLACE INTO chapter_notes VALUES (?,?,?)", (work_ids[slug], int(ch), note))
    for slug, note in (notes or {}).items():
        if slug in work_ids:
            con.execute("INSERT INTO work_notes VALUES (?,?)", (work_ids[slug], note))
        elif not slug.startswith("_"):
            print(f"  warning: notes names unknown work {slug!r}")

    for d in imp.divisions:
        work = None
        for anc in ancestors(imp.divisions, d):
            if anc["work_slug"]:
                work = anc["work_slug"]
        book = next((a["book"] for a in reversed(ancestors(imp.divisions, d)) if a["book"] is not None), None)
        con.execute("INSERT INTO divisions VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (d["div_id"], v, work_ids.get(work), d["parent_id"], d["level"], d["ord"], d["title"],
                     book, d["chapter"], d["first_page"], d["last_page"]))

    rowids = []
    for p in imp.paragraphs:
        cur = con.execute(
            """INSERT INTO paragraphs (vol_id, para_id, ord, div_id, work_id, book, chapter, section, kind,
                   note_n, note_id, note_parent, note_anchor, bracketed, recension, page_start, page_end,
                   page_breaks, text, text_search)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (v, p["para_id"], p["ord"], p["div_id"], work_ids.get(p["work_slug"]), p["book"], p["chapter"],
             p["section"], p["kind"], p["note_n"], p["note_id"], None, p["note_anchor"], p["bracketed"],
             p.get("recension"),
             p["page_start"], p["page_end"],
             json.dumps(p["breaks"]) if p["breaks"] else None, p["text"], normalize_search(p["text"])))
        rowids.append(cur.lastrowid)
    for i, p in enumerate(imp.paragraphs):
        if p["note_parent_idx"] is not None:
            con.execute("UPDATE paragraphs SET note_parent=? WHERE para_rowid=?",
                        (rowids[p["note_parent_idx"]], rowids[i]))

    for page, ord_, div_id, anchor, scan in imp.pages:
        con.execute("INSERT OR REPLACE INTO pages VALUES (?,?,?,?,?,?)", (v, page, ord_, div_id, anchor, scan))
    refs_in_para = {}
    for sr in imp.scrip:
        refs_in_para.setdefault(sr["para_idx"], []).append(sr["inner"])
    for sr in imp.scrip:
        para = imp.paragraphs[sr["para_idx"]]
        if sr["in_note"]:
            note_idx = sr["para_idx"]
            cited_idx = para["note_parent_idx"]
            anchor = para["note_anchor"]
            relation = note_relation(para["text"], sr["offset"], refs_in_para[sr["para_idx"]])
        else:
            note_idx, cited_idx, anchor, relation = None, sr["para_idx"], sr["offset"], None
        cited = imp.paragraphs[cited_idx] if cited_idx is not None else None
        if cited is not None and anchor is not None:
            anchor_page = page_at(cited, anchor)
            snippet, snip_kind = cited_snippet(cited["text"], anchor)
        else:  # footnote hung on a heading
            anchor_page, snippet, snip_kind = para["page_start"], None, None
        for book, start_key, end_key in (sr["passages"] or [(None, None, None)]):
            con.execute(
                """INSERT INTO scripture_refs (vol_id, scrip_id, source, relation, cited_para, note_rowid,
                       anchor_offset, anchor_page, cited_text, cited_kind, osis_book, usfm_book, start_key,
                       end_key, label, osis) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (v, sr["scrip_id"], "note" if sr["in_note"] else "text", relation,
                 rowids[cited_idx] if cited_idx is not None else None,
                 rowids[note_idx] if note_idx is not None else None,
                 anchor, anchor_page, snippet, snip_kind, book, OSIS_TO_USFM.get(book), start_key, end_key,
                 sr["label"], sr["osis"]))
    for idx_page, pb_page, para_id in imp.index_checks:
        con.execute("INSERT INTO index_checks VALUES (?,?,?,?)", (v, idx_page, pb_page, para_id))

    con.execute("INSERT INTO paragraphs_fts(paragraphs_fts) VALUES('rebuild')")
    con.commit()
    return con


BEN_HEAD_RE = re.compile(r"^\[([IVXLC]+)\.?\s*Ben(?:\.|edictine Edition\.?)\]")


def lxx_psalms(n):
    """English (Hebrew) psalm number -> its Greek and Latin number(s)."""
    if n <= 8 or n >= 148:
        return [n]
    if n in (9, 10):
        return [9]
    if n in (114, 115):
        return [113]
    if n == 116:
        return [114, 115]
    if n == 147:
        return [146, 147]
    return [n - 1]


def other_numbering(imp, slug, spec):
    """(number, chapter) pairs for a work's other numbering (settings: numbering).
    ben: the Benedictine number each sermon's heading prints ('[LII. Ben.]'), with the settings' corrections;
    lxx: the Greek and Latin number of each psalm NPNF numbers as the English Bible does."""
    chapters = sorted({p["chapter"] for p in imp.paragraphs if p["work_slug"] == slug and p["chapter"] is not None})
    if spec["scheme"] == "lxx":
        return [(x, c) for c in chapters for x in lxx_psalms(c)]
    fixes = {int(k): v for k, v in spec.get("corrections", {}).items() if not k.startswith("_")}
    out = {}
    for p in imp.paragraphs:
        m = BEN_HEAD_RE.match(p["text"]) if p["work_slug"] == slug and p["kind"] == "editorial" else None
        if m and p["chapter"] is not None:
            out[p["chapter"]] = roman_to_int(m.group(1))
    out.update(fixes)
    missing = [c for c in chapters if c not in out]
    if missing:
        print(f"  warning: {slug}: no {spec['scheme']} number printed for chapters {missing}")
    seen = {}
    for c, x in out.items():
        if x in seen:
            print(f"  warning: {slug}: {spec['scheme']} {x} printed for chapters {seen[x]} and {c}")
        seen[x] = c
    return [(x, c) for c, x in sorted(out.items())]


def page_at(para, offset):
    page = para["page_start"]
    for off, pg in para["breaks"]:
        if off <= offset:
            page = pg
    return page


def ancestors(divs, d):
    by_id = {x["div_id"]: x for x in divs}
    chain = []
    cur = d
    while cur:
        chain.append(cur)
        cur = by_id.get(cur["parent_id"])
    return list(reversed(chain))


def alias_norm(s):
    s = normalize_search(s)
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    return clean_ws(s)


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("xml", nargs="?", help="the ThML file; with --remove, the volume id to remove (pearse06)")
    ap.add_argument("--db", default="fathers.sqlite")
    ap.add_argument("--aliases", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "work_aliases.json"))
    ap.add_argument("--remove", action="store_true", help="remove the volume named instead of importing")
    ap.add_argument("--context", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "work_context.json"))
    ap.add_argument("--set-context", action="store_true",
                    help="rewrite every work's date and place from work_context.json instead of importing")
    ap.add_argument("--set-eras", action="store_true",
                    help="rewrite every volume's era (ANF/NPNF) from work_aliases.json instead of importing")
    args = ap.parse_args()
    if args.set_eras:
        with open(args.aliases, encoding="utf-8") as f:
            volumes = json.load(f).get("volumes", {})
        con = sqlite3.connect(args.db)
        migrate(con)
        n, changed = set_eras(con, volumes)
        con.commit()
        print(f"eras: {n} volumes, {changed} changed")
        return
    if args.set_context:
        con = sqlite3.connect(args.db)
        try:
            n, dated = set_context(con, load_context(args.context))
        except ValueError as e:
            sys.exit(str(e))
        con.commit()
        print(f"context: {n} works, {dated} dated (tools/check_context.py lists the rest)")
        return
    if not args.xml:
        ap.error("give the ThML file to import (or --set-eras, --set-context)")
    if args.remove:
        con = sqlite3.connect(args.db)
        n = con.execute("SELECT COUNT(*) FROM volumes WHERE vol_id=?", (args.xml,)).fetchone()[0]
        delete_volume(con, args.xml)
        con.commit()
        print(f"{args.xml}: {'removed' if n else 'not in the database'}")
        return

    parser = etree.XMLParser(resolve_entities=False, no_network=True, huge_tree=True, remove_comments=True)
    root = etree.parse(args.xml, parser).getroot()

    book_id = root.findtext(".//electronicEdInfo/bookID").strip()
    author_id = root.findtext(".//electronicEdInfo/authorID").strip()
    title = clean_ws(root.findtext(".//electronicEdInfo/DC/DC.Title") or book_id)
    m = re.match(r"(anf|npnf1|npnf2|pearse|archive|web)(\d+)$", book_id)
    if not m:
        sys.exit(f"Unrecognized bookID {book_id!r}; expected anfNN, npnf1NN, npnf2NN, pearseNN, archiveNN or webNN")
    series = {"anf": "ANF", "npnf1": "NPNF1", "npnf2": "NPNF2", "pearse": "Pearse", "archive": "Archive", "web": "Web"}[m.group(1)]
    vol_num = int(m.group(2))

    aliases, authors, volume, authorship, notes, numbering, chapter_notes = {}, {}, {}, {}, {}, {}, {}
    if os.path.exists(args.aliases):
        with open(args.aliases, encoding="utf-8") as f:
            data = json.load(f)
        aliases = data.get("works", {}).get(book_id, {})
        authorship = data.get("authorship", {}).get(book_id, {})
        notes = data.get("notes", {}).get(book_id, {})
        numbering = data.get("numbering", {}).get(book_id, {})
        chapter_notes = data.get("chapter_notes", {}).get(book_id, {})
        authors = data.get("authors", {})
        volume = data.get("volumes", {}).get(book_id, {})

    if series in ("Pearse", "Archive", "Web"):
        # pearse_to_thml.py / archive_to_thml.py / web_to_thml.py: the volume's own page, its page on tertullian.org, every paragraph's kind marked
        base = clean_ws(root.findtext(".//electronicEdInfo/DC/DC.Identifier") or "")
        imp = Importer(book_id, series, vol_num, base)
        imp.label = clean_ws(root.findtext(".//electronicEdInfo/shortTitle") or "") or None
    else:
        imp = Importer(book_id, series, vol_num, f"{CCEL}/ccel/{author_id}/{book_id}")
    imp.volume_author = volume.get("author")
    imp.era = volume_era(series, volume)
    imp.collections = volume.get("collections", {})
    imp.div1_authors = volume.get("div1_authors", {})
    imp.div1_works = volume.get("div1_works", {})
    imp.editorial_paras = volume.get("editorial_paras", [])
    imp.bare_arabic_divs = set(volume.get("bare_arabic_divs", []))
    imp.editorial_divs = set(volume.get("editorial_divs", []))
    imp.work_titles = {k: v for k, v in volume.get("work_titles", {}).items() if not k.startswith("_")}
    imp.pieces = {k: v for k, v in volume.get("pieces", {}).items() if not k.startswith("_")}
    imp.headed = bool(volume.get("headed"))
    imp.argument_editorial = bool(volume.get("argument_editorial"))
    imp.chapter_starts = {k: v for k, v in volume.get("chapter_starts", {}).items() if not k.startswith("_")}
    imp.div_authors = {k: v for k, v in volume.get("div_authors", {}).items() if not k.startswith("_")}
    imp.heading_works = {k: v for k, v in volume.get("heading_works", {}).items() if not k.startswith("_")}
    imp.scripture_labels = {k: v for k, v in volume.get("scripture_labels", {}).items() if not k.startswith("_")}
    if "book_types" in volume:
        imp.book_types = set(volume["book_types"])
    if "chapter_types" in volume:
        imp.chapter_types = set(volume["chapter_types"])
    imp.psalm_parts = bool(volume.get("psalm_parts"))
    imp.short_heads = bool(volume.get("short_heads", book_id.startswith("npnf2")))
    imp.section_divs = bool(volume.get("section_divs", book_id.startswith("npnf2")))
    imp.para_heads = bool(volume.get("para_heads", True))
    imp.canon_notes = bool(volume.get("canon_notes"))
    imp.roman_sections = bool(volume.get("roman_sections"))
    imp.roman_heads = bool(volume.get("roman_heads"))
    imp.typed = volume.get("typed", series != "ANF")
    imp.text_divs = set(volume.get("text_divs", []))
    imp.benedictine = volume.get("benedictine", False)
    imp.work_divs = set(volume.get("work_divs", []))
    # numbering fixes for groups printed as one work (tools/numbering_restarts.py finds them)
    book_divs = [d for d in volume.get("book_divs", []) if not d.startswith("_")]
    div_chapters = {k: v for k, v in volume.get("div_chapters", {}).items() if not k.startswith("_")}
    unnumbered_divs = set(volume.get("unnumbered_divs", []))
    body = root.find("ThML.body")
    for ch in body:
        imp.walk(ch)

    renumber_divs(imp, book_divs, div_chapters, unnumbered_divs)

    # '5. But…' opening chapter 5 (Arnobius, Archelaus) repeats the chapter's number: when every section of a
    # work equals its chapter, the work has no sections
    by_work = {}
    for r in imp.paragraphs:
        if r["kind"] == "text" and r["section"] is not None:
            by_work.setdefault(r["work_slug"], []).append(r)
    for slug, rs in by_work.items():
        if all(r["section"] == r["chapter"] for r in rs):
            for r in imp.paragraphs:
                if r["work_slug"] == slug and r["section"] is not None:
                    r["section"] = None

    if imp.typed:
        # a work's pages are those of its own paragraphs (one work's division may hold another's)
        for slug, w in imp.works.items():
            ps = [r for r in imp.paragraphs if r["work_slug"] == slug and r["kind"] != "note"]
            if ps:
                w["first_page"], w["last_page"] = ps[0]["page_start"], ps[-1]["page_end"]
        # a work left with a lone 'Book I' (Predestination of the Saints, once the Gift of Perseverance, printed as
        # its Book II, is a work of its own) is not divided into books
        books = {}
        for r in imp.paragraphs:
            if r["kind"] == "text" and r["work_slug"]:
                books.setdefault(r["work_slug"], set()).add(r["book"])
        for slug, bs in books.items():
            if bs == {1}:
                for r in imp.paragraphs:
                    if r["work_slug"] == slug:
                        r["book"] = None
                for d in imp.divisions:
                    if d["book"] == 1 and any(a["work_slug"] == slug for a in ancestors(imp.divisions, d)):
                        d["book"] = None

    for slug, author in volume.get("work_authors", {}).items():
        if slug in imp.works:
            imp.works[slug]["author"] = author        # e.g. Rufinus' prologue, printed under Origen
        else:
            print(f"  warning: work_authors names unknown work {slug!r}")
    for slug in aliases:
        if slug not in imp.works:
            print(f"  warning: work_aliases.json names unknown work {slug!r}")
    tag_recensions(imp)
    con = write_db(imp, args.db, title, aliases, authors, authorship, notes, numbering, chapter_notes)
    try:
        set_context(con, load_context(args.context), book_id)
    except ValueError as e:
        print(f"  warning: work_context.json: {e}")
    con.commit()
    q = lambda sql: con.execute(sql, (book_id,)).fetchone()[0]
    print(f"{book_id}: {series} vol. {vol_num} — {title}")
    print(f"  pages        {q('SELECT count(*) FROM pages WHERE vol_id=?')}")
    print(f"  works        {q('SELECT count(*) FROM works WHERE vol_id=?')}")
    print(f"  divisions    {q('SELECT count(*) FROM divisions WHERE vol_id=?')}")
    for kind in ("text", "editorial", "note"):
        n = con.execute("SELECT count(*) FROM paragraphs WHERE vol_id=? AND kind=?", (book_id, kind)).fetchone()[0]
        print(f"  {kind:<12} {n} paragraphs")
    print(f"  scripture    {q('SELECT count(*) FROM scripture_refs WHERE vol_id=?')} refs")


if __name__ == "__main__":
    main()
