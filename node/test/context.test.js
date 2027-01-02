'use strict';
// When and where the works were written (work_context.json): the fields results carry, and the date and place filters.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Fathers, yearsLabel } = require('../fathers-queries');
const { openDb } = require('../open-db');

const db = openDb(path.join(__dirname, '..', '..', 'fathers.sqlite'));
const f = new Fathers(db, { links: require('../../links.json') });

test('year labels', () => {
  assert.equal(yearsLabel(180, 189), '180–189');
  assert.equal(yearsLabel(325, 325), '325');
  assert.equal(yearsLabel(-150, 200), '150 BC–AD 200');
  assert.equal(yearsLabel(-200, -150), '200 BC–150 BC');
});

test('every work the lists show has a date', () => {
  const undated = f.listWorks().filter((w) => !w.written || w.written.year_from == null);
  assert.deepEqual(undated.map((w) => `${w.vol_id}/${w.slug}`), []);
});

test('results say when and where the work was written', () => {
  const ah = f.resolve('AH 3.3.2').passages[0].written;
  assert.deepEqual(ah, { years: '180–189', year_from: 180, year_to: 189, place: 'Lyons', region: 'Gaul' });
  const conf = f.resolve('Conf. 8.12.29').passages[0].written;
  assert.equal(conf.years, '397–401');
  assert.equal(conf.place, 'Hippo');
  // a proposed place, with the doubt marked
  const phil = f.listWorks().find((w) => w.slug === 'homilies-on-philippians').written;
  assert.equal(phil.place_uncertain, true);
  assert.match(phil.place, /Antioch; Constantinople/);
  // the Didache: disputed date and place
  const did = f.listWorks().find((w) => w.slug === 'the-teaching-of-the-twelve-apostles').written;
  assert.ok(did.date_uncertain && did.place_uncertain);
  // a Scripture citation carries it too
  assert.ok(f.scripture('John 1:14', { limit: 5 }).citations.every((c) => c.written && c.written.years));
});

test('search by date keeps to works written in those years', () => {
  const r = f.search('grace free will', { from: 400, to: 450, limit: 20 });
  assert.ok(r.length > 0);
  for (const p of r) assert.ok(p.written.year_to >= 400 && p.written.year_from <= 450, `${p.citation} ${p.written.years}`);
  const early = f.search('grace', { to: 200, limit: 20 });
  for (const p of early) assert.ok(p.written.year_from <= 200, p.citation);
  assert.match(f.search('grace', { from: 500, to: 400 }).error, /after/);
  assert.match(f.search('grace', { from: 'soon' }).error, /year/);
});

test('search by place matches the place or the region, accents and case ignored', () => {
  const africa = f.search('baptism heretics', { place: 'north africa', limit: 20 });
  assert.ok(africa.length > 0 && africa.every((p) => /North Africa/.test(p.written.region)));
  const carthage = f.search('baptism heretics', { place: 'Carthage', limit: 20 });
  assert.ok(carthage.length > 0 && carthage.every((p) => /Carthage/.test(p.written.place)));
  assert.ok(f.listWorks({ place: 'lerins' }).some((w) => w.slug === 'commonitory'));
  // a place only proposed is left out when asked
  const rome = f.listWorks({ place: 'Rome' }).map((w) => w.slug);
  const romeSure = f.listWorks({ place: 'Rome', placeCertain: true }).map((w) => w.slug);
  assert.ok(rome.includes('muratorian-fragment') && !romeSure.includes('muratorian-fragment'));
  assert.ok(romeSure.includes('the-first-apology'));
});

test('date and place together, with the era', () => {
  const w = f.listWorks({ place: 'Egypt', to: 300, era: 'ANF' });
  assert.ok(w.some((x) => x.author === 'Clement of Alexandria'));
  assert.ok(w.every((x) => x.written.year_from <= 300 && /Egypt/.test(x.written.region)));
  const count = (o) => f.scripture('John 1:14', { limit: 3000, ...o }).count;
  assert.ok(count({ place: 'Italy' }) > 0 && count({ place: 'Italy' }) < count({}));
});

test('the places list names the regions with their works', () => {
  const p = f.places();
  const names = p.regions.map((r) => r.name);
  for (const r of ['North Africa', 'Egypt', 'Asia Minor', 'Italy', 'Gaul', 'Syria', 'Constantinople']) assert.ok(names.includes(r), r);
  assert.ok(p.places.some((x) => x.name === 'Carthage' && x.works > 10));
});
