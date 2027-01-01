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
import codecs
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

from printed_refs import mark_xml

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
# Lee's Theophania: '<A HREF="#2"><SPAN CLASS=pb>|2</SPAN></A>'; Philostorgius links some to the notes page
# ('<A HREF="philostorgius_fn.htm#520"><SPAN CLASS=pb>|520</SPAN></A>')
HREF_PB_RE = re.compile(r'<a\s+href="[^"#]*#\w+"\s*>\s*<span\s+class="?pb"?\s*>\s*\|\s*(\w+)\s*</span>\s*</a>', re.I)
EMPTY_PB_ANCHOR_RE = re.compile(r'<a\s+name="p\w+"\s*>\s*<span\s+class="?pb"?\s*>\s*</span>\s*</a>', re.I)
EMPTY_PB_RE = re.compile(r'<span\s+class="?pb"?\s*>\s*</span>', re.I)
# (Philostorgius wraps some in a font: '<a href="philostorgius_fn.htm#46"><FONT CLASS=f6><sup>46</sup></FONT></a>')
FNREF_RE = re.compile(
    r'(?:<sup>\s*)?<a\s+href="[^"#]*_fn\.html?#(\w+)"[^>]*>\s*(?:<font[^>]*>\s*)?(?:<sup>)?\s*[\w*]+\s*(?:</sup>)?'
    r'\s*(?:</font>\s*)?</a>'
    r'(?:(?:&nbsp;|\s)*</sup>)?', re.I)
SAME_PAGE_FNREF_RE = re.compile(
    r'(?:<sup>\s*)?<a\s+href="#(\d+)"[^>]*>\s*(?:<sup>)?\s*[\w*]+\s*(?:</sup>)?\s*</a>(?:(?:&nbsp;|\s)*</sup>)?', re.I)
# an unlinked marker: '<SUP>2</SUP>', '<sup>a</sup>', '<SUP><br>2</SUP>' (Photius: notes after each codex)
INLINE_FNREF_RE = re.compile(r'<sup>\s*(?:<br\s*/?>\s*)?([0-9]{1,3}[a-z]?|[a-z])\s*</sup>', re.I)
BLOCKS = {"p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre"}
HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}


def _cp1252_bytes(err):
    """A byte that is not UTF-8 is read as Windows-1252: a stray 'ü' (0xfc) in a UTF-8 page."""
    return err.object[err.start:err.end].decode("cp1252", errors="replace"), err.end


codecs.register_error("cp1252_fallback", _cp1252_bytes)


def load(path, same_page_notes=False, inline_notes=False, drop_markers=False, fixes=(), remove=(), notes_page=None):
    with open(path, encoding="utf-8", errors="cp1252_fallback") as f:
        s = f.read()
    for pat in remove:   # remove_patterns: '[<font size="1">margin summary</font>]' run into the text
        s = re.sub(pat, "", s, flags=re.S | re.I)
    for old, new in fixes:   # a slip in the transcription, corrected in the work's settings
        if s.count(old) != 1:
            raise SystemExit(f"fixes: {old!r} is in {os.path.basename(path)} {s.count(old)} times, not once")
        s = s.replace(old, new)
    s = EMPTY_PB_ANCHOR_RE.sub("", s)   # '<A NAME="p147"><SPAN CLASS=pb></SPAN></A>': a stray repeat
    s = PB_RE.sub(r'<pbmark n="\1"></pbmark>', s)
    s = HREF_PB_RE.sub(r'<pbmark n="\1"></pbmark>', s)
    s = EMPTY_PB_RE.sub("", s)
    s = FNREF_RE.sub(r'<fnref n="\1"></fnref>', s)
    if notes_page:   # a notes page not named '…_fn.htm': 'palladius_dialogus_03_footnotes.htm#24'
        s = re.sub(FNREF_RE.pattern.replace(r'[^"#]*_fn\.html?#', re.escape(notes_page) + "#"),
                   r'<fnref n="\1"></fnref>', s, flags=re.I)
    if same_page_notes:
        s = SAME_PAGE_FNREF_RE.sub(r'<fnref n="\1"></fnref>', s)
    if inline_notes:
        s = INLINE_FNREF_RE.sub(r'<fnref n="\1" inline="1"></fnref>', s)
    elif drop_markers:
        s = INLINE_FNREF_RE.sub("", s)   # markers of notes the page does not have
    root = lxml.html.fromstring(s)
    greek_fonts(root)
    return root


