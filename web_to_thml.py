#!/usr/bin/env python3
"""Convert a work transcribed on a website other than Pearse's (series Web) to ThML for import_ccel_thml.py.

    python3 web_to_thml.py web01 [--fetch] [--out FILE]

Settings are in web_works.json (see its _comment). Written for Lectionary Central's transcription of Gregory's Morals on
Job (Library of the Fathers, 1844-50): pages saved from Word, one paragraph to a <p>, no printed page numbers. Each
book is a page, its sections numbered '12.' through the book; the verse of Job commented on ('Ver. 5. …') and the
paragraphs that run on from a section are text. The chapter marks ('[iv]') are kept as editorial lines but are not
divisions: the transcription leaves out about forty of them, and the scans do not show where all of them go, so the work
is cited by book and section (Morals 10.29; 'Morals 10.15.29' drops the chapter). Centred lines (the title block, the
book's summary) and the '[MYSTICAL INTERPRETATION]' headings are editorial. With no printed pages, each section's page
mark is its book and section ('12.4'), linked to the book's page on the site.
"""
import argparse
import html
import json
import os
import re
import sys
import time
import urllib.request
from xml.sax.saxutils import escape, quoteattr

HERE = os.path.dirname(os.path.abspath(__file__))
ROMAN = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100}

CHAPTER_RE = re.compile(r"^\[([ivxlc]+)\.?\]\s*(.*)$")
SECTION_RE = re.compile(r"^(\d{1,3})\.\s")
EPISTLE_CHAPTER_RE = re.compile(r"^([IVX]+)\.\s")
HEADING_RE = re.compile(r"^\[?[A-Za-z ]*INTERPRET\w*\.?\]?$|^THE PREFACE\.?$", re.I)
NOTE_MARK_RE = re.compile(r"\s?\[([a-z])\]")
RULE_RE = re.compile(r"^[_\-*\s]+$")


def roman_to_int(s):
    total, prev = 0, 0
    for ch in reversed(s.lower()):
        v = ROMAN[ch]
        total = total - v if v < prev else total + v
        prev = max(prev, v)
    return total


def paragraphs(raw):
    """(text, centred) for each non-empty <p> of a page saved from Word."""
    out = []
    for m in re.finditer(r"(?is)<p([^>]*)>(.*?)</p>", raw):
        attrs, body = m.group(1), m.group(2)
        text = html.unescape(re.sub(r"<[^>]+>", "", body)).replace("\xa0", " ")
        text = re.sub(r"\s+", " ", text).strip()
        if text:
            out.append((text, "center" in attrs.lower()))
    return out


def fetch(cfg, dest):
    os.makedirs(dest, exist_ok=True)
    for w in cfg["works"]:
        for pg in w["pages"]:
            path = os.path.join(dest, pg["file"])
            if os.path.exists(path):
                continue
            req = urllib.request.Request(cfg["base"] + pg["file"], headers={"User-Agent": "fathers-lookup (public-domain texts)"})
            with urllib.request.urlopen(req, timeout=60) as r, open(path, "wb") as f:
                f.write(r.read())
            time.sleep(2)


class Out:
    def __init__(self):
        self.lines, self.np, self.counts = [], {}, {"pb": 0, "text": 0, "editorial": 0, "note": 0, "works": 0, "books": 0, "chapters": 0}
        self.warnings, self.labels, self.note_n = [], set(), 0

    def para(self, div, kind, text, section=None, notes=()):
        self.np[div] = self.np.get(div, 0) + 1
        sec = f' section="{section}"' if section is not None else ""
        body = escape(text)
        for mark, note_text in notes:
            # the epistle's notes are lettered [a], [b]…; a book's '[Note: …]' are numbered n1, n2…
            n = ord(mark) - ord("a") + 1 if len(mark) == 1 else int(mark[1:])
            note = (f'<note place="end" n="{n}" id={quoteattr(f"fn{div}-{mark}")}><p>{escape(note_text)}</p></note>')
            body = body.replace(f"\x00{mark}\x00", note, 1)
        body = re.sub(r"\x00[a-z0-9]+\x00", "", body)
        self.lines.append(f'<p id={quoteattr(f"{div}-p{self.np[div]}")} class="{kind}"{sec}>{body}</p>')
        self.counts[kind] += 1


