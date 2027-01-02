'use strict';
// Tests for the River Bible module (river/ and build_river_module.sh).
//
//   npm test                                   the module's ops, run with only what River's sandbox provides
//   RIVER_DIR=~/river-bible npm test           also load dist/fathers through River's real sandbox
//                                              (run ../build_river_module.sh --no-archive first)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..', '..');
const DB_PATH = path.join(ROOT, 'fathers.sqlite');

// Runs river/server.js the way River does: a fresh global scope holding only `river` and `console`,
// and a require() that reaches only the files build_river_module.sh packs next to it.
function loadLikeRiver() {
  const db = new Database(DB_PATH, { readonly: true });
  const packed = {
    './fathers-queries': path.join(ROOT, 'node', 'fathers-queries.js'),
    './documents': path.join(ROOT, 'river', 'documents.js'),
    './links.json': path.join(ROOT, 'links.json'),
  };
  const ctx = vm.createContext({
    console,
    river: Object.freeze({ apiVersion: 1, moduleId: 'fathers', databases: ['main'], db: (n) => { assert.equal(n, 'main'); return db; } }),
  });
  const cache = {};
  function requireInModule(spec) {
    const file = packed[spec] || packed[spec.replace(/\.js$/, '')];
    if (!file) throw new Error(`river/server.js requires ${spec}, which build_river_module.sh does not pack`);
    if (cache[file]) return cache[file].exports;
    const module = (cache[file] = { exports: {} });
    if (file.endsWith('.json')) { module.exports = JSON.parse(fs.readFileSync(file, 'utf8')); return module.exports; }
    const fn = vm.runInContext(`(function (exports, require, module) {${fs.readFileSync(file, 'utf8')}\n})`, ctx, { filename: file });
    fn(module.exports, requireInModule, module);
    return module.exports;
  }
  loadLikeRiver.require = requireInModule; // for tests of the packed files themselves
  const main = { exports: {} };
  const src = fs.readFileSync(path.join(ROOT, 'river', 'server.js'), 'utf8');
  vm.runInContext(`(function (exports, require, module) {${src}\n})`, ctx, { filename: 'river/server.js' })(main.exports, requireInModule, main);
  return main.exports.ops;
}

const haveDb = fs.existsSync(DB_PATH);

test('manifest declares what River needs', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'river', 'manifest.json'), 'utf8'));
  assert.equal(m.id, 'fathers');
  assert.equal(m.riverApi, 1);
  assert.deepEqual(m.databases, { main: 'fathers.sqlite' });
  for (const f of [m.server, m.ui, m.style]) assert.ok(fs.existsSync(path.join(ROOT, 'river', f)), f);
  assert.equal(m.contributes.sidebarPanes[0].id, 'fathers');
});

