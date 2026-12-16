#!/usr/bin/env python3
"""Convert a work from Roger Pearse's Additional Texts (tertullian.org/fathers) to the ThML import_ccel_thml.py reads.

    python3 pearse_to_thml.py pearse01 [--fetch] [--config pearse_works.json] [--src texts/pearse] [--out texts/pearse01.xml]

--fetch downloads the work's pages (and the index) into texts/pearse first, any that are not there yet, one at a
time with a pause, as Pearse asks.

Each work's pages are hand-made HTML, so what the converter needs to know about one is in pearse_works.json (see its
_comment). What it does:

- page markers ('<A NAME="p33"><SPAN CLASS=pb>|33</SPAN></A>') become <pb n="33" id="p33"/>; the id is Pearse's own
  anchor, so a passage links to its page on tertullian.org;
- footnote markers (a link to the notes page, '…_fn.htm#76') become <note n="76"> holding the note's text from that
  page, without the note's printed page reference ('p.vi 1');
- Greek typed in the SPIonic font ('ou0si/a') becomes Unicode Greek (οὐσία);
- divisions: the editor's introduction (from the `front` anchor) is one editorial division, then the work, with a
  type="Book" division per book anchor and a type="Chapter" division per chapter anchor;
- every paragraph is marked class="text" or class="editorial" (the importer honours it): headings, the translator's
  notes in italics, his summaries in [square brackets] and the openings named in the settings are editorial.

Everything else on the page (navigation, the title page, contents, Pearse's own notes) is left out.
"""
import argparse
import html
import json
import os
import re
import sys
import time
import unicodedata
import urllib.request
from xml.sax.saxutils import escape, quoteattr

import lxml.html
from lxml import etree

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = "https://www.tertullian.org/fathers/"


def fetch(files, src, pause=3.0):
    """Download the pages not already in src, politely."""
    os.makedirs(src, exist_ok=True)
    for name in files:
        path = os.path.join(src, name)
        if os.path.exists(path):
            continue
        req = urllib.request.Request(BASE + name, headers={"User-Agent": "Mozilla/5.0 (compatible; fathers-lookup)"})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        with open(path, "wb") as f:
            f.write(data)
        print(f"  fetched {name} ({len(data)} bytes)")
        time.sleep(pause)

# ---------------------------------------------------------------- SPIonic Greek

SP_LETTERS = dict(zip("abgdezhqiklmncoprstufxywj", "αβγδεζηθικλμνξοπρστυφχψως"))
SP_LETTERS.update({k.upper(): v.upper() for k, v in SP_LETTERS.items() if k != "j"})
SMOOTH, ROUGH, ACUTE, GRAVE, CIRC, IOTA, DIAER = "̓", "̔", "́", "̀", "͂", "ͅ", "̈"
SP_MARKS = {"0": SMOOTH, "9": ROUGH, "1": SMOOTH + ACUTE, "2": SMOOTH + GRAVE, "3": ROUGH + ACUTE, "4": ROUGH + GRAVE,
            "]": SMOOTH + CIRC, "[": ROUGH + CIRC, "/": ACUTE, "&": ACUTE, "\\": GRAVE, "_": GRAVE, "~": CIRC,
            "|": IOTA, "+": DIAER, "'": SMOOTH}


def spionic(s):
    """SPIonic font text -> Unicode Greek. Marks follow a small letter and come before a capital ('3Ellhn')."""
    out, i, n = [], 0, len(s)
    while i < n:
        ch = s[i]
        if ch in SP_LETTERS:
            out.append(SP_LETTERS[ch])
            i += 1
            while i < n and s[i] in SP_MARKS and s[i] != "'":
                out.append(SP_MARKS[s[i]])
                i += 1
            continue
        if ch in SP_MARKS:
            j = i
            while j < n and s[j] in SP_MARKS:
                j += 1
            if j < n and s[j] in SP_LETTERS and s[j].isupper():
                out.append(SP_LETTERS[s[j]] + "".join(SP_MARKS[c] for c in s[i:j]))   # breathing on a capital
                i = j + 1
                continue
            if ch == "'":
                out.append("’")   # elision: a0p'
                i += 1
                continue
        out.append("·" if ch == ":" else ch)   # SPIonic ':' is the raised point; ';' is the question mark
        i += 1
    return unicodedata.normalize("NFC", "".join(out))


