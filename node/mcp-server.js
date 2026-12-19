#!/usr/bin/env node
'use strict';
/**
 * mcp-server.js — MCP server that lets an AI look up, search and verify the Church Fathers
 * (ANF/NPNF, works from Roger Pearse's Additional Texts, public-domain books scanned at archive.org, and public-domain translations transcribed on other websites (Gregory's Morals on Job), as imported into fathers.sqlite) and hand back links you can check.
 *
 *   node mcp-server.js [--db PATH] [--links PATH] [--target ccel|earlychristianbible]
 *
 * Environment variables FATHERS_DB, FATHERS_LINKS and FATHERS_LINK_TARGET work too.
 * Runs over stdio, e.g. `claude mcp add fathers -- node /path/to/mcp-server.js`.
 */
const path = require('node:path');
const fs = require('node:fs');
const Database = require('better-sqlite3');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { Fathers } = require('./fathers-queries');

function arg(name, env, dflt) {
  const i = process.argv.indexOf(`--${name}`);
  if (i > 0 && process.argv[i + 1]) return process.argv[i + 1];
  return process.env[env] || dflt;
}

const dbPath = arg('db', 'FATHERS_DB', path.join(__dirname, '..', 'fathers.sqlite'));
const linksPath = arg('links', 'FATHERS_LINKS', path.join(__dirname, '..', 'links.json'));
const target = arg('target', 'FATHERS_LINK_TARGET', undefined);

if (!fs.existsSync(dbPath)) {
  console.error(`fathers database not found: ${dbPath} (pass --db)`);
  process.exit(1);
}
const links = JSON.parse(fs.readFileSync(linksPath, 'utf8'));
const fathers = new Fathers(new Database(dbPath, { readonly: true, fileMustExist: true }), { links, target });

const INSTRUCTIONS = `Church Fathers lookup (Ante-Nicene and Nicene/Post-Nicene Fathers, Schaff edition, as hosted by CCEL).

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

Workflow for a research question: search_fathers (or scripture_citations for "what did the Fathers say about <verse>") -> read the passages -> verify_quote on anything you will quote -> answer with citations and links.`;

const server = new McpServer({ name: 'fathers', version: '0.1.0' }, { instructions: INSTRUCTIONS });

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
}, async ({ reference, recension, max_chars }) => reply(fathers.resolve(reference, { recension, maxChars: max_chars })));

server.registerTool('verify_quote', {
  title: 'Verify a quotation',
  description: 'Check whether a quotation really occurs in the imported Fathers, and where, down to the printed page. ' +
    'Returns status exact | close | loose | not_found, the ANF wording for near matches, the differences, ' +
    'and citation, scan and passage links. Use before quoting any Father.',
  inputSchema: {
    quote: z.string().describe('The words to check (at least three words)'),
    author: z.string().optional().describe('Restrict to one author, e.g. "Irenaeus"'),
    include_notes: z.boolean().optional().describe('Also check footnotes and editorial material (they are labelled)'),
  },
}, async ({ quote, author, include_notes }) => reply(fathers.verify(quote, { author, includeNotes: include_notes })));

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
  },
}, async ({ query, author, work, include_notes, limit }) => {
  const results = fathers.search(query, { author, work, includeNotes: include_notes, limit: limit || 10 });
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
  },
}, async ({ passage, direct_only, limit }) => reply(fathers.scripture(passage, { directOnly: direct_only, limit })));

server.registerTool('list_works', {
  title: 'List imported works',
  description: 'Works available for lookup, with author, volume, page range and some accepted abbreviations.',
  inputSchema: {},
}, async () => reply({ imported_volumes: fathers.importedVolumes(), works: fathers.listWorks() }));

(async () => {
  await server.connect(new StdioServerTransport());
  console.error(`fathers MCP server ready (${dbPath}; links: ${fathers.targetName})`);
})();
