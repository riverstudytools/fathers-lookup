#!/usr/bin/env python3
"""
find_quotations.py — find quotations of the deuterocanon (and 1-2 Esdras, 3-4 Maccabees, the Prayer of Manasseh,
Psalm 151) in the Fathers' own words in fathers.sqlite, whether or not the translator footnoted them, by matching
runs of words against three public-domain English versions:

  KJV 1611 with the Apocrypha, and the Douay-Rheims (Challoner), as USFM from ebible.org (texts/bibles/, --fetch);
  Brenton's Septuagint (1851), from River Bible's bible.sqlite (--river).

ANF and NPNF translators mostly quote the Apocrypha in the KJV's words; Brenton and the Douay catch the rest.
A match is a run of at least six words in a row (two overlapping five-word shingles) shared by a paragraph and a
verse. Shingles found anywhere in the KJV's other books (the Hebrew Bible and the New Testament) are ignored, so a
phrase the deuterocanon shares with Proverbs or Matthew is not credited to it; so are shingles found in more than
three verses (formulas). Only paragraphs of the Fathers' text are searched, not translators' notes or editorial
paragraphs.

Writes a review workbook (like the canon-research NT-echoes review): one row a match, with the citation, the
words matched, the verse, whether the Scripture index already has it, and any naming formula just before it
('it is written', 'Solomon says', 'in Tobit'); and columns for the reviewer's verdict.

    python3 tools/find_quotations.py --fetch --river ../river-bible/bible.sqlite \
        --out "../canon-research/Deuterocanon quotations in the Fathers (phrase match).xlsx"

Needs openpyxl.
"""
import argparse
import collections
import glob
import json
import os
import re
import sqlite3
import sys
import time
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import lookup  # noqa: E402

K = 5            # shingle length, in words
MIN_SHINGLES = 2  # a match: at least six words in a row
MAX_VERSES = 3    # a shingle in more verses than this is a formula
MIN_CONTENT = 3   # content words (not in STOP) a match's longest run needs
STOP = set("""a an the and or but nor of to in into on upon unto at by for from with without within as than that
this these those there here which who whom whose what when where while whither whence how why it its it's he him his
she her hers they them their theirs we us our ours i me my mine you your yours ye thou thee thy thine is are was were
be been being am art hast hath has have had having do does did doth dost shall shalt should will wilt would may
mayest might must can could not no nor so also even all any every some such one other own same very more most
then thus now let if lest because yet again out up down over under about after before through only also neither
either both each""".split())

TARGET = ["TOB", "JDT", "ESG", "WIS", "SIR", "BAR", "LJE", "S3Y", "SUS", "BEL", "1MA", "2MA", "3MA", "4MA",
          "1ES", "2ES", "MAN", "PS2"]
NAMES = {"TOB": "Tobit", "JDT": "Judith", "ESG": "Greek Esther", "WIS": "Wisdom of Solomon", "SIR": "Sirach",
         "BAR": "Baruch", "LJE": "Letter of Jeremiah", "S3Y": "Prayer of Azariah", "SUS": "Susanna",
         "BEL": "Bel and the Dragon", "1MA": "1 Maccabees", "2MA": "2 Maccabees", "3MA": "3 Maccabees",
         "4MA": "4 Maccabees", "1ES": "1 Esdras", "2ES": "2 Esdras", "MAN": "Prayer of Manasseh", "PS2": "Psalm 151"}
# River Bible's books (by name) for Brenton
RIVER_BOOKS = {"Tobit": "TOB", "Judith": "JDT", "Greek Esther": "ESG", "Wisdom of Solomon": "WIS", "Sirach": "SIR",
               "Baruch": "BAR", "Letter of Jeremiah": "LJE", "Susanna": "SUS", "Bel and the Dragon": "BEL",
               "1 Maccabees": "1MA", "2 Maccabees": "2MA", "3 Maccabees": "3MA", "4 Maccabees": "4MA",
               "1 Esdras": "1ES", "Prayer of Manasseh": "MAN", "Psalm 151": "PS2"}
# books the Douay prints inside others, with its own numbering: left out rather than mapped
DOUAY_SKIP = {"EST", "DAN", "EZR", "NEH"}
EBIBLE = {"KJV": "eng-kjv", "Douay": "engDRA"}
FORMULA = re.compile(
    r"(?:it is written|as it is written|scripture|divine|holy|says|saith|said|speaks|speaketh|sayeth|word of|"
    r"the wise|wisdom|solomon|sirach|son of sirach|ecclesiasticus|tobit|tobias|judith|baruch|jeremiah|jeremias|"
    r"maccabees|esdras|ezra|zorobabel|daniel|susanna|prophet|the book)", re.I)