def greek_fonts(root):
    for el in root.iter("font"):
        if (el.get("face") or "").strip().lower() == "spionic":
            if el.text:
                el.text = spionic(el.text)
            for d in el.iterdescendants():
                if d.text:
                    d.text = spionic(d.text)
                if d.tail:
                    d.tail = spionic(d.tail)


# ---------------------------------------------------------------- reading the pages

PB_RE = re.compile(r'<a\s+name="p(\w+)"\s*>\s*<span\s+class="?pb"?\s*>\s*\|?\s*\w*\s*</span>\s*</a>', re.I)
EMPTY_PB_RE = re.compile(r'<span\s+class="?pb"?\s*>\s*</span>', re.I)
FNREF_RE = re.compile(
    r'(?:<sup>\s*)?<a\s+href="[^"#]*_fn\.html?#(\w+)"[^>]*>\s*(?:<sup>)?\s*[\w*]+\s*(?:</sup>)?\s*</a>'
    r'(?:(?:&nbsp;|\s)*</sup>)?', re.I)
SAME_PAGE_FNREF_RE = re.compile(
    r'(?:<sup>\s*)?<a\s+href="#(\d+)"[^>]*>\s*(?:<sup>)?\s*[\w*]+\s*(?:</sup>)?\s*</a>(?:(?:&nbsp;|\s)*</sup>)?', re.I)
# an unlinked marker: '<SUP>2</SUP>', '<sup>a</sup>', '<SUP><br>2</SUP>' (Photius: notes after each codex)
INLINE_FNREF_RE = re.compile(r'<sup>\s*(?:<br\s*/?>\s*)?([0-9]{1,3}[a-z]?|[a-z])\s*</sup>', re.I)
BLOCKS = {"p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre"}
HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}


def load(path, same_page_notes=False, inline_notes=False, drop_markers=False):
    with open(path, encoding="utf-8", errors="replace") as f:
        s = f.read()
    s = PB_RE.sub(r'<pbmark n="\1"></pbmark>', s)
    s = EMPTY_PB_RE.sub("", s)
    s = FNREF_RE.sub(r'<fnref n="\1"></fnref>', s)
    if same_page_notes:
        s = SAME_PAGE_FNREF_RE.sub(r'<fnref n="\1"></fnref>', s)
    if inline_notes:
        s = INLINE_FNREF_RE.sub(r'<fnref n="\1" inline="1"></fnref>', s)
    elif drop_markers:
        s = INLINE_FNREF_RE.sub("", s)   # markers of notes the page does not have
    root = lxml.html.fromstring(s)
    greek_fonts(root)
    return root


def events(el, table=None):
    """Document order: ('anchor', name), ('pb', n), ('hr', None), ('block', element), ('stray', text).
    table: {classes, index}: each table row is one block, the cell at `index` among its cells of those classes
    (the English column of a Latin and English table)."""
    for ch in el:
        if not isinstance(ch.tag, str):
            pass
        elif table and ch.tag == "tr":
            cells = [td for td in ch if td.tag == "td" and (td.get("class") or "") in table["classes"]]
            if len(cells) > table["index"]:
                cell = cells[table["index"]]
                for a in cell.iter("a"):
                    if a.get("name"):
                        yield "anchor", a.get("name").strip().lstrip("#")
                yield "block", cell
            continue
        elif ch.tag in BLOCKS:
            for a in ch.iter("a"):
                if a.get("name"):
                    yield "anchor", a.get("name").strip().lstrip("#")   # '<A NAME="#13">' on some notes pages
            yield "block", ch
        elif ch.tag == "pbmark":
            yield "pb", ch.get("n")
        elif ch.tag == "hr":
            yield "hr", None
        else:
            if ch.tag == "a" and ch.get("name"):
                yield "anchor", ch.get("name").strip().lstrip("#")
            if ch.text and ch.text.strip() and ch.tag not in ("script", "style", "title"):
                yield "stray", ch.text
            yield from events(ch, table)
        if ch.tail and ch.tail.strip():
            yield "stray", ch.tail


