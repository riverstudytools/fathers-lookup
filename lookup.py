#!/usr/bin/env python3
"""
lookup.py — test client for fathers.sqlite.

    python3 lookup.py ref "Irenaeus, Adv. Haer. III.iii.2"
    python3 lookup.py ref "ANF 1:415"
    python3 lookup.py search "faithful everywhere" [--author Irenaeus] [--limit 10]
    python3 lookup.py verify "the tradition derived from the apostles"
    python3 lookup.py scripture "John 1:14" [--direct]
    python3 lookup.py ref "AH 3.3.2" --target earlychristianbible

Add --json to any command for machine-readable output (what an AI tool would consume).
Every result carries a link to CCEL's scan of the printed page and to CCEL's chapter page.
"""
import argparse
import json
import os
import re
import sqlite3
import sys
import unicodedata

DB = "fathers.sqlite"
LINKS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "links.json")

# Bible book names -> USFM code (the codes River Bible and scripture_refs.usfm_book use)
BIBLE_BOOKS = {
    "GEN": "genesis gen gn ge", "EXO": "exodus exod exo ex", "LEV": "leviticus lev lv", "NUM": "numbers num nm nb",
    "DEU": "deuteronomy deut deu dt", "JOS": "joshua josh jos", "JDG": "judges judg jdg jg", "RUT": "ruth ru rth",
    "1SA": "1 samuel 1 sam 1 sa 1 kingdoms", "2SA": "2 samuel 2 sam 2 sa 2 kingdoms",
    "1KI": "1 kings 1 kgs 1 ki 3 kingdoms", "2KI": "2 kings 2 kgs 2 ki 4 kingdoms",
    "1CH": "1 chronicles 1 chron 1 chr 1 ch", "2CH": "2 chronicles 2 chron 2 chr 2 ch", "EZR": "ezra ezr",
    "NEH": "nehemiah neh", "EST": "esther esth est", "JOB": "job jb", "PSA": "psalms psalm ps pss psa",
    "PRO": "proverbs prov pro prv", "ECC": "ecclesiastes eccl ecc qoh", "SNG": "song of songs song of solomon song canticles cant sng",
    "ISA": "isaiah isa is", "JER": "jeremiah jer", "LAM": "lamentations lam", "EZK": "ezekiel ezek ezk",
    "DAN": "daniel dan dn", "HOS": "hosea hos", "JOL": "joel jl", "AMO": "amos am", "OBA": "obadiah obad ob",
    "JON": "jonah jon", "MIC": "micah mic", "NAM": "nahum nah", "HAB": "habakkuk hab", "ZEP": "zephaniah zeph zep",
    "HAG": "haggai hag", "ZEC": "zechariah zech zec", "MAL": "malachi mal",
    "TOB": "tobit tob", "JDT": "judith jdt", "WIS": "wisdom of solomon wisdom wis", "SIR": "sirach ecclesiasticus sir ecclus",
    "BAR": "baruch bar", "SUS": "susanna sus", "BEL": "bel and the dragon bel", "1MA": "1 maccabees 1 macc", "2MA": "2 maccabees 2 macc",
    "MAT": "matthew matt mat mt", "MRK": "mark mk mrk", "LUK": "luke lk luk", "JHN": "john jn jhn joh",
    "ACT": "acts act ac", "ROM": "romans rom ro", "1CO": "1 corinthians 1 cor 1 co", "2CO": "2 corinthians 2 cor 2 co",
    "GAL": "galatians gal", "EPH": "ephesians eph", "PHP": "philippians phil php", "COL": "colossians col",
    "1TH": "1 thessalonians 1 thess 1 th", "2TH": "2 thessalonians 2 thess 2 th", "1TI": "1 timothy 1 tim 1 ti",
    "2TI": "2 timothy 2 tim 2 ti", "TIT": "titus tit", "PHM": "philemon phlm phm", "HEB": "hebrews heb",
    "JAS": "james jas jam", "1PE": "1 peter 1 pet 1 pe", "2PE": "2 peter 2 pet 2 pe", "1JN": "1 john 1 jn 1 jo",
    "2JN": "2 john 2 jn 2 jo", "3JN": "3 john 3 jn 3 jo", "JUD": "jude jud", "REV": "revelation rev apocalypse apoc rv",
}
_NAMES = {}
for _code, _names in BIBLE_BOOKS.items():
    # multi-word names are listed space-separated; re-join numbered and known multi-word names
    toks, i = _names.split(), 0
    while i < len(toks):
        if toks[i] in "123" and i + 1 < len(toks):
            _NAMES[toks[i] + " " + toks[i + 1]] = _code
            i += 2
        else:
            _NAMES[toks[i]] = _code
            i += 1
