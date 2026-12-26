# fathers-lookup

Builds `fathers.sqlite` (ANF 1–9, NPNF¹ 1–14, NPNF² 1–14, works from Roger Pearse's Additional Texts, archive.org scans
and translations transcribed elsewhere) from ThML, served by a Node query module
(`node/fathers-queries.js`), an MCP server (`node/mcp-server.js`) and a River Bible module (`river/`).
README.md describes the files, import settings and results; read it before changing the importer.

## Working notes

- Import: `python3 import_ccel_thml.py texts/VOL.xml --db fathers.sqlite` (needs lxml). Re-importing a volume
  replaces it, and reloads that volume's aliases from `work_aliases.json`. After importer changes, check that
  the other volumes' text is unchanged (compare paragraph counts and text length before and after).
- `work_aliases.json` is formatted by hand: edit it in place, don't re-dump it with a JSON library.
- Tests: `cd node && npm test`, 353 tests (one skipped unless RIVER_DIR is set). Add a citation case to
  `node/test/references.test.js` for every new alias, setting or fix.
- `tools/verify_sources.js` checks a spreadsheet of citations against the database; the NT-canon workbook lives
  in `../canon-research/` (its map is `tools/canon-research.map.json`). Re-run it after adding texts.
- Releases: bump `node/package.json`, build with `build_river_module.sh`, publish a GitHub release on
  riverstudytools/fathers-lookup. Commit, push and release only when asked.

## Roger Pearse's "Additional Texts" (under way: pilot imported)

Source: https://www.tertullian.org/fathers/ — English translations not in ANF/NPNF. Pearse states they are out
of copyright, but he is in the UK: **do not rely on his public-domain statements.** Go by the date: a translation
is used only if it was published early enough to be public domain in the US (1930 or earlier, in 2026; the year
moves on each January), or its own translator released it (Pearse's own translations, Snapp's). A later or undated
translation is left out: mark its `pearse_works.json` entry `"excluded"` with the reason, and remove it from the
database with `import_ccel_thml.py pearseNN --remove`.

Done: `tools/pearse_inventory.py` lists the index (172 works, 135 before the appendix; fixed for headings with no
work line, the `<h3>` sections after Photius, and the appendix). `pearse_to_thml.py` + `pearse_works.json` convert a
work (`--fetch` downloads it politely into `texts/pearse/`); the importer reads `pearseNN` volumes (series Pearse,
label = the translation, links to tertullian.org, `class="text|editorial"` on each paragraph decides its kind).
Imported: pearse01 Macarius Magnes, *Apocriticus* (Crafer 1919); pearse02 Photius, *Bibliotheca* codd. 1–165
(Freese 1920, cited by codex); pearse03 Photius cod. 232 (Harnack 1923);
pearse05 Jerome's Letter 120 (Snapp 2009), the same work as NPNF2 6's Letters; pearse07, 08 the Marcionite and Anti-Marcionite
prologues; pearse09 the Doctrine of Addai (Phillips 1876). Excluded (US copyright): pearse04 the Liberian
Catalogue (English undated, source not named), pearse06 Jerome's Letter 106 (Metlen 1937). pearse10 Jerome's Biblical
Prefaces (Edgecomb 2006), one work to a page (`page_works`). pearse11 Irenæus' Demonstration (Robinson 1920),
pearse12 Origen's Philocalia (Lewis 1911). December 2026: pearse13-15 Eusebius' Demonstratio (Ferrar 1920), Praeparatio
(Gifford 1903), Theophania (Lee 1843); pearse16-17 Cyril of Alexandria on Luke (Payne Smith 1859) and John (LF 1874-85);
pearse18 Ephrem's Prose Refutations (Mitchell 1912-21); pearse19 Ambrose's Letters (LF 1881); pearse20 Optatus
(Vassall-Phillips 1917); pearse21 Philoxenus' Discourses (Budge 1894); pearse22-23 Severus of Antioch's Letters (Brooks
1915-20) and Homily 52 (Barnes 1895). Multi-file works need the newer settings (`page_notes`, `notes_pages`,
`book_heading`, `page_starts`, `page_prefix`/`restart_prefix`, `fixes`; see the `_comment` in `pearse_works.json`). Origen On Prayer left out (undated). Excluded (US copyright): pearse24, 25 Theodore
on the Nicene Creed (Mingana 1932) and the Lord's Prayer (Mingana 1933); pearse26 the Onomasticon (Wolf 1971). README's *Pearse results* has the details.