def words(s):
    s = s.lower().replace("’", "'")
    return re.findall(r"[a-z]+(?:'[a-z]+)?", s)


# ------------------------------------------------------------------ Bibles

def fetch(dst):
    os.makedirs(dst, exist_ok=True)
    for name, code in EBIBLE.items():
        z = os.path.join(dst, f"{code}.zip")
        if not os.path.exists(z):
            print(f"fetching {code} from ebible.org", file=sys.stderr)
            req = urllib.request.Request(f"https://ebible.org/Scriptures/{code}_usfm.zip",
                                         headers={"User-Agent": "fathers-lookup (research tool)"})
            with urllib.request.urlopen(req) as r, open(z, "wb") as f:
                f.write(r.read())
            time.sleep(3)
        d = os.path.join(dst, code)
        if not os.path.isdir(d):
            zipfile.ZipFile(z).extractall(d)


def read_usfm(path):
    """-> {(book, ch, v): text}. Footnotes, cross-references and word-level markup removed."""
    out, book, ch, cur = {}, None, 0, None
    for raw in open(path, encoding="utf-8-sig"):
        s = raw.strip()
        if s.startswith("\\id "):
            book = s.split()[1]
            continue
        if s.startswith("\\c "):
            ch, cur = int(s.split()[1]), None
            continue
        if re.match(r"\\(?:s|ms|mt|mte|h|toc|r|rem|ide|cl|cp|d|sp|is|ip|imt|ie)\d*(?:\s|$)", s):
            continue   # headings and titles, not verse text
        line = re.sub(r"\\(f|x|fe)\s.*?\\\1\*", "", raw)
        line = re.sub(r"\\\+?w\s+([^|\\]*?)(?:\|[^\\]*)?\\\+?w\*", r"\1", line)
        parts = re.split(r"\\v\s+", line)
        if cur is not None:
            out[cur] += " " + clean(parts[0])
        for part in parts[1:]:
            mv = re.match(r"(\d+)(?:-\d+)?\s*(.*)", part, re.S)
            if mv:
                cur = (book, ch, int(mv.group(1)))
                out[cur] = clean(mv.group(2))
    return {k: re.sub(r"\s+", " ", v).strip() for k, v in out.items()}


def clean(s):
    return re.sub(r"\\\+?[a-z]+\d*\*?", " ", s)


def load_bibles(bibles_dir, river_db):
    """-> {version: {(usfm, ch, v): text}} for the target books, and the KJV's other books."""
    versions, other = {}, {}
    for name, code in EBIBLE.items():
        vs = {}
        for f in sorted(glob.glob(os.path.join(bibles_dir, code, "*.usfm"))):
            vs.update(read_usfm(f))
        skip = DOUAY_SKIP if name == "Douay" else set()   # the Douay's Esther and Daniel hold the additions
        other[name] = {k: t for k, t in vs.items() if k[0] not in TARGET and k[0] not in skip and k[0] != "BAR"}
        versions[name] = {k: t for k, t in vs.items() if k[0] in TARGET or k[0] == "BAR"}
    # the Letter of Jeremiah is Baruch 6 in the KJV and the Douay
    for name in versions:
        vs = versions[name]
        for (b, c, v) in [k for k in vs if k[0] == "BAR" and k[1] == 6]:
            vs[("LJE", 1, v)] = vs.pop((b, c, v))
    if river_db:
        con = sqlite3.connect(f"file:{river_db}?mode=ro", uri=True)
        vs, ot = {}, {}
        for name, testament, c, v, t in con.execute(
                "SELECT b.name, b.testament, x.chapter, x.verse, x.text FROM verse_text x JOIN books b ON b.id = x.book_id "
                "JOIN translations t ON t.id = x.translation_id WHERE t.code = 'BLXX'"):
            t = re.sub(r"<[^>]+>", "", t)
            if name in RIVER_BOOKS:
                vs[(RIVER_BOOKS[name], c, v)] = t
            elif testament == "OT" and name not in ("Esther", "Daniel"):   # Brenton's Daniel 3 holds the Song
                ot[(name, c, v)] = t
        versions["Brenton"], other["Brenton"] = vs, ot
    return versions, other


