#!/usr/bin/env node
'use strict';
/**
 * mcp-server.js — MCP server that lets an AI look up, search and verify the Church Fathers
 * (ANF/NPNF, works from Roger Pearse's Additional Texts, public-domain books scanned at archive.org, and public-domain translations transcribed on other websites (Gregory's Morals on Job), as imported into fathers.sqlite) and hand back links you can check.
 *
 *   node mcp-server.js [--db PATH] [--links PATH] [--target ccel|earlychristianbible] [--era ANF|NPNF]
 *
 * Environment variables FATHERS_DB, FATHERS_LINKS, FATHERS_LINK_TARGET and FATHERS_ERA work too.
 * --era limits search, quotation checks, Scripture citations and the work list to the writers before the Council
 * of Nicaea (ANF) or after it (NPNF). A database that holds one era only (the ANF and NPNF .mcpb packages,
 * tools/split_eras.py) is limited to it without --era. With both eras and no --era, the tools take an era argument.
 * Runs over stdio, e.g. `claude mcp add fathers -- node /path/to/mcp-server.js`.
 */
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('./open-db');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { Fathers, eraKey } = require('./fathers-queries');
const { version } = require('./package.json');

function arg(name, env, dflt) {
  const i = process.argv.indexOf(`--${name}`);
  if (i > 0 && process.argv[i + 1]) return process.argv[i + 1];
  return process.env[env] || dflt;
}

const dbPath = arg('db', 'FATHERS_DB', path.join(__dirname, '..', 'fathers.sqlite'));
const linksPath = arg('links', 'FATHERS_LINKS', path.join(__dirname, '..', 'links.json'));
const target = arg('target', 'FATHERS_LINK_TARGET', undefined);
const eraArg = arg('era', 'FATHERS_ERA', undefined);

if (!fs.existsSync(dbPath)) {
  console.error(`fathers database not found: ${dbPath} (pass --db)`);
  process.exit(1);
}
const links = JSON.parse(fs.readFileSync(linksPath, 'utf8'));
const db = openDb(dbPath);
if (eraArg !== undefined && eraKey(eraArg) === undefined) {
  console.error(`unknown era '${eraArg}': give ANF, NPNF or all`);
  process.exit(1);
}
const fathers = new Fathers(db, { links, target, era: eraArg });
// the era this server covers: --era, else the only one its database holds (an .mcpb package's), else both (null)
let heldEras = [];
try { heldEras = fathers.q('SELECT DISTINCT era FROM {p}volumes').all().map((r) => r.era); } catch (e) { /* no era column */ }
const scope = fathers.era || (heldEras.length === 1 ? heldEras[0] : null);
if (!fathers.era && scope) fathers.era = scope;

const SCOPE = {
  ANF: `This server holds the Ante-Nicene Fathers only: the writers before the Council of Nicaea (AD 325), in ANF 1–9, with
the other English translations of that time imported beside them (Irenaeus' Demonstration, Origen's Philocalia, the
Marcionite and Anti-Marcionite prologues). Writers from Nicaea on (Athanasius, the Cappadocians, Augustine, Chrysostom,
Jerome, the councils…) are in the separate NPNF server ("Church Fathers: Nicene and Post-Nicene"). If that server is
connected too, use both for a question that spans the eras (search each and cite from whichever has the passage). If a
reference or quotation by a later writer is not found here, say it lies outside this collection rather than that it
does not exist.`,
  NPNF: `This server holds the Nicene and Post-Nicene Fathers only: the writers from the Council of Nicaea (AD 325) on, in
NPNF¹ 1–14 and NPNF² 1–14, with the later English translations imported beside them (Roger Pearse's Additional Texts,
archive.org books, Gregory's Morals on Job). The writers before Nicaea (the Apostolic Fathers, Justin, Irenaeus,
Tertullian, Origen, Cyprian…) are in the separate ANF server ("Church Fathers: Ante-Nicene"). If that server is
connected too, use both for a question that spans the eras (search each and cite from whichever has the passage). If a
reference or quotation by an earlier writer is not found here, say it lies outside this collection rather than that it
does not exist.`,
};
const ERA_NOTE = `Both eras are here. search_fathers, verify_quote, scripture_citations and list_works take an optional era:
"ANF" for the writers before the Council of Nicaea (AD 325: ANF 1–9 and the translations of that time), "NPNF" for
those from Nicaea on (NPNF¹, NPNF² and the later translations); leave it out to cover both. lookup_reference finds a
citation in either era.`;