def _own_text(el):
    """A blockquote whose text is its own, not in paragraphs inside it (Gifford's verse quotations): a block."""
    if any(isinstance(c.tag, str) and c.tag in BLOCKS | {"blockquote", "div", "table"} for c in el):
        return False
    return bool((el.text or "").strip() or any((c.tail or "").strip() for c in el))


def _only_links(el):
    """A paragraph whose words are all in links to places on its page: a table of contents."""
    linked = "".join("".join(a.itertext()) for a in el.iter("a") if (a.get("href") or "").startswith("#"))
    return bool(linked.strip()) and re.sub(r"\W", "", linked) == re.sub(r"\W", "", el.text_content())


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
        elif ch.tag in BLOCKS or (ch.tag in ("blockquote", "div") and _own_text(ch)):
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


def pb_tag(n, page_url=None, anchor=None, with_id=True):
    """<pb n="28" id="p28"/>; in a work on several pages, with its page's URL ('link'), the importer's link for it."""
    link = f" link={quoteattr(page_url + ('#p' + anchor if anchor else ''))}" if page_url else ""
    pid = f" id={quoteattr('p' + n)}" if with_id else ""
    return f"<pb n={quoteattr(n)}{pid}{link}/>"


class Inline:
    """The ThML for a block's content, and its plain text."""

    def __init__(self, notes, counts, used, drop_classes=()):
        self.notes, self.counts, self.used = notes, counts, used
        self.missing = []
        self.note_ids = set()
        self.drop_classes = set(drop_classes)
        self.prefix = ""     # page_notes: the page's number, so each page's note ids differ
        self.page_prefix = ""   # page_prefix: 'ii.', the second volume's pages
        self.page_url = None    # a work on several pages: each page mark links to its own page
        self.restart_prefix = None   # restart_prefix: where the pages start again (a second volume), this prefix
        self.last_page = None

    def page_label(self, raw):
        """The page's citation label: the printed number, with the second volume's prefix once the numbers restart."""
        if self.restart_prefix and raw.isdigit():
            if self.last_page is not None and int(raw) < self.last_page - 50 and not self.page_prefix:
                self.page_prefix = self.restart_prefix
            self.last_page = int(raw)
        return self.page_prefix + raw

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
                n = self.page_label(ch.get("n"))
                self.counts["pb"] += 1
                self.thml.append(pb_tag(n, self.page_url, ch.get("n")))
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
                    nid = f"fn{self.prefix}{n}"
                    k = 2
                    while nid in self.note_ids:   # one note marked twice or more: fn11-2, fn11-3
                        nid, k = f"fn{self.prefix}{n}-{k}", k + 1
                    self.note_ids.add(nid)
                    self.used.add(n)
                    self.thml.append(f'<note place="end" n={quoteattr(n)} id={quoteattr(nid)}>{body}</note>')
            elif tag == "br":
                self._text(" ", italic)
            elif tag in ("script", "style", "img"):
                pass
            elif self.drop_classes and set((ch.get("class") or "").split()) & self.drop_classes:
                pass   # '<span class="greekno">{2}</span>': the Greek edition's pages
            else:
                self._walk(ch, italic or tag in ("i", "em"))
            self._text(ch.tail, italic)


def read_notes(path, counts, fixes=()):
    """{'76': '<p>…</p>'} from the notes page: '<p><a name="76"></a>76. <sup>p.vi 1</sup> text</p>'. A rule ends
    the last note (the page's footer follows). fixes: the work's fixes for the notes page."""
    root = load(path, fixes=fixes)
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


INLINE_SECTION_RE = re.compile(r"<note\b[^>]*>|</note>|<[^>]+>|\[(\d{1,3})\]")