for _multi, _code in (("song of songs", "SNG"), ("song of solomon", "SNG"), ("wisdom of solomon", "WIS"),
                      ("bel and the dragon", "BEL"), ("1 kingdoms", "1SA"), ("2 kingdoms", "2SA"),
                      ("3 kingdoms", "1KI"), ("4 kingdoms", "2KI")):
    _NAMES[_multi] = _code
BIBLE_REF_RE = re.compile(r"^\s*([1-4]?\s*[a-z][a-z .]*?)\.?\s+(\d+)(?:\s*[:.]\s*(\d+))?"
                          r"(?:\s*[-–]\s*(\d+)(?:\s*[:.]\s*(\d+))?)?\s*$", re.I)


def parse_bible_ref(ref):
    """'John 1:14' -> ('JHN', 1014, 1014); 'Ps 22' -> ('PSA', 22000, 22999); 'Matt 5:3-7:27' -> ('MAT', 5003, 7027)"""
    m = BIBLE_REF_RE.match(ref)
    if not m:
        return None
    name = re.sub(r"\s+", " ", m.group(1).replace(".", " ")).strip().lower()
    name = re.sub(r"^([1-4])\s*", r"\1 ", name)
    code = _NAMES.get(name)
    if not code:
        return None
    c1, v1, x, y = int(m.group(2)), m.group(3), m.group(4), m.group(5)
    if v1 is None:
        start, end = c1 * 1000, (int(x) if x else c1) * 1000 + 999
    else:
        v1 = int(v1)
        start = c1 * 1000 + v1
        if x and y:
            end = int(x) * 1000 + int(y)
        elif x:
            end = c1 * 1000 + int(x)
        else:
            end = start
    return code, start, end
SERIES_RE = re.compile(r"^\s*(ANF|NPNF\s*[12]?|NPNF[12])\s*([IVXLC]+|\d+)\s*[:.,]?\s*(?:p{1,2}\.?\s*)?([ivxlc]+|\d+)(?:\s*[-–]\s*(\d+))?\s*$", re.I)
ROMAN = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100}
KNOWN_AUTHORS = {
    "irenaeus": "Irenæus", "irenæus": "Irenæus", "iren": "Irenæus",
    "augustine": "Augustine", "augustin": "Augustine", "aug": "Augustine",
    "john chrysostom": "John Chrysostom", "chrysostom": "John Chrysostom", "chrys": "John Chrysostom",
    "eusebius": "Eusebius of Caesarea", "athanasius": "Athanasius", "basil": "Basil", "jerome": "Jerome",
    "gregory of nyssa": "Gregory of Nyssa", "gregory nazianzen": "Gregory Nazianzen", "cyril of jerusalem": "Cyril of Jerusalem",
    "ambrose": "Ambrose of Milan", "hilary": "Hilary of Poitiers", "leo": "Leo the Great", "cassian": "John Cassian",
    "gregory the great": "Gregory the Great", "theodoret": "Theodoret", "socrates": "Socrates Scholasticus", "sozomen": "Sozomen",
    "justin martyr": "Justin Martyr", "justin": "Justin Martyr",
    "ignatius": "Ignatius", "ign": "Ignatius",
    "polycarp": "Polycarp", "clement of rome": "Clement of Rome", "clement": "Clement of Rome",
    "barnabas": "Barnabas", "papias": "Papias", "mathetes": "Mathetes",
    "macarius magnes": "Macarius Magnes", "macarius of magnesia": "Macarius Magnes",
    "photius": "Photius",
    "cyril of alexandria": "Cyril of Alexandria", "cyril alex": "Cyril of Alexandria",
    "ephrem": "Ephraim the Syrian", "ephraim": "Ephraim the Syrian", "ephraem": "Ephraim the Syrian",
    "ephrem the syrian": "Ephraim the Syrian", "ephraim the syrian": "Ephraim the Syrian",
    "optatus": "Optatus", "philoxenus": "Philoxenus", "severus of antioch": "Severus of Antioch",
    "evagrius": "Evagrius Scholasticus", "evagrius scholasticus": "Evagrius Scholasticus",
    "palladius": "Palladius", "nestorius": "Nestorius",
    "theodore of mopsuestia": "Theodore of Mopsuestia",
    "john of ephesus": "John of Ephesus",
    "zachariah of mitylene": "Zachariah of Mitylene", "zachariah rhetor": "Zachariah of Mitylene",
    "dionysius the areopagite": "Pseudo-Dionysius the Areopagite", "pseudo-dionysius": "Pseudo-Dionysius the Areopagite",
    "cosmas": "Cosmas Indicopleustes", "cosmas indicopleustes": "Cosmas Indicopleustes",
    "philostorgius": "Philostorgius",
    "possidius": "Possidius",
    "eugippius": "Eugippius", "paschasius": "Paschasius",
    "joshua the stylite": "Joshua the Stylite", "pseudo-joshua": "Joshua the Stylite",
    "salvian": "Salvian of Marseilles", "salvianus": "Salvian of Marseilles",
    "sidonius": "Sidonius Apollinaris", "sidonius apollinaris": "Sidonius Apollinaris",
}