def convert_page(out, cfg, work, pg, raw, fixes):
    paras = paragraphs(raw)
    for fix in fixes:
        # [old, new], or [old, new, k]: the k-th paragraph (from 1) that has old, where old is in more than one
        old, new = fix[0], fix[1]
        hits = [i for i, (t, _) in enumerate(paras) if old in t]
        if len(fix) > 2:
            hits = hits[fix[2] - 1:fix[2]]
        elif len(hits) != 1:
            sys.exit(f"{pg['file']}: fix {old!r} found in {len(hits)} paragraphs, not one")
        if not hits or paras[hits[0]][0].count(old) != 1:
            sys.exit(f"{pg['file']}: fix {old!r} not found where expected")
        t, c = paras[hits[0]]
        paras[hits[0]] = (t.replace(old, new), c)
    kind = pg.get("kind", "book")
    url = cfg["base"] + pg["file"]
    label_tpl = pg.get("page_label") or work.get("page_label") or "{book}.{chapter}"
    book = pg.get("book")
    wid = work["id"]

    # the title block: from the heading that names this page ('BOOK XII.', 'THE PREFACE,', 'THE EPISTLE,') to the first
    # paragraph not centred; before it, the site's own header and the Morals' general title
    if kind == "book":
        start = next((i for i, (t, _) in enumerate(paras) if re.fullmatch(r"BOOK [IVXL]+\.", t)), None)
    else:
        start = next((i for i, (t, _) in enumerate(paras) if re.fullmatch(rf"THE {kind.upper()},?", t)), None)
    if start is None:
        sys.exit(f"{pg['file']}: no heading for {kind} {book}")
    i = start + 1
    summary = []
    while i < len(paras) and paras[i][1] and not RULE_RE.match(paras[i][0]):
        summary.append(paras[i][0])
        i += 1
    # the end: the site's link to the next page ('BOOK XIII', centred, at the foot), or the rule before the notes
    end = len(paras)
    for j in range(i, len(paras)):
        t, c = paras[j]
        if RULE_RE.match(t) and len(t) > 10 or (c and re.fullmatch(r"BOOK [IVXL]+", t)):
            end = j
            break
    notes = {}
    if kind == "epistle":
        cur = None
        for t, _ in paras[end + 1:]:
            if re.fullmatch(r"BOOK [IVXL]+", t):
                break
            if m := re.match(r"^\[([a-z])\]\s*(.*)$", t):
                cur = m.group(1)
                notes[cur] = m.group(2)
            elif cur:
                notes[cur] += " " + t

    if kind == "epistle":
        div = wid
    else:
        div = f"{wid}.b{book}"
        title = "Preface" if kind == "preface" else f"Book {book}"
        out.lines.append(f'<div2 type="Book" n="{book}" title={quoteattr(title)} id={quoteattr(div)}>')
        out.counts["books"] += 1
    head_div = div
    page_mark(out, label_tpl.format(book=book, chapter=0, section=0), url)   # the heading: before section or chapter 1
    out.para(head_div, "editorial", paras[start][0].rstrip(","))
    if summary:
        out.para(head_div, "editorial", " ".join(summary))

    if kind == "epistle":
        convert_epistle(out, pg, paras[i:end], notes, label_tpl, url, div)
    else:
        convert_book(out, pg, paras[i:end], book, label_tpl, url, div)
        out.lines.append("</div2>")


def page_mark(out, label, url):
    if label in out.labels:
        return   # a section number printed twice (Book 1's 47, Book 30's 82): one mark
    out.labels.add(label)
    out.lines.append(f'<pb n={quoteattr(label)} link={quoteattr(url)}/>')
    out.counts["pb"] += 1


def convert_book(out, pg, paras, book, label_tpl, url, div):
    """A book (or the preface): sections numbered through it; chapter marks kept as editorial lines."""
    first = next((int(m.group(1)) for t, _ in paras for m in [SECTION_RE.match(t)] if m), None)
    # where the transcription lost the '1.' of the first section (Books 6, 17, 18, 35), what comes before '2.' is section 1
    section = 1 if first == 2 else None
    last_section, last_chapter = (1 if first == 2 else 0), 0
    if section:
        page_mark(out, label_tpl.format(book=book, section=section), url)
    for t, centred in paras:
        if RULE_RE.match(t):
            continue
        rest = t
        if m := CHAPTER_RE.match(t):
            n = roman_to_int(m.group(1))
            if n != last_chapter + 1:
                out.warnings.append(f"{pg['file']}: chapter mark {n} after {last_chapter}")
            last_chapter = n
            out.para(div, "editorial", f"[{m.group(1)}]")
            out.counts["chapters"] += 1
            rest = m.group(2).strip()
            if not rest:
                continue
        if HEADING_RE.match(rest) or centred:
            out.para(div, "editorial", rest)
            continue
        if m := SECTION_RE.match(rest):
            n = int(m.group(1))
            if n != last_section + 1 and not (n == 1 and section == 1 and first == 2):
                out.warnings.append(f"{pg['file']}: section {n} after {last_section}: {rest[:50]!r}")
            section = last_section = n
            page_mark(out, label_tpl.format(book=book, section=n), url)
        rest, marks = inline_notes(rest, out)
        out.para(div, "text", rest, section, marks)


