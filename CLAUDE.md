# fathers-lookup

Builds `fathers.sqlite` (ANF 1–9, NPNF¹ 1–14, NPNF² 1–14) from CCEL ThML, served by a Node query module
(`node/fathers-queries.js`), an MCP server (`node/mcp-server.js`) and a River Bible module (`river/`).
README.md describes the files, import settings and results; read it before changing the importer.

## Working notes

- Import: `python3 import_ccel_thml.py texts/VOL.xml --db fathers.sqlite` (needs lxml). Re-importing a volume
  replaces it, and reloads that volume's aliases from `work_aliases.json`. After importer changes, check that
  the other volumes' text is unchanged (compare paragraph counts and text length before and after).
- `work_aliases.json` is formatted by hand: edit it in place, don't re-dump it with a JSON library.
- Tests: `cd node && npm test`, 327 tests (one skipped unless RIVER_DIR is set). Add a citation case to
  `node/test/references.test.js` for every new alias, setting or fix.
- `tools/verify_sources.js` checks a spreadsheet of citations against the database; the NT-canon workbook lives
  in `../canon-research/` (its map is `tools/canon-research.map.json`). Re-run it after adding texts.
- Releases: bump `node/package.json`, build with `build_river_module.sh`, publish a GitHub release on
  riverstudytools/fathers-lookup. Commit, push and release only when asked.

## Planned: Roger Pearse's "Additional Texts" (not started)

Source: https://www.tertullian.org/fathers/ — English translations not in ANF/NPNF. Pearse states they are out
of copyright, places his editions in the public domain and asks people to copy them. Some are newer translations
he commissioned (also placed in the public domain): check each work's page before importing it.

The index has 156 works on about 700 pages. Its markup is regular: `<h2>` per author, `<p><b>` per work, a
`<ul>` of page links under each. `tools/pearse_inventory.py INDEX.htm OUT.json` lists them, but needs fixing:
- the Chronography of 354 (part 13 is the Liberian Catalogue) has no `<p><b>` line and is missed;
- the sections after Photius have no `<h2>` and are wrongly filed under Photius.

Download politely: one page at a time with a pause, into `texts/pearse/` (keep the HTML as the source).

### Scope

In: Christian writers to about AD 800. Out: pagan authors (Juvenal, Martial, Porphyry, Julian, Libanius,
Eutropius…), later chronicles, catalogues and Pearse's own articles.

Order:
1. Pilot: Macarius Magnes, *Apocriticus* (`macarius_apocriticus.htm` + `_fn.htm`).
2. Canon-relevant, to close gaps the canon workbook reports:
   - Photius, *Bibliotheca* codd. 1–165 (cod. 126), and Harnack on Stephen Gobar (cod. 232);
   - Chronography of 354, part 13 (Liberian Catalogue);
   - Jerome: Letters 106 and 120 (to Hedibia), the Biblical Prefaces;
   - the "Marcionite" and "Anti-Marcionite" prologues;
   - Doctrine of Addai (Phillips, the full text; ANF 8 has Cureton's shorter one);
   - the Apocryphal Acts.
3. Major works:
   - Eusebius: *Demonstratio Evangelica*, *Praeparatio Evangelica*, *Theophania*, *Onomasticon*;
   - Origen: *Philocalia*, *On Prayer*; Irenaeus, *Proof of the Apostolic Preaching*;
   - Ambrose, Letters; Optatus;
   - Cyril of Alexandria on Luke and John; Theodore of Mopsuestia; Nestorius, *Bazaar*;
   - Evagrius' *Ecclesiastical History*; Palladius.
4. The rest of the Christian works, a few at a time.

### How

1. **Converter** `pearse_to_thml.py` (like `epub_to_thml.py`): Pearse HTML → the ThML the importer already reads,
   so the importer, aliases, verification and tests are reused. Each page is hand-made HTML and the works
   differ, so the converter takes per-work settings (in `work_aliases.json` volumes or a `pearse_works.json`):
   - **Page numbers.** Printed page markers run inline, e.g. "|33" in Macarius → `<pb n="33" href=…>`.
   - **Footnotes.** Footnote numbers are plain digits after a word or a `<sup>` ("Theocleia.76"). The notes
     are often on a separate page (`*_fn.htm`). Link them, and keep them out of the text.
   - **Divisions.** Books and chapters are marked by headings or by paragraph openings ("CHAPTER VII.").
     Regexes per work give the structure.
   - **Editorial matter.** Pearse's prefaces, introductions, contents and adverts are editorial. A
     translator's summary in brackets ("[To those who wish…]") needs a decision per work.
2. **New series "Pearse"** (one volume per work, or per author). Changes:
   - `SERIES_ORDER` and the volume labels in the query module;
   - citations by the printed page where the page shows it;
   - text links to the tertullian.org page (with an anchor where there is one) instead of a CCEL scan;
   - `links.json`;
   - `verify_pages.py` doesn't apply, because there are no scans.

   Record each work's translator and date for an authorship/translation note.
3. **Update** the MCP server's notes (rule 7), River's "imported volumes" text (`river/ui.js`, `manifest.json`),
   `lookup.py` KNOWN_AUTHORS, README (files, results, licence note), and the tests (references, mcp-e2e
   imported_volumes, river-module counts).
4. **Check** each work after import: chapter count and order against the translation's own contents page,
   page numbers that rise, no footnote text in paragraphs, sample citations and quote checks. Then re-run
   `tools/verify_sources.js` on the canon workbook and compare with the last report (221 passages found,
   69 work-only, 66 not in database).
