'use strict';
// The two eras: the writers before the Council of Nicaea (ANF) and from it on (NPNF), as volumes.era records them.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Fathers, eraKey } = require('../fathers-queries');
const { openDb } = require('../open-db');

const db = openDb(path.join(__dirname, '..', '..', 'fathers.sqlite'));
const links = require('../../links.json');
const f = new Fathers(db, { links });
const eraOfVol = new Map(f.q('SELECT vol_id, era FROM {p}volumes').all().map((r) => [r.vol_id, r.era]));
// a result's era, from the volume its citation names: '(ANF 1:489)', '(NPNF2 4:461)', '(Robinson 1920:70)'
const ANF_CITE = /\((ANF \d+|Robinson 1920|Lewis 1911|Burkitt 1906|Pearse 2006):/;
const eraOfCite = (c) => (ANF_CITE.test(c) ? 'ANF' : 'NPNF');

test('every volume has an era; ANF is the ANF series plus the earlier extra translations', () => {
  const anf = [...eraOfVol].filter(([, e]) => e === 'ANF').map(([v]) => v).sort();
  assert.deepEqual(anf, ['anf01', 'anf02', 'anf03', 'anf04', 'anf05', 'anf06', 'anf07', 'anf08', 'anf09',
    'pearse07', 'pearse08', 'pearse11', 'pearse12']);
  for (const [v, e] of eraOfVol) assert.ok(e === 'ANF' || e === 'NPNF', `${v}: ${e}`);
});

test('era names', () => {
  assert.equal(eraKey('anf'), 'ANF');
  assert.equal(eraKey('Ante-Nicene'), 'ANF');
  assert.equal(eraKey('NPNF'), 'NPNF');
  assert.equal(eraKey('post-Nicene'), 'NPNF');
  assert.equal(eraKey('all'), null);
  assert.equal(eraKey(undefined), null);
  assert.equal(eraKey('medieval'), undefined);
  assert.throws(() => new Fathers(db, { links, era: 'medieval' }), /unknown era/);
});

test('search keeps to the era asked for', () => {
  const q = 'glory of God living man';
  const all = f.search(q, { limit: 20 });
  assert.ok(all.some((p) => eraOfCite(p.citation) === 'ANF') && all.some((p) => eraOfCite(p.citation) === 'NPNF'));
  for (const era of ['ANF', 'NPNF']) {
    const r = f.search(q, { limit: 20, era });
    assert.ok(r.length > 0);
    for (const p of r) assert.equal(eraOfCite(p.citation), era, p.citation);
  }
  assert.match(f.search(q, { era: 'medieval' }).error, /unknown era/);
  // 'all' is both, even on an instance limited to one
  const anfOnly = new Fathers(db, { links, era: 'ANF' });
  assert.ok(anfOnly.search(q, { limit: 20 }).every((p) => eraOfCite(p.citation) === 'ANF'));
  assert.ok(anfOnly.search(q, { limit: 20, era: 'all' }).some((p) => eraOfCite(p.citation) === 'NPNF'));
});

test('verify_quote finds a quotation only in its own era', () => {
  const irenaeus = 'every Church should agree with this Church, on account of its pre-eminent authority';
  assert.equal(f.verify(irenaeus, { era: 'ANF' }).status, 'exact');
  assert.notEqual(f.verify(irenaeus, { era: 'NPNF' }).status, 'exact');
  const augustine = 'Great art Thou, O Lord, and greatly to be praised';
  assert.equal(f.verify(augustine, { era: 'NPNF' }).status, 'exact');
  assert.notEqual(f.verify(augustine, { era: 'ANF' }).status, 'exact');
  assert.equal(f.verify(irenaeus, { era: 'x' }).status, 'error');
});

test('Scripture citations and the work list split between the eras', () => {
  const count = (era) => f.scripture('John 1:14', { era, limit: 3000 }).count;
  assert.equal(count('ANF') + count('NPNF'), count());
  for (const c of f.scripture('John 1:14', { era: 'ANF', limit: 3000 }).citations) assert.match(c.citation, ANF_CITE);
  const works = (era) => f.listWorks({ era }).length;
  assert.equal(works('ANF') + works('NPNF'), works());
  assert.equal(f.importedVolumes({ era: 'ANF' }).length, 13);
  assert.ok(f.listWorks({ era: 'NPNF' }).some((w) => w.author === 'Augustine'));
  assert.ok(!f.listWorks({ era: 'ANF' }).some((w) => w.author === 'Augustine'));
});

test('a citation is looked up in either era, whatever the instance is limited to', () => {
  const anfOnly = new Fathers(db, { links, era: 'ANF' });
  assert.equal(anfOnly.resolve('Conf. 8.12.29').work.author, 'Augustine');
});