const INSTRUCTIONS = `Church Fathers lookup (${scope === 'ANF' ? 'Ante-Nicene Fathers' : scope === 'NPNF' ? 'Nicene and Post-Nicene Fathers' : 'Ante-Nicene and Nicene/Post-Nicene Fathers'}, Schaff edition, as hosted by CCEL).

${scope ? SCOPE[scope] : ERA_NOTE}

Use these tools whenever you cite, quote or attribute something to an early Christian writer that is in the imported volumes (call list_works to see which).

Rules for citing:
1. Never give a Fathers quotation from memory. Run verify_quote on the exact words first. Only status "exact" may be presented as a quotation. For "close", quote the anf_wording returned instead of your version. For "loose", paraphrase and say so; do not use quotation marks. For "not_found", say you could not verify it.
2. Every citation you give must include the citation string the tool returned (author, work, chapter/section, and series volume:page) and its scan link(s), so the reader can check the printed page. Also give the passage link.
3. Never present text whose kind is "note" or "editorial", or that carries a "caution", as the Father's own words; it is by the translator or editor.
4. Citations from modern editions often carry section numbers ANF does not print (e.g. Dial. 81.4, 1 Clem. 42.4). When the result notes this, cite the chapter with the ANF page and quote the sentence you mean.
5. For Ignatius, the "shorter" recension is the one modern scholarship cites; mention the recension if you use the longer one.
6. When a lookup returns page_check.agrees = false, tell the reader the page they had does not match.
7. Numbering follows ANF and NPNF, which can differ from modern editions. Cyprian's letters are numbered in ANF's (Oxford) order: ANF Ep. 62 is Ep. 63 in Hartel/CSEL and most modern translations. Say "ANF" with the number, and do not convert a modern number to ANF's from memory; look the letter up by its addressee or subject with search_fathers. Augustine (NPNF1): NPNF numbers his sermons in its own order (NPNF Sermon 2 is Serm. 52 in the Benedictine numbering modern citations use) and his Expositions on the Psalms by the English Bible's psalm numbers (NPNF Psalm 51 is En. Ps. 50). The Latin abbreviations ("Serm. 52", "En. Ps. 50.3") are read with the modern numbers and the English titles ("Sermon 2", "Exposition on Psalm 51") with NPNF's; the result's notes say which was used, so pass the citation as written and cite the result with NPNF's numbers and page. Augustine's letters, tractates and treatises use the standard Benedictine numbers. Where NPNF prints only paragraph numbers, the last number of a modern citation is the one used (De bono coniugali 24.32 gives section 32). John Chrysostom (NPNF1 9–14): his homilies have the standard (Montfaucon) numbers, and modern citations work as written (Hom. in Matt. 50.3, Hom. in Jo. 1.2, Ad pop. Ant. 2.3). NPNF prints no section numbers in the homilies on Acts, Romans and Galatians to Philemon, so a section there gives the whole homily with a note: find the passage in it. His letters to Olympias are numbered in NPNF's order, not as Ep. ad Olymp. 1–17, so look a letter up by its words with search_fathers. Notes on some Matthew homilies say CCEL's text has lost a passage: tell the user to check the printed edition. NPNF2 (1–14): the histories (Eusebius, Socrates, Sozomen, Theodoret) are cited book.chapter(.section) as usual. Athanasius' Contra Gentes and De Incarnatione are cited by their § as the chapter; NPNF prints few numbers inside a §, so De Inc. 54.3 gives §54 with a note. Gregory of Nyssa (NPNF2 5) was rebuilt from CCEL's ePUB, since CCEL has no XML for that volume; its pages agree with the printed book. Leo's letters and sermons are cited letter.section by the editor's roman section heads (Ep. 28.3). Gregory the Great's Register runs over NPNF2 12 (books I–VIII) and 13 (IX–XIV). The councils (NPNF2 14) are authors of their documents: cite "Nicaea, Canon 6", "Chalcedon, Can. 28"; in a canon only the canon is text, and its Ancient Epitome and the commentators (Balsamon, Zonaras, Hefele…) are editorial. An abbreviation given without an author that NPNF2 made ambiguous keeps its older meaning ("Conf." is Augustine's Confessions, "Dial." Justin's Dialogue), with a note naming the other works: add the author to cite one of those. Pearse volumes (English translations from Roger Pearse's Additional Texts at tertullian.org, not in ANF/NPNF, such as Macarius Magnes' Apocriticus) are cited by their translation and its printed page ("Crafer 1919:129"); they have no page scans, and the passage link goes to Pearse's page. Where a translator summarised the author instead of translating (Crafer's bracketed summaries of Macarius' answers), the summary is editorial: never quote it as the author's words. These volumes have no Scripture index yet.
8. Works ANF prints under a Father's name but does not credit to him are filed under a Pseudo- author (Pseudo-Tertullian, Pseudo-Cyprian, Pseudo-Clement…) or Anonymous; keep that attribution.
9. When a result carries "authorship" (on the result, a passage, a citation or in list_works), the work's authorship is spurious, pseudepigraphal, misattributed, disputed or mixed, even if ANF prints it under a Father's name. Before concluding who wrote it, research the question: read the note, and check current scholarship if you can. Do not write "X says" or "X wrote" as if settled; say "attributed to X", "Pseudo-X" or "the anonymous author of …", and tell the reader the attribution is doubtful and why.

10. Results carry "written": when and where the work was written, as scholars now place it (years: a range, approximate; place and region). It is a guide, not a ruling: give it as "about 180–189, at Lyons", and when it has date_uncertain or place_uncertain say the dating or place is disputed or only proposed (a place list such as "Rome; Corinth; Alexandria" means those have been proposed). Read its note. The date is the work's own, not its translation's or a later compiler's. To ask what was written at a time or in a place, filter search_fathers, scripture_citations or list_works by from_year, to_year and place (list_places gives the names); a work with no date or place recorded drops out of such a filter, so say the filter may miss some works.

Workflow for a research question: search_fathers (or scripture_citations for "what did the Fathers say about <verse>") -> read the passages -> verify_quote on anything you will quote -> answer with citations and links.`;