class Inline:
    """The ThML for a block's content, and its plain text."""

    def __init__(self, notes, counts, used):
        self.notes, self.counts, self.used = notes, counts, used
        self.missing = []

    def render(self, el):
        self.thml, self.plain, self.roman = [], [], []   # roman: text outside <i>
        self._walk(el, italic=False)
        return "".join(self.thml).strip(), re.sub(r"\s+", " ", "".join(self.plain)).strip(), "".join(self.roman)

    def _text(self, t, italic):
        if t:
            self.thml.append(escape(t))
            self.plain.append(t)
            if not italic:
                self.roman.append(t)

    def _walk(self, el, italic):
        self._text(el.text, italic)
        for ch in el:
            tag = ch.tag if isinstance(ch.tag, str) else ""
            if tag == "pbmark":
                n = ch.get("n")
                self.counts["pb"] += 1
                self.thml.append(f"<pb n={quoteattr(n)} id={quoteattr('p' + n)}/>")
            elif tag == "fnref" and ch.get("inline"):
                self.thml.append(f"\x00{ch.get('n')}\x00")   # its note follows the chapter: resolved later
            elif tag == "fnref":
                n = ch.get("n")
                body = self.notes.get(n)
                if body is None:
                    self.counts["note_missing"] += 1
                    self.missing.append(n)
                else:
                    self.counts["note"] += 1
                    nid = "fn" + n if n not in self.used else f"fn{n}-2"   # one note marked twice
                    self.used.add(n)
                    self.thml.append(f'<note place="end" n={quoteattr(n)} id={quoteattr(nid)}>{body}</note>')
            elif tag == "br":
                self._text(" ", italic)
            elif tag in ("script", "style", "img"):
                pass
            else:
                self._walk(ch, italic or tag in ("i", "em"))
            self._text(ch.tail, italic)


def read_notes(path, counts):
    """{'76': '<p>…</p>'} from the notes page: '<p><a name="76"></a>76. <sup>p.vi 1</sup> text</p>'. A rule ends
    the last note (the page's footer follows)."""
    root = load(path)
    body = root.find("body") if root.find("body") is not None else root
    notes, cur = {}, None
    inline = Inline({}, counts, set())
    for kind, x in events(body):
        if kind == "anchor" and re.fullmatch(r"\w+", x) and x.isdigit():
            cur = x
            notes[cur] = []
        elif kind == "block" and cur is not None:
            thml, plain, _ = inline.render(x)
            if not plain:
                continue
            if not notes[cur]:
                thml = re.sub(r"^\s*" + re.escape(cur) + r"\.\s*", "", thml)
                sup = x.find(".//sup")
                if sup is not None and sup.text and thml.startswith(escape(sup.text.strip())):
                    thml = thml[len(escape(sup.text.strip())):].lstrip()   # the note's printed place: 'p.vi 1'
            if thml:
                notes[cur].append(f"<p>{thml}</p>")
        elif kind == "anchor":
            cur = None if not x.isdigit() else cur
        elif kind == "hr":
            cur = None
    return {k: "".join(v) for k, v in notes.items() if v}


def note_block(el, counts):
    """{'1': thml, 'a': thml} from a block of notes: '<SUP>1</SUP> text<br><SUP>2</SUP> text'."""
    html_s = etree.tostring(el, encoding="unicode", method="html")
    html_s = re.sub(r"^<[^>]+>|</\w+>\s*$", "", html_s.strip())   # the block's own tags
    parts = re.split(r'<fnref n="([^"]+)" inline="1"></fnref>', html_s)
    out = {}
    for label, seg in zip(parts[1::2], parts[2::2]):
        frag = lxml.html.fragment_fromstring(f"<div>{seg}</div>")
        thml, plain, _ = Inline({}, counts, set()).render(frag)
        thml = re.sub(r"^[\s.]+", "", thml)
        if plain.strip(" .[]"):
            out[label] = thml
    return out


def resolve_notes(div, counts, missing):
    """Put each chapter's notes where their markers are."""
    def sub(m):
        label = m.group(1)
        body = div.notes.get(label)
        if body is None:
            missing.append(f"{div.id}:{label}")
            return ""
        counts["note"] += 1
        return f'<note place="end" n={quoteattr(label)} id={quoteattr(f"{div.id}-n{label}")}><p>{body}</p></note>'
    for i, x in enumerate(div.items):
        if isinstance(x, Div):
            resolve_notes(x, counts, missing)
        else:
            div.items[i] = re.sub(r"\x00([^\x00]+)\x00", sub, x)


# ---------------------------------------------------------------- building the divisions