def split_inline_sections(thml, current):
    """inline_sections: '[1] THE first time … [2] When I visited …', the edition's section numbers printed inside
    the paragraphs (Butler's, in Clarke's Lausiac History). [(section, thml), …]: the paragraph cut at each marker
    outside the notes, where the numbers go up (or start again at 1); a piece before the first marker continues
    the current section."""
    cuts, depth, last = [], 0, current or 0
    for m in INLINE_SECTION_RE.finditer(thml):
        tok = m.group(0)
        if tok.startswith("<note"):
            depth += 1
        elif tok == "</note>":
            depth -= 1
        elif m.group(1) and depth == 0:
            n = int(m.group(1))
            if n > last or n == 1:
                cuts.append((m.start(), n))
                last = n
    if not cuts:
        return [(None, thml)]
    pieces, start, sec = [], 0, None
    for pos, n in cuts:
        pieces.append((sec, thml[start:pos]))
        start, sec = pos, n
    pieces.append((sec, thml[start:]))
    out = []
    carry = ""
    for sec, seg in pieces:
        if not re.search(r"\w", re.sub(r"<[^>]+>", "", seg)):   # only tags, page breaks or a stray '[ '
            carry += seg
            continue
        out.append((sec, (carry + seg).strip()))
        carry = ""
    if carry and out:
        out[-1] = (out[-1][0], out[-1][1] + carry)
    return out


def split_marks(thml, mark_re):
    """book_chapter_marks: '… as follows: [II. 8.] As it was now supposed …': [(match or None, thml), …], the
    paragraph cut at each mark outside the notes and tags; the first piece (None) is what comes before a mark."""
    tok = re.compile(r"<note\b[^>]*>.*?</note>|<[^>]+>|" + mark_re.pattern, re.S)
    cuts = [m for m in tok.finditer(thml) if not m.group(0).startswith("<")]
    if not cuts:
        return [(None, thml)]
    out, start, cur = [], 0, None
    for m in cuts:
        out.append((cur, thml[start:m.start()]))
        start, cur = m.start(), m
    out.append((cur, thml[start:]))
    return [(m, seg.strip()) for m, seg in out if m is not None or re.search(r"\w", re.sub(r"<[^>]+>", "", seg))]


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


ORDINALS = {w: i for i, w in enumerate("first second third fourth fifth sixth seventh eighth ninth tenth eleventh "
                                       "twelfth thirteenth fourteenth fifteenth".split(), 1)}