const server = new McpServer({ name: scope ? `fathers-${scope.toLowerCase()}` : 'fathers', version }, { instructions: INSTRUCTIONS });

// the era argument, offered only when this server holds both eras
const eraParam = scope ? {} : {
  era: z.enum(['ANF', 'NPNF', 'all']).optional()
    .describe('ANF: writers before the Council of Nicaea (325); NPNF: from Nicaea on; all (default): both'),
};

// what a miss means in a single-era server: the text may be in the other era's package
const OTHER_ERA = {
  ANF: 'This server holds only the writers before the Council of Nicaea (ANF). A work or quotation from Nicaea on is in the NPNF package (Church Fathers: Nicene and Post-Nicene), if it is connected.',
  NPNF: 'This server holds only the writers from the Council of Nicaea on (NPNF). A work or quotation from before Nicaea is in the ANF package (Church Fathers: Ante-Nicene), if it is connected.',
};
const withEraNote = (obj) => (scope && obj && (obj.error || obj.status === 'not_found') ? { ...obj, era_note: OTHER_ERA[scope] } : obj);

// date and place filters, on every tool that searches
const whenWhere = {
  from_year: z.number().int().min(-1000).max(2000).optional().describe('only works written in or after this year (BC negative); a work counts if its date range reaches it'),
  to_year: z.number().int().min(-1000).max(2000).optional().describe('only works written in or before this year'),
  place: z.string().optional().describe('only works written in this place or region, e.g. "Carthage", "North Africa", "Egypt", "Antioch", "Gaul" (list_places gives the names)'),
  certain_place_only: z.boolean().optional().describe('with place: leave out works whose place is only proposed'),
  certain_date_only: z.boolean().optional().describe('with from_year/to_year: leave out works whose dating is disputed'),
};
const ww = (a) => ({ from: a.from_year, to: a.to_year, place: a.place, placeCertain: a.certain_place_only, dateCertain: a.certain_date_only });

const reply = (obj) => ({
  content: [{ type: 'text', text: JSON.stringify(obj, null, 1) }],
  isError: !!(obj && obj.error),
});

server.registerTool('lookup_reference', {
  title: 'Look up a Church Fathers reference',
  description: 'Resolve a citation to the exact ANF/NPNF (or Pearse, archive.org or other online) text, printed page(s), scan link(s) and passage link. ' +
    'Accepts the usual scholarly forms: "Irenaeus, Adv. Haer. III.iii.2", "AH 3.3.1-3", "Dial. 81.4", "1 Apol. 66", ' +
    '"Ign. Smyrn. 8", "1 Clem. 42", "Mart. Pol. 9", a page ("ANF 1:415"), or a citation with the page it claims ' +
    '("Haer. 3.3.2 (ANF 1:415)"), which is then checked.',
  inputSchema: {
    reference: z.string().describe('The citation to resolve'),
    recension: z.enum(['shorter', 'longer', 'both']).optional().describe('Ignatius only; default shorter (the middle recension cited today)'),
    max_chars: z.number().int().min(500).max(60000).optional().describe('Cap on returned text; default 15000'),
  },
}, async ({ reference, recension, max_chars }) => reply(withEraNote(fathers.resolve(reference, { recension, maxChars: max_chars }))));

