'use strict';
// End-to-end: start mcp-server.js over stdio with the real MCP client and walk a research workflow.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

let client;
const call = async (name, args) => {
  const r = await client.callTool({ name, arguments: args });
  return { isError: !!r.isError, data: JSON.parse(r.content[0].text) };
};

test.before(async () => {
  client = new Client({ name: 'e2e', version: '0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [path.join(__dirname, '..', 'mcp-server.js')],
    stderr: 'ignore',
  }));
});
test.after(async () => { await client.close(); });

test('server advertises its tools and citing rules', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(),
    ['list_places', 'list_works', 'lookup_reference', 'scripture_citations', 'search_fathers', 'verify_quote']);
  assert.match(client.getInstructions(), /Never give a Fathers quotation from memory/);
});

test('workflow: "What did Irenaeus say about the church of Rome?"', async () => {
  // 1. search
  const s = await call('search_fathers', { query: 'Church founded and organized at Rome', author: 'Irenaeus' });
  assert.ok(s.data.results.length > 0);
  const hit = s.data.results[0];
  assert.match(hit.citation, /Against Heresies 3\.3\.2 \(ANF 1:41[56]\)/);
  // 2. the AI wants to quote a sentence it remembers; verify it
  const v = await call('verify_quote', { quote: 'every Church should agree with this Church, on account of its pre-eminent authority' });
  assert.equal(v.data.status, 'exact');
  assert.equal(v.data.matches[0].citation, 'Irenæus, Against Heresies 3.3.2 (ANF 1:415)');
  assert.equal(v.data.matches[0].scan_urls[0], 'https://ccel.org/ccel/schaff/anf01/Page_415.html');
  // 3. a citation the AI found elsewhere, with the page it claims
  const l = await call('lookup_reference', { reference: 'Adv. Haer. III.iii.2 (ANF 1:415)' });
  assert.equal(l.data.page_check.agrees, true);
  assert.match(l.data.passages[0].link, /anf01\.ix\.iv\.iv\.html$/);
});

test('workflow: a misremembered quotation is caught and corrected', async () => {
  const v = await call('verify_quote', { quote: 'The glory of God is man fully alive' });
  assert.notEqual(v.data.status, 'exact');
  assert.match(v.data.anf_sentence, /the glory of God is a living man/);
  assert.equal(v.data.matches[0].pages[0], '490');
});

