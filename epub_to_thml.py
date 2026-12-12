#!/usr/bin/env python3
"""Rebuild a CCEL volume's ThML from CCEL's ePUB, for a volume CCEL publishes no XML for (NPNF2 5).

    python3 epub_to_thml.py texts/npnf205.epub texts/npnf205.xml

CCEL makes its ePUBs from the ThML: one XHTML file per division, named by the division's id
(npnf205.viii.i.iii.xiv.html), with the paragraphs' ids, the page breaks (<span class="pb" id="…-Page_12"/>),
the footnotes (collected at the end of each file) and the Scripture links. toc.ncx nests the divisions and
gives their titles. What the ePUB lacks is put back as far as it can be:

- type= and n= on divisions: not restored; the importer reads 'Book II', 'Homily XI' from the titles.
- a Scripture reference's parsed= and osisRef=: from the link (…/asv.iCor.15.html#iCor.15.3, the first verse
  only) and the link's text ('1 Cor. xv. 3, 4') for the end of a range.
- footnotes: put back where their markers are, as <note>.

The result is marked as rebuilt in its head (<electronicEdInfo><comments>).
"""
import argparse
import re
import sys
import zipfile
from xml.sax.saxutils import escape, quoteattr

from lxml import etree

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from import_ccel_thml import parse_scripref   # noqa: E402

XHTML = "{http://www.w3.org/1999/xhtml}"
NCX = "{http://www.daisy.org/z3986/2005/ncx/}"
ROMAN_PREFIX = {"i": "1", "ii": "2", "iii": "3", "iv": "4"}
PARSER = etree.XMLParser(resolve_entities=False, no_network=True, huge_tree=True, remove_comments=True)


def osis_book(code):
    """'iCor' -> '1Cor', 'iiiMacc' -> '3Macc', 'Gen' -> 'Gen'."""
    m = re.match(r"^(i{1,3}|iv)([A-Z]\w*)$", code)
    return ROMAN_PREFIX[m.group(1)] + m.group(2) if m else code


def scrip_attrs(href, label):
    """-> (parsed, osisRef) for a Scripture link, or (None, None)."""
    m = re.search(r"/bible/[a-z]+\.([A-Za-z]+)\.(\d+)\.html(?:#[A-Za-z]+\.(\d+)\.(\d+))?$", href or "")
    if not m:
        return None, None
    book = osis_book(m.group(1))
    c1, v1 = int(m.group(2)), int(m.group(4) or 0)
    c2 = v2 = 0
    # the link names only the first verse; the text may give the end ('Matt. v. 3–10', 'Ps. xxiv. 7, 8')
    got = parse_scripref(None, label)
    if got and v1:
        _, start, end = got[0]
        if start == c1 * 1000 + v1 and end > start:
            c2, v2 = divmod(end, 1000)
    elif got and not v1:
        _, start, end = got[0]
        if start // 1000 == c1 and start % 1000:
            v1 = start % 1000
            if end > start:
                c2, v2 = divmod(end, 1000)
    parsed = f"|{book}|{c1}|{v1}|{c2}|{v2}"
    osis = f"Bible:{book}.{c1}" + (f".{v1}" if v1 else "") + (
        f"-{book}.{c2}" + (f".{v2}" if v2 else "") if c2 else "")
    return parsed, osis


def text_of(el):
    return re.sub(r"\s+", " ", "".join(el.itertext())).strip()