test('server.js and fathers-queries.js use no Node APIs', () => {
  for (const f of ['river/server.js', 'river/documents.js', 'node/fathers-queries.js']) {
    const code = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\bprocess\.|\bBuffer\b|\bsetTimeout\b|\bsetInterval\b|\bfetch\(|require\(['"](?!\.\/)/, f);
  }
});

test('ops work with only what the sandbox provides', { skip: !haveDb && 'no fathers.sqlite' }, () => {
  const ops = loadLikeRiver();
  assert.deepEqual(Object.keys(ops).sort(), ['citationNames', 'document', 'forPassage', 'listWorks', 'places', 'resolve', 'search', 'searchDocuments', 'verify']);

  const verse = ops.forPassage({ usfm: 'JHN', chapter: 1, fromVerse: 14, toVerse: 14, directOnly: true });
  assert.ok(verse.count > 10);
  for (const c of verse.citations) {
    assert.ok(c.start_key <= 1014 && c.end_key >= 1014, 'every citation covers John 1:14');
    // Pearse and Web volumes have no scans: their printed references (printed_refs.py) link to the page they are on
    if (c.scan_url === null) assert.match(c.link, /^https:\/\/www\.(tertullian\.org|lectionarycentral\.com)\//);
    else assert.match(c.scan_url, /^https:\/\/ccel\.org\//);
  }
  const chapter = ops.forPassage({ usfm: 'jhn', chapter: 1, fromVerse: 1, toVerse: 999 });
  assert.ok(chapter.count > verse.count);
  const keys = chapter.citations.map((c) => c.start_key);
  assert.deepEqual(keys, [...keys].sort((a, b) => a - b), 'chapter results come in verse order');
  assert.ok(chapter.citations.some((c) => c.relation === 'compare'), 'directOnly off includes cf. notes');
  assert.throws(() => ops.forPassage({ usfm: 'John', chapter: 1 }), /USFM/);
  assert.throws(() => ops.forPassage({}), /missing book/);

  assert.equal(ops.resolve({ ref: 'AH 3.3.2' }).work.slug, 'against-heresies');
  assert.ok(ops.resolve({ ref: 'no such thing 9' }).error, 'an unknown reference returns an error for the pane to show');
  assert.equal(ops.verify({ quote: 'it is a matter of necessity that every Church should agree with this Church' }).status, 'exact');
  assert.ok(ops.search({ q: 'apostolical tradition' }).length > 0);
  assert.ok(ops.listWorks().length > 100);
  // the pane's ANF / NPNF checkboxes
  const all = ops.listWorks().length, anfWorks = ops.listWorks({ era: 'ANF' }).length;
  assert.ok(anfWorks > 100 && anfWorks < all);
  assert.equal(anfWorks + ops.listWorks({ era: 'NPNF' }).length, all);
  assert.ok(ops.search({ q: 'apostolical tradition', era: 'NPNF' }).every((p) => !/\(ANF \d/.test(p.citation)));
  assert.equal(ops.verify({ quote: 'it is a matter of necessity that every Church should agree with this Church', era: 'ANF' }).status, 'exact');
  assert.ok(ops.forPassage({ usfm: 'JHN', chapter: 1, fromVerse: 14, toVerse: 14, era: 'ANF' }).citations.every((c) => !/\(NPNF/.test(c.citation)));
  assert.throws(() => ops.search({ q: 'grace', era: 'medieval' }), /era must be ANF or NPNF/);
  // the pane's date and place filter
  assert.ok(ops.search({ q: 'baptism heretics', place: 'Carthage' }).every((p) => /Carthage/.test(p.written.place)));
  assert.ok(ops.listWorks({ from: 100, to: 150 }).every((w) => w.written.year_from <= 150 && w.written.year_to >= 100));
  assert.ok(ops.places().regions.some((r) => r.name === 'North Africa'));
  assert.throws(() => ops.search({ q: 'grace', from: 'soon' }), /must be a year/);
  const names = ops.citationNames();
  assert.ok(names.works.includes('against heresies') && names.works.length > 1000);
  assert.ok(names.authors.some((a) => a.alias === 'irenaeus' && a.byDefault));
});

test('documents: a citation opens just the passage cited, with nothing marked', { skip: !haveDb && 'no fathers.sqlite' }, () => {
  const ops = loadLikeRiver();
  const d = ops.document({ ref: 'AH 3.3.2', typed: true });
  assert.equal(d.ref, 'anf01/ix.iv.iv-p2');
  assert.equal(d.title, 'Irenæus, Against Heresies 3.3.2');
  assert.equal(d.focus.length, 0);
  assert.equal(JSON.stringify(d.blocks.map((b) => b.id)), '["ix.iv.iv-p2"]');
  // Sections step by section, across chapters; Up is the chapter with this section marked.
  assert.equal(d.prev.ref, 'anf01/ix.iv.iv-p1');
  assert.equal(d.prev.title, 'Irenæus, Against Heresies 3.3.1');
  assert.equal(d.next.ref, 'anf01/ix.iv.iv-p4');
  assert.equal(d.up.ref, 'anf01/ix.iv.iv#ix.iv.iv-p2');
  assert.equal(ops.document({ ref: 'AH 3.24.2', typed: true }).next.title, 'Irenæus, Against Heresies 3.25.1');
  const p = d.blocks[0];
  assert.equal(p.label, '3.3.2');
  for (const m of p.marks) {
    if (m.type === 'note' || m.type === 'page') assert.ok(m.at >= 0 && m.at <= p.text.length);
  }
  assert.ok(p.marks.some((m) => m.type === 'note'), 'footnotes come as marks');
  assert.ok(p.marks.some((m) => m.type === 'page' && m.page === '416'), 'the page break inside the paragraph');
  // Reopening by the returned reference gives the same document.
  assert.equal(ops.document({ ref: d.ref }).title, d.title);

  // A whole chapter is the chapter, unmarked, stepping by chapter.
  const ap = ops.document({ ref: 'Justin Apology 3', typed: true });
  assert.equal(ap.ref, 'anf01/viii.ii.iii');
  assert.equal(ap.focus.length, 0);
  assert.equal(ap.next.ref, 'anf01/viii.ii.iv');
  // A chapter cited by number leaves out its heading line ('Chapter X.—…') but is still the whole
  // chapter: Previous is chapter 9, not chapter 10 again.
  const fast = ops.document({ ref: 'Tertullian on Fasting 10', typed: true });
  assert.equal(fast.ref, 'anf04/iii.ix.x');
  assert.equal(fast.prev.ref, 'anf04/iii.ix.ix');
  assert.equal(fast.next.ref, 'anf04/iii.ix.xi');
  // Chapters to chapters: each chapter's heading, then its sections.
  const r = ops.document({ ref: 'AH 3.23-3.24', typed: true });
  assert.equal(r.title, 'Irenæus, Against Heresies 3.23–3.24');
  assert.equal(r.blocks.filter((b) => b.type === 'heading').length, 2);
  assert.equal(r.blocks.filter((b) => b.type === 'paragraph').length, 10);
  assert.equal(r.next.ref, 'anf01/ix.iv.xxvi');
  assert.equal(ops.document({ ref: r.ref }).title, r.title);
  assert.equal(ops.document({ ref: 'AH 3.3.2-3', typed: true }).title, 'Irenæus, Against Heresies 3.3.2–3');
  // A chapter's link marks a part of it, but not all of it.
  assert.equal(ops.document({ ref: 'anf01/ix.iv.iv#ix.iv.iv-p2' }).focus.length, 1);
  assert.equal(ops.document({ ref: 'anf01/viii.ii.iii#viii.ii.iii-p1' }).focus.length, 0);

  // A footnote's id marks the paragraph it is in; an empty one marks nothing.
  assert.equal(JSON.stringify(ops.document({ ref: 'anf01/ix.iv.iv#ix.iv.iv-p3' }).focus), '["ix.iv.iv-p2"]');
  assert.equal(ops.document({ ref: 'anf01/ix.iv.iv#' }).focus.length, 0);
  // Reopening by the returned reference gives the same document.
  assert.equal(ops.document({ ref: d.ref }).title, d.title);
});

test('documents: sentences', { skip: !haveDb && 'no fathers.sqlite' }, () => {
  const ops = loadLikeRiver();
  const one = ops.document({ ref: 'AH 3.3.2[1]', typed: true });
  assert.equal(one.ref, 'anf01/ix.iv.iv-p2[1]');
  assert.equal(one.title, 'Irenæus, Against Heresies 3.3.2[1]');
  assert.match(one.blocks[0].text, /^Since, however, it would be very tedious.*successions of the bishops\.$/);
  assert.equal(one.next.ref, 'anf01/ix.iv.iv-p2[2]');
  assert.equal(one.prev.ref, 'anf01/ix.iv.iv-p1');
  // The page break and footnotes that fall in sentence 2 go with it, at the right place.
  const two = ops.document({ ref: 'AH 3.3.2[2]', typed: true });
  assert.match(two.blocks[0].text, /^For it is a matter of necessity/);
  for (const m of two.blocks[0].marks) if (m.at != null) assert.ok(m.at >= 0 && m.at <= two.blocks[0].text.length);
  assert.equal(two.next.ref, 'anf01/ix.iv.iv-p4');
  const range = ops.document({ ref: 'AH 3.24.1 [1-2]', typed: true });
  assert.equal(range.title, 'Irenæus, Against Heresies 3.24.1[1–2]');
  assert.equal(ops.document({ ref: range.ref }).blocks[0].text, range.blocks[0].text);
  assert.throws(() => ops.document({ ref: 'AH 3.3.2[5]', typed: true }), /has 2 sentences/);
  assert.throws(() => ops.document({ ref: 'AH 3[1]', typed: true }), /not a whole book/);
  // Ignatius: each recension counted on its own.
  const ign = ops.document({ ref: 'Ign. Smyrn. 8[1]', typed: true });
  assert.equal(JSON.stringify(ign.blocks.map((b) => b.label)), '["shorter","longer"]');
  assert.ok(ign.blocks.every((b) => /^See that ye all follow the bishop/.test(b.text)));

  const { sentences } = loadLikeRiver.require('./documents');
  const split = (t) => JSON.parse(JSON.stringify(sentences(t).map(([a, b]) => t.slice(a, b))));
  assert.deepEqual(split('2. He said this (as in Matt. v. 3. Then more). And cf. St. Paul. “Who?” He asked.'),
    ['He said this (as in Matt. v. 3. Then more).', 'And cf. St. Paul.', '“Who?”', 'He asked.']);
  assert.deepEqual(split('II. Perhaps so. Yes.'), ['Perhaps so.', 'Yes.']);

  // Scripture references become links River can open, on the words printed in the text.
  const dial = ops.document({ ref: 'Dial. 81.4' });
  const notes = dial.blocks.flatMap((b) => b.marks.filter((m) => m.type === 'note'));
  const bible = notes.flatMap((n) => n.marks.map((m) => [n.text.slice(m.start, m.end), m.ref]));
  assert.ok(bible.some(([printed, ref]) => printed === 'Isa. lxv. 17' && ref === 'Isaiah 65:17'), JSON.stringify(bible));
  // A whole book is its contents; a volume and the volume list too.
  assert.ok(ops.document({ ref: 'AH 3' }).blocks.every((b) => b.type === 'link'));
  assert.ok(ops.document({ ref: 'anf01' }).blocks.length > 5);
  assert.equal(ops.document({ ref: 'anf' }).blocks.length, 78);   // ANF 1–9, NPNF1 1–14, NPNF2 1–14, Pearse 1–3, 5, 7–23, 27–44, Archive 1, Web 1
  // A Pearse volume: named by its work, linked to tertullian.org
  const mac = ops.document({ ref: 'pearse01' });
  assert.equal(mac.title, 'Macarius Magnes, Apocriticus');
  assert.equal(mac.links[0].url, 'https://www.tertullian.org/fathers/macarius_apocriticus.htm');
});

test('documents: NPNF (Augustine), whose CCEL ids keep capitals and underscores', { skip: !haveDb && 'no fathers.sqlite' }, () => {
  const ops = loadLikeRiver();
  const d = ops.document({ ref: 'Conf. 8.12.29', typed: true });
  assert.match(d.ref, /^npnf101\/vi\.VIII\.XII-p\d+(?:~vi\.VIII\.XII-p\d+)?$/);
  assert.match(d.blocks.map((b) => b.text).join(' '), /Take up and read/i);
  const again = ops.document({ ref: d.ref });
  assert.equal(again.ref, d.ref);
  assert.ok(ops.document({ ref: 'npnf101/vi.VIII.XII' }).blocks.length > 3);
  assert.ok(ops.document({ ref: 'npnf108/ii.I_1' }).blocks.length > 3);   // Psalm I
  assert.ok(ops.document({ ref: 'npnf101' }).blocks.length > 2);
});

test('documents: several citations, separated by ;, open as one list', { skip: !haveDb && 'no fathers.sqlite' }, () => {
  const ops = loadLikeRiver();
  // A part that is only numbers continues the work before it.
  const d = ops.document({ ref: 'Clement of Alexandria, The Instructor 2.7; 3.11; Stromata 6.14', typed: true });
  assert.equal(d.title, 'Clement of Alexandria: 3 passages');
  assert.equal(JSON.stringify(d.blocks.filter((b) => b.type === 'heading').map((b) => b.text).slice(0, 2)),
    '["Clement of Alexandria, The Instructor 2.7","Clement of Alexandria, The Instructor 3.11"]');
  assert.equal(d.up, null);
  // Reopening by the returned reference gives the same list.
  assert.equal(ops.document({ ref: d.ref }).title, d.title);
  // A passage given twice is shown once; one that can't be found is a notice.
  assert.equal(ops.document({ ref: 'AH 3.3.2; AH 3.3.2' }).ref, 'anf01/ix.iv.iv-p2');
  const bad = ops.document({ ref: 'AH 3.3.2; AH 3.99.1' });
  assert.equal(bad.title, 'Irenæus: 1 passage');
  assert.match(bad.notices[0], /^AH 3\.99\.1: .*no such passage/);
  assert.throws(() => ops.document({ ref: 'AH 3.98.1; AH 3.99.1' }), /no such passage/);
  // Typed words that aren't citations are still left to River.
  assert.equal(ops.document({ ref: 'love; grace', typed: true }), null);
});

test('documents: typed text that is not a citation is left to River',{ skip: !haveDb && 'no fathers.sqlite' }, () => {
  const ops = loadLikeRiver();
  for (const ref of ['love 1', 'Apology', 'faith hope', 'grace 3']) assert.equal(ops.document({ ref, typed: true }), null, ref);
  // Recognized, but no such passage: an error to show, not a silent fallback.
  assert.throws(() => ops.document({ ref: 'AH 3.99.1', typed: true }), /no such passage/);
  assert.throws(() => ops.document({ ref: 'anf01/no.such.part' }), /has no part/);
});

test('searchDocuments: results River can open', { skip: !haveDb && 'no fathers.sqlite' }, () => {
  const ops = loadLikeRiver();
  const { results } = ops.searchDocuments({ q: 'succession of bishops', limit: 20 });
  assert.ok(results.length > 2);
  for (const r of results) {
    assert.match(r.ref, /^(?:anf|npnf[12]|pearse|archive)\d\d\/[A-Za-z0-9._]+#/);
    assert.ok(r.title && r.snippet && r.detail);
    // The hit's paragraph is marked, unless it is all of its chapter.
    const doc = ops.document({ ref: r.ref });
    assert.ok(doc.focus.length === 1 || doc.blocks.filter((b) => b.type === 'paragraph').length === 1, r.ref);
  }
});

test('scriptureByKey agrees with scripture()', { skip: !haveDb && 'no fathers.sqlite' }, () => {
  const { Fathers } = require('../fathers-queries');
  const f = new Fathers(new Database(DB_PATH, { readonly: true }), { links: require('../../links.json') });
  const a = f.scripture('Romans 8:28', { directOnly: true });
  const b = f.scriptureByKey('ROM', 8028, 8028, { directOnly: true });
  assert.equal(a.count, b.count);
  assert.deepEqual(a.citations.map((c) => c.link).sort(), b.citations.map((c) => c.link).sort());
  assert.ok(f.scriptureByKey('Romans', 8028, 8028).error);
  const capped = f.scriptureByKey('MAT', 5001, 5999, { limit: 10 });
  assert.equal(capped.count, 10);
  assert.equal(capped.truncated, true);
});

// The built module through River's own sandbox (module-host.js): proves server.js and everything it
// requires run in QuickJS, with nothing but the packed files and a read-only database.
const RIVER_DIR = process.env.RIVER_DIR;
const DIST = path.join(ROOT, 'dist');
test('dist/fathers runs in River\'s sandbox, in a process of its own', {
  skip: !RIVER_DIR ? 'set RIVER_DIR to a river-bible checkout to run' :
        !fs.existsSync(path.join(DIST, 'fathers', 'manifest.json')) ? 'run ../build_river_module.sh --no-archive first' : false,
}, async () => {
  const { createModuleHost } = require(path.join(path.resolve(RIVER_DIR), 'module-host.js'));
  const quiet = { log() {}, warn() {}, error() {} };
  const host = await createModuleHost({ dirs: [DIST], log: quiet });   // its own process, as in River
  try {
    for (let i = 0; i < 200 && host.list()[0].status === 'starting'; i++) await new Promise((r) => setTimeout(r, 50));
    const [m] = host.list();
    assert.equal(m.id, 'fathers');
    assert.equal(m.status, 'ready', m.error);
    assert.equal(m.version, require('../package.json').version);
    const r = await host.call('fathers', 'forPassage', { usfm: 'PSA', chapter: 22, fromVerse: 1, toVerse: 1 });
    assert.ok(r.count > 0);
    assert.equal((await host.call('fathers', 'verify', { quote: 'it is a matter of necessity that every Church should agree with this Church' })).status, 'exact');
    const doc = await host.call('fathers', 'document', { ref: 'AH 3.3.2', typed: true });
    assert.equal(doc.title, 'Irenæus, Against Heresies 3.3.2');
    assert.ok((await host.call('fathers', 'searchDocuments', { q: 'apostolical tradition' })).results.length > 0);
    assert.ok(m.contributes.documents && m.contributes.search, 'River sees the document and search contributions');
    const ui = host.getUi('fathers');
    assert.match(ui.script, /river\.onContext/);
  } finally {
    host.close();
  }
});