test('workflow: Fathers on a verse', async () => {
  const r = await call('scripture_citations', { passage: 'John 1:14', direct_only: true });
  assert.ok(r.data.count >= 10);
  const c = r.data.citations.find((x) => /Against Heresies/.test(x.citation));
  assert.match(c.link, /#fna_/);
  assert.match(c.scan_url, /Page_\d+\.html$/);
});

test('errors come back as tool errors with a reason', async () => {
  const r = await call('lookup_reference', { reference: 'Bede, Hist. eccl. 1.1' });
  assert.equal(r.isError, true);
  assert.match(r.data.error, /no imported work/);
  const s = await call('search_fathers', { query: '' });
  assert.equal(s.isError, true);
  assert.match(s.data.error, /empty query/);
  const p = await call('lookup_reference', { reference: 'ANF 1:415-410' });
  assert.equal(p.isError, true);
  assert.match(p.data.error, /runs backwards/);
});

test('list_works', async () => {
  const r = await call('list_works', {});
  assert.deepEqual(r.data.imported_volumes, ['ANF 1', 'ANF 2', 'ANF 3', 'ANF 4', 'ANF 5', 'ANF 6', 'ANF 7', 'ANF 8', 'ANF 9',
                                             'NPNF1 1', 'NPNF1 2', 'NPNF1 3', 'NPNF1 4', 'NPNF1 5', 'NPNF1 6', 'NPNF1 7', 'NPNF1 8',
                                             'NPNF1 9', 'NPNF1 10', 'NPNF1 11', 'NPNF1 12', 'NPNF1 13', 'NPNF1 14',
                                             ...Array.from({ length: 14 }, (_, i) => `NPNF2 ${i + 1}`),
                                             'Macarius Magnes, Apocriticus (Crafer 1919)', 'Photius, Bibliotheca (Freese 1920)',
                                             'Photius, Bibliotheca (Harnack 1923)',
                                             'Jerome, Letter 120 (To Hedibia) (Snapp 2009)',
                                             'Anonymous, Marcionite Prologues (Burkitt 1906)', 'Anonymous, Anti-Marcionite Prologues (Pearse 2006)',
                                             'Anonymous, The Doctrine of Addai (Phillips 1876)',
                                             'Jerome, Biblical Prefaces (Edgecomb 2006)',
                                             'Irenæus, The Demonstration of the Apostolic Preaching (Robinson 1920)',
                                             'Origen, Philocalia (Lewis 1911)',
                                             'Eusebius of Caesarea, Demonstratio Evangelica (Ferrar 1920)',
                                             'Eusebius of Caesarea, Praeparatio Evangelica (Gifford 1903)',
                                             'Eusebius of Caesarea, Theophania (Lee 1843)',
                                             'Cyril of Alexandria, Commentary on Luke (Payne Smith 1859)',
                                             'Cyril of Alexandria, Commentary on John (LF 1874-85)',
                                             'Ephraim the Syrian, Prose Refutations (Mitchell 1912-21)',
                                             'Ambrose of Milan, Letters (LF 1881)',
                                             'Optatus, Against the Donatists (Vassall-Phillips 1917)',
                                             'Philoxenus, Discourses (Budge 1894)',
                                             'Severus of Antioch, A Collection of Letters (Brooks 1915-20)',
                                             'Severus of Antioch, Homily 52, On the Maccabees (Barnes 1895)',
                                             'Evagrius Scholasticus, Ecclesiastical History (Walford 1846)',
                                             'Palladius, Lausiac History (Clarke 1918)',
                                             'Palladius, Dialogue on the Life of Chrysostom (Moore 1921)',
                                             'Nestorius, The Bazaar of Heracleides (Driver-Hodgson 1925)',
                                             'Theodore of Mopsuestia, Prologue to the Commentary on Acts (von Dobschütz 1898)',
                                             'John of Ephesus, Ecclesiastical History, Part 3 (Payne Smith 1860)',
                                             'Zachariah of Mitylene, Syriac Chronicle (Hamilton-Brooks 1899)',
                                             'Pseudo-Dionysius the Areopagite, Works, vol. 1 (Parker 1897)',
                                             'Pseudo-Dionysius the Areopagite, Works, vol. 2 (Parker 1899)',
                                             'Cosmas Indicopleustes, Christian Topography (McCrindle 1897)',
                                             'Philostorgius, Ecclesiastical History (Walford 1855)',
                                             'Possidius, Life of St. Augustine (Weiskotten 1919)',
                                             'Eugippius, Life of St. Severinus (Robinson 1914)',
                                             'Joshua the Stylite, Chronicle (Wright 1882)',
                                             'Salvian of Marseilles, On the Government of God (Sanford 1930)',
                                             'Gregory the Great, Dialogues (Gardner 1911)',
                                             'Sidonius Apollinaris, Letters (Dalton 1915)',
                                             'Cyril of Alexandria, Five Tomes against Nestorius, and other works (Pusey 1881)',
                                             'M. R. James, The Apocryphal New Testament: Lists of Apocryphal Books (James 1924)',
                                             'Gregory the Great, Morals on the Book of Job (LF 1844-50)']);
  assert.ok(r.data.works.some((w) => w.slug === 'the-confessions' && w.author === 'Augustine'));
  assert.ok(r.data.works.some((w) => w.slug === 'against-heresies'));
  assert.ok(r.data.works.some((w) => w.slug === 'the-stromata-or-miscellanies' && w.author === 'Clement of Alexandria'));
});

test('a server with both eras lets each tool keep to one', async () => {
  const { tools } = await client.listTools();
  const withEra = tools.filter((t) => t.inputSchema.properties && t.inputSchema.properties.era).map((t) => t.name).sort();
  assert.deepEqual(withEra, ['list_works', 'scripture_citations', 'search_fathers', 'verify_quote']);
  assert.match(client.getInstructions(), /Both eras are here/);
  const anf = await call('search_fathers', { query: 'glory of God living man', era: 'ANF', limit: 10 });
  assert.ok(anf.data.results.length > 0 && anf.data.results.every((p) => /\(ANF \d/.test(p.citation)));
  const w = await call('list_works', { era: 'ANF' });
  assert.equal(w.data.imported_volumes.length, 13);
  // an era the schema doesn't know is refused before the tool runs
  const bad = await client.callTool({ name: 'search_fathers', arguments: { query: 'grace', era: 'medieval' } }).catch((e) => ({ isError: true, e }));
  assert.ok(bad.isError);
});

test('search by date and place, and the places list', async () => {
  const s = await call('search_fathers', { query: 'baptism heretics', place: 'North Africa', from_year: 250, to_year: 260 });
  assert.ok(s.data.results.length > 0);
  for (const p of s.data.results) {
    assert.match(p.written.region, /North Africa/);
    assert.ok(p.written.year_from <= 260 && p.written.year_to >= 250);
  }
  const pl = await call('list_places', {});
  assert.ok(pl.data.regions.some((r) => r.name === 'Egypt'));
  assert.match(client.getInstructions(), /"written"/);
});

test('a server limited to one era (--era) says so and points to the other', async () => {
  const one = new Client({ name: 'e2e-npnf', version: '0' });
  await one.connect(new StdioClientTransport({
    command: process.execPath,
    args: [path.join(__dirname, '..', 'mcp-server.js'), '--era', 'NPNF'],
    stderr: 'ignore',
  }));
  try {
    assert.equal(one.getServerVersion().name, 'fathers-npnf');
    assert.match(one.getInstructions(), /Nicene and Post-Nicene Fathers only/);
    const { tools } = await one.listTools();
    assert.ok(tools.every((t) => !(t.inputSchema.properties || {}).era), 'no era argument');
    const r = await one.callTool({ name: 'verify_quote', arguments: { quote: 'every Church should agree with this Church, on account of its pre-eminent authority' } });
    const v = JSON.parse(r.content[0].text);
    assert.notEqual(v.status, 'exact');
    if (v.status === 'not_found') assert.match(v.era_note, /ANF package/);
  } finally {
    await one.close();
  }
});