def build_index(versions, other):
    """Shingles of the target books not found in the other books (other: {version: {(usfm, ch, v): text}})."""
    canon = set()
    for vs in other.values():
        for t in vs.values():
            w = words(t)
            canon.update(tuple(w[i:i + K]) for i in range(len(w) - K + 1))
    index = collections.defaultdict(set)
    for name, vs in versions.items():
        for (b, c, v), t in vs.items():
            if b not in TARGET or (name == "Douay" and b in DOUAY_SKIP):
                continue
            w = words(t)
            for i in range(len(w) - K + 1):
                sh = tuple(w[i:i + K])
                if sh not in canon:
                    index[sh].add((b, c, v, name))
    verses = collections.defaultdict(set)
    for sh, hits in index.items():
        verses[sh] = {(b, c, v) for b, c, v, _ in hits}
    return {sh: hits for sh, hits in index.items() if len(verses[sh]) <= MAX_VERSES}


# ------------------------------------------------------------------ matching

def match_paragraph(text, index):
    """-> {(book, ch, v): (positions of matched shingles, versions)} for one paragraph."""
    w = words(text)
    hits = collections.defaultdict(lambda: [set(), set()])
    for i in range(len(w) - K + 1):
        for b, c, v, name in index.get(tuple(w[i:i + K]), ()):
            hits[(b, c, v)][0].add(i)
            hits[(b, c, v)][1].add(name)
    return w, {k: v for k, v in hits.items() if len(v[0]) >= MIN_SHINGLES}


def runs(pos):
    """Matched shingle positions -> word spans [(start, end)] of runs of overlapping shingles."""
    out = []
    for i in sorted(pos):
        if out and i <= out[-1][1] - K + 1:
            out[-1][1] = i + K
        else:
            out.append([i, i + K])
    return out


def span_in_text(text, wlist, start, end):
    """Character span in text of words start..end (as words() split it)."""
    pat = r"[^a-z']+".join(re.escape(x) for x in wlist[start:end])
    m = re.search(pat, text.lower().replace("’", "'"))
    return (m.start(), m.end()) if m else (None, None)


