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
- Tests: `cd node && npm test`, 386 tests (one skipped unless RIVER_DIR is set). Add a citation case to
  `node/test/references.test.js` for every new alias, setting or fix.
- `tools/verify_sources.js` checks a spreadsheet of citations against the database; the NT-canon workbook lives
  in `../canon-research/` (its map is `tools/canon-research.map.json`). Re-run it after adding texts.
- Eras: every volume is ANF (before the Council of Nicaea, 325) or NPNF (from it on), `volumes.era`. A new volume
  written before 325 that is not in the ANF series needs `"era": "ANF"` in its `work_aliases.json` volume entry
  (`import_ccel_thml.py --set-eras` refreshes every volume). README, *The two eras*.
- Dates and places: `work_context.json` (hand-formatted) gives every work a date range and, where known, a place and
  region, with `date_uncertain` / `place_uncertain`. A new volume's works need an entry (a new author needs an
  author default; an Anonymous work its own); `.venv/bin/python tools/check_context.py` must report 0 problems.
  `import_ccel_thml.py --set-context` reloads them. README, *Dates and places*.
- Releases: bump `node/package.json`, build with `build_river_module.sh` and `build_mcpb.sh`, publish a GitHub release
  on riverstudytools/fathers-lookup with the module, the database and the three `.mcpb` bundles (each with its
  `.sha256`). Commit, push and release only when asked.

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
on the Nicene Creed (Mingana 1932) and the Lord's Prayer (Mingana 1933); pearse26 the Onomasticon (Wolf 1971). Also December
2026: pearse27 Evagrius (Walford 1846); pearse28-29 Palladius' Lausiac History (Clarke 1918) and Dialogue (Moore 1921);
pearse30 Nestorius' Bazaar (Driver-Hodgson 1925); pearse31 the Prologue to Acts attributed to Theodore of Mopsuestia
(von Dobschütz 1898); pearse32 John of Ephesus (Payne Smith 1860, `book_chapter_marks`); pearse33 the Syriac Chronicle
of Zachariah of Mitylene (Hamilton-Brooks 1899); pearse34-35 Pseudo-Dionysius (Parker 1897, 1899: two volumes, each
paged from 1); pearse36 Cosmas Indicopleustes (McCrindle 1897). January 2027: pearse37 Philostorgius (Walford 1855);
pearse38 Possidius (Weiskotten 1919); pearse39 Eugippius (Robinson 1914); pearse40 Joshua the Stylite (Wright 1882);
pearse41 Salvian (Sanford 1930); pearse42 Gregory's Dialogues (Gardner 1911); pearse43 Sidonius' Letters (Dalton
1915); pearse44 Cyril of Alexandria's LF 47 (Pusey 1881: six works, some on several pages, `page_works` with `pages`).
Gildas (Williams 1899) waits: the transcription lacks a dozen chapter numbers. README's *Pearse results* has the details.

Adding a work: download, inspect its anchors, page markers and notes page, write its `pearse_works.json` entry, convert
(read the warnings), check every paragraph's text/editorial class and the chapters against the contents page, add
aliases, author (also `lookup.py` KNOWN_AUTHORS), a work note if needed, its date and place in `work_context.json`,
and a test; re-run the canon workbook check.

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
   - ~~Cyril of Alexandria on Luke and John~~ (pearse16, 17); ~~Ephrem, Prose Refutations~~ (pearse18); ~~Theodore of
     Mopsuestia (Prologue to Acts); Nestorius, *Bazaar*~~ (pearse31, 30);
   - ~~Evagrius' *Ecclesiastical History*; Palladius~~ (pearse27-29); ~~John of Ephesus, Zachariah, Dionysius, Cosmas~~
     (pearse32-36).
   - ~~Philostorgius, Possidius, Eugippius, Joshua the Stylite, Salvian, Gregory's *Dialogues*, Sidonius' Letters, Cyril
     (Pusey's LF 47)~~ (pearse37-44). Gildas (Williams 1899) waits: Pearse's transcription of *The Ruin of Britain*
     lacks the numbers of chapters 12-14, 34-36, 48, 63, 69, 77, 93 and 103, which would need placing from the scan.
   - Not on Pearse's site: ~~Gregory the Great's *Morals on Job*~~ (web01: Lectionary Central's transcription of LF
     1844-50, series Web, `web_to_thml.py`, cited by book and section); Ephrem's *Select Works* (Morris 1847) has only
     scans and needs a checked transcription (archive format).
4. The rest of the Christian works, a few at a time.

### Next imports

Public domain by date and not yet imported (checked December 2026): Gregory Nazianzen's Invectives against Julian
(King 1888), Gregory of Nyssa's Life of Macrina (Clarke 1916), Basil's Address to Young Men (1902) and Sermon 13
(1843), Pacian (1842), Asterius (1904), Chrysostom's Four Discourses (1869), Eusebius' Martyrs of Palestine and
Encomium (Cureton 1861) and Against Hierocles (Conybeare 1912), the Chronicle of Edessa (1864), John of Nikiu (Charles
1916), Timothy I (Mingana 1928), Philoxenus' Three Letters (1902) and Life (Mingana 1920), the Life of Simeon Stylites
(Lent 1915), Antiochus Strategos (1910), Ananias of Shirak (1896-97), Dioscorus (1922), Pionius (1889), the Spicilegium
Syriacum (1855), Wright's Apocryphal Acts (1871), Legends of Eastern Saints (1913), the Sinai texts (1896); Gildas (see
above). Translations released by their translators need the statement checked first. Check each edition's date on its
title page or a library catalogue first, and number from pearse45. The
conversion needs www.tertullian.org reachable from the shell (Claude's cloud sessions block it unless it is an allowed
domain).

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
