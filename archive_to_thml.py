#!/usr/bin/env python3
"""Turn a hand-checked transcription of a book scanned at archive.org into ThML for import_ccel_thml.py.

The transcription (archive/<vol>.txt, kept in git: it cannot be downloaded again) is plain text, made from the scan's OCR and checked against the page
images. Header lines first, 'key: value', then a blank line and the body:

  vol, title, label, translator, published, licence   as for pearse_works.json
  scan                                                the book at archive.org: https://archive.org/details/<id>

Body lines:

  @page 21                 the printed page that starts here; linked to the scan of that page
  === w1 | Title           a work (a division of its own; its author is set in work_aliases.json div_authors)
  == 5 | Title             a chapter of the work, numbered
  [ed] words               a paragraph of the editor's (his introductions, remarks in brackets)
  words                    a paragraph of the text: one paragraph to a line
  {p.22}                   inside a paragraph: the page that starts there

Lines starting '#' are comments.
"""
import argparse
import os
import re
import sys
from xml.sax.saxutils import escape, quoteattr

HERE = os.path.dirname(os.path.abspath(__file__))


def page_mark(n, scan):
    url = f"{scan}/page/{n}/mode/1up"
    return f"<pb n={quoteattr(n)} link={quoteattr(url)} scan={quoteattr(url)}/>"


def convert(path):
    head, body = open(path, encoding="utf-8").read().split("\n\n", 1)
    meta = dict(re.match(r"^(\w+):\s*(.*)$", l).groups() for l in head.splitlines() if not l.startswith("#"))
    out, open_divs, counts = [], [], {"pb": 0, "text": 0, "editorial": 0, "works": 0, "chapters": 0}
    np = {}
    cur = None

    def close(level):
        while open_divs and open_divs[-1][0] >= level:
            out.append(f"</div{open_divs.pop()[0]}>")

    def inline(s):
        s = escape(s)
        return re.sub(r"\{p\.(\w+)\}", lambda m: (counts.__setitem__("pb", counts["pb"] + 1) or "")
                      + page_mark(m.group(1), meta["scan"]), s)

    for line in body.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if m := re.match(r"^@page\s+(\w+)$", line):
            out.append(page_mark(m.group(1), meta["scan"]))
            counts["pb"] += 1
        elif m := re.match(r"^===\s*(\w+)\s*\|\s*(.+)$", line):
            close(1)
            cur = m.group(1)
            out.append(f"<div1 title={quoteattr(m.group(2).strip())} id={quoteattr(cur)}>")
            open_divs.append((1, cur))
            counts["works"] += 1
        elif m := re.match(r"^==\s*(\d+)\s*\|\s*(.+)$", line):
            close(2)
            cur = f"{open_divs[0][1]}.c{m.group(1)}"
            out.append(f'<div2 type="Chapter" n="{m.group(1)}" title={quoteattr(m.group(2).strip())} id={quoteattr(cur)}>')
            open_divs.append((2, cur))
            counts["chapters"] += 1
        else:
            if cur is None:
                sys.exit(f"{path}: a paragraph before any work: {line[:60]}")
            kind = "editorial" if line.startswith("[ed]") else "text"
            text = line[4:].strip() if kind == "editorial" else line
            np[cur] = np.get(cur, 0) + 1
            out.append(f'<p id={quoteattr(f"{cur}-p{np[cur]}")} class="{kind}">{inline(text)}</p>')
            counts[kind] += 1
    close(1)
    return meta, out, counts


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("src", help="the transcription: archive/archive01.txt")
    ap.add_argument("--out")
    args = ap.parse_args()
    meta, body, counts = convert(args.src)
    vol = meta["vol"]
    comments = (f"Transcribed from the scan at {meta['scan']} for archive_to_thml.py. Translated by "
                f"{meta.get('translator', '?')}: {meta.get('published', '')}. {meta.get('licence', '')}")
    head = (f"<ThML.head><electronicEdInfo><authorID>archive</authorID><bookID>{escape(vol)}</bookID>"
            f"<DC><DC.Title>{escape(meta['title'])}</DC.Title><DC.Identifier>{escape(meta['scan'])}</DC.Identifier></DC>"
            f"<shortTitle>{escape(meta['label'])}</shortTitle><comments>{escape(comments)}</comments>"
            f"</electronicEdInfo></ThML.head>")
    xml = (f'<?xml version="1.0" encoding="UTF-8"?>\n<ThML>\n{head}\n<ThML.body>\n' + "\n".join(body)
           + "\n</ThML.body>\n</ThML>\n")
    try:
        from lxml import etree
        etree.fromstring(xml.encode("utf-8"))   # it must parse
    except ImportError:
        import xml.etree.ElementTree as ET
        ET.fromstring(xml)
    out = args.out or os.path.join(HERE, "texts", f"{vol}.xml")
    with open(out, "w", encoding="utf-8") as f:
        f.write(xml)
    print(f"{out}: " + ", ".join(f"{k} {v}" for k, v in counts.items()))


if __name__ == "__main__":
    main()