server.registerTool('verify_quote', {
  title: 'Verify a quotation',
  description: 'Check whether a quotation really occurs in the imported Fathers, and where, down to the printed page. ' +
    'Returns status exact | close | loose | not_found, the ANF wording for near matches, the differences, ' +
    'and citation, scan and passage links. Use before quoting any Father.',
  inputSchema: {
    quote: z.string().describe('The words to check (at least three words)'),
    author: z.string().optional().describe('Restrict to one author, e.g. "Irenaeus"'),
    include_notes: z.boolean().optional().describe('Also check footnotes and editorial material (they are labelled)'),
    ...eraParam,
    ...whenWhere,
  },
}, async (a) => reply(withEraNote(fathers.verify(a.quote, { author: a.author, includeNotes: a.include_notes, era: a.era, ...ww(a) }))));

server.registerTool('search_fathers', {
  title: 'Search the Fathers',
  description: 'Full-text search of the Fathers\' own text (all words must occur; case and diacritics ignored; Greek works). ' +
    'Returns ranked passages with citation, the page of the first hit, scan and passage links. ' +
    'Try several phrasings and the archaic forms the 19th-century translation uses (e.g. "hath", "Saviour").',
  inputSchema: {
    query: z.string(),
    author: z.string().optional().describe('e.g. "Irenaeus", "Justin", "Ignatius"'),
    work: z.string().optional().describe('title or abbreviation, e.g. "Dialogue", "AH"'),
    include_notes: z.boolean().optional().describe('also search footnotes and editorial introductions'),
    limit: z.number().int().min(1).max(50).optional(),
    ...eraParam,
    ...whenWhere,
  },
}, async (a) => {
  const { query, author, work, include_notes, limit, era } = a;
  const results = fathers.search(query, { author, work, includeNotes: include_notes, limit: limit || 10, era, ...ww(a) });
  return reply(results.error ? { query, error: results.error } : { query, results });
});

server.registerTool('scripture_citations', {
  title: 'Where the Fathers cite a Bible passage',
  description: 'Every spot where a Bible verse, range or chapter is quoted or referred to, with the quoted words, ' +
    'the printed page, a scan link and a link that opens at the footnote marker. ' +
    'Accepts "John 1:14", "Jn 1.14", "1 Cor 15:3-5", "Ps 22", "Matt 5:3-7:27".',
  inputSchema: {
    passage: z.string(),
    direct_only: z.boolean().optional().describe('only the Fathers\' own citations and footnotes that simply give the reference (drops "Comp./cf." notes and editorial asides)'),
    limit: z.number().int().min(1).max(500).optional(),
    ...eraParam,
    ...whenWhere,
  },
}, async (a) => reply(fathers.scripture(a.passage, { directOnly: a.direct_only, limit: a.limit, era: a.era, ...ww(a) })));

server.registerTool('list_works', {
  title: 'List imported works',
  description: 'Works available for lookup, with author, volume, page range, some accepted abbreviations, and when and where each was written (roughly). ' +
    'Filter by era, date (from_year, to_year) or place to see what survives from a time or region.',
  inputSchema: { ...eraParam, ...whenWhere },
}, async (a = {}) => {
  const works = fathers.listWorks({ era: a.era, ...ww(a) });
  return reply(works.error ? works : { imported_volumes: fathers.importedVolumes({ era: a.era }), works });
});

server.registerTool('list_places', {
  title: 'Places and regions the works were written in',
  description: 'The regions (North Africa, Egypt, Syria, Asia Minor, Gaul…) and places (Carthage, Alexandria, Antioch…) ' +
    'recorded for the works, with how many works each has: the names the place filter of the other tools takes.',
  inputSchema: {},
}, async () => reply(fathers.places()));

(async () => {
  await server.connect(new StdioServerTransport());
  console.error(`fathers MCP server ready (${dbPath}; ${scope ? scope + ' only' : 'both eras'}; links: ${fathers.targetName}; ${db.engine})`);
})();