def num(s):
    return (int(s) if s.isdigit() else roman_to_int(s) if re.fullmatch(r"[IVXLCivxlc]+", s)
            else ORDINALS.get(s.lower(), 0))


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
    notes = (read_notes(os.path.join(src, cfg["notes"]), counts, cfg.get("fixes", {}).get(cfg["notes"], ()))
             if cfg.get("notes") else {})
    page_notes = bool(cfg.get("page_notes"))   # each page's notes are at its foot: '<A NAME="#3"></A>3. …'
    same_page = cfg.get("notes") in cfg["pages"] or page_notes
    book_head_re = re.compile(cfg["book_heading"]) if cfg.get("book_heading") else None
    unused_page_notes = []
    inline_notes = bool(cfg.get("inline_notes"))
    unpaged = cfg.get("unpaged")          # 'cod. {n}': no printed pages; each chapter is cited by its number
    text_block = cfg.get("text_block")    # {starts, chapter, heading, title}: the paragraph where the text starts
    back = cfg.get("back")                # {title, until}: what follows the text, kept as editorial; with
    #                                       "kind": "text", a work of its own, read like the text (Nestorius' fragments)
    used = set()
    inline = Inline(notes, counts, used, cfg.get("drop_classes", ()))
    inline.restart_prefix = cfg.get("restart_prefix")
    book_re = re.compile(cfg["book_anchor"]) if cfg.get("book_anchor") else None
    chap_re = re.compile(cfg["chapter_anchor"]) if cfg.get("chapter_anchor") else None
    # a heading line that starts a chapter where the page has no anchor for it ('56. [Theodoret…]')
    chap_head_re = re.compile(cfg["chapter_heading"]) if cfg.get("chapter_heading") else None
    drop = set(cfg.get("drop", []))
    drop_starts = tuple(cfg.get("drop_startswith", []))   # a running title each page repeats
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
    # inline_sections: true, or {"after": anchor}: the section numbers are read from that anchor on (Palladius:
    # the Preface and the Letter to Lausus, before the Prologue, number theirs from [1] again)
    inline_sections = cfg.get("inline_sections")
    sections_on = bool(inline_sections) and not (isinstance(inline_sections, dict) and inline_sections.get("after"))

    def pb_xml(n, anchor):
        link = ""
        if inline.page_url:   # a work on several pages: the chapter's own page
            link = f" link={quoteattr(inline.page_url + ('#' + anchor if anchor else ''))}"
        return f'<pb n={quoteattr(n)}' + (f' id={quoteattr(anchor)}' if anchor else "") + link + "/>"

    def new_chapter(parent, c, anchor, title=""):
        nonlocal pending_pb, section
        section = None
        d = parent.child(Div(f"{parent.id}.c{c}", parent.level + 1, title, "Chapter", c))
        counts["chapters"] += 1
        if unpaged:
            bk = book.n if book is not None else ""
            pending_pb.append(pb_xml(unpaged.format(n=c, book=bk) if c else
                                     cfg.get("unpaged_start", "pref.").format(book=bk), anchor))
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

    # book_chapter_marks: '[II. 8.]', the source's book and chapter printed where its words begin (Payne Smith's John
    # of Ephesus, who moves chapters between books): each mark opens that book and chapter, a new division whenever
    # the book changes, so the document's order (and its pages) is kept; page_books: each file opens its book with
    # a chapter 0, the translator's introduction (editorial), up to the first mark
    bcm_re = re.compile(cfg["book_chapter_marks"]) if cfg.get("book_chapter_marks") else None
    used_ids = set()
    intro_book = None

    def uniq(div_id):
        k, out = 2, div_id
        while out in used_ids:
            out, k = f"{div_id}-{k}", k + 1
        used_ids.add(out)
        return out

    def goto_mark(b, c):
        nonlocal book, target, section
        section = None
        if book is None or book.n != b:
            book = work.child(Div(uniq(f"{cfg.get('book_id_prefix', work.id)}.{roman(b)}"), 2, f"Book {b}", "Book", b))
            counts["books"] += 1
            target = None
        if not (target is not None and target.typ == "Chapter" and target.n == c and target in book.items):
            target = book.child(Div(uniq(f"{book.id}.c{c}"), 3, f"Chapter {roman(c).upper()}" if c else "Introduction",
                                    "Chapter", c))
            counts["chapters"] += 1

    def new_book(n, label):
        nonlocal book, target, section
        section = None
        book = work.child(Div(f"{cfg.get('book_id_prefix', work.id)}.{roman(n)}", 2, f"Book {label}", "Book", n))
        counts["books"] += 1
        target = book
        if n in book_chapters:
            c = book_chapters[n]
            target = book.child(Div(f"{book.id}.c{c}", 3, "Proem" if c == 0 else f"Chapter {roman(c).upper()}",
                                    "Chapter", c))
            counts["chapters"] += 1
            if unpaged:
                pending_pb.append(pb_xml(cfg.get("unpaged_start", "pref.").format(book=n) if c == 0 else
                                         unpaged.format(n=c, book=n), ""))
                counts["pb"] += 1

    for pi, page in enumerate(cfg["pages"], 1):
        root = load(os.path.join(src, page), same_page, inline_notes, cfg.get("drop_note_markers"),
                    cfg.get("fixes", {}).get(page, ()), cfg.get("remove_patterns", ()),
                    cfg.get("notes") if cfg.get("notes") and cfg.get("notes") not in cfg["pages"] else None)
        body = root.find("body") if root.find("body") is not None else root
        inline.page_prefix = cfg.get("page_prefix", {}).get(page, inline.page_prefix)   # from this page on
        if len(cfg["pages"]) > 1 or cfg.get("_start_pb"):
            inline.page_url = BASE + page   # its page marks link to their own page
        if page in cfg.get("page_starts", {}):   # the printed page the file starts on, before its first marker
            n = cfg["page_starts"][page]
            if n.isdigit():
                inline.last_page = int(n)
            pending_pb.append(pb_tag(n, inline.page_url, with_id=False))   # its id is the page's own marker's
            counts["pb"] += 1
        if page in cfg.get("notes_pages", {}):   # this page's notes are on a notes page of its own
            inline.notes = read_notes(os.path.join(src, cfg["notes_pages"][page]), counts)
            inline.used = set()
            inline.prefix = f"{pi}-"
        if page_notes:
            inline.notes = read_notes(os.path.join(src, page), counts)
            inline.used = set()
            inline.prefix = f"{pi}-" if not cfg.get("_start_pb") else f"{ids[1]}.{pi}-"   # page_works: each its own
        if bcm_re and page in cfg.get("page_books", {}) and state == "text":
            book = None
            intro_book = cfg["page_books"][page]   # the translator's introduction to the book, if any, up to the first mark
        if cfg.get("page_chapters") and page in cfg["page_chapters"] and state == "text":
            # each file is one chapter (Philoxenus: a discourse to a file, with no anchors)
            c = cfg["page_chapters"][page]
            target = new_chapter(book or work, c, "", cfg.get("page_chapter_title", "Chapter {n}").format(n=c))
            heading_anchor = False
        for kind, x in events(body, cfg.get("table")):
            if state == "post":
                break
            if page_notes and kind == "anchor" and x.isdigit() and x in inline.notes:
                break   # the page's notes: the rest of the page
            if kind == "anchor":
                if state == "pre" and x == cfg.get("front"):
                    state, target = "front", front
                if x == cfg.get("text"):
                    state = "text"
                if isinstance(inline_sections, dict) and x == inline_sections.get("after"):
                    sections_on = True
                if state != "text":
                    continue
                if book_re and (m := book_re.match(x)):
                    new_book(num(m.group(1)), m.group(1))
                elif chap_re and (m := chap_re.match(x)):
                    c = num(m.group(m.lastindex))
                    parent = book or work
                    # chapter_anchor_text: the anchor opens the chapter's own text ('I. I have received the letter'),
                    # so its paragraph is not a heading (Joshua the Stylite)
                    heading_anchor = False if cfg.get("chapter_anchor_text") else x
                    if in_bracket:
                        unclosed.append(target.id)   # its closing ']' is missing: the run ends with the chapter
                    in_bracket = False
                    if target is not None and target.typ == "Chapter" and target.n == c and target in parent.items:
                        continue   # '3_intro' inside the book's proem (book_chapters: 0)
                    target = new_chapter(parent, c, x, f"Chapter {c}" if cfg.get("chapter_anchor_text") else "")
                continue
            if kind == "hr":
                continue
            if kind == "pb":
                pb = pb_tag(inline.page_label(x), inline.page_url, x)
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
                    # page_works: the work's first page, which its file marks before the text, keeps its file's link
                    pending_pb = [pb_tag(n, inline.page_url, n) if cfg.get("_start_pb") else
                                  f'<pb n={quoteattr(n)} id={quoteattr("p" + n)}/>']
                continue
            if inline_notes and x.tag == "p" and "small" in (x.get("class") or "").split() and state == "text":
                (target or work).notes.update(note_block(x, counts))   # the notes of the chapter just read
                continue
            if cfg.get("contents_links") and _only_links(x):
                continue   # the page's list of its chapters: '<a href="#SERMON XII.">Sermon 12.</a>'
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
                if back.get("kind") != "text":
                    put(back_div, thml, "editorial")
                    continue
                target = back_div   # its paragraphs are classed as the text's are
            if plain in drop or drop_starts and plain.startswith(drop_starts):
                continue
            if state == "front":
                put(front, thml, "editorial")
                continue
            if book_head_re and state == "text" and (mb := book_head_re.match(plain)):
                n = num(next(g for g in mb.groups() if g))   # the first group that matched
                if not (book is not None and book.n == n):
                    new_book(n, str(n))
                continue   # 'BOOK 1': the book's heading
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
            ns = cfg.get("numbered_sections")
            if isinstance(ns, list):   # only in these chapters ('1.1': book 1, chapter 1): elsewhere '1.' is a list
                ns = f"{book.n if book is not None else ''}.{target.n if target is not None else ''}" in ns
            if ns and state == "text" and (mn := re.match(r"^(?:/\s*)?(\d{1,3})\.(?:\s|\.)", plain)):
                # '12. Psalm 26: …': the translator's section numbers ('/ 15.': after a mark of the Syriac's page)
                section = int(mn.group(1))
            if cfg.get("numbered_chapters") and state == "text" and (mn := re.match(r"^(\d{1,3})\.\s", plain)):
                # '12. …': the only division below the book (Lee's Theophania), so cited as a chapter: 4.12
                target = new_chapter(book or work, int(mn.group(1)), "", f"§ {mn.group(1)}")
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
            if cfg.get("editorial_pattern") and re.match(cfg["editorial_pattern"], plain):
                kind_ = "editorial"   # a heading the page does not mark: '[P. 26] THE SECOND DISCOURSE: …'
            if re.match(r"\[(?:Selected |All )?[Ff]ootnotes", plain):
                kind_ = "editorial"   # '[Footnotes moved to the end and numbered]': the transcriber's remark
            if not re.search(r"\w", plain):
                kind_ = "editorial"   # '------------------': a rule
            centred = (x.get("align") or "").lower() == "center"
            all_italic = not re.search(r"\w", re.sub(r"[\[\]().,;:—\-]", "", roman_text))
            if cfg.get("center_italic_text") and centred and all_italic and not is_heading and re.search(r"\w", plain):
                put(target, thml, "text")   # a lemma: the Gospel words commented on (Cyril), centred, in italics
                continue
            if cfg.get("center_editorial") and centred:
                kind_ = "editorial"   # a centred line is a heading: 'The Object and Contents of the Work.'
                if re.fullmatch(r"(?i)chapter\s+\w+\.?(?:\s*\((?:\d+|[a-d])\))?", target.title or "") and target.np == 1:
                    target.title = plain[:200]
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
            if bcm_re and state == "text":
                pieces = split_marks(thml, bcm_re)
                for m, seg in pieces:
                    if m is not None:
                        goto_mark(num(m.group(1)), int(m.group(2)))
                        intro_book = None
                    elif intro_book is not None:
                        goto_mark(intro_book, 0)
                        intro_book = None
                    # a piece is the translator's in a book's introduction (chapter 0, before the first mark), or when
                    # it starts with one of the editorial_openings (his summaries, some under a mark, and his lead-ins
                    # to a mark in mid-paragraph); the rest of a chapter, marked or not, is the author's
                    seg_plain = re.sub(r"\s+", " ", html.unescape(re.sub(r"<note\b.*?</note>|<[^>]+>", "", seg, flags=re.S))).strip()
                    ed = (m is None and (target.n == 0 or kind_ == "editorial")
                          or bool(openings) and seg_plain.startswith(openings))
                    put(target, seg, "editorial" if ed else "text")
                continue
            if sections_on and kind_ == "text" and state == "text":
                for sec, seg in split_inline_sections(thml, section):
                    if sec is not None:
                        section = sec
                    put(target, seg, kind_)
                continue
            put(target, thml, kind_)

        if page_notes or page in cfg.get("notes_pages", {}):
            unused_page_notes += [f"{page}#{k}" for k in sorted(set(inline.notes) - inline.used, key=int)]

    (back_div if back_div and back_div.items else work).items.extend(pending_pb)
    if unused_page_notes:
        print(f"  warning: {len(unused_page_notes)} footnotes have no marker in the text: {unused_page_notes[:10]}",
              file=sys.stderr)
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
        fetch(["index.htm"] + cfg["pages"] + ([cfg["notes"]] if cfg.get("notes") else [])
              + list(cfg.get("notes_pages", {}).values()), args.src)
    out = args.out or os.path.join(HERE, "texts", f"{args.vol}.xml")
    if cfg.get("excluded"):
        sys.exit(f"{args.vol} is excluded: {cfg['excluded']}")
    if cfg.get("page_works"):
        # a volume of short works, one to a page (Jerome's prefaces): each is a work of its own, cited by its
        # label and linked to its own page
        base = cfg["url"].rsplit("/", 1)[0] + "/"
        parts, counts = [], {}
        for i, pw in enumerate(cfg["page_works"], 1):
            # a work on several pages gives pages, not page (Cyril's Five Tomes against Nestorius, a tome to a page)
            sub = {**cfg, **{k: v for k, v in pw.items() if k not in ("page", "label", "start_page")},
                   "pages": pw.get("pages") or [pw["page"]]}
            sub.pop("page_works")
            # cited by its label, or where the page has printed pages, by the page it starts on (start_page)
            sub["_start_pb"] = (f'<pb n={quoteattr(pw.get("start_page", pw.get("label", "")))} '
                                f'link={quoteattr(base + sub["pages"][0])}/>')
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
    if cfg.get("scripture", True):   # the printed references, as <scripRef> (printed_refs.py)
        xml, counts["scripture"] = mark_xml(xml)
    with open(out, "w", encoding="utf-8") as f:
        f.write(xml)
    print(f"{out}: " + ", ".join(f"{k} {v}" for k, v in counts.items()))


if __name__ == "__main__":
    main()