def roman(n):
    out = ""
    for v, s in ((1000, "m"), (900, "cm"), (500, "d"), (400, "cd"), (100, "c"), (90, "xc"), (50, "l"), (40, "xl"),
                 (10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i")):
        while n >= v:
            out, n = out + s, n - v
    return out


def roman_to_int(s):
    vals = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}
    s = s.upper()
    total = 0
    for i, ch in enumerate(s):
        v = vals[ch]
        total += -v if i + 1 < len(s) and vals[s[i + 1]] > v else v
    return total


def num(s):
    return int(s) if s.isdigit() else roman_to_int(s) if re.fullmatch(r"[IVXLCivxlc]+", s) else 0


class Div:
    def __init__(self, div_id, level, title, typ=None, n=None, editorial=False):
        self.id, self.level, self.title, self.typ, self.n = div_id, level, title, typ, n
        self.editorial = editorial
        self.items = []      # ThML strings and child Divs
        self.notes = {}      # a chapter's own notes (inline_notes), by label
        self.np = 0

    def para(self, thml, kind, section=None):
        self.np += 1
        sec = f' section="{section}"' if section is not None else ""
        self.items.append(f'<p id={quoteattr(f"{self.id}-p{self.np}")} class="{kind}"{sec}>{thml}</p>')

    def child(self, d):
        self.items.append(d)
        return d

    def xml(self):
        attrs = f" title={quoteattr(self.title)} id={quoteattr(self.id)}"
        if self.typ:
            attrs = f" type={quoteattr(self.typ)} n={quoteattr(str(self.n))}" + attrs
        inner = "\n".join(x.xml() if isinstance(x, Div) else x for x in self.items)
        return f"<div{self.level}{attrs}>\n{inner}\n</div{self.level}>"


def convert(vol, cfg, src, ids=("i", "ii", "iii")):
    counts = {"pb": 0, "note": 0, "note_missing": 0, "text": 0, "editorial": 0, "books": 0, "chapters": 0}
    notes = read_notes(os.path.join(src, cfg["notes"]), counts) if cfg.get("notes") else {}
    same_page = cfg.get("notes") in cfg["pages"]
    inline_notes = bool(cfg.get("inline_notes"))
    unpaged = cfg.get("unpaged")          # 'cod. {n}': no printed pages; each chapter is cited by its number
    text_block = cfg.get("text_block")    # {starts, chapter, heading, title}: the paragraph where the text starts
    back = cfg.get("back")                # {title, until}: what follows the text, kept as editorial
    used = set()
    inline = Inline(notes, counts, used)
    book_re = re.compile(cfg["book_anchor"]) if cfg.get("book_anchor") else None
    chap_re = re.compile(cfg["chapter_anchor"]) if cfg.get("chapter_anchor") else None
    # a heading line that starts a chapter where the page has no anchor for it ('56. [Theodoret…]')
    chap_head_re = re.compile(cfg["chapter_heading"]) if cfg.get("chapter_heading") else None
    drop = set(cfg.get("drop", []))
    openings = tuple(cfg.get("editorial_openings", []))
    splits = cfg.get("heading_splits", {})
    book_chapters = {int(k): v for k, v in cfg.get("book_chapters", {}).items()}

    front = Div(ids[0], 1, "Introduction", editorial=True)
    work = Div(ids[1], 1, cfg["title"])
    back_div = Div(ids[2], 1, back["title"], editorial=True) if back else None
    state = "pre" if cfg.get("front") or cfg.get("front_starts") or cfg.get("text") or text_block else "text"
    note_missing = []
    # 'QUESTION #11': a numbered section of the chapter, cited as chapter.section (Jerome, Letter 120.11)
    sec_re = re.compile(cfg["section_heading"]) if cfg.get("section_heading") else None
    section = None

    def pb_xml(n, anchor):
        return f'<pb n={quoteattr(n)}' + (f' id={quoteattr(anchor)}' if anchor else "") + "/>"

    def new_chapter(parent, c, anchor, title=""):
        nonlocal pending_pb, section
        section = None
        d = parent.child(Div(f"{parent.id}.c{c}", parent.level + 1, title, "Chapter", c))
        counts["chapters"] += 1
        if unpaged:
            pending_pb.append(pb_xml(unpaged.format(n=c) if c else cfg.get("unpaged_start", "pref."), anchor))
            counts["pb"] += 1
        return d
    target = None          # the division paragraphs go into
    book = None
    pending_pb = []        # page breaks between paragraphs
    if cfg.get("_start_pb"):
        pending_pb.append(cfg["_start_pb"])   # page_works: the work's own page, cited by its label
    if cfg.get("first_page"):
        pending_pb.append(f'<pb n={quoteattr(cfg["first_page"])}/>')   # the page before the first marker
    in_bracket = False     # inside a [ … ] run (a bracketed summary)
    heading_anchor = False # the next block holds a chapter anchor: it is the chapter's heading
    stray = []
    unclosed = []

    def put(d, thml, kind):
        nonlocal pending_pb
        if pending_pb:
            d.items.extend(pending_pb)
            pending_pb = []
        d.para(thml, kind, section if d is target and state == "text" else None)
        counts[kind] += 1

    for page in cfg["pages"]:
        root = load(os.path.join(src, page), same_page, inline_notes, cfg.get("drop_note_markers"))
        body = root.find("body") if root.find("body") is not None else root
        for kind, x in events(body, cfg.get("table")):
            if state == "post":
                break
            if kind == "anchor":
                if state == "pre" and x == cfg.get("front"):
                    state, target = "front", front
                if x == cfg.get("text"):
                    state = "text"
                if state != "text":
                    continue
                if book_re and (m := book_re.match(x)):
                    n = num(m.group(1))
                    book = work.child(Div(f"ii.{roman(n)}", 2, f"Book {m.group(1)}", "Book", n))
                    counts["books"] += 1
                    target = book
                    if n in book_chapters:
                        c = book_chapters[n]
                        target = book.child(Div(f"{book.id}.c{c}", 3, "Proem" if c == 0 else f"Chapter {roman(c).upper()}",
                                                "Chapter", c))
                        counts["chapters"] += 1
                elif chap_re and (m := chap_re.match(x)):
                    c = num(m.group(m.lastindex))
                    parent = book or work
                    heading_anchor = x
                    if in_bracket:
                        unclosed.append(target.id)   # its closing ']' is missing: the run ends with the chapter
                    in_bracket = False
                    if target is not None and target.typ == "Chapter" and target.n == c and target in parent.items:
                        continue   # '3_intro' inside the book's proem (book_chapters: 0)
                    target = new_chapter(parent, c, x)
                continue
            if kind == "hr":
                continue
            if kind == "pb":
                pb = f'<pb n={quoteattr(x)} id={quoteattr("p" + x)}/>'
                if state in ("front", "text", "back"):
                    pending_pb.append(pb)
                    counts["pb"] += 1
                elif state == "pre":
                    pending_pb = [pb]   # the page the introduction starts on
                continue
            if kind == "stray":
                if state in ("front", "text", "back"):
                    stray.append(x.strip()[:60])
                continue
            if state == "pre" and cfg.get("front_starts") and x.tag not in HEADINGS:
                if re.sub(r"\s+", " ", x.text_content()).strip().startswith(cfg["front_starts"]):
                    state, target = "front", front
            if state in ("pre", "front") and text_block:
                if re.sub(r"\s+", " ", x.text_content()).strip().startswith(text_block["starts"]):
                    state = "text"
                    target = (new_chapter(work, text_block["chapter"], "", text_block.get("title", ""))
                              if "chapter" in text_block else work)
                    heading_anchor = "text_block" if text_block.get("heading") else False
            if state not in ("front", "text", "back"):
                if state == "pre" and "<pbmark" in etree.tostring(x, encoding="unicode"):
                    n = x.find(".//pbmark").get("n")
                    pending_pb = [f'<pb n={quoteattr(n)} id={quoteattr("p" + n)}/>']
                continue
            if inline_notes and x.tag == "p" and "small" in (x.get("class") or "").split() and state == "text":
                (target or work).notes.update(note_block(x, counts))   # the notes of the chapter just read
                continue
            thml, plain, roman_text = inline.render(x)
            if not plain:
                if thml:   # only page breaks
                    pending_pb.append(thml)
                continue
            if state == "text" and (cfg.get("end") and plain == cfg["end"]
                                    or cfg.get("end_startswith") and plain.startswith(cfg["end_startswith"])):
                state = "back" if back else "post"
                if state == "post":
                    continue
            if state == "back":
                if plain.startswith(back["until"]):
                    state = "post"
                    continue
                put(back_div, thml, "editorial")
                continue
            if plain in drop:
                continue
            if state == "front":
                put(front, thml, "editorial")
                continue
            if target is None:
                target = work
            if chap_head_re and not heading_anchor and (mh := chap_head_re.match(plain)):
                c = num(mh.group(1))
                if not (target.typ == "Chapter" and target.n == c):
                    in_bracket = False
                    target = new_chapter(book or work, c, "")
                    if not cfg.get("chapter_heading_text"):
                        heading_anchor = f"heading:{c}"   # else the paragraph is the chapter's text: '43. And that ...'
                    elif not target.title:
                        target.title = f"Chapter {c}"
            is_heading = x.tag in HEADINGS
            if is_heading and book is not None and target in (book,) + tuple(i for i in book.items if isinstance(i, Div)):
                continue   # 'BOOK II': the division's title
            if heading_anchor:
                split = splits.get(heading_anchor)
                heading_anchor = False
                rest = None
                if split and escape(split) in thml:
                    i = thml.index(escape(split))
                    thml, rest = thml[:i].rstrip(), thml[i:]
                    plain = plain[:plain.index(split)].rstrip()
                if not target.title:
                    target.title = plain[:200]
                put(target, thml, "editorial")
                if rest:
                    put(target, rest, "text")   # the chapter's text, run on in its heading's paragraph
                continue
            if sec_re and state == "text" and (ms := sec_re.match(plain)):
                section = num(ms.group(1))
                rest_plain = plain[ms.end():].strip(" .:—-")
                # where the question starts in the ThML: its first words, with any line breaks or tags between them
                words = rest_plain.split()[:5]
                mk = re.search(r"(?:\s|<[^>]+>)+".join(re.escape(escape(w)) for w in words), thml) if words else None
                if mk:
                    i = mk.start()
                    put(target, thml[:i].rstrip(), "editorial")
                    put(target, thml[i:], "text")   # the question, run on in its heading's paragraph
                else:
                    put(target, thml, "editorial")
                continue
            if cfg.get("numbered_sections") and state == "text" and (mn := re.match(r"^(\d{1,3})\.\s", plain)):
                section = int(mn.group(1))   # '12. Psalm 26: …': the translator's section numbers
            kind_ = "text"
            if set((x.get("class") or "").split()) & set(cfg.get("editorial_classes", [])):
                put(target, thml, "editorial")   # <p class="smallish">: the transcriber's remarks
                continue
            if cfg.get("bracketed") == "editorial":
                # a summary runs from a paragraph opening '[' to the first that closes ']' (counting brackets fails:
                # the transcriptions drop some), and never past the chapter
                if plain.startswith("["):
                    in_bracket = True
                if in_bracket:
                    kind_ = "editorial"
                    if re.search(r"\][\s.,;:\"'”’)]*$", plain):
                        in_bracket = False
            if re.fullmatch(r"\(.*\)\.?", plain):
                kind_ = "editorial"   # '(Here the Athens MS. ends.)': the translator's remark
            if is_heading or (cfg.get("italic_editorial", True)
                              and not re.search(r"\w", re.sub(r"[\[\]().,;:—\-]", "", roman_text))):
                kind_ = "editorial"   # a heading, or the translator's note in italics
            if openings and plain.startswith(openings):
                kind_ = "editorial"
            if cfg.get("bold_headings") and plain and "".join(
                    "".join(b.itertext()) for b in x.iter("b", "strong") if b.getparent().tag not in ("b", "strong")
            ).split() == plain.split():
                kind_ = "editorial"   # '<p><b><u>To the Galatians</u></b></p>': a heading
            for cn, opening in cfg.get("chapter_starts", {}).items():
                # a chapter whose number the transcription lost: it starts at these words, inside a paragraph
                words = opening.split()
                if kind_ == "text" and opening in " ".join(plain.split()) and (mk := re.search(
                        r"(?:\s|<[^>]+>)+".join(re.escape(escape(w)) for w in words), thml)):
                    if thml[:mk.start()].strip():
                        put(target, thml[:mk.start()].rstrip(), kind_)
                    target = new_chapter(book or work, num(cn), f"Chapter {cn}")
                    thml = thml[mk.start():]
                    break
            put(target, thml, kind_)

    (back_div if back_div and back_div.items else work).items.extend(pending_pb)
    if inline_notes:
        resolve_notes(work, counts, note_missing)
        if note_missing:
            print(f"  warning: {len(note_missing)} note markers with no note after their chapter: {note_missing[:10]}",
                  file=sys.stderr)
    if inline.missing:
        print(f"  warning: {len(inline.missing)} footnote markers with no note on the notes page: {inline.missing[:10]}",
              file=sys.stderr)
    unused = sorted(set(notes) - used, key=lambda k: int(k) if k.isdigit() else 0)
    if unused:
        print(f"  warning: {len(unused)} footnotes have no marker in the text: {unused[:10]}", file=sys.stderr)
    if unclosed:
        print(f"  note: a [bracketed] summary with no closing bracket runs to the end of {', '.join(unclosed)}; check "
              f"that it is all summary", file=sys.stderr)
    if stray:
        print(f"  warning: {len(stray)} bits of text outside any paragraph, left out: {stray[:5]}", file=sys.stderr)
    for d in (x for x in work.items if isinstance(x, Div)):
        for c in (x for x in d.items if isinstance(x, Div)):
            if not c.title:
                c.title = f"Chapter {roman(c.n).upper()}"
    return front, work, back_div, counts


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("vol")
    ap.add_argument("--config", default=os.path.join(HERE, "pearse_works.json"))
    ap.add_argument("--src", default=os.path.join(HERE, "texts", "pearse"))
    ap.add_argument("--out")
    ap.add_argument("--fetch", action="store_true", help="download the work's pages from tertullian.org if missing")
    args = ap.parse_args()
    with open(args.config, encoding="utf-8") as f:
        cfg = json.load(f)[args.vol]
    if args.fetch:
        fetch(["index.htm"] + cfg["pages"] + ([cfg["notes"]] if cfg.get("notes") else []), args.src)
    out = args.out or os.path.join(HERE, "texts", f"{args.vol}.xml")
    if cfg.get("excluded"):
        sys.exit(f"{args.vol} is excluded: {cfg['excluded']}")
    if cfg.get("page_works"):
        # a volume of short works, one to a page (Jerome's prefaces): each is a work of its own, cited by its
        # label and linked to its own page
        base = cfg["url"].rsplit("/", 1)[0] + "/"
        parts, counts = [], {}
        for i, pw in enumerate(cfg["page_works"], 1):
            sub = {**cfg, **{k: v for k, v in pw.items() if k not in ("page", "label")}, "pages": [pw["page"]]}
            sub.pop("page_works")
            sub["_start_pb"] = f'<pb n={quoteattr(pw["label"])} link={quoteattr(base + pw["page"])}/>'
            f_, w_, b_, c_ = convert(args.vol, sub, args.src, ids=(f"f{i:02d}", f"w{i:02d}", f"b{i:02d}"))
            parts += [d.xml() for d in (f_, w_, b_) if d is not None and d.items]
            for k, v in c_.items():
                counts[k] = counts.get(k, 0) + v
            counts["pb"] = counts.get("pb", 0) + 1
        write(args, cfg, parts, counts, out)
        return
    front, work, back_div, counts = convert(args.vol, cfg, args.src)
    parts = [d.xml() for d in (front, work, back_div) if d is not None and d.items]
    write(args, cfg, parts, counts, out)


def write(args, cfg, parts, counts, out):
    comments = (f"Converted from {cfg['url']} by pearse_to_thml.py. Translated by {cfg.get('translator', '?')}: "
                f"{cfg.get('published', '')}. {cfg.get('licence', '')}")
    head = (f"<ThML.head><electronicEdInfo><authorID>pearse</authorID><bookID>{escape(args.vol)}</bookID>"
            f"<DC><DC.Title>{escape(cfg['author'] + ', ' + cfg.get('volume_title', cfg['title']))}</DC.Title>"
            f"<DC.Identifier>{escape(cfg['url'])}</DC.Identifier></DC>"
            f"<shortTitle>{escape(cfg.get('label', args.vol))}</shortTitle>"
            f"<comments>{escape(comments)}</comments></electronicEdInfo></ThML.head>")
    xml = f'<?xml version="1.0" encoding="UTF-8"?>\n<ThML>\n{head}\n<ThML.body>\n' + "\n".join(parts) + "\n</ThML.body>\n</ThML>\n"
    etree.fromstring(xml.encode("utf-8"), etree.XMLParser(huge_tree=True))   # it must parse
    with open(out, "w", encoding="utf-8") as f:
        f.write(xml)
    print(f"{out}: " + ", ".join(f"{k} {v}" for k, v in counts.items()))


if __name__ == "__main__":
    main()