def inline_notes(text, out):
    """'… not Canonical [Note: Cited by Cosin, …]': the translator's note, written into the text, made a footnote."""
    marks = []
    while (i := text.find("[Note:")) >= 0:
        depth, j = 0, i
        while j < len(text):
            depth += {"[": 1, "]": -1}.get(text[j], 0)
            if depth == 0:
                break
            j += 1
        out.note_n += 1
        key = f"n{out.note_n}"
        marks.append((key, text[i + 6:j].strip()))
        text = text[:i].rstrip() + f"\x00{key}\x00" + text[j + 1:]
        out.counts["note"] += 1
    return text, marks


def convert_epistle(out, pg, paras, notes, label_tpl, url, div):
    """The epistle: its paragraphs 'I.' to 'V.' are chapters; the salutation goes with the first."""
    chapter, pending = None, []

    def with_notes(pdiv, t):
        marks = [(mm.group(1), notes[mm.group(1)]) for mm in NOTE_MARK_RE.finditer(t) if mm.group(1) in notes]
        t = NOTE_MARK_RE.sub(lambda mm: f"\x00{mm.group(1)}\x00" if mm.group(1) in notes else mm.group(0), t)
        out.counts["note"] += len(marks)
        out.para(pdiv, "text", t, None, marks)
    for t, centred in paras:
        if RULE_RE.match(t):
            continue
        if m := EPISTLE_CHAPTER_RE.match(t):
            n = roman_to_int(m.group(1))
            if chapter is not None:
                out.lines.append("</div2>")
            chapter = n
            cdiv = f"{div}.c{n}"
            out.lines.append(f'<div2 type="Chapter" n="{n}" title={quoteattr(f"Chapter {n}")} id={quoteattr(cdiv)}>')
            page_mark(out, label_tpl.format(chapter=n), url)
            out.counts["chapters"] += 1
            for pt in pending:
                with_notes(cdiv, pt)
            pending = []
        if chapter is None:
            pending.append(t)
            continue
        with_notes(f"{div}.c{chapter}", t)
    if chapter is not None:
        out.lines.append("</div2>")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("vol", help="web01")
    ap.add_argument("--fetch", action="store_true", help="download the pages first (one at a time, with a pause)")
    ap.add_argument("--out")
    args = ap.parse_args()
    cfg = json.load(open(os.path.join(HERE, "web_works.json"), encoding="utf-8"))[args.vol]
    src = os.path.join(HERE, "texts", "web", cfg["dir"])
    if args.fetch:
        fetch(cfg, src)
    out = Out()
    fixes = cfg.get("fixes", {})
    for work in cfg["works"]:
        out.lines.append(f'<div1 title={quoteattr(work["title"])} id={quoteattr(work["id"])}>')
        out.counts["works"] += 1
        for pg in work["pages"]:
            raw = open(os.path.join(src, pg["file"]), "rb").read().decode("cp1252", errors="replace")
            convert_page(out, cfg, work, pg, raw, fixes.get(pg["file"], []))
        out.lines.append("</div1>")
    comments = (f"Converted from {cfg['site']} by web_to_thml.py. Translated by {cfg['translator']}: {cfg['published']}. "
                f"{cfg['licence']}")
    head = (f"<ThML.head><electronicEdInfo><authorID>web</authorID><bookID>{escape(args.vol)}</bookID>"
            f"<DC><DC.Title>{escape(cfg['author'] + ', ' + cfg['title'])}</DC.Title><DC.Identifier>{escape(cfg['site'])}</DC.Identifier></DC>"
            f"<shortTitle>{escape(cfg['label'])}</shortTitle><comments>{escape(comments)}</comments>"
            f"</electronicEdInfo></ThML.head>")
    xml = (f'<?xml version="1.0" encoding="UTF-8"?>\n<ThML>\n{head}\n<ThML.body>\n' + "\n".join(out.lines)
           + "\n</ThML.body>\n</ThML>\n")
    from printed_refs import mark_xml   # parses it (so it must parse) and marks the printed references
    xml, out.counts["scripture"] = mark_xml(xml)
    dest = args.out or os.path.join(HERE, "texts", f"{args.vol}.xml")
    with open(dest, "w", encoding="utf-8") as f:
        f.write(xml)
    for w in out.warnings:
        print("warning:", w, file=sys.stderr)
    print(f"{dest}: " + ", ".join(f"{k} {v}" for k, v in out.counts.items()))


if __name__ == "__main__":
    main()