def stars(content, frac):
    """By the content words in the longest run, and how much of the verse it covers."""
    if content >= 8 or (content >= 6 and frac >= .8):
        return 5
    if content >= 6 or (content >= 4 and frac >= .6):
        return 4
    if content >= 5:
        return 3
    return 2 if content >= 4 else 1


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    ap.add_argument("--db", default=os.path.join(ROOT, "fathers.sqlite"))
    ap.add_argument("--bibles", default=os.path.join(ROOT, "texts", "bibles"))
    ap.add_argument("--river", help="River Bible's bible.sqlite, for Brenton's Septuagint")
    ap.add_argument("--fetch", action="store_true", help="download the KJV and Douay from ebible.org if missing")
    ap.add_argument("--out", required=True, help="the review workbook (.xlsx) or a .tsv")
    args = ap.parse_args()
    if args.fetch:
        fetch(args.bibles)
    versions, other = load_bibles(args.bibles, args.river)
    index = build_index(versions, other)
    print(f"{len(index)} distinctive shingles from {', '.join(versions)}", file=sys.stderr)

    F = lookup.Fathers(args.db)
    con = F.con
    rows = []
    q = ("SELECT p.*, w.author, w.title AS work_title, v.series FROM paragraphs p JOIN works w ON w.work_id = p.work_id "
         "JOIN volumes v ON v.vol_id = p.vol_id WHERE p.kind = 'text'")
    for r in con.execute(q):
        text = r["text"]
        if len(text) < 30:
            continue
        w, hits = match_paragraph(text, index)
        if not hits:
            continue
        # one row per passage: verses of the same book and chapter matched in this paragraph join
        groups = collections.defaultdict(list)
        for (b, c, v), (pos, names) in hits.items():
            groups[(b, c)].append((v, pos, names))
        for (b, c), vs in groups.items():
            vs.sort()
            # split where the verses are far apart
            chunk = [vs[0]]
            chunks = [chunk]
            for item in vs[1:]:
                if item[0] - chunk[-1][0] <= 2:
                    chunk.append(item)
                else:
                    chunk = [item]
                    chunks.append(chunk)
            for ch_ in chunks:
                v1, v2 = ch_[0][0], ch_[-1][0]
                pos = set().union(*(x[1] for x in ch_))
                names = sorted(set().union(*(x[2] for x in ch_)))
                spans = runs(pos)
                n_words = len({w[i + j] for i in pos for j in range(K)} - STOP)   # distinct content words
                best = max(spans, key=lambda x: len(set(w[x[0]:x[1]]) - STOP))
                longest = best[1] - best[0]
                content = len(set(w[best[0]:best[1]]) - STOP)
                if content < MIN_CONTENT:
                    continue
                verse_words = sum(len(words(versions["KJV"].get((b, c, v)) or versions.get("Brenton", {}).get((b, c, v)) or "")) for v in range(v1, v2 + 1)) or 1
                s0, e0 = spans[0][0], spans[-1][1]
                cs, ce = span_in_text(text, w, s0, e0)
                matched = " … ".join(" ".join(w[s:e]) for s, e in spans)
                if cs is not None:
                    before = text[max(0, cs - 160):cs]
                    context = before + "«" + text[cs:ce] + "»" + text[ce:ce + 120]
                else:
                    before, context = "", text[:400]
                formula = sorted(set(m.group(0).lower() for m in FORMULA.finditer(before[-120:])))
                indexed = con.execute(
                    "SELECT label FROM scripture_refs WHERE cited_para = ? AND usfm_book = ? "
                    "AND start_key <= ? AND end_key >= ?", (r["para_rowid"], b, c * 1000 + v2 + 2, c * 1000 + max(0, v1 - 2))).fetchall()
                cite = F.cite(r, quote_words=w[spans[0][0]:spans[0][1]])
                verse_ref = f"{NAMES[b]} {c}:{v1}" + (f"–{v2}" if v2 != v1 else "")
                kjv = " ".join(versions["KJV"].get((b, c, v), "") for v in range(v1, v2 + 1)).strip()
                brenton = " ".join(versions.get("Brenton", {}).get((b, c, v), "") for v in range(v1, v2 + 1)).strip()
                frac = min(1.0, longest / verse_words)
                rows.append({
                    "stars": stars(content, frac), "level": "Quotation" if content >= 6 or frac >= .6 else "Allusion",
                    "book": NAMES[b], "passage": verse_ref, "father": r["author"], "citation": cite["citation"],
                    "indexed": "; ".join(x[0] for x in indexed) or "", "formula": ", ".join(formula),
                    "n_words": n_words, "longest": longest, "matched": matched, "context": context,
                    "kjv": kjv, "brenton": brenton, "versions": ", ".join(names), "link": cite["text_url"],
                    "usfm": b, "ch": c, "v1": v1, "v2": v2, "vol": r["vol_id"], "para_id": r["para_id"],
                    "series": r["series"]})
    rows.sort(key=lambda x: (TARGET.index(x["usfm"]), x["ch"], x["v1"], -x["stars"], x["citation"]))
    print(f"{len(rows)} matches; {sum(1 for x in rows if not x['indexed'])} not in the Scripture index", file=sys.stderr)
    if args.out.endswith(".tsv"):
        with open(args.out, "w", encoding="utf-8") as f:
            keys = list(rows[0])
            f.write("\t".join(keys) + "\n")
            for x in rows:
                f.write("\t".join(str(x[k]).replace("\t", " ").replace("\n", " ") for k in keys) + "\n")
    else:
        write_xlsx(rows, args.out)
    print(args.out, file=sys.stderr)


