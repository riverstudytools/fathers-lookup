# Fathers lookup (ANF 1–9, NPNF¹ 1–14, NPNF² 1–14, works from Roger Pearse's Additional Texts, public-domain books from archive.org, and translations transcribed on other websites)

Builds `fathers.sqlite` from CCEL's ThML XML so a reference such as *Adv. Haer.* III.iii.2 or "ANF 1:415" resolves to the exact text, the printed page(s), and links to CCEL's scan of each printed page.

## Files

| File | What it does |
|---|---|
| `import_ccel_thml.py` | ThML XML → `fathers.sqlite`. Re-running for a volume replaces that volume. ANF volumes are read from their division titles and headings; NPNF volumes from the `type=` and `n=` CCEL puts on each division (Book, Chapter, Letter, Sermon, Tractate, Homily, Section, Part). |
| `work_aliases.json` | Abbreviations and Latin titles per work (Adv. Haer., Dial., 1 Apol., Ign. Smyrn., …), keyed by volume; author aliases; and `volumes`, per-volume settings the XML cannot supply: `author` (a volume whose top divisions are Parts, ANF 3), `work_authors` (works printed under another author's name), `div1_authors`, `div1_works` (a top division that is one work, its divisions books: the *Apostolic Constitutions*), `collections` (divisions whose children are separate works, with their author if different, or `"=title"` when the division itself names the author), `editorial_divs` (translator's material not titled as such), `editorial_paras` (openings of unmarked editor's remarks), `bare_arabic_divs` (divisions numbered "1 But…" with no point). For NPNF volumes also `text_divs` (an author's own preface, prologue or argument whose title looks editorial), `work_titles` (a work's title where its division's is not one), `pieces` (untitled letters or homilies inside a work, numbered in the edition's order), `headed` (lines above a division's '1.' are its title), `argument_editorial` (an argument over a homily is the editor's), `chapter_starts` (a paragraph where a chapter whose heading CCEL lost begins), `work_divs` (a division inside a work that is a work of its own: the *Gift of Perseverance*, printed as Book II of the *Predestination of the Saints*), `benedictine` (NPNF¹ 5's "Chapter 5 [III.]" headings), `psalm_parts` (NPNF¹ 8: a psalm's later sermons number from 1 again), `div_authors` (a division whose work is by another author: Sozomen in NPNF² 2, the councils' letters of Cyril and Leo), `book_types` and `chapter_types` (which division types are books and chapters: Athanasius' Discourses, Cassian's Conferences), `para_heads` (a division's opening "§N." line is the editor's heading of section N; off for NPNF² 7), `roman_sections` (paragraphs numbered "II." are sections: Gregory Nazianzen), `roman_heads` (short "II. Summary." lines head sections: Leo) and `canon_notes` (NPNF² 14: in a canon, everything from "Notes." on is the editor's). NPNF² volumes also read "Section" divisions' `n=`, short unpunctuated title lines and "§N." headings (`section_divs`, `short_heads`, on by default for NPNF²). `notes`: a note a lookup of a work carries where its numbering differs from what modern citations use; `chapter_notes`: one a lookup of a single chapter carries (text CCEL lost there); `numbering`: the aliases that cite a work by another numbering of its chapters, and that numbering. The importer warns about any setting or alias that names a work it did not find. |
| `work_context.json` | When and where each work was written, roughly: an author's default date range, place and region, and each work's own where it differs (Augustine's treatises, Chrysostom's homily series, the apocrypha one by one). `date_uncertain` and `place_uncertain` mark a disputed date or a place that is only proposed; a place list (`"Rome; Corinth; Alexandria"`) names every place proposed, or every place a collection was written in. Formatted by hand; the `_comment` gives the fields and the `regions` list the region names allowed. See *Dates and places*. |
| `tools/check_context.py` | Checks `work_context.json` against the database: every work dated, every name a real work or author (`.venv/bin/python tools/check_context.py`, `--places` lists the works with no place). |
| `epub_to_thml.py` | Rebuilds a volume's ThML from CCEL's ePUB when CCEL has no XML for it (NPNF² 5): divisions from `toc.ncx`, paragraph ids, page breaks with their page-image links, footnotes and Scripture references as CCEL's ThML has them. |
| `pearse_to_thml.py` | Converts a work from Roger Pearse's [Additional Texts](https://www.tertullian.org/fathers/) (English translations not in ANF/NPNF) to the same ThML: page markers ("\|33", Pearse's `#p33` anchors), footnotes from the separate notes page (or from each page's foot, or a notes page for each page), SPIonic-font Greek to Unicode, book and chapter divisions from the page's anchors or headings, works spread over many pages (each page mark linked to its own page; a second volume's restarted pages cited `ii.47`), section numbers printed in the text (`inline_sections`: Palladius), the author's book and chapter printed where a translator who rearranges the work lets him speak (`book_chapter_marks`: John of Ephesus), and every paragraph marked `text` or `editorial`. The Scripture references printed in the text are marked with `printed_refs.py`. `--fetch` downloads the work's pages first (one at a time, with a pause). See *Pearse results*. |
| `pearse_works.json` | What `pearse_to_thml.py` needs to know about each work (one volume each: `pearse01`…): its pages, translator and edition, the label citations use (`Crafer 1919`), the anchors that start the introduction, the text, books and chapters, and which paragraphs are the translator's. The `_comment` lists the keys. |
| `tools/pearse_inventory.py` | Lists the works on Pearse's index page: `python3 tools/pearse_inventory.py texts/pearse/index.htm texts/pearse/inventory.json`. 172 works (135 before the appendix of pagan and later authors), 763 pages. |
| `web_to_thml.py` | Converts a public-domain translation transcribed on another website (series *Web*, volumes `webNN`; `--fetch` downloads its pages): written for Lectionary Central's *Morals on Job*. See *Web results*. |
| `web_works.json` | What `web_to_thml.py` needs to know about each work: its pages, books, labels, and the transcription's slips corrected (`fixes`). |
| `printed_refs.py` | Finds the Scripture references a translation prints in its text or notes ("(Isa. xxxiv. 4)", "Ps. lxxxix. (lxxxviii.) 30") and marks them `<scripRef>`, so the Pearse and archive.org volumes, which have no CCEL index, are in the Scripture index too. Used by `pearse_to_thml.py`, `archive_to_thml.py` and `web_to_thml.py`; `python3 printed_refs.py "text"` shows what it finds. |
| `tools/find_quotations.py` | Finds quotations of the deuterocanon (with 1–2 Esdras, 3–4 Maccabees, the Prayer of Manasseh) in the Fathers' own words, footnoted or not: runs of six or more words shared with a verse of the KJV 1611 Apocrypha, the Douay-Rheims (both from ebible.org, `--fetch`) or Brenton's Septuagint (from River's `bible.sqlite`, `--river`), leaving out phrases the canonical books share. Writes a review workbook (`--out …xlsx`) with stars, any naming formula nearby ('it is written', 'Solomon'), whether the Scripture index has it, and columns for a verdict. Needs openpyxl. |
| `verify_pages.py` | Checks page placement against the margin page numbers in CCEL's PDF and against the printed subject index. |
| `lookup.py` | Python test client from step 1 (`ref`, `search`, `verify`, `scripture`). The Node module below is the one to build on. |
| `node/fathers-queries.js` | The query module: reference parser, lookups, search, quote verification, Scripture citations, link targets. Written for better-sqlite3 (or node:sqlite, the same calls) so River Bible can use it directly. |
| `node/mcp-server.js` | MCP server exposing the module to an AI. |
| `node/open-db.js` | Opens the database with Node's built-in SQLite (`node:sqlite`, Node 22.13 and later), else better-sqlite3. |
| `node/test/` | Citation/lookup tests for ANF 1–9, NPNF¹ 1–14 and NPNF² 1–14, the Pearse volumes, the two eras, dates and places, an end-to-end MCP test and the River module tests (`npm test`, 386 tests; one needs `RIVER_DIR`). |
| `river/` | The River Bible module: `manifest.json`, `server.js` (runs in River's sandbox), `documents.js` (the Fathers as documents River reads in its own tabs, and search results that open them), `ui.js` and `ui.css` (the "Fathers" sidebar pane). |
| `tools/verify_sources.js` | Checks a spreadsheet of patristic citations against the database: `node tools/verify_sources.js WORKBOOK.xlsx [--sheet Sources] [--map MAP.json] [--out report.tsv]`. Each row is looked up from its Reference, Author and Work columns, and the phrases it quotes are checked against the passage found. The report gives a status per row (CONFIRMED, LOCATED, QUOTE_ELSEWHERE, QUOTE_NOT_MATCHED, WORK_ONLY, FOUND_BY_QUOTE, PASSAGE_MISSING, NOT_IN_DATABASE, NO_LOCATION; see the script's header), with the citation, pages and scan link. QUOTE_NOT_MATCHED often means only that the sheet quotes a modern translation. |
| `tools/numbering_restarts.py` | Lists works whose chapter numbers start again part-way through: usually several pieces ANF/NPNF print as one (the Fragments of Caius held the Muratorian Fragment), so a chapter number matches one in each and links go to the wrong page. Fix with `collections`, `work_divs`, `div_authors`, `work_titles`, `book_divs`, `div_chapters`, `unnumbered_divs` in `work_aliases.json`. |
| `tools/canon-research.map.json` | The `--map` for the NT-canon workbook: works ANF/NPNF print under another name or inside another work (the Muratorian Fragment, which ANF prints among the fragments of Caius; Hippo c. 36 as Carthage 419 c. 24), and a title the database must not match (the sayings Gospel of Thomas). |
| `build_river_module.sh` | Packs `river/`, the query module, `links.json` and `fathers.sqlite` into `dist/fathers/` and `dist/fathers-river-module.tar.gz`. |
| `build_mcpb.sh` | Packs the MCP server into `.mcpb` bundles for Claude Desktop: `dist/fathers-anf.mcpb`, `dist/fathers-npnf.mcpb` and `dist/fathers-all.mcpb` (see *The two eras*). |
| `tools/split_eras.py` | Copies `fathers.sqlite` keeping one era only (`--era ANF` or `NPNF`), for the single-era bundles. |
| `texts/` | CCEL source files per volume (`anfNN.xml`, `npnf1NN.xml`, `npnf2NN.xml`, the PDFs, and the `.txt` made from each PDF for the page check; for NPNF² 5 the ePUB, from which `npnf205.xml` is rebuilt). Not in Git: `fetch_texts.sh` downloads them. |
| `fetch_texts.sh` | Downloads `texts/` from CCEL. |
| `links.json` | Where text links point: CCEL now, earlychristianbible.org once the website runs a River with document tabs and this module. |

## Usage

`fathers.sqlite` and `texts/` are not in Git. The prebuilt database is attached to each GitHub release:

```sh
gh release download --repo riverstudytools/fathers-lookup --pattern 'fathers.sqlite.gz*'
sha256sum -c fathers.sqlite.gz.sha256 && gunzip fathers.sqlite.gz
```

To build it yourself from a fresh clone:

```sh
./fetch_texts.sh                      # CCEL's XML and PDF for every volume, and the PDF text for the page check
                                      # (NPNF² 5: save CCEL's ePUB as texts/npnf205.epub first; the XML is rebuilt from it)
for v in 01 02 03 04 05 06 07 08 09; do python3 import_ccel_thml.py texts/anf$v.xml --db fathers.sqlite; done
for v in 01 02 03 04 05 06 07 08 09 10 11 12 13 14; do python3 import_ccel_thml.py texts/npnf1$v.xml --db fathers.sqlite; done
for v in 01 02 03 04 05 06 07 08 09 10 11 12 13 14; do python3 import_ccel_thml.py texts/npnf2$v.xml --db fathers.sqlite; done
for v in pearse01 pearse02 pearse03 pearse05 pearse07 pearse08 pearse09 pearse10 pearse11 pearse12 pearse13 pearse14 pearse15 pearse16 pearse17 pearse18 pearse19 pearse20 pearse21 pearse22 pearse23 pearse27 pearse28 pearse29 pearse30 pearse31 pearse32 pearse33 pearse34 pearse35 pearse36; do python3 pearse_to_thml.py $v --fetch && python3 import_ccel_thml.py texts/$v.xml --db fathers.sqlite; done
for v in archive01; do python3 archive_to_thml.py archive/$v.txt && python3 import_ccel_thml.py texts/$v.xml --db fathers.sqlite; done
for v in web01; do python3 web_to_thml.py $v --fetch && python3 import_ccel_thml.py texts/$v.xml --db fathers.sqlite; done
(cd node && npm install && npm test)
```

Single steps:

```sh
python3 import_ccel_thml.py texts/anf02.xml --db fathers.sqlite
pdftotext -layout texts/anf02.pdf texts/anf02.txt
python3 verify_pages.py anf02 texts/anf02.txt --report page_check_anf02.tsv

python3 lookup.py ref "Irenaeus, Adv. Haer. III.iii.2"
python3 lookup.py ref "ANF 1:415"
python3 lookup.py ref "Augustine, Conf. 8.12.29"
python3 lookup.py search "bishop catholic church" --author Ignatius
python3 lookup.py verify "it is a matter of necessity that every Church should agree with this Church"
python3 lookup.py scripture "John 1:14" --direct
python3 lookup.py ref "AH 3.3.2" --target earlychristianbible
```

Needs Python 3 with `lxml`, plus `pdftotext` (poppler-utils) for the check.

## The AI tool (MCP server)

```sh
cd node && npm install && npm test
```

Claude Code:

```sh
claude mcp add fathers -- node /path/to/fathers/node/mcp-server.js
```

Claude Desktop (`~/.config/Claude/claude_desktop_config.json` on Linux):

```json
{ "mcpServers": { "fathers": { "command": "node", "args": ["/path/to/fathers/node/mcp-server.js"] } } }
```

Options: `--db PATH` (default `../fathers.sqlite`), `--links PATH` (default `../links.json`), `--target ccel|earlychristianbible`, `--era ANF|NPNF` (search, quotation checks, Scripture citations and the work list keep to that era; references are still looked up in both); or the environment variables `FATHERS_DB`, `FATHERS_LINKS`, `FATHERS_LINK_TARGET`, `FATHERS_ERA`. With both eras and no `--era`, `search_fathers`, `verify_quote`, `scripture_citations` and `list_works` take an optional `era` argument.

Claude Desktop can also install the server as an extension, with no Node or database to set up: see *The two eras*.

Tools:

| Tool | Use |
|---|---|
| `lookup_reference` | A citation → text, printed page(s), scan and passage links. Checks a claimed page if the citation carries one, e.g. `Haer. 3.3.2 (ANF 1:415)`. |
| `verify_quote` | `exact` / `close` / `loose` / `not_found`, the ANF wording and differences for near matches, and the exact page(s) of the matched words. |
| `search_fathers` | Full-text search of the Fathers' own text, filterable by author or work. |
| `scripture_citations` | Every spot a verse, range or chapter is cited, with the quoted words and a link to the footnote marker. |
| `list_works` | What's imported, with abbreviations and when and where each work was written. |
| `list_places` | The regions and places the works were written in, with how many works each: the names the `place` filter takes. |

`search_fathers`, `verify_quote`, `scripture_citations` and `list_works` also take `from_year`, `to_year`, `place`, `certain_place_only` and `certain_date_only` (see *Dates and places*).

The server also sends the AI rules for citing: verify before quoting, always give the page and scan link, never pass off footnotes as the Father's words, and say so when a page or quotation doesn't check out.

### Citation forms understood

Latin and English titles and their abbreviations (`Adv. Haer.`, `Haer.`, `AH`, `Dial.`, `1 Apol.` / `Apol. I` / `Apol. 1.66`, `Ign. Smyrn.`, `Ad Smyrnaeos`, `1 Clem.`, `Diogn.`, `Mart. Pol.`, `Pol. Phil.`, `Barn.`), with or without the author, which is used to choose between works. Numbers may be Arabic or Roman, separated by `.`, `,` or spaces, with words like `book`, `ch.`, `sec.`, `§`. Also handled: ranges (`AH 3.3.1-3`, `AH 3.3.2–3.4.1`, `Dial. 80-81`), prefaces (`AH 3 praef`), an author alone when they have one main work (`Irenaeus 3.3.2`), and page citations (`ANF 1:415`, `ANF I, p. 415`).

- Modern section numbers ANF doesn't print (`Dial. 81.4`, `1 Clem. 42.4`, `Ign. Eph. 7.2`): the whole chapter is returned with a note. In vol. 1 only *Against Heresies* numbers its sections.
- A whole book (`AH 3`) returns a chapter list with pages, not the text.
- Ignatius: paragraphs are tagged `shorter` / `longer`. Lookups return the shorter (middle) recension unless asked; three chapters printed in one version only are untagged.
- A title alone (`Nicene Creed`, `Acts of Paul and Thecla`) returns a short unnumbered work whole; for a numbered or long work it says what to give instead. An author alone returns their default work on the same terms, or lists their works.
- A number given for a work ANF does not number (`Bardesan 1`) is refused with the work's page range, so it can be cited by page.
- Section numbers printed inside a paragraph (`Didache 9.5`, the Diatessaron's `[5] … [6] …`) return the paragraph where that number falls.
- One author's work printed in two volumes (1 Clement in ANF 1 and, newly translated, ANF 9; 2 Clement in ANF 7 and 9): the earlier volume answers, with a note naming the other; a passage it lacks (`1 Clem. 60`, which ANF 1 numbers only to 59) comes from the later; a claimed page `(ANF 9:230)` picks its volume.
- Works not imported (Basil, the Gregories, NPNF² …) are refused rather than matched to an imported title with a similar abbreviation.
- John Chrysostom (NPNF¹ 9–14): the Latin titles and the usual abbreviations (`Hom. in Matt. 50.3`, `Hom. in Jo. 1.2`, `Hom. in 1 Cor. 7.4`, `Hom. in Heb. 1.1`, `Comm. in Gal. 1`, `De sac. 3.4`, `Ad pop. Ant. 2.3`, `Cat. illum. 2.3`, `In Eutrop. 2.5`). See "NPNF¹ 9–14 results".
- Augustine (NPNF¹ 1–8): the Latin titles and their abbreviations (`Conf. 8.12.29`, `Civ. Dei 19.13`, `Doctr. chr. 1.35.39`, `Ep. 54.2`, `In Ioh. tr. 26.4`, `In ep. Ioh. tr. 7.8`, `Spir. et litt. 3.5`, `En. Ps. 50.3`, `Serm. 52.1`, `NPNF1 1:127`). Titles Augustine shares with an ANF work need the author: `De Trinitate` (Novatian), `On Baptism` and `De patientia` (Tertullian), `Ep.` (Cyprian and others). See "NPNF¹ 1–8 results" for how the numbers map.

### Dates and places

Every work carries `written`: when and where it was written, roughly, as scholars now place it (`work_context.json`). For example, `{ years: '180–189', place: 'Lyons', region: 'Gaul' }`, with `date_uncertain` or `place_uncertain` when the dating is disputed or the place only proposed, and a `note` where one helps. The date is the work's own, not its translation's or a later compiler's: the *Philocalia* has Origen's dates.

- **Covered:** all 805 works have a date. 81 have no place, because nobody knows where they were written: most of the apocrypha, the Pseudo- works with no agreed home, and the medieval Latin pieces.
- **Regions:** Italy, Gaul, Spain, North Africa, Egypt, Palestine, Syria, Mesopotamia, Persia, Armenia, Asia Minor, Constantinople, Greece, the Balkans and Cyprus. Places are cities or areas (Carthage, Alexandria, Antioch, Caesarea (Palestine), Nisibis; Edessa).
- **Filters:** search, quotation checks, Scripture citations and the work list take `from`/`to` (years, BC negative) and `place`. A work counts if its date range reaches the years asked for (from 200 to 250 finds a work of 180–210). A place matches the place or the region, with case and accents ignored (`north africa`, `Lerins`). A work with several proposed places matches each one. `placeCertain` leaves out works whose place is only proposed, and `dateCertain` those whose date is disputed. A work with no date or place drops out of that filter.
- **Updating:** the importer loads each volume's dates and places with the volume. After editing `work_context.json`, `python3 import_ccel_thml.py --set-context` reloads them all, and `tools/check_context.py` checks the file.

The dates and places come from the standard handbooks and the editors' introductions. They are a guide for searching, not a ruling.

### The two eras

Every volume belongs to one of two eras (`volumes.era`):

- **ANF**: the writers before the Council of Nicaea (325). These are ANF 1–9, plus the extra translations of that time: Irenaeus' *Demonstration* (pearse11), Origen's *Philocalia* (pearse12; compiled later, but Origen's text) and the Marcionite and Anti-Marcionite prologues (pearse07, 08).
- **NPNF**: the writers from Nicaea on. These are NPNF¹ and NPNF² 1–14 and every other Pearse, archive.org and web volume. Eusebius' *Demonstratio* and *Praeparatio* (pearse13, 14) were written just before 325 but count as NPNF, where his other works are.

By default the ANF series is ANF and every other volume NPNF. A volume written before 325 sets `"era": "ANF"` in its `work_aliases.json` volume entry; the importer records it, and `python3 import_ccel_thml.py --set-eras` rewrites every volume's era from that file without re-importing.

`./build_mcpb.sh` makes three MCP Bundles for Claude Desktop, each with its own copy of the texts. Install one by opening the file, or through Settings ▸ Extensions:

| Bundle | Server | Holds |
|---|---|---|
| `fathers-anf.mcpb` (about 35 MB) | Church Fathers: Ante-Nicene | The ANF era only |
| `fathers-npnf.mcpb` (about 105 MB) | Church Fathers: Nicene and Post-Nicene | The NPNF era only |
| `fathers-all.mcpb` (about 145 MB) | Church Fathers: ANF and NPNF | Both, with the `era` argument |

- **One era:** install just that bundle.
- **The whole collection:** install the ANF and NPNF bundles side by side. Each server tells Claude that the other era lives in the other server, and a lookup or quotation it can't find says so.
- **Everything in one server:** use `fathers-all.mcpb` instead. It ranks search results across both eras at once. Don't install it beside the other two.

Claude Desktop lets you switch each extension on or off, so you can choose per conversation. The bundles run on Claude Desktop's own Node with its built-in SQLite, so they contain no compiled code and work on every platform Claude Desktop runs on. `build_mcpb.sh` fetches the `mcpb` packing tool with `npx`.

### River Bible module

`./build_river_module.sh` builds the module River installs:

- `dist/fathers/` is the module folder.
- `dist/fathers-river-module.tar.gz` is the package (about 110 MB), with a `.sha256` beside it.

It needs `fathers.sqlite`. The module's version comes from `node/package.json`.

To install the module:

- **Desktop:** Settings ▸ Modules ▸ Install from File… takes the package. If the package and its `.sha256` are attached to a GitHub release, Install from Address takes `https://github.com/riverstudytools/fathers-lookup/releases/latest/download/fathers-river-module.tar.gz`, and Check for Update then finds later releases.
- **Website:** `./build_river_module.sh --install /path/to/river-bible/modules`, then restart River.

Each result shows when and where its work was written, with "date disputed" or "place uncertain" where that applies; hover for the note. **Date & place**, beside the era checkboxes, limits the pane to works written in certain years (BC negative), or in a region or place picked from the list, with "Only where the place is certain" to leave out proposed places. The button shows the filter that is on.

The **ANF** and **NPNF** checkboxes at the top choose the era: one, the other or both (at least one stays ticked). They apply to the passage list, search, quotation checks and the list of works; a reference is looked up in either era. The choice is kept with the tab. River's own search box still searches both eras.

The pane follows the passage in view. It lists every place in ANF 1–9 and NPNF¹ and NPNF² 1–14 that cites it, grouped by verse when a range or chapter is open, and uses River's standard numbering, so an LXX psalm finds the English one. "Direct citations only" leaves out "compare" notes and editors' remarks. The other tabs:

- **Reference** looks up `AH 3.3.2`, `Diognetus 5` or `ANF 1:415`. With nothing typed, it lists the works.
- **Search** searches the full text.
- **Quote** checks whether a quotation is really in ANF.

Every result links to the passage and to CCEL's scan of the printed page. Authorship cautions are shown where they apply.

The module also works outside its pane:

- **Address bar.** A citation typed into River's address bar (or the sidebar's search box) opens the Father's text in the reader, in River's own tab: `AH 3.3.2`, `AH 3.3.2-3`, `AH 3.23-3.24`, `Irenaeus, Adv. Haer. III.iii.2`, `Dial. 81.4`, `Ign. Smyrn. 8`, `ANF 1:415`, or `AH 3` for a book's contents. Sentences go in brackets after the citation: `AH 3.3.2[1]`, `AH 3.24.1[1-2]`, `Justin Apology 3[2]`. They're counted from the start of the passage cited, and in Ignatius each recension is counted on its own. A Bible reference always wins (`Phil. 3` is Philippians; Polycarp's is `Pol. Phil. 3`), and typed text with no number in it is left to River's search, so a word that happens to be a title (`Apology`) still searches the Bible.
- **Reader.** Just what was cited is shown: a section, sentences, a chapter, or chapters, each chapter under its heading. Footnotes open in River's footnote popover, Scripture references in the text and notes open the Bible in a new tab, and the printed page numbers sit in the text. Previous/Next step by the same unit as the citation (sentence, then on to the next section; section; chapter), and Up opens the whole chapter with the passage marked. A paragraph is only marked when there's more of the chapter around it. Back/Forward, saved sessions and Share links work as they do for Bible passages; links look like `?m=fathers&d=anf01/ix.iv.iv-p2` (AH 3.3.2), `?m=fathers&d=anf01/ix.iv.iv-p2%5B1%5D` (its first sentence) or `?m=fathers&d=anf01/ix.iv.iv%23ix.iv.iv-p2` (the chapter, with 3.3.2 marked).
- **Search.** A search in River also searches ANF. On **All** a line at the top gives the number of results in the Fathers; the **Fathers** filter (beside All/OT/NT/Apoc) lists them, and each opens in the reader.

The server ops (`forPassage`, `resolve`, `search`, `verify`, `listWorks`, and `document` and `searchDocuments` for the above) are in `river/server.js`. `npm test` runs them with only what River's sandbox provides. To also load the built module through River's real sandbox, run `./build_river_module.sh --no-archive`, then `RIVER_DIR=/path/to/river-bible npm test`.

### Using the query module directly

```js
db.exec("ATTACH 'fathers.sqlite' AS fathers");
const fathers = new Fathers(db, { schema: 'fathers', links, target: 'earlychristianbible' });
```

Every result already carries the CCEL `div_id`, `para_id` and `note_id` for the links, so River Bible's Fathers pages can be routed on the same ids (see Link targets).

## Authorship cautions

Works whose authorship is doubtful carry an `authorship` object (`status`, `note`, `advice`) on lookups, on search, quote-verification and Scripture results, and in `list_works`. The MCP server tells the AI to research the authorship before attributing such a work and to write "attributed to" or "Pseudo-X". The statuses are:

- `spurious` (not by the named author);
- `pseudepigraphal` (written in another's name);
- `misattributed` (wrong author, e.g. the *Acta Archelai*, by Hegemonius);
- `disputed` (debated);
- `anonymous`;
- `mixed` (genuine and spurious parts, e.g. Ignatius' longer recension or the Irenaeus fragments with Pfaff's forgeries);
- `revised` (Victorinus' commentary in Jerome's revision).

The notes cover works ANF itself marks spurious and works judged spurious or doubtful since. Every work under a Pseudo- author gets a default note. The rest are listed by hand in the `authorship` section of `work_aliases.json`, which is where to add, correct or remove one. They are brief starting points for research, not verdicts.

A citation that names a work's traditional author still finds it when the work is filed elsewhere (`Tertullian, Pass. Perp. 1`, `Cyprian, De Spectaculis 1`), with a note saying where it is filed. *Perpetua and Felicitas* is filed under Anonymous.

## Schema notes

- `paragraphs.kind`: `text` (the Father's words), `editorial` (introductory notes, elucidations, preface), `note` (footnotes; `bracketed=1` when the whole note is in [brackets], Coxe's convention for the American editor's notes). Search and `verify` use only `text` unless asked otherwise.
- `paragraphs.page_start` / `page_end` / `page_breaks`: printed pages, with the character offset of every break inside a paragraph, so a quotation can be pinned to the exact page.
- `paragraphs.book` / `chapter` / `section`: parsed from division titles (Book III, Chapter III.—…) and numbered paragraphs ("2. Since, however…"). A preface is chapter 0.
- `paragraphs.recension`: Ignatius only, `shorter` or `longer`.
- `work_authorship`: one row per work with doubtful authorship (`status`, `note`), from the `authorship` section of `work_aliases.json`.
- `work_notes`: one row per work whose numbering differs from what modern citations use (Augustine's sermons and psalm expositions), from the `notes` section of `work_aliases.json`; a lookup by the edition's own numbers carries the note.
- `chapter_numbers`: another numbering of a work's chapters (`scheme` `ben`: Benedictine sermon numbers; `lxx`: Greek and Latin psalm numbers), and `work_aliases.numbering`, set on the aliases that cite the work by it; from the `numbering` section of `work_aliases.json`.
- `author_aliases`: names a citation may use for an author, with an optional default work; from the `authors` section of `work_aliases.json`.
- `text_search` is normalized the same way as River Bible's search index (NFD, combining marks removed, final sigma folded, æ→ae) and is what `paragraphs_fts` indexes.
- Links: scan = `https://ccel.org/ccel/schaff/anf01/Page_<n>.html`; text = `https://ccel.org/ccel/schaff/anf01/anf01.<div_id>.html`.

## Scripture index

`scripture_refs` has one row per passage cited (CCEL's multi-passage references are split), placed at the spot in the Father's text where the citation applies:

- `source`: `text` (the reference is in the Father's own words) or `note` (it is in a footnote).
- `relation` (notes only): `reference` when nothing but other citations come before it in the note (the Father is quoting or alluding at that spot), `compare` for "Comp. / cf. / See", and `other` when it is mentioned inside a longer translator's or editor's remark.
- `cited_para`, `anchor_offset`, `anchor_page`: the paragraph, the character position of the footnote marker (or the inline reference), and the printed page that marker is on, which may differ from the paragraph's first page.
- `cited_text`: the quotation that ends at the marker, or the clause leading up to it when there are no quotation marks.
- `usfm_book`, `start_key`, `end_key`: the passage as a range (chapter×1000+verse; a whole chapter is verse 0–999). Verse queries use overlap (`start_key <= hi AND end_key >= lo`), so ranges and whole-chapter references are found from any verse inside them. Book codes match River Bible's USFM codes.
- `paragraphs.note_id` is CCEL's id for the footnote; CCEL's chapter pages anchor the marker as `#fna_<note_id>`, so a citation link opens at the exact spot.

Limits: the index holds only what the translators and editors footnoted (Matt 16:18, for instance, is never tagged in vol. 1), and Psalm numbers are as printed in the footnotes. The Pearse and archive.org volumes have no CCEL index: their references are the ones printed in the text and notes, found by `printed_refs.py` (a few translations, Pusey's Cyril on John among them, printed theirs in the margin, which the transcription leaves out). For quotations no one footnoted, `tools/find_quotations.py` compares the text itself with the deuterocanon; its results go to a workbook for review, not into the index.

The Esdras books are filed as in English Bibles: 1 Esdras (Greek Esdras A, the Vulgate's 3 Esdras) is `1ES`, 2 Esdras (4 Ezra, the Vulgate's 4 Esdras) is `2ES`. CCEL left most of their footnotes unparsed; the importer reads those labels itself ('3 Esdras iv. 37, 41, 47' is three passages), and files CCEL's 'Ezra' past chapter 10 (NPNF2 1's 'fourth book of Ezra xiv. 44') as 2 Esdras. A bare 'Esdras' could be either book, so a volume's `scripture_labels` setting in `work_aliases.json` gives the label to read it as (ANF 5: Cyprian's 'Esdras iv. 38-40' is 1 Esdras; NPNF2 6: Jerome's 'Esdras 7.35' is 2 Esdras). Queries take '1 Esdras', '3 Esdras', '2 Esdras', '4 Ezra' and their abbreviations.

## Link targets

`links.json` holds URL templates per site. `default` is `ccel`. The `earlychristianbible` target is disabled until the website runs a River with document tabs and this module installed; until then asking for it falls back to CCEL with a note. Its templates are River's own document links (`?m=fathers&d=anf01/ix.iv.iv%23ix.iv.iv-p2`), which use the `div_id` and `para_id` values from this database, so no translation table is needed. Once the site has the module, set `"enabled": true` or make it the `default`. Scan links always go to CCEL's page images, since those are the independent check against the printed book.

A volume not at CCEL gets its links from `series` instead, whatever the target: a Pearse volume links to its page on tertullian.org at the printed page's anchor (`…/macarius_apocriticus.htm#p129`), and has no scan links.

## ANF 1 results

- 571 printed page breaks: 567 confirmed against the PDF margin numbers. Page 273 has no margin marker in CCEL's PDF; the break sits at the start of the *Hortatory Address* and looks right. Pages 4, 98 and 304 are breaks CCEL placed at the very end of a section with no text after them (probably blank or near-blank pages); worth an eye check on the scans.
- All 2,388 subject-index entries agree with the page placement.
- Scripture: 3,084 citation rows, all with a parsed book and range: 13 inline in the Fathers' text, 2,650 footnote references, 269 "compare" notes, 152 mentions inside editorial remarks.
- Ignatius' shorter and longer recensions (printed side by side) come through as alternating paragraphs, shorter first, and are tagged as such in 96 chapters.

## ANF 2 results

Hermas, Tatian, Theophilus, Athenagoras, Clement of Alexandria: 13 works, 3,332 paragraphs of text, 2,784 Scripture citation rows.

- 617 printed page breaks: 584 confirmed against the PDF margin numbers, none missing or misplaced. The other 33 have no text after them: author title pages, half-titles and blank pages between works (1, 59–60, 64, 84–86, 122–124, 128, 163–164, 170, 207–208, 570, 588–590), and 13 index pages from 607 on, whose text is not imported.
- No subject-index check: CCEL's ANF 2 XML has none of the `<index>` anchors ANF 1 has; its printed indexes are plain lists.
- Layouts the importer handles that ANF 1 did not have:
  - books as `Book I` divisions inside the work (*Stromata*, *Instructor*, *To Autolycus*);
  - `Chap. I.` and Latin `Caput I.` chapter titles (*Stromata* Book III is printed in Latin, as ANF has it);
  - Hermas: `Vision Third`, `Commandment Twelfth` and inline `Chap. IV.` headings, so *Herm. Vis.* 3.4 = Vision 3, chapter 4; the author is Hermas and the works are *Visions*, *Commandments*, *Similitudes*;
  - *Who is the Rich Man*: chapters given only as the paragraph's opening numeral (`XLII. And that…`);
  - the subject indexes and CCEL's generated indexes are skipped (their page breaks are kept);
  - *Fragments of Clemens Alexandrinus*, printed under the *Stromata*, is its own work.
  - Clement's *Adumbrations* (Comments on 1 Peter, Jude, 1 John and 2 John), printed under headings among his *Fragments* with no division of their own, are four works of their own (`heading_works` in `work_aliases.json`): `Clement of Alexandria, Adumbrations on Jude`. They keep the *Fragments*' page at CCEL.
- Unnumbered in ANF, so reachable by page (`ANF 2:575`) or search but not by a chapter citation: Tatian's *Fragments* and Clement's *Fragments*.
- Titles two authors share need the author: `De Res. 3` is refused; `Justin, De Res. 3` and `Athenagoras, De Res. 3` resolve.

## ANF 3 results

Tertullian: 24 works, 898 paragraphs of text, 4,289 Scripture citation rows. All 703 page breaks confirmed against the PDF margin numbers. No subject-index check (no `<index>` anchors, as in ANF 2).

- The top divisions are Parts (Apologetic, Anti-Marcion, Ethical), not authors; `work_aliases.json` → `volumes.anf03.author` supplies Tertullian. *The Passion of Perpetua and Felicitas* is filed under Tertullian, as ANF prints it, though it is not generally held to be his.
- Most chapter divisions are titled without their number; the number comes from the printed heading paragraph (`Chapter II.—The Heathen Perverted Judgment…`). That heading, and each work's title block before it (`VI.`, `Ad Nationes.`, `Book I.`, `[Translated by Dr. Holmes.]`, the rule line), are filed as editorial, so search and quote checks see only Tertullian's text.
- Where CCEL titles a division `Preface…` but ANF prints `Chapter I.—Preface…` (*Against Marcion* I), the printed number wins: *Adv. Marc.* 1.1, not 1.0.
- Editorial too: the American editor's introduction, postscript (*Against Praxeas*), and Dr. Holmes' and additional notes (*Against Marcion* IV).
- The *Ad Nationes* appendix fragment is unnumbered in ANF, so it has no chapter.
- Shared abbreviations need the author: `Apology 46` (Justin or Tertullian), `Res. 8`, `Or. 9`. `Herm.` alone is Hermas; `Tert. Herm.` is *Against Hermogenes*.

## ANF 4 results

Tertullian Part 4, Minucius Felix, Commodianus, Origen: 22 works, 4,396 paragraphs of text, 2,931 Scripture citation rows.

- Pages: 564 of 664 breaks confirmed. **pp. 571–670 (end of *Against Celsus*) need an eye check:** from p. 571 on, every break in CCEL's XML sits where CCEL's PDF prints the previous number (the XML's 572 is at the PDF's 571, and so on), and the PDF's own markers are irregular there (its 572 and 573 are 15 lines apart). One of CCEL's two files is off by a page; only the scans (https://ccel.org/ccel/schaff/anf04/Page_572.html and its neighbours) can tell which. Until then, page citations in that range may be one page out. p. 272 has no margin marker.
- The anonymous poems ANF prints after Tertullian (*Jonah*, *Sodom*, *Genesis*, *Judgment of the Lord*, the five books *Against Marcion* in verse) are works of their own under Pseudo-Tertullian, as is ANF 3's *Against All Heresies*. They are printed one verse line per paragraph and have no chapter numbers; the verse *Against Marcion* is cited by book (`Carm. adv. Marc. 2`). A quotation spanning lines is checked line by line.
- Rufinus' prologue to *De Principiis* is filed under Rufinus, and the letter to Origen under Julius Africanus.
- Commodianus' *Instructions* 67 is missing from CCEL's text (it goes from LXVI to LXVIII).

## ANF 5 results

Hippolytus, Cyprian, Caius, Novatian and anonymous works: 52 works, 2,792 paragraphs of text, 3,229 Scripture citation rows. Pages: 666 of 669 confirmed, none misplaced (177, 509, 575 lack a nearby margin marker).

- Collections are split into works: Cyprian's treatises (`De unit. 4`, `De laps. 1`), Hippolytus' exegetical and dogmatic pieces (`Antichr. 5`, `C. Noet. 1`, `In Dan. 1`). Cyprian's *Epistles* stay one work, with the epistle as the chapter and the paragraph number as the section (`Ep. 62.2`).
- **Cyprian's letters are numbered as in ANF (the Oxford order), not as in Hartel/CSEL**: ANF Ep. 62 is modern Ep. 63. The MCP server tells the AI so.
- Dubious and spurious pieces are filed under Pseudo-Hippolytus and Pseudo-Cyprian, the volume's Appendix under Anonymous, and the *Life of Cyprian* under Pontius the Deacon.
- Translator's "Argument.—…" summaries, "Epistle LXII." / "Treatise I." labels and source notes such as "(Preserved in Eusebius…)" are editorial.
- Unnumbered in ANF and so reachable only by page or search: most of Hippolytus' fragments, the bishops' votes at the Seventh Council of Carthage, the Alexandrian canons.

## ANF 6 results

Gregory Thaumaturgus, Dionysius of Alexandria, Julius Africanus, the minor Alexandrians, Archelaus, Alexander of Lycopolis, Peter and Alexander of Alexandria, Methodius, Arnobius: 72 works, 1,674 paragraphs of text, 1,423 Scripture citation rows. Pages: 527 of 530 confirmed (52, 134, 363 lack a nearby margin marker).

- "Anatolius and Minor Writers" is split by author (Anatolius, Alexander of Cappadocia, Theognostus, Pierius, Theonas, Phileas, Pamphilus, Malchion); Gregory's dubious works are under Pseudo-Gregory Thaumaturgus; Dionysius' fragments and letters are works of their own (`Dionysius of Alexandria, To Fabius 1`). He is "Dionysius of Alexandria", ANF 7's "Dionysius of Rome".
- Numbered from "Argument I.—" (Gregory's *Panegyric*), "Topic I." (*Twelve Topics*), "Canon I." (Peter); Balsamon's and Zonaras' commentaries on Peter's canons are editorial. The *Banquet*'s discourses are books (`Symp. 3.8`).
- Unnumbered in ANF: Methodius' *Free-Will*, Peter's *Genuine Acts*, some fragments.

## ANF 7 results

Lactantius, Venantius, Asterius Urbanus, Victorinus, Dionysius of Rome, the Didache, the *Apostolic Constitutions*, 2 Clement, the Nicene Creed, the early liturgies: 18 works, 2,837 paragraphs of text, 1,981 Scripture citation rows. Pages: 552 of 574 confirmed; 3 lack a nearby marker and 19 are half-titles or blanks between works.

- The *Epitome* is a work of its own (`Epit. 5`), not part of the *Institutes*.
- The *Apostolic Constitutions* are one work in eight books; chapter numerals run on across ANF's "Sec." divisions (`Const. Ap. 2.57`). The Didache, *Constitutions*, liturgies and other anonymous texts are under Anonymous; 2 Clement under Clement of Rome; the Creed under the Council of Nicaea.
- The liturgies number their prayers in small capitals with no point ("II Glory to…") in only part of the text, so a few prayers in the Liturgy of James are unnumbered.

## ANF 8 results

The Testaments of the Twelve Patriarchs, Prophetic Eclogues (ANF: "Excerpts of Theodotus"), the Pseudo-Clementines, New Testament apocrypha, the Decretals, the Syriac documents, Remains of the second and third centuries: 107 works, 4,247 paragraphs of text, 1,625 Scripture citation rows. Pages: 770 of 774 confirmed (43, 550, 579, 589 lack a nearby marker).

- Authors: Anonymous for the Testaments, apocrypha and Syriac acts; Clement of Alexandria for the *Prophetic Eclogues* (ANF titles them *Excerpts of Theodotus*; the real *Excerpta ex Theodoto* are not in ANF); Pseudo-Clement for the *Recognitions*, *Homilies* and *Epistles concerning Virginity* (plain "Clement" still means Clement of Rome; `Clem. Hom. 3.4` and `Clem. Recog. 1.1` work); Pseudo-Isidore for the Decretals; Jacob of Serug, Bardesanes, Mara bar Serapion, Moses of Chorene and "Ambrose" (ANF's name for the Syriac *Hypomnemata*) where ANF names them; each of the Remains under its own author. Melito's fragments are split into his named works.
- The Clementine Homilies are books (`Clem. Hom. 3.4`); the Gospel of Nicodemus' "Chapter 1." and "Chapter 1 (17)." heads are numbered.
- **Half of this volume's text is unnumbered in ANF** (2,171 paragraphs): most apostolic acts and apocalypses, the Syriac acts and martyrdoms, Mar Jacob's homilies, Bardesanes. The title alone returns a short work whole; longer ones are reached by page or search.

## ANF 9 results

The Gospel and Apocalypse of Peter, the Diatessaron, the Vision of Paul and other apocalypses, the Testament of Abraham, Xanthippe and Polyxena, Zosimus, 1 and 2 Clement (new translation), Aristides, the Scillitan Martyrs, Origen on John and Matthew: 20 works, 1,351 paragraphs of text, 5,300 Scripture citation rows. Pages: all 481 breaks confirmed.

- Editors' introductions to each piece are editorial.
- The Diatessaron's "Section" divisions are its chapters and its bracketed verse numbers its sections (`Diatessaron 6.3`); the Testament of Abraham's two versions are books (`Test. Abr. 2.5`); Aristides' Syriac *Apology* is the default (`Aristides 2`), the Greek is `Aristides, Apol. Gr. 1`.

## NPNF¹ 1–8 results (Augustine)

| Volume | Works | Text paragraphs | Scripture rows | Page breaks confirmed |
|---|---|---|---|---|
| 1. *Confessions*, *Letters* | 2 | 1,893 | 2,271 | 576 of 589 |
| 2. *City of God*, *Christian Doctrine* | 2 | 1,564 | 1,513 | 601 of 603 |
| 3. *On the Trinity*, doctrinal and moral treatises | 16 | 1,002 | 2,377 | 508 of 508 |
| 4. Anti-Manichaean and anti-Donatist writings | 10 | 1,576 | 2,189 | 607 of 615 |
| 5. Anti-Pelagian writings | 13 | 1,101 | 3,155 | 572 of 580 |
| 6. *Sermon on the Mount*, *Harmony of the Gospels*, *Sermons* | 3 | 1,388 | 3,422 | 539 of 542 |
| 7. *Tractates on John*, *Homilies on 1 John*, *Soliloquies* | 3 | 1,339 | 2,415 | 540 of 549 |
| 8. *Expositions on the Psalms* | 1 | 2,673 | 7,518 | 689 of 690 |

Pages: the breaks not confirmed have no nearby margin marker in CCEL's PDF, or fall on a treatise's title page whose words recur elsewhere (in the *Retractations* extract before it), so the text check lands on the other copy; vol. 1's eleven pages without text are its index pages. Details are in `page_check_npnf10N.tsv`.

How the numbers are read:

- Books, chapters, letters, sermons, tractates and homilies come from CCEL's `type=` and `n=`; the printed section numbers (`29. I was saying…`) from the paragraphs. *Confessions* 8.12.29, *City of God* 19.13, *On the Trinity* 15.17.27 and *Letters* 54.2 are book.chapter.section, book.chapter, book.chapter.section and letter.section. A book's own preface (*City of God*, *On the Trinity*) and Augustine's prologues (*Christian Doctrine*, *Harmony of the Gospels*, *Homilies on 1 John*) are chapter 0.
- Where NPNF prints only paragraph numbers (most short treatises in vol. 3, the *Soliloquies*, *Against Faustus*, the *Disputation against Fortunatus*), they are kept as sections, and a modern chapter.section citation uses the section: `De bono coniugali 24.32` gives section 32, with a note.
- Vol. 5 heads chapters "Chapter 5 [III.]": the Roman numeral is the Benedictine chapter, carried on until the next one, and the Arabic one the section, so `Spir. et litt. 3.5` is "Chapter 5 [III.]". *Man's Perfection in Righteousness* prints the same as "Chapter II.—(1.)".
- The *Gift of Perseverance*, printed as Book II of the *Predestination of the Saints*, is a work of its own (`Persev. 14.35`), and the *Predestination* has no books.
- **Sermons** are numbered in NPNF's order (Sermon 2 = Serm. 52 Ben.) and the **psalms** as in the English Bible (Psalm 51 = *En. Ps.* 50). The Latin abbreviations read the numbers modern citations use: `Serm. 52.1` is NPNF's Sermon 2, `En. Ps. 50.3` its Psalm 51. The English titles (`Sermon 2`, `Exposition on Psalm 51`) use NPNF's. The Benedictine numbers come from each sermon's heading ("[LII. Ben.]"; Sermon 62's misprinted XCII is corrected to CXII in `work_aliases.json`), the Latin psalm numbers are worked out from the English ones, and both are kept in `chapter_numbers`. Where NPNF splits or joins expositions (Latin 9 = NPNF 9 and 10, each numbered from 1; Latin 113 = NPNF 114 and 115; Latin 114 and 115 = NPNF 116; Latin 146 and 147 = NPNF 147), the result says so, and a section past the end of the first part is refused rather than guessed. A Benedictine sermon NPNF doesn't translate (`Serm. 300`) is refused.
- Parts 2 and 3 of the expositions of Pss. 37, 49 and 59 number their paragraphs from 1 again; only part 1's numbers are kept, and the later parts are reached by page or search.
- Letters: NPNF replaces some letters with the editor's summary ("A short letter to Paulinus… repeating the request…") and puts an editor's note before others. Those notes, each letter's "Letter I." / "(a.d. 386.)" heading and its inner "Chap. I." headings are editorial; the salutation is the letter's text. The collection includes letters written *to* Augustine (Jerome, Nebridius, Paulinus…), so the *Letters* carry a `mixed` authorship caution: check the letter's heading.
- Headings, Latin titles, title pages, translators' prefaces and introductions, *Retractations* extracts, arguments, the psalms' own titles ("To the end, a psalm of David himself") and the Scripture lesson above a homily are editorial.
- Not imported: the subject indexes and CCEL's generated indexes (their page breaks are kept).

## NPNF¹ 9–14 results (John Chrysostom)

| Volume | Works | Text paragraphs | Scripture rows | Page breaks confirmed |
|---|---|---|---|---|
| 9. *On the Priesthood*, ascetic treatises, select homilies and letters, *Homilies on the Statues* | 17 | 789 | 1,409 | 447 of 450 |
| 10. *Homilies on Matthew* | 1 | 4,459 | 2,669 | 524 of 526 |
| 11. *Homilies on Acts* and *Romans* | 2 | 1,203 | 4,085 | 565 of 586 |
| 12. *Homilies on 1 and 2 Corinthians* | 2 | 2,740 | 1,952 | 423 of 424 |
| 13. *Galatians* to *Philemon* | 10 | 3,033 | 3,325 | 538 of 547 |
| 14. *Homilies on John* and *Hebrews* | 2 | 3,380 | 3,400 | 514 of 519 |

Pages: vol. 11's 18 pages without text are front matter, index pages and the blank pages around the preface to *Romans*. Details in `page_check_npnf1NN.tsv`.

How the numbers are read:

- Homilies are chapters, numbered as NPNF (and Montfaucon) number them. Vols. 9 and 11 leave most divisions untyped; "Book III", "Homily XI on Acts iv. 23." and the like are read from the titles.
- Sections: vols. 9 and 10 print "1.", "2."; vols. 12 and 14 print "[2.]" with section 1 the homily's start. Where the numbers start at "2.", the paragraphs above are section 1. Vols. 11 and 13 (*Acts*, *Romans*, *Galatians* to *Philemon*) print no section numbers: a section there gives the whole homily with a note. The *Commentary on Galatians* is by chapter of the epistle.
- Chrysostom's own arguments to *Romans*, *1 Corinthians*, *Ephesians*, *1 Timothy*, *Philemon* and *Hebrews*, and the "Introductory Discourse" to *Philippians*, are chapter 0 (`Hom. in Rom. 0`). The arguments over each of the *Homilies on the Statues* are the Benedictine editor's, and are editorial.
- The Scripture text a homily is on, as its own line ("John i. 1", "2 Cor. i. 6, 7"), and the title blocks ("Homilies of St. John Chrysostom, / Archbishop of Constantinople, / on the…") are editorial; the verses quoted in the commentary ("Ver. 7. “And our hope…”") are Chrysostom's text.
- **Matthew.** CCEL's text has lost four passages, each the end of one homily and the heading and opening of the next (52–53, 53–54, 57–58, 78–79): CCEL's 86 divisions hold 90 homilies. The printed "Homily LV." headings set the numbers, `chapter_starts` begins Homilies 53, 54, 58 and 79 at their first surviving paragraph, and a lookup of any of those seven homilies says what is missing. Homilies 71 and 88 have no section numbers in CCEL's text, and Homily 24's start at "3.".
- Vol. 9's unnumbered pieces are numbered in NPNF's order: the two Instructions to Catechumens (as the *Catecheses ad illuminandos* 1–2), the six letters (five to Olympias, one to the presbyters of Antioch; not the modern *Ep. ad Olymp.* numbers, which a note says) and the four letters between Chrysostom and Innocent of Rome (`mixed` authorship: two are Innocent's). The homilies on Ignatius and Babylas are works of their own.
- Front matter, prefaces to the Oxford and American editions, introductions, the comparative table of works and "St. Chrysostom as a Homilist" are editorial; the subject indexes are not imported.

## NPNF² 1–14 results

| Volume | Works | Text paragraphs | Scripture rows | Page breaks confirmed |
|---|---|---|---|---|
| 1. Eusebius: *Church History*, *Martyrs of Palestine*, *Life of Constantine*, orations | 5 | 2,779 | 673 | 583 of 589 |
| 2. Socrates and Sozomen, *Ecclesiastical Histories* | 2 | 1,120 | 212 | 428 of 430 |
| 3. Theodoret, Jerome and Gennadius, Rufinus and Jerome | 25 | 3,892 | 1,763 | 563 of 567 |
| 4. Athanasius | 20 | 1,823 | 2,995 | 661 of 668 |
| 5. Gregory of Nyssa (rebuilt from the ePUB) | 17 | 993 | 1,294 | 548 of 549 |
| 6. Jerome: *Letters* and select works | 13 | 2,167 | 4,539 | 524 of 527 |
| 7. Cyril of Jerusalem, Gregory Nazianzen | 4 | 1,508 | 3,750 | 512 of 515 |
| 8. Basil: *De Spiritu Sancto*, *Hexaemeron*, *Letters* | 3 | 995 | 1,591 | 396 of 397 |
| 9. Hilary of Poitiers, John of Damascus | 4 | 1,405 | 1,503 | 339 of 452 |
| 10. Ambrose | 11 | 3,301 | 3,608 | 477 of 479 |
| 11. Sulpitius Severus, Vincent of Lérins, John Cassian | 9 | 2,208 | 2,101 | 579 of 590 |
| 12. Leo the Great, Gregory the Great (I) | 4 | 1,460 | 1,565 | 219 of 493 |
| 13. Gregory the Great (II), Ephraim the Syrian, Aphrahat | 7 | 2,154 | 1,112 | 403 of 403 |
| 14. The Seven Ecumenical Councils | 107 | 2,084 | 101 | 629 of 629 |

Pages: vols. 9 and 12 bind two separately paged works, and CCEL writes the second one's pages "1b", "2b"…; the PDF prints no margin numbers in those parts, so their pages cannot be checked this way (their text is found in the right order). Outside them, vol. 9 misses 7 pages and vol. 12 3, mostly front matter. Details in `page_check_npnf2NN.tsv`.

**Gregory of Nyssa (vol. 5).** CCEL has no XML for this volume. `epub_to_thml.py` rebuilds it from CCEL's ePUB, which keeps the ThML's division ids, paragraph ids, page breaks, footnotes and Scripture links. Checked against CCEL's own text file of the volume, the rebuilt text has 95% of its word sequences (4-grams), and the rest are CCEL's generated indexes and the text file's transliterated Greek; 548 of 549 page breaks agree with the PDF. What the ePUB lacks is CCEL's `type=`/`n=` and the end verse of a Scripture range (taken from the reference's text instead). Use the PDF's text, not CCEL's `.txt`, for the page check (`pdftotext -layout texts/npnf205.pdf texts/npnf205.pdf.txt`).

How the numbers are read:

- The histories (Eusebius, Socrates, Sozomen, Theodoret) are book.chapter, with Eusebius' printed sections (*HE* 3.39.4). *The Martyrs of Palestine* is a work of its own.
- Athanasius is cited by section. In *Contra Gentes* and *De Incarnatione* the "§54." headings are chapters (`De Inc. 54`), since NPNF numbers few paragraphs inside them, some only in the running text; inside the books of the *Discourses against the Arians* "§8." is the section (`Or. c. Ar. 1.8`). The editor's "§N." summaries are editorial.
- Gregory of Nyssa: *Against Eunomius* is book.section (the editor's "§2." summaries); *On the Making of Man* has chapters 1–30, read from the "II. Why man appeared last…" lines, as CCEL's divisions carry only the subject. The two letters printed before *Against Eunomius* are works of their own (one is Peter of Sebaste's).
- Gregory Nazianzen's orations print "II." for sections; Leo's letters and sermons put the editor's "III. The Faith…" summary over each section (both kept as section numbers). Cassian's *Conferences* are conference.chapter, Gregory the Great's *Pastoral Rule* part.chapter, and his *Register* book.letter, over vols. 12 (I–VIII) and 13 (IX–XIV).
- Vol. 3's Rufinus and Jerome: their own prefaces and prologues are text (`text_divs` covers a division's descendants for preface titles), the editor's introduction to Rufinus' *Apology* is not.
- **Councils (vol. 14).** Each council is the author of its documents: `Nicaea, Canon 6`, `Chalcedon, Can. 28`, `Trullo, Canon 102`. The canon numbers come from CCEL's Canon divisions or, in the Apostolic Canons and Basil's canonical letters, from the "Canon III. (III. and IV.)" lines. In a canon, everything from "Notes." on (the Ancient Epitome, Balsamon, Zonaras, Hefele, the excursuses) is editorial. The extracts from each council's acts are one work per session ("Council of Ephesus, Acts, Session I"); letters read at a council are filed under their writers (Cyril, Leo's *Tome*, Agatho, Celestine). The appendix's canonical letters are filed under their authors.
- **Ambiguous abbreviations.** A title NPNF² gave a second meaning keeps the old one when no author is given: `Conf. 1.1.1` is still Augustine's *Confessions* and `Dial. 81` Justin's *Dialogue*, with a note naming Cassian's *Conferences* or Theodoret's and Sulpitius' *Dialogues*; add the author for those.
- Introductions, prolegomena, excursuses, chronologies and title pages are editorial; the subject indexes are not imported.

## Pearse results (Roger Pearse's Additional Texts)

Each work is one volume (`pearse01`, …), series `Pearse`, cited by its translation: `Macarius Magnes, Apocriticus 4.6 (Crafer 1919:129)`. The pages are the printed edition's, from the markers Pearse transcribed. There are no scans; links go to Pearse's page. Pearse's pages are hand-made and differ from work to work, so each work's settings in `pearse_works.json` say where its introduction, text, books and chapters start, and which paragraphs are the translator's. Check every new work against its contents page: chapter count and order, page numbers, notes found for every marker.

- **pearse01, Macarius Magnes, *Apocriticus*** (T. W. Crafer, SPCK 1919). Books I–V, 91 chapters (Books II–IV as the Athens MS. has them; a fragment of Book I, ch. 6, and of Book V), pages 9–166, 320 footnotes. Crafer translates the pagan objections in full but gives most of Macarius' answers as his own summary in square brackets: those runs are editorial, so a quote check never credits Crafer's summary to Macarius (two summaries lack their closing bracket and end with their chapter). His headings ("CHAPTER VI. Objection based on…"), italic notes and parenthetical remarks are editorial too. He prints each objection with its answer (II.12, then II.17); the chapter numbers are the book's own. The proems of Books III and IV are chapter 0. The introduction (pp. ix–xxix, Pearse's markers 9–29) is editorial. The Greek in the notes was typed in the SPIonic font and is converted to Unicode.
- **pearse02, Photius, *Bibliotheca*, codices 1–165** (J. H. Freese, SPCK 1920; no later volumes appeared). Pearse's page does not mark Freese's pages, so each codex is cited by its number (`Photius, Bibliotheca 126 (Freese 1920:cod. 126)`) and links to Pearse's anchor for it (seven codices, 56, 58, 75, 76, 78, 82 and 92, have no anchor and link to the page). The letter to Tarasius is chapter 0. Each codex's heading in square brackets is Pearse's (editorial); Freese's notes follow each codex and are numbered from 1 again, 710 in all. Pearse's own translations of later codices from Henry's French are Les Belles Lettres' copyright and are not imported.
- **pearse03, Photius, *Bibliotheca*, codex 232** (Stephen Gobarus), in Adolf von Harnack's translation, *Harvard Theological Review* 16 (1923), pp. 205–234: the only English translation of the codex. The same work as pearse02, so `Photius, cod. 232` finds it here. Square brackets in it are Photius' own remarks (Harnack's convention), so they are text; Harnack's introduction and discussion are editorial divisions. Theses are numbered (1), (2)… in two parts, not imported as sections: cite the codex.
- *pearse04 (the Liberian Catalogue) is excluded*: the page does not say where its English comes from or when it was made, so it cannot be shown to be public domain in the US.
- **pearse05, Jerome, Letter 120 (To Hedibia)**, complete, in James Snapp's English (2009, public domain), made from the French beside the Latin on remacle.org; he warns that details are not fully reliable. Its twelve questions are its sections: `Jerome, Letter 120 11` is Question 11.
- *pearse06 (Jerome, Letter 106, Metlen 1937) is excluded*: still in US copyright by date.

Letter 120 is the same work as NPNF2 6's *Letters* (slug `the-letters-of-st-jerome`), so a citation of Jerome's letters finds it where NPNF has no such letter; where NPNF gives only a summary of a letter and a Pearse volume has its whole text, the Pearse text is given, with a note. A Pearse volume is named among a passage's other translations only if it has that passage.
- **pearse07, the "Marcionite" prologues** to Paul's letters (F. C. Burkitt, *The Gospel History and its Transmission*, 1906, pp. 355 f.) and **pearse08, the "Anti-Marcionite" prologues** to Mark, Luke and John (Pearse's own translation, 2006, from De Bruyne's Latin). Both are short and unnumbered, so `Marcionite Prologues` gives all seven, `Anti-Marcionite Prologues` all three; the headings ("To the Galatians", "Mark") are editorial.
- **pearse09, the Doctrine of Addai**, complete, in George Phillips' translation (1876), with his notes; ANF 8's *Teaching of Addaeus* is Cureton's shorter text of the same work, so both answer `Doctrina Addai`. It is unnumbered: cite Phillips' page. Addai's last charge on the books to be read in church (the Law, the Prophets, the Gospel, the Epistles of Paul, the Acts) is `Doctrine of Addai (Phillips 1876:44)`.

- **pearse10, Jerome's Biblical Prefaces**, in Kevin Edgecomb's translation (2006; the Preface to the Gospels 1999), which he released into the public domain. Each preface is a work of its own on its own page, linked there and cited by title: `Prologus Galeatus` (Jerome's account of the Hebrew canon), `Jerome, Praef. in Evangelia` (to Damasus; not in NPNF), `Jerome, Prologue to Daniel`. The prologue to Paul's letters is marked disputed. Edgecomb's own notes on the additions to Esther, and the other translators' pages for Ezra and Judith, are not imported.
- **pearse11, Irenæus' Demonstration of the Apostolic Preaching**, J. Armitage Robinson's translation (1920), in its 100 chapters, under ANF's Irenæus: `Irenaeus, Epid. 43`, `Irenaeus, Proof of the Apostolic Preaching 99`. Robinson's introduction is left out (Pearse omits it).
- **pearse12, Origen's Philocalia**, George Lewis's translation (1911), by chapter and section: `Origen, Philocalia 5.3`.

- **pearse13, Eusebius' *Demonstratio Evangelica*** (W. J. Ferrar, SPCK 1920), books 1–10, 136 chapters, by book and chapter: `Eusebius, Dem. Ev. 6.13`. Each book's introduction is chapter 0. Ferrar's second volume (books 6–10) starts again at page 1: its pages are cited `ii.13`. The Greek edition's pages, printed in braces, are left out. Book 9's second "CHAPTER 11" is 14 (corrected in `fixes`).
- **pearse14, Eusebius' *Praeparatio Evangelica*** (E. H. Gifford, 1903), 15 books, 395 chapters as in each book's contents. The transcription does not mark Gifford's pages, so the book and chapter stand in for the page: `Praeparatio Evangelica 8.2 (Gifford 1903:8.2)` (Aristeas on the Septuagint). Chapter 20 of book 13 has no heading in the transcription; it is taken to start where Eusebius turns to its subject.
- **pearse15, Eusebius' *Theophania*** (Samuel Lee, 1843, from the Syriac), five books; Lee's numbered paragraphs are its only division, cited as chapters: `Theophania 4.12`.
- **pearse16, Cyril of Alexandria on Luke** (R. Payne Smith, 1859, from the Syriac with the Greek catenas), by sermon: `Cyril of Alexandria, Comm. Luc. 12`. Sermons lost in the Syriac (13–20, 24, 26, 28, 30–32, 97, 98) are not there; 8–9, 113–116 and 154–156 are each printed together (as 8, 113, 154). The lemmas, the Gospel words commented on, are text.
- **pearse17, Cyril of Alexandria on John** (Library of the Fathers 43, P. E. Pusey, 1874; 48, Thomas Randell, 1885), 12 books (7 and 8 in fragments), by book and chapter: `Commentary on John 1.1 (LF 1874-85:11)`; vol. 48's pages as `ii.264`. Pusey's Scripture references were in the margin and are not in the transcription.
- **pearse18, Ephrem's *Prose Refutations*** of Mani, Marcion and Bardaisan (C. W. Mitchell, 1912 and 1921), from a damaged palimpsest: each of the twelve discourses is a work (`Ephrem, Against Marcion I`, `Second Discourse to Hypatius`), cited by Mitchell's English pages (vol. 2's as `ii.xxiii`). His margin summaries are left out. The transcription's xl–xlix written as lx–lxix are corrected.
- **pearse19, Ambrose's Letters**, all 91 in the Benedictine numbering (Library of the Fathers 45, 1881), by letter and section: `Ambrose, Ep. 21.4`. Letter 0 is Gratian's letter that letter 1 answers. NPNF2 10 has twelve of them: a citation of one of those still goes to NPNF, with a pointer to this translation; the rest come from here. Each letter's summary is editorial.
- **pearse20, Optatus, *Against the Donatists*** (O. R. Vassall-Phillips, 1917), seven books, by book and chapter: `Optatus 2.2`. Book 2 has no heading for chapter 25. The appendix of documents (the *Gesta apud Zenophilum*, Constantine's letters) is left out: not Optatus' own.
- **pearse21, Philoxenus of Mabbogh's thirteen *Discourses*** (E. A. Wallis Budge, 1894), by discourse: `Philoxenus, Discourse 4`. "[P. 159]" in the text is the page of Budge's Syriac.
- **pearse22, Severus of Antioch, *A Collection of Letters*** (E. W. Brooks, Patrologia Orientalis 12 and 14, 1915–20), 118 letters, many only extracts quoted by later writers, by letter: `Severus of Antioch, Letter 37`.
- **pearse23, Severus of Antioch, Homily 52, *On the Maccabees*** (W. Emery Barnes, in Bensly's *Fourth Book of Maccabees … in Syriac*, 1895), by Barnes's sections: `Severus, Hom. 52.5`. The transcription has no page numbers: cited by the pages it fills (xvii–xxxiv).

- *pearse24 and pearse25 (Theodore of Mopsuestia on the Nicene Creed, Mingana 1932, and on the Lord's Prayer and the Sacraments, Mingana 1933) are excluded*: still in US copyright by date.
- *pearse26 (Eusebius' *Onomasticon*, C. Umhau Wolf 1971) is excluded*: in US copyright by date, and its introduction page records no release by Wolf himself.

- **pearse27, Evagrius Scholasticus, *Ecclesiastical History*** (Bagster, 1846; the translator, Edward Walford, is named by the Bodleian catalogue, not the volume), six books, 173 chapters and the preface (1.0), by book and chapter: `Evagrius, HE 4.39`. Every chapter starts on the page the contents give except 3.11 (contents p. 134, transcription p. 133).
- **pearse28, Palladius, *Lausiac History*** (W. K. Lowther Clarke, SPCK 1918), 71 chapters by chapter and Butler's section numbers printed in the text: `Palladius, Hist. Laus. 38.10`; the preface, letter to Lausus and prologue are chapter 0, the prologue's sections cited `prol. 2`. The transcription lacks the section marks 2.2, 21.13–14, 35.7, 54.5 and 71.4, and chapters 28, 30, 42, 50–53 and 62 have none: those passages go with the section before. Bracketed passages are Butler's reconstructions or text missing from the best manuscripts, kept as text.
- **pearse29, Palladius, *Dialogue on the Life of Chrysostom*** (Herbert Moore, SPCK 1921), 20 chapters, pp. 1–199, 679 notes: `Palladius, Dialogus 2`. Not `Dial.`, which stays with Justin.
- **pearse30, Nestorius, *The Bazaar of Heracleides*** (G. R. Driver and Leonard Hodgson, Clarendon Press 1925), Book I in three parts and Book II in two, by book, part and the translators' section numbers of Book I Part I: `Nestorius, Bazaar 1.1.45`; the Syriac translator's preface is 1.0. The fragments of Nestorius in the appendix (pp. 382–398) are a second work, *Fragments*. Book I Part I's sections 8 (in mid-paragraph), 51 and 83 are not marked in the transcription.
- **pearse31, the Prologue to Acts attributed to Theodore of Mopsuestia** (Ernst von Dobschütz, *American Journal of Theology* 2, 1898, pp. 363–366), four chapters: `Theod. Mops. Prol. Act. 3`. Anonymous in its manuscript; marked disputed.
- **pearse32, John of Ephesus, *Ecclesiastical History*, Part 3** (R. Payne Smith, Oxford 1860), six books, 232 chapters (36, 50, 41, 47, 22, 36), cited by John's book and chapter as Payne Smith prints them where John's words begin, "[II. 8.]": `John of Ephesus, HE 4.7`. He moves chapters between books (5.1–12, 2.42–43 and 2.45–46 stand in his book 1), so a book can recur in the document; each mark starts its chapter even in mid-paragraph (`book_chapter_marks`). His linking paragraphs and each book's introduction are editorial; where he gives a chapter only in his own summary (1.4, 1.14, 1.32–33, 2.10–11, 2.41, 4.58, 5.21–22, 6.11, 6.30) it is kept as the chapter, and the work note says so. Lost in the manuscript: 1.1–3, 6–8, 3.44–56, 4.1–4, 23–29, 6.37–49. 2.14, 2.29, 3.9, 3.27, 4.40, 4.43 and 5.16 have no mark and run on in the chapter before. Two marks misprinted in the transcription are corrected from the contents (3.40 printed II. 40; 2.51 printed II. 42). The excursus (pp. 338–348) is left out.
- **pearse33, the Syriac Chronicle known as that of Zachariah of Mitylene** (F. J. Hamilton and E. W. Brooks, Methuen 1899), by book and chapter, 111 chapters in books 1–10 and 12: `Zach. Rhet. HE 3.1`. An anonymous compilation of 568/9 whose books 3–6 abridge Zachariah Rhetor's lost Greek history (said in the work note; no authorship entry, which with the generic aliases *Chronicle* and *HE* would take other authors' citations). Each book's argument and chapter list is chapter 0, and the chapter titles are headings. The translators leave out the legends (1.2–8, 2.1) and the epitome of Ptolemy in 12.7; book 10's chapters 6–14 are their fragments from Michael the Syrian, Bar Hebraeus and Jacob of Edessa, each cited by the first chapter it covers (10.6, 10.9, 10.10, 10.12, 10.13); book 11 and 12.1–3 are lost.
- **pearse34 and pearse35, Pseudo-Dionysius the Areopagite** (John Parker: vol. 1, 1897, *Divine Names*, *Mystic Theology*, *Letters*, *Liturgy*; vol. 2, 1899, *Celestial* and *Ecclesiastical Hierarchy*), two volumes because each is paged from 1. Each piece is a work (`page_works`), by chapter and section: `Dionysius the Areopagite, DN 4.7`, `CH 7.2`, `Ep. 9.1`; the *Ecclesiastical Hierarchy* by chapter, part and section (`EH 3.3.7`), its chapter 1, which has no parts, by chapter and section (`EH 1.3`). The *Liturgy* is a Syriac anaphora ascribed to Dionysius, cited by page. Filed under *Pseudo-Dionysius the Areopagite*, with *Dionysius the Areopagite* as an alias.
- **pearse36, Cosmas Indicopleustes, *Christian Topography*** (J. W. McCrindle, Hakluyt Society 1897), twelve books, by book and page: `Cosmas, Top. Chr. 11`; the supplication and prologues are book 0. McCrindle has no paragraph numbers; the bracketed numbers in the text are Montfaucon's columns (PG 88). Each book's drop-cap letter is restored. Pearse's own translation of the summary of contents, which he set before book 1, is left out (not McCrindle's).

- **pearse37, Philostorgius, *Ecclesiastical History*** (Edward Walford, Bohn 1855, with Sozomen), Photius' epitome in twelve books, 166 chapters, by book and chapter: `Philostorgius, HE 7.3`; Photius' preface is chapter 0, and the fragments from other writers that Walford adds are a division of their own. Pearse's 2002 note is left out.
- **pearse38, Possidius, *Life of St. Augustine*** (Herbert T. Weiskotten, Princeton 1919), 31 chapters: `Possidius, Vita Aug. 31`; the preface is chapter 0.
- **pearse39, Eugippius, *Life of St. Severinus*** (George W. Robinson, Harvard 1914), 46 chapters: `Eugippius, Vita Severini 44`; his letter to Paschasius, with his table of chapters, is chapter 0. Paschasius' answer is a work of its own, under his name.
- **pearse40, *Chronicle* of Joshua the Stylite** (William Wright, Cambridge 1882), 100 chapters: `Joshua the Stylite 54`. Each chapter's anchor opens its text (`chapter_anchor_text`). The ascription is doubted (Pseudo-Joshua): said in the work note, not as an authorship entry, which with the generic alias *Chronicle* would take others' chronicles. No bare *Joshua* alias (the Bible's). Only extracts of Wright's notes.
- **pearse41, Salvian, *On the Government of God*** (Eva M. Sanford, Columbia 1930), eight books, a book to a page, 105 chapters: `Salvian, Gov. 4.13`; the preface to Salonius is chapter 0. The chapter titles are only in the list at the head of each page, which is left out.
- **pearse42, Gregory the Great, *Dialogues*** (P.W. 1608, re-edited by Edmund G. Gardner, London 1911), four books, a book to a page: `Gregory the Great, Dial. 2.35`, `Vita Benedicti 2.33`; each book's talk with Peter before chapter 1 is chapter 0. Gardner's book 4 has 60 chapters (62 in Moricca). A bare `Dial.` is still Justin's: a Pearse, Archive or Web volume never takes a bare title from the Fathers.
- **pearse43, Sidonius Apollinaris, *Letters*** (O. M. Dalton, Clarendon Press 1915), nine books, 147 letters, by book, letter and section: `Sidonius, Ep. 7.6.4`. Books 4–9 are Dalton's volume 2, paged from 1 again (`ii.107`). Dalton's notes, at the end of volume 2 keyed by page and unlinked, are left out.
- **pearse44, Cyril of Alexandria, LF 47** (P. E. Pusey, Oxford 1881), six works (`page_works`, a work on several pages given `pages`): the *Five Tomes against Nestorius*, a tome to a page, without chapters (`Cyril of Alexandria, Adv. Nest. 2`, or by page `(Pusey 1881:40)`); *Scholia on the Incarnation* by chapter (`Schol. Inc. 9`); *That Christ is One*, by page; the fragments *Against Diodore*, *Against Theodore* (books 2 and 3) and *Against the Synousiasts* by fragment, the opening words fragment 0 (`C. Theod. 3.1`). *Against Julian* on Pearse's site is a 2006 translation and is not here.

Gildas (Hugh Williams 1899) waits: Pearse's transcription of *The Ruin of Britain* lacks a dozen chapter numbers.

Origen's *On Prayer* (William A. Curtis) is left out: its date is unknown.

A Pearse volume can be cited by its label, as an NPNF volume is by series and number: `Phillips 1876:44`, `Freese 1920:126` (codex 126), or after the work to pick that translation and check the page, `Jerome, Letter 120.11 (Snapp 2009)`, `Photius, cod. 126 (Freese 1920:cod. 126)`.

## Archive results (public-domain books scanned at archive.org)

Texts Pearse does not have, transcribed by hand from a scan's OCR and checked against the page images, in
`archive/archiveNN.txt` (kept in git; the format is in `archive_to_thml.py`), converted with
`python3 archive_to_thml.py archive/archive01.txt` and imported like any volume. Series *Archive*: cited by the
volume's label like a Pearse volume (`James 1924:23`), and each page links to the scan of that page, which is also its
scan link. The same US-date rule applies: published 1930 or earlier.

- **archive01, the lists of apocryphal books in M. R. James, *The Apocryphal New Testament*** (Oxford, 1924),
  pp. 21–24, each a work: `Decretum Gelasianum 5` (Pseudo-Gelasius: only the New Testament apocrypha of chapter 5,
  as James selects them), `Nicephorus, Stichometria` (the New Testament antilegomena and apocrypha), `List of the Sixty
  Books`, `Pseudo-Athanasius, Synopsis`. Each carries its authorship caution and a note on what James leaves out.
  James's own remarks are editorial; words he gives by ditto marks are written out in [square brackets].

Not found in a US-public-domain English translation (searched: Goodspeed 1926, Gregory 1907, Charteris 1880,
Westcott's *Bible in the Church*, Souter 1913, Thatcher & McNeal 1905): the Cheltenham (Mommsen) list, the
Claromontanus list, Innocent I's letter to Exsuperius, and the Gelasian Decree's canon list (ch. 2). Goodspeed's
appendix gives only the books each list names; Souter's appendix prints the lists in their Latin and Greek.

## Web results (translations transcribed on other websites)

Public-domain translations someone has already transcribed on a site other than Pearse's, converted with
`python3 web_to_thml.py webNN --fetch` (settings in `web_works.json`). Series *Web*: cited by the volume's label
like a Pearse volume, linked to the page of that site the passage is on (a link's label names the site). The same
US-date rule applies.

- **web01, Gregory the Great, *Morals on the Book of Job*** (Library of the Fathers 18, 21, 23, 31, Oxford 1844–50),
  all 35 books with the Preface (book 0) and the dedicatory *Epistle to Leander* (a work of its own, chapters I–V,
  with its notes), from Lectionary Central's transcription (lectionarycentral.com/GregoryMoralia/). Cited by book and
  section, which run through each book: `Gregory the Great, Moralia 12.4`; a modern book.chapter.section citation
  (`Moralia in Iob 19.21.34`) drops the chapter, with a note. The chapters are not divisions because the transcription
  leaves out about forty of its chapter marks and the scans do not show where all of them go; the marks it has are
  kept as editorial lines ("[iv]"). The scans (archive.org `moralsonbookofj01greg`, `moralsonbookofj02greg`,
  `p1moralsonbookof03greguoft`, `p2moralsonbookof03greguoft`) were used to correct mistyped section numbers and
  chapter marks (`fixes`). Book 1's section 47 and Book 30's 82 are printed twice in the book itself; Books 6, 17, 18
  and 35 lost the "1." of their first section, which is given back. No printed pages: each section's page mark is
  its book and section (`LF 1844-50:12.4`; the Preface's `pref.3`, the Epistle's `ep.2`). The translator's three
  "[Note: …]" remarks are made footnotes; the short glosses ("[E. V. …]", "[Vulg.]") stay in the text, as in CCEL's
  volumes.

Not done: Ephrem's *Select Works* (J. B. Morris, Library of the Fathers 1847: the Rhythms against the Scrutinizers,
which NPNF² 13 lacks) exists only as scans; it needs a transcription checked against the page images, like archive01.

## License

The code and data files in this repository are released under [MIT-0](LICENSE) (no attribution required). The ANF and NPNF translations (1885–1900) are in the public domain; the text in `fathers.sqlite` comes from the Christian Classics Ethereal Library's ThML edition (https://ccel.org), whose own terms apply to its files. Pearse places his transcriptions in the public domain ("copy freely"); each work's `licence` in `pearse_works.json` records what its page says, and its translation's date.