class Converter:
    book_id = ""

    def __init__(self, zf, prefix):
        self.zf = zf
        self.prefix = prefix
        self.notes = {}   # footnote id (as in ThML: 'viii.i.iii.xiv-p3.1') -> its <div class="mnote">
        self.counts = {"divs": 0, "p": 0, "pb": 0, "note": 0, "scripRef": 0, "scripRef_unparsed": 0}

    def body(self, name):
        root = etree.fromstring(self.zf.read(name), PARSER)
        content = root.find(f".//{XHTML}div[@class='book-content']")
        if content is None:
            content = root.find(f".//{XHTML}body")
        self.notes = {}
        for d in content.findall(f"{XHTML}div[@class='mnote']"):
            a = d.find(f"{XHTML}a")
            if a is not None and (a.get("id") or "").startswith("fnf_"):
                self.notes[a.get("id")[4:]] = d
            content.remove(d)
        return content

    def inline(self, el):
        """The ThML for an element's content (text, children, and each child's tail)."""
        out = [escape(el.text or "")]
        for ch in el:
            out.append(self.element(ch))
            out.append(escape(ch.tail or ""))
        return "".join(out)

    def element(self, el):
        if not isinstance(el.tag, str):
            return ""
        tag = el.tag.replace(XHTML, "")
        cls = el.get("class") or ""
        if tag == "span" and cls == "pb":
            m = re.search(r"-Page_([^\"]+)$", el.get("id") or "")
            if not m:
                return ""
            self.counts["pb"] += 1
            # CCEL's page image, as its ThML links it ('/ccel/schaff/npnf204/Page_iii.html')
            href = f"/ccel/schaff/{self.book_id}/Page_{m.group(1)}.html"
            return f'<pb n={quoteattr(m.group(1))} href={quoteattr(href)} id={quoteattr(el.get("id"))}/>'
        if tag == "sup" and cls == "Note":
            a = el.find(f"{XHTML}a")
            nid = (a.get("href") or "").split("#fnf_")[-1] if a is not None else ""
            d = self.notes.pop(nid, None)
            if d is None:
                return ""
            self.counts["note"] += 1
            # the note's text: everything after its backlink (a long note is several <span class="Footnote">)
            # each paragraph of it goes in its own <p>, as in CCEL's ThML (an importer reads a note's <p>s)
            back = d.find(f"{XHTML}a")
            paras, cur = [], [escape(back.tail or "")]

            def flush():
                text = re.sub(r"^(?:\s|<br/>)+|(?:\s|<br/>)+$", "", "".join(cur))
                if text:
                    paras.append(f"<p>{text}</p>")
                cur.clear()
            for ch in back.itersiblings():
                if isinstance(ch.tag, str) and ch.tag.replace(XHTML, "") == "span" and ch.get("class") == "Footnote":
                    flush()
                    cur.append(self.inline(ch))
                    flush()
                else:
                    cur.append(self.element(ch))
                cur.append(escape(ch.tail or ""))
            flush()
            body = "".join(paras)
            n = text_of(a)
            return f'<note place="end" n={quoteattr(n)} id={quoteattr(nid)}>{body}</note>'
        if tag == "a" and cls == "scripRef":
            label = text_of(el)
            parsed, osis = scrip_attrs(el.get("href"), label)
            self.counts["scripRef"] += 1
            if not parsed:
                self.counts["scripRef_unparsed"] += 1
            attrs = f' passage={quoteattr(label)} id={quoteattr(el.get("id") or "")}'
            if parsed:
                attrs += f" parsed={quoteattr(parsed)} osisRef={quoteattr(osis)}"
            return f"<scripRef{attrs}>{self.inline(el)}</scripRef>"
        if tag == "a":
            return self.inline(el)    # links to other files and bare anchors: keep the text
        if tag == "span" and cls == "Footnote":
            return self.inline(el)    # one paragraph of a footnote
        if tag == "hr":
            return "<hr/>"
        if tag == "br":
            return "<br/>"
        if tag == "img":
            return ""
        if tag == "p":
            self.counts["p"] += 1
        keep = {k: v for k, v in el.attrib.items() if k in ("id", "class", "style", "lang", "colspan", "rowspan")}
        attrs = "".join(f" {k}={quoteattr(v)}" for k, v in keep.items())
        return f"<{tag}{attrs}>{self.inline(el)}</{tag}>"

    def division(self, nav, level, out):
        div_id = nav.get("id")
        title = text_of(nav.find(f"{NCX}navLabel/{NCX}text"))
        src = nav.find(f"{NCX}content").get("src").split("#")[0]
        self.counts["divs"] += 1
        out.append(f"<div{level} title={quoteattr(title)} id={quoteattr(div_id)}>\n")
        content = self.body(self.prefix + src)
        out.append(self.inline(content).strip() + "\n")
        if self.notes:
            print(f"  warning: {src}: footnotes with no marker in the text: {sorted(self.notes)[:5]}", file=sys.stderr)
        for ch in nav.findall(f"{NCX}navPoint"):
            self.division(ch, level + 1, out)
        out.append(f"</div{level}>\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("epub")
    ap.add_argument("out")
    args = ap.parse_args()
    zf = zipfile.ZipFile(args.epub)
    opf_name = next(n for n in zf.namelist() if n.endswith(".opf"))
    prefix = opf_name.rsplit("/", 1)[0] + "/" if "/" in opf_name else ""
    opf = etree.fromstring(zf.read(opf_name), PARSER)
    title = text_of(opf.find(".//{http://purl.org/dc/elements/1.1/}title"))
    ncx = etree.fromstring(zf.read(prefix + "toc.ncx"), PARSER)
    book_id = re.match(r"^(\w+)\.", ncx.find(f".//{NCX}content").get("src")).group(1)
    conv = Converter(zf, prefix)
    conv.book_id = book_id
    out = []
    # notes are collected per file; a note's marker and its text are always in the same file
    for nav in ncx.find(f"{NCX}navMap").findall(f"{NCX}navPoint"):
        conv.division(nav, 1, out)
    head = (f"<ThML.head><electronicEdInfo><authorID>schaff</authorID><bookID>{escape(book_id)}</bookID>"
            f"<DC><DC.Title>{escape(title)}</DC.Title></DC>"
            f"<comments>Rebuilt from CCEL's ePUB by epub_to_thml.py: division type= and n= are not restored, and "
            f"a Scripture range's end comes from the reference's text.</comments></electronicEdInfo></ThML.head>")
    xml = f'<?xml version="1.0" encoding="UTF-8"?>\n<ThML>\n{head}\n<ThML.body>\n{"".join(out)}</ThML.body>\n</ThML>\n'
    etree.fromstring(xml.encode("utf-8"), PARSER)   # it must parse
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(xml)
    print(f"{args.out}: " + ", ".join(f"{k} {v}" for k, v in conv.counts.items()))


if __name__ == "__main__":
    main()