def norm(s):
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if not unicodedata.combining(c)).replace("ς", "σ").lower()
    return s.replace("æ", "ae").replace("œ", "oe")


def alias_norm(s):
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", norm(s))).strip()


def roman(s):
    s = s.lower()
    if s.isdigit():
        return int(s)
    if not s or any(c not in ROMAN for c in s):
        return None
    t = 0
    for i, c in enumerate(s):
        v = ROMAN[c]
        t += -v if i + 1 < len(s) and ROMAN[s[i + 1]] > v else v
    return t


class Fathers:
    def __init__(self, path=DB, target=None, links_path=LINKS):
        self.con = sqlite3.connect(path)
        self.con.row_factory = sqlite3.Row
        with open(links_path, encoding="utf-8") as f:
            self.links = json.load(f)
        name = target or self.links["default"]
        t = self.links["targets"].get(name)
        if not t:
            raise SystemExit(f"unknown link target {name!r}; known: {', '.join(self.links['targets'])}")
        if not t.get("enabled"):
            print(f"note: link target {name!r} is not enabled in links.json yet; using "
                  f"{self.links['default']!r}", file=sys.stderr)
            t = self.links["targets"][self.links["default"]]
        self.target = t

    # ------------------------------------------------------------ links
    def scan_url(self, vol, page):
        r = self.con.execute("SELECT scan_url FROM pages WHERE vol_id=? AND page=?", (vol, page)).fetchone()
        return r["scan_url"] if r else None

    def text_url(self, vol, div_id, para_id="", note_id=None, **extra):
        """Link to the passage, or to the exact footnote marker when note_id is given."""
        r = self.con.execute("SELECT ccel_base, series FROM volumes WHERE vol_id=?", (vol,)).fetchone()
        fields = {"ccel_base": r["ccel_base"], "vol": vol, "div_id": div_id or "", "para_id": para_id or "",
                  "note_id": note_id or "", "anchor": note_id or para_id or "", "page": "", "work_slug": "", "loc": ""}
        fields.update({k: v for k, v in extra.items() if v is not None})
        target = self.links.get("series", {}).get(r["series"]) or self.target   # Pearse: tertullian.org pages
        tpl = target["citation"] if note_id else target["passage"]
        if "{page_anchor}" in tpl:
            a = self.con.execute("SELECT anchor_id FROM pages WHERE vol_id=? AND page=?", (vol, fields["page"])).fetchone()
            fields["page_anchor"] = (a[0] if a else None) or ""
            if fields["page_anchor"].startswith("http"):
                return fields["page_anchor"]   # a work on a page of its own
        return tpl.format(**fields).rstrip("#")

    def vol_label(self, vol):
        """'ANF 1'; a Pearse volume by its translation: 'Crafer 1919'."""
        r = self.con.execute("SELECT * FROM volumes WHERE vol_id=?", (vol,)).fetchone()
        return (r["label"] if "label" in r.keys() and r["label"] else None) or f"{r['series']} {r['vol_num']}"

    def page_ord(self, vol, page):
        r = self.con.execute("SELECT ord FROM pages WHERE vol_id=? AND page=?", (vol, page)).fetchone()
        return r["ord"] if r else None

    # ------------------------------------------------------------ resolve
    def resolve(self, ref):
        m = SERIES_RE.match(ref)
        if m:
            return self.by_page(m.group(1), m.group(2), m.group(3), m.group(4))
        return self.by_work(ref)

    def by_page(self, series, vol, page, page_to=None):
        s = re.sub(r"\s+", "", series).upper()
        s = {"NPNF": "NPNF1"}.get(s, s)
        vol_num = roman(vol)
        v = self.con.execute("SELECT vol_id FROM volumes WHERE series=? AND vol_num=?", (s, vol_num)).fetchone()
        if not v:
            return {"error": f"{s} vol. {vol_num} is not imported"}
        vol_id = v["vol_id"]
        lo = self.page_ord(vol_id, page)
        hi = self.page_ord(vol_id, page_to) if page_to else lo
        if lo is None or hi is None:
            return {"error": f"page {page if lo is None else page_to} not found in {vol_id}"}
        if lo > hi:
            return {"error": f"{s} {vol_num}:{page}-{page_to}: the page range runs backwards"}
        rows = [r for r in self.con.execute(
            """SELECT p.*, w.title AS work_title, w.author FROM paragraphs p JOIN works w USING(work_id)
               WHERE p.vol_id=? AND p.kind IN ('text','editorial') ORDER BY p.ord""", (vol_id,))
            if self.page_ord(vol_id, r["page_start"]) <= hi and self.page_ord(vol_id, r["page_end"]) >= lo]
        return self.package(vol_id, rows, f"{s} {vol_num}:{page}" + (f"-{page_to}" if page_to else ""))

    def by_work(self, ref):
        r = alias_norm(ref)
        # split trailing numbers: '3 3 2', 'iii iii 2', '81'
        m = re.match(r"^(.*?)\s*((?:\b(?:[ivxlc]+|\d+)\b\s*)+)$", r)
        if not m:
            return {"error": "no chapter numbers found in reference"}
        name, nums = m.group(1).strip(), [roman(x) for x in m.group(2).split()]
        author = None
        for a in sorted(KNOWN_AUTHORS, key=len, reverse=True):
            if name == a or name.startswith(a + " "):
                author = KNOWN_AUTHORS[a]
                rest = name[len(a):].strip()
                if rest:
                    name = rest
                break
        cands = self.con.execute(
            """SELECT DISTINCT w.work_id, w.vol_id, w.title, w.author, w.slug FROM work_aliases a
               JOIN works w USING(work_id) WHERE a.alias_norm=? AND w.editorial=0""", (name,)).fetchall()
        if author:
            filtered = [c for c in cands if c["author"] == author]
            if not filtered and name in KNOWN_AUTHORS:
                filtered = []
            cands = filtered or cands
        if not cands:
            return {"error": f"unknown work {name!r}"}
        if len(cands) > 1:
            return {"error": "ambiguous work", "candidates": [f"{c['author']}, {c['title']}" for c in cands]}
        w = cands[0]
        has_books = self.con.execute("SELECT 1 FROM paragraphs WHERE work_id=? AND book IS NOT NULL LIMIT 1",
                                     (w["work_id"],)).fetchone()
        book = chapter = section = None
        if has_books:
            if len(nums) < 2:
                return {"error": f"{w['title']} is cited by book and chapter, e.g. 3.3.2"}
            book, chapter = nums[0], nums[1]
            section = nums[2] if len(nums) > 2 else None
        else:
            chapter = nums[0]
            section = nums[1] if len(nums) > 1 else None
        sql = "SELECT p.*, ? AS work_title, ? AS author FROM paragraphs p WHERE work_id=? AND kind='text' AND chapter=?"
        args = [w["title"], w["author"], w["work_id"], chapter]
        if book is not None:
            sql += " AND book=?"
            args.append(book)
        if section is not None:
            sql += " AND section=?"
            args.append(section)
        rows = self.con.execute(sql + " ORDER BY ord", args).fetchall()
        label = f"{w['author']}, {w['title']} " + ".".join(str(x) for x in (book, chapter, section) if x is not None)
        if not rows:
            return {"error": f"{label}: no such passage in this edition"}
        out = self.package(w["vol_id"], rows, label)
        if "shorter-and-longer" in w["slug"]:
            out["warning"] = ("ANF prints the shorter and longer recensions side by side; CCEL's text gives them "
                              "as alternating paragraphs (shorter first). Check the scan to see which column you need.")
        return out

    # ------------------------------------------------------------ search / verify
    def search(self, query, author=None, limit=10, include_notes=False):
        q = " ".join('"' + t.replace('"', "") + '"' for t in norm(query).split())
        sql = """SELECT p.*, w.title AS work_title, w.author FROM paragraphs_fts f
                 JOIN paragraphs p ON p.para_rowid=f.rowid JOIN works w USING(work_id)
                 WHERE paragraphs_fts MATCH ?"""
        args = [q]
        if not include_notes:
            sql += " AND p.kind='text'"
        if author:
            sql += " AND w.author LIKE ?"
            args.append(f"%{author}%")
        sql += " ORDER BY rank LIMIT ?"
        args.append(limit)
        return [self.cite(r) for r in self.con.execute(sql, args)]

    def verify(self, quote):
        """Is this exact wording (ignoring punctuation, case and diacritics) in the texts? Where?"""
        words = re.findall(r"[^\W_]+", norm(quote))
        if not words:
            return {"found": False}
        phrase = '"' + " ".join(words) + '"'
        hits = []
        for r in self.con.execute(
                """SELECT p.*, w.title AS work_title, w.author FROM paragraphs_fts f
                   JOIN paragraphs p ON p.para_rowid=f.rowid JOIN works w USING(work_id)
                   WHERE paragraphs_fts MATCH ?""", (phrase,)):
            c = self.cite(r, quote_words=words)
            hits.append(c)
        return {"found": bool(hits), "matches": hits}

    # ------------------------------------------------------------ scripture
    def scripture(self, ref, direct=False, limit=50):
        """Every spot in the imported Fathers where a passage is cited, quoted or alluded to.
        direct=True keeps only citations in the Father's own text and footnotes that simply
        give the reference (drops 'Comp.' notes and references inside editorial remarks)."""
        parsed = parse_bible_ref(ref)
        if not parsed:
            return {"error": f"could not read Bible reference {ref!r}"}
        code, lo, hi = parsed
        if lo > hi:
            return {"error": f"{ref}: the range runs backwards"}
        sql = """SELECT r.*, c.vol_id, c.div_id, c.para_id, c.book AS w_book, c.chapter AS w_chapter,
                        c.section AS w_section, c.kind AS para_kind, n.note_id, n.text AS note_text,
                        w.title AS work_title, w.author, w.slug AS work_slug, v.series, v.vol_num
                 FROM scripture_refs r
                 JOIN paragraphs c ON c.para_rowid = r.cited_para
                 LEFT JOIN paragraphs n ON n.para_rowid = r.note_rowid
                 JOIN works w ON w.work_id = c.work_id
                 JOIN volumes v ON v.vol_id = c.vol_id
                 WHERE r.usfm_book = ? AND r.start_key <= ? AND r.end_key >= ?"""
        if direct:
            sql += " AND (r.source = 'text' OR r.relation = 'reference')"
        sql += " ORDER BY v.series, v.vol_num, c.ord, r.anchor_offset LIMIT ?"
        out = []
        for r in self.con.execute(sql, (code, hi, lo, limit)):
            loc = ".".join(str(x) for x in (r["w_book"], r["w_chapter"], r["w_section"]) if x is not None)
            item = {
                "citation": f"{r['author']}, {r['work_title']}{' ' + loc if loc else ''} "
                            f"({self.vol_label(r['vol_id'])}:{r['anchor_page']})",
                "scripture_as_printed": r["label"],
                "where": "in the Father's text" if r["source"] == "text" else f"footnote {r['note_id']}",
                "relation": r["relation"] or "inline",
                "cited_text": r["cited_text"],
                "link": self.text_url(r["vol_id"], r["div_id"], r["para_id"], r["note_id"],
                                      page=r["anchor_page"], work_slug=r["work_slug"], loc=loc),
                "scan_url": self.scan_url(r["vol_id"], r["anchor_page"]),
            }
            if r["para_kind"] != "text":
                item["caution"] = "cited in editorial material, not the Father's own text"
            if r["source"] == "note":
                item["note_text"] = r["note_text"]
            out.append(item)
        return {"scripture": ref, "count": len(out), "citations": out}

    # ------------------------------------------------------------ formatting
    def cite(self, r, quote_words=None):
        """One paragraph -> citation with the exact page(s) the matched words are on."""
        vol = r["vol_id"]
        label = self.vol_label(vol)
        page_start, page_end = r["page_start"], r["page_end"]
        if quote_words and r["page_breaks"]:
            # find which page(s) the quoted words fall on
            text_n = norm(r["text"])
            pat = r"[^\w]+".join(re.escape(w) for w in quote_words)
            m = re.search(pat, text_n)
            if m:
                breaks = json.loads(r["page_breaks"])
                page_start = r["page_start"]
                for off, pg in breaks:
                    if off <= m.start():
                        page_start = pg
                page_end = page_start
                for off, pg in breaks:
                    if m.start() < off < m.end():
                        page_end = pg
        loc = ".".join(str(x) for x in (r["book"], r["chapter"], r["section"]) if x is not None)
        pages = page_start if page_start == page_end else f"{page_start}-{page_end}"
        kind_note = {"note": "FOOTNOTE (editor/translator, not the Father)",
                     "editorial": "EDITORIAL (not the Father's text)"}.get(r["kind"])
        out = {
            "citation": f"{r['author']}, {r['work_title']}{' ' + loc if loc else ''} ({label}:{pages})",
            "kind": r["kind"],
            "text": r["text"],
            "scan_urls": [self.scan_url(vol, p) for p in dict.fromkeys([page_start, page_end])],
            "text_url": self.text_url(vol, r["div_id"], r["para_id"], page=page_start),
        }
        if kind_note:
            out["caution"] = kind_note
        return out

    def package(self, vol, rows, label):
        pages = []
        for r in rows:
            for p in [r["page_start"]] + [pg for _, pg in json.loads(r["page_breaks"] or "[]")]:
                if p not in pages:
                    pages.append(p)
        page_str = pages[0] if len(pages) == 1 else f"{pages[0]}-{pages[-1]}"
        divs = list(dict.fromkeys((r["div_id"], r["para_id"], r["page_start"]) for r in rows))
        return {
            "reference": label,
            "pages": f"{self.vol_label(vol)}:{page_str}",
            "scan_urls": [u for u in (self.scan_url(vol, p) for p in pages) if u],
            "text_urls": list(dict.fromkeys(self.text_url(vol, d, p, page=pg) for d, p, pg in divs)),
            "passages": [self.cite(r) for r in rows],
        }


