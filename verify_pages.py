#!/usr/bin/env python3
"""
verify_pages.py — check the printed-page placement in fathers.sqlite for one volume.

Two independent-ish checks:
  1. PDF check: CCEL's typeset PDF prints the original page number in the margin.
     For every page break in the database, find the first words after the break in
     the PDF text and make sure a margin marker with the same page number sits nearby.
  2. Index check: the printed subject index gives a page for each entry; the importer
     recorded which page the entry's anchor fell on. They should agree.

Usage:
    pdftotext -layout anf01.pdf anf01.txt
    python3 verify_pages.py anf01 anf01.txt [--db fathers.sqlite] [--report report.tsv]
"""
import argparse
import json
import re
import sqlite3
from collections import defaultdict

NGRAM = 7
WINDOW = 300          # words either side of the matched text in which the marker must appear
MARKER_RE = re.compile(r"^(.*?)\s{3,}(\d{1,4}|[ivxlc]{1,8})\s*$")
WORD_RE = re.compile(r"[^\W\d_]+")


def norm_word(w):
    return w.lower().replace("æ", "ae").replace("œ", "oe")


def pdf_stream(txt_path):
    """Return (words, markers) where markers is a list of (word_index, page_label)."""
    words, markers = [], []
    for page in open(txt_path, encoding="utf-8").read().split("\f"):
        lines = page.splitlines()
        nonempty = [i for i, l in enumerate(lines) if l.strip()]
        if len(nonempty) < 3:
            continue
        body = lines[nonempty[0] + 1: nonempty[-1]]  # drop running header and PDF folio
        joined = []
        for line in body:
            m = MARKER_RE.match(line)
            if m:
                markers.append((len(words) + len(WORD_RE.findall(" ".join(joined) + " " + m.group(1))), m.group(2)))
                line = m.group(1)
            joined.append(line.rstrip())
        text = "\n".join(joined)
        text = re.sub(r"-\s*\n\s*", "", text)       # rejoin words hyphenated across lines
        words.extend(norm_word(w) for w in WORD_RE.findall(text))
    # marker word positions were computed before de-hyphenation; good enough for a window test
    return words, markers


def db_stream(con, vol):
    """Yield (page_label, words_after_break) for every page break, in order."""
    rows = con.execute(
        "SELECT page_start, page_breaks, text FROM paragraphs WHERE vol_id=? AND kind IN ('text','editorial') ORDER BY ord",
        (vol,)).fetchall()
    words, breaks = [], []
    current = None
    for page_start, pb_json, text in rows:
        if page_start != current:
            breaks.append((len(words), page_start))
            current = page_start
        pbs = json.loads(pb_json) if pb_json else []
        pos = 0
        for off, page in pbs:
            words.extend(norm_word(w) for w in WORD_RE.findall(text[pos:off]))
            breaks.append((len(words), page))
            current = page
            pos = off
        words.extend(norm_word(w) for w in WORD_RE.findall(text[pos:]))
    return words, breaks


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("vol")
    ap.add_argument("pdf_txt")
    ap.add_argument("--db", default="fathers.sqlite")
    ap.add_argument("--report", default=None)
    args = ap.parse_args()
    con = sqlite3.connect(args.db)

    pwords, pmarkers = pdf_stream(args.pdf_txt)
    index = defaultdict(list)
    for i in range(len(pwords) - NGRAM):
        index[tuple(pwords[i:i + NGRAM])].append(i)
    marker_pos = defaultdict(list)
    for pos, label in pmarkers:
        marker_pos[label].append(pos)

    dwords, dbreaks = db_stream(con, args.vol)
    all_pages = [r[0] for r in con.execute("SELECT page FROM pages WHERE vol_id=? ORDER BY ord", (args.vol,))]
    seen = set()
    results = []
    last_hit = 0
    for wpos, page in dbreaks:
        if page in seen:
            continue
        seen.add(page)
        hit = None
        for shift in range(0, 40):  # the words right after a break may be a heading; slide forward
            gram = tuple(dwords[wpos + shift: wpos + shift + NGRAM])
            cands = index.get(gram)
            if cands:
                hit = min(cands, key=lambda c: abs(c - last_hit)) - shift
                break
        if hit is None:
            results.append((page, "TEXT_NOT_FOUND", "", " ".join(dwords[wpos:wpos + NGRAM])))
            continue
        last_hit = hit
        # a volume of two separately paged parts: CCEL's '101b' would be the margin's plain '101' (NPNF2 9, 12,
        # though their PDFs print no margin numbers in the second part, so those pages show MARKER_MISSING)
        label = re.sub(r"(?<=[0-9ivxlc])[ab]$", "", page) if page not in marker_pos else page
        near = [p for p in marker_pos.get(label, []) if abs(p - hit) <= WINDOW]
        if near:
            d = min(near, key=lambda p: abs(p - hit)) - hit
            results.append((page, "OK", d, ""))
        else:
            others = sorted(((abs(p - hit), lab) for p, lab in pmarkers if abs(p - hit) <= WINDOW))
            results.append((page, "MARKER_MISSING", "", "nearby markers: " + ",".join(l for _, l in others[:3])))

    # pages that never start a paragraph or fall inside one (blank pages, plates)
    for page in all_pages:
        if page not in seen:
            results.append((page, "NO_TEXT_AFTER_BREAK", "", ""))

    counts = defaultdict(int)
    for r in results:
        counts[r[1]] += 1
    print(f"PDF check for {args.vol}: {len(all_pages)} page breaks")
    for k in ("OK", "MARKER_MISSING", "TEXT_NOT_FOUND", "NO_TEXT_AFTER_BREAK"):
        print(f"  {k:<20} {counts[k]}")
    bad = [r for r in results if r[1] != "OK"]
    for r in bad[:25]:
        print("   ", *r)

    # index check
    rows = con.execute("SELECT index_page, pb_page, para_id FROM index_checks WHERE vol_id=?", (args.vol,)).fetchall()
    mism = [r for r in rows if r[0] != r[1]]
    print(f"Index check: {len(rows)} subject-index entries, {len(rows) - len(mism)} agree, {len(mism)} disagree")
    for r in mism[:15]:
        print(f"    index says p.{r[0]}, break placement says p.{r[1]}  ({r[2]})")

    if args.report:
        with open(args.report, "w", encoding="utf-8") as f:
            f.write("page\tstatus\tword_offset\tdetail\n")
            for r in results:
                f.write("\t".join(str(x) for x in r) + "\n")
            f.write("\n# subject index disagreements\nindex_page\tpb_page\tanchor_id\n")
            for r in mism:
                f.write("\t".join(r) + "\n")


if __name__ == "__main__":
    main()