Adding a work: download, inspect its anchors, page markers and notes page, write its `pearse_works.json` entry, convert
(read the warnings), check every paragraph's text/editorial class and the chapters against the contents page, add
aliases, author (also `lookup.py` KNOWN_AUTHORS), a work note if needed, and a test; re-run the canon workbook check.

### Scope

In: Christian writers to about AD 800. Out: pagan authors (Juvenal, Martial, Porphyry, Julian, Libanius,
Eutropius…), later chronicles, catalogues and Pearse's own articles.

Order:
1. ~~Pilot: Macarius Magnes, *Apocriticus*~~ (done: pearse01).
2. Canon-relevant, to close gaps the canon workbook reports:
   - ~~Photius, *Bibliotheca* codd. 1–165 (cod. 126), and Harnack on Stephen Gobar (cod. 232)~~ (done: pearse02, 03);
   - Chronography of 354, part 13 (Liberian Catalogue): excluded, its English is undated (pearse04);
   - Jerome: ~~Letter 120 (to Hedibia)~~ (done: pearse05); Letter 106 excluded (Metlen 1937, pearse06); the Biblical Prefaces wait: NPNF2 6 has most
     of them and no workbook row cites one;
   - ~~the "Marcionite" and "Anti-Marcionite" prologues~~ (done: pearse07, 08);
   - ~~Doctrine of Addai (Phillips, the full text; ANF 8 has Cureton's shorter one)~~ (done: pearse09);
   - ~~the Apocryphal Acts~~: not on Pearse's site (only the Acts of Linus); ANF 8 has Thecla, unnumbered.
   - Not on Pearse's site either: the *Decretum Gelasianum* ch. 5 and Nicephorus' *Stichometry* come from M. R. James
     1924 instead (archive01, series Archive: archive.org scans, `archive_to_thml.py`). No US-public-domain English
     found for the Cheltenham list, Claromontanus, Innocent I to Exsuperius, or the Decree's ch. 2 (README, *Archive
     results*); Souter 1913 prints them in Latin and Greek.
3. Major works:
   - Eusebius: ~~*Demonstratio Evangelica*, *Praeparatio Evangelica*, *Theophania*~~ (pearse13-15); *Onomasticon* excluded (Wolf 1971, pearse26);
   - ~~Origen: *Philocalia*~~ (pearse12), *On Prayer* (excluded: undated); ~~Irenaeus, *Proof*~~ (pearse11);
   - ~~Jerome's Biblical Prefaces~~ (pearse10);
   - ~~Ambrose, Letters; Optatus~~ (pearse19, 20); ~~Philoxenus, Discourses; Severus, Letters and Homily 52~~ (pearse21-23);
   - ~~Cyril of Alexandria on Luke and John~~ (pearse16, 17); ~~Ephrem, Prose Refutations~~ (pearse18); Theodore of
     Mopsuestia; Nestorius, *Bazaar*;
   - Evagrius' *Ecclesiastical History*; Palladius.
   - Not on Pearse's site: ~~Gregory the Great's *Morals on Job*~~ (web01: Lectionary Central's transcription of LF
     1844-50, series Web, `web_to_thml.py`, cited by book and section); Ephrem's *Select Works* (Morris 1847) has only
     scans and needs a checked transcription (archive format).
4. The rest of the Christian works, a few at a time.

### Next imports (from pearse27; editions checked December 2026, no text imported yet)