def show(obj):
    if isinstance(obj, list):
        for o in obj:
            show(o)
            print()
        return
    if "error" in obj:
        print("ERROR:", obj["error"], *obj.get("candidates", []), sep="\n  ")
        return
    if "reference" in obj:
        print(f"{obj['reference']}   [{obj['pages']}]")
        if obj.get("warning"):
            print("  !", obj["warning"])
        for u in obj["scan_urls"]:
            print("  scan:", u)
        for u in obj["text_urls"]:
            print("  text:", u)
        for p in obj["passages"]:
            print(f"\n  {p['citation']}{'  ** ' + p['caution'] if p.get('caution') else ''}")
            print("   ", p["text"][:600] + ("…" if len(p["text"]) > 600 else ""))
        return
    if "citations" in obj:
        print(f"{obj['scripture']}: {obj['count']} citation(s)")
        for c in obj["citations"]:
            print(f"\n  {c['citation']}  [{c['relation']}, {c['where']}]" +
                  (f"  ** {c['caution']}" if c.get("caution") else ""))
            print("    " + (c["cited_text"] or "(footnote on a heading)"))
            if c.get("note_text") and c["relation"] != "reference":
                print("    note:", c["note_text"][:200])
            print("    link:", c["link"])
            if c["scan_url"]:
                print("    scan:", c["scan_url"])
        return
    if "found" in obj:
        print("FOUND" if obj["found"] else "NOT FOUND in the imported volumes")
        for m in obj.get("matches", []):
            show(m)
        return
    print(obj["citation"] + (f"  ** {obj['caution']}" if obj.get("caution") else ""))
    if any(obj["scan_urls"]):
        print("  scan:", " ".join(u for u in obj["scan_urls"] if u))
    print("  text:", obj["text_url"])
    print("   ", obj["text"][:300] + ("…" if len(obj["text"]) > 300 else ""))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["ref", "search", "verify", "scripture"])
    ap.add_argument("query")
    ap.add_argument("--db", default=DB)
    ap.add_argument("--author")
    ap.add_argument("--limit", type=int, default=5)
    ap.add_argument("--notes", action="store_true", help="include footnotes in search")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--direct", action="store_true",
                    help="scripture: only direct citations (drop 'Comp.' notes and editorial mentions)")
    ap.add_argument("--target", help="link target from links.json, e.g. ccel or earlychristianbible")
    a = ap.parse_args()
    f = Fathers(a.db, a.target)
    if a.cmd == "ref":
        res = f.resolve(a.query)
    elif a.cmd == "search":
        res = f.search(a.query, a.author, a.limit, a.notes)
    elif a.cmd == "scripture":
        res = f.scripture(a.query, a.direct, limit=10000)
    else:
        res = f.verify(a.query)
    if a.json:
        json.dump(res, sys.stdout, ensure_ascii=False, indent=2)
        print()
    else:
        show(res)


if __name__ == "__main__":
    main()
