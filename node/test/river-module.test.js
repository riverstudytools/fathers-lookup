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
  for (const f of ['river/server.js', 'node/fathers-queries.js']) {
    const code = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\bprocess\.|\bBuffer\b|\bsetTimeout\b|\bsetInterval\b|\bfetch\(|require\(['"](?!\.\/)/, f);
  }
});

test('ops work with only what the sandbox provides', { skip: !haveDb && 'no fathers.sqlite' }, () => {
  const ops = loadLikeRiver();
  assert.deepEqual(Object.keys(ops).sort(), ['forPassage', 'listWorks', 'resolve', 'search', 'verify']);

  const verse = ops.forPassage({ usfm: 'JHN', chapter: 1, fromVerse: 14, toVerse: 14, directOnly: true });
  assert.ok(verse.count > 10);
  for (const c of verse.citations) {
    assert.ok(c.start_key <= 1014 && c.end_key >= 1014, 'every citation covers John 1:14');
    assert.match(c.scan_url, /^https:\/\/ccel\.org\//);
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
    const ui = host.getUi('fathers');
    assert.match(ui.script, /river\.onContext/);
  } finally {
    host.close();
  }
});