The conversion needs www.tertullian.org reachable from the shell (Claude's cloud sessions block it unless it is an
allowed domain). Page names are on Pearse's index. All are public domain in the US by date:

- Evagrius, *Ecclesiastical History* (Walford 1846; date not rechecked): `evagrius_1_book1.htm` … `evagrius_6_book6.htm`.
- Palladius, *Lausiac History* (W. K. Lowther Clarke 1918; date not rechecked): `palladius_lausiac_02_text.htm`.
- Palladius, *Dialogue on the Life of Chrysostom*: Herbert Moore, SPCK, 1921 (library catalogues; the introduction
  page names Moore only as its author): `palladius_dialogus_02_text.htm`, notes `palladius_dialogus_03_footnotes.htm`.
- Nestorius, *Bazaar of Heracleides*: G. R. Driver and Leonard Hodgson, Clarendon Press, 1925 (title page):
  `nestorius_bazaar_1_book1_part1.htm` … `nestorius_bazaar_5_book2_part2.htm`, `nestorius_bazaar_99_appendices.htm`.
- Theodore of Mopsuestia, Prologue to Acts: Ernst von Dobschütz, *American Journal of Theology* 2 (1898), pp. 363-6
  within his article, pp. 353-387: `theodore_of_mopsuestia_acts_prologue_02.htm`.
- John of Ephesus, *Ecclesiastical History*, Part 3 (1860; translator and date not rechecked): `ephesus_1_book1.htm` …
  `ephesus_7_book6.htm` (`ephesus_5_excursus.htm` is not the text).
- Zachariah of Mitylene, *Syriac Chronicle* (1899; translators and date not rechecked): `zachariah01.htm` …
  `zachariah10.htm`, `zachariah12.htm` (book 11 is lost).
- Dionysius the Areopagite: John Parker, James Parker and Co., vol. 1 1897, vol. 2 (the two Hierarchies) 1899 (title
  pages): `areopagite_03_divine_names.htm`, `_06_mystic_theology`, `_08_letters`, `_10_liturgy`,
  `_13_heavenly_hierarchy`, `_14_ecclesiastical_hierarchy`.
- Cosmas Indicopleustes, *Christian Topography*: J. W. McCrindle, Hakluyt Society, 1st series 98, 1897 (title page):
  `cosmas_01_book1.htm` … `cosmas_12_book12.htm`.

### Still to do

- Scripture index for Pearse and archive volumes: done by `printed_refs.py` (the references printed in the
  text and notes); margin references the transcriptions left out (Pusey's Cyril on John) are not there.
- `verify_pages.py` doesn't apply (no scans); the page check is the work's own contents page.

## Works that are really several pieces

`python3 tools/numbering_restarts.py` lists works whose chapter numbers start again (26 in December 2026, 12 after
the fixes below; all but Gregory Nazianzen's Letters, a selection in NPNF's order, are "out of order"). Where a
work restarts at 1 it is usually a group ANF/NPNF prints together, each piece numbered from I: then `<work> 3`
matches the third of every piece and the link goes to the wrong page. Fixed so far: the Fragments of Caius (ANF 5
`v.iii`), now three works, the third the anonymous *Muratorian Fragment*; Pseudo-Isidore's Epistles and Sulpitius'
Dialogues and Doubtful Letters (`book_divs`: the pieces are books), Peter of Alexandria's fragment 5 (`div_chapters`),
Cyprian's heads and Anatolius' Easter table (`unnumbered_divs`), and pieces made works of their own (`collections`,
`work_divs`, `work_titles`: Methodius' fragments and Synopsis, the letters before the Clementine Homilies,
Augustine's letters to Valentinus, Theodoret's Demonstrations, Hippolytus' second Psalms). Fix one with these
settings in `work_aliases.json`, re-import the volume, and update any
citation that used the old numbering (the canon page's `rv` references). Drops not to 1 (37 -> 33) are usually
chapters printed out of order: look before changing anything.