def write_xlsx(rows, out):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.worksheet.datavalidation import DataValidation
    wb = Workbook()
    rm = wb.active
    rm.title = "Read Me"
    for line in [
        "Deuterocanon quotations in the Fathers: phrase matches for review",
        "",
        "Made by fathers/tools/find_quotations.py from fathers.sqlite (ANF, NPNF, Pearse and archive.org volumes).",
        "Each row is a run of six or more words in a row that a paragraph of a Father's own text shares with a verse",
        "of the deuterocanon (or 1-2 Esdras, 3-4 Maccabees, the Prayer of Manasseh), in the KJV 1611, the Douay-Rheims",
        "or Brenton's Septuagint. Phrases also found in the KJV's Hebrew Bible or New Testament are ignored, so a match",
        "is not one the deuterocanon shares with a canonical book; phrases in more than three verses are ignored too.",
        "",
        "In Scripture index: the footnote or reference already in fathers.sqlite for this paragraph and passage.",
        "Empty means the translator did not footnote it: these are the new finds.",
        "Formula nearby: words just before the match that may introduce it ('it is written', 'Solomon', 'Tobit').",
        "★: 5 = 15+ words in a row (or 10+ and most of the verse); 4 = 10+ words or most of the verse; 3 = 8-9;",
        "2 = 7; 1 = 6. Suggested level: Quotation for 10+ words in a row or most of the verse, else Allusion.",
        "Words matched counts all runs; Longest run is the longest one.",
        "",
        "Review: set Verdict (Real / Not real / Unsure), Your level, and How (as on the canon chart: Calls it",
        "Scripture / Quotes it with authority / Uses it without a Scripture formula / Doubts its authority).",
        "The columns after Notes are for tools: the passage and paragraph as codes.",
    ]:
        rm.append([line])
    rm["A1"].font = Font(bold=True, size=14)
    rm.column_dimensions["A"].width = 120

    head = ["ID", "★ (1–5)", "Suggested level", "Book", "Passage", "Father", "Citation", "In Scripture index",
            "Formula nearby", "Words matched", "Longest run", "Matched words", "The Father's text («match»)",
            "English (KJV 1611)", "English (Brenton)", "Versions matched", "Link", "Verdict", "Your level", "How",
            "Notes", "usfm", "ch", "v1", "v2", "vol", "para_id", "series"]
    ws = wb.create_sheet("Review")
    ws.append(head)
    for i, x in enumerate(rows, 1):
        ws.append([i, x["stars"], x["level"], x["book"], x["passage"], x["father"], x["citation"], x["indexed"],
                   x["formula"], x["n_words"], x["longest"], x["matched"], x["context"], x["kjv"], x["brenton"],
                   x["versions"], x["link"], "", "", "", "", x["usfm"], x["ch"], x["v1"], x["v2"], x["vol"],
                   x["para_id"], x["series"]])
    for c in ws[1]:
        c.font = Font(bold=True)
        c.fill = PatternFill("solid", fgColor="DDE3EA")
    widths = {"A": 6, "B": 7, "C": 12, "D": 16, "E": 18, "F": 18, "G": 40, "H": 18, "I": 16, "J": 8, "K": 8, "L": 40,
              "M": 70, "N": 50, "O": 50, "P": 14, "Q": 30, "R": 10, "S": 12, "T": 24, "U": 30}
    for col, wd in widths.items():
        ws.column_dimensions[col].width = wd
    for row in ws.iter_rows(min_row=2, min_col=12, max_col=15):
        for c in row:
            c.alignment = Alignment(wrap_text=True, vertical="top")
    ws.freeze_panes = "D2"
    ws.auto_filter.ref = f"A1:{ws.cell(row=1, column=len(head)).column_letter}{len(rows) + 1}"
    n = len(rows) + 1
    for col, opts in (("R", '"Real,Not real,Unsure"'), ("S", '"Quotation,Strong allusion,Allusion,Echo"'),
                      ("T", '"Calls it Scripture,Quotes it with authority (no Scripture label),'
                            'Uses it without a Scripture formula,Doubts its authority"')):
        dv = DataValidation(type="list", formula1=opts, allow_blank=True)
        ws.add_data_validation(dv)
        dv.add(f"{col}2:{col}{n}")

    sm = wb.create_sheet("Summary", 1)
    sm.append(["Book", "Rows", "Not in Scripture index", "★★★★★", "★★★★", "★★★", "Real", "Not real", "Unsure",
               "Not yet reviewed"])
    for c in sm[1]:
        c.font = Font(bold=True)
    for i, b in enumerate([NAMES[t] for t in TARGET if any(x["usfm"] == t for x in rows)], 2):
        rng = f"Review!$D$2:$D${n}"
        sm.append([b, f"=COUNTIF({rng},A{i})", f'=COUNTIFS({rng},A{i},Review!$H$2:$H${n},"")',
                   f"=COUNTIFS({rng},A{i},Review!$B$2:$B${n},5)", f"=COUNTIFS({rng},A{i},Review!$B$2:$B${n},4)",
                   f"=COUNTIFS({rng},A{i},Review!$B$2:$B${n},3)",
                   f'=COUNTIFS({rng},A{i},Review!$R$2:$R${n},"Real")', f'=COUNTIFS({rng},A{i},Review!$R$2:$R${n},"Not real")',
                   f'=COUNTIFS({rng},A{i},Review!$R$2:$R${n},"Unsure")', f"=B{i}-G{i}-H{i}-I{i}"])
    sm.column_dimensions["A"].width = 22
    wb.save(out)


if __name__ == "__main__":
    main()
