'use strict';
// River Bible module: server side. Runs in River's sandbox (QuickJS, no Node APIs), with
// fathers.sqlite opened read-only as the database "main". See River's modules/README.md.
//
// build_river_module.sh packs fathers-queries.js and links.json next to this file.

const { Fathers } = require('./fathers-queries');
const { FatherDocuments } = require('./documents');
const links = require('./links.json');

const fathers = new Fathers(river.db('main'), { links });
const documents = new FatherDocuments(fathers);

function fail(message, statusCode) {
  const e = new Error(message);
  e.statusCode = statusCode || 400;
  throw e;
}

function whole(v, name, min, max) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${name} must be a whole number from ${min} to ${max}`);
  return n;
}

function text(v, name, maxLen) {
  if (typeof v !== 'string' || !v.trim()) fail(`missing ${name}`);
  if (v.length > maxLen) fail(`${name} is too long (at most ${maxLen} characters)`);
  return v.trim();
}

// the era the pane's checkboxes chose: 'ANF' (before the Council of Nicaea), 'NPNF' (from Nicaea on), or both (left out)
function era(v) {
  if (v == null || v === '' || v === 'all') return undefined;
  if (v === 'ANF' || v === 'NPNF') return v;
  fail(`era must be ANF or NPNF, not '${v}'`);
}

// the pane's date and place filter: from/to (years, BC negative), place (a place or region), placeCertain
function whenWhere(a) {
  const out = {};
  for (const k of ['from', 'to']) {
    if (a[k] == null || a[k] === '') continue;
    out[k] = Number(a[k]);
    if (!Number.isInteger(out[k]) || out[k] < -1000 || out[k] > 2000) fail(`${k} must be a year, such as 180 (BC negative)`);
  }
  if (a.place != null && a.place !== '') out.place = text(a.place, 'place', 100);
  if (a.placeCertain) out.placeCertain = true;
  return out;
}

exports.ops = {
  /**
   * Every place in the Fathers that cites a Bible passage, in standard (English/MT) numbering.
   *   { usfm: 'JHN', chapter: 1, fromVerse: 14, toVerse: 14 }   one verse or a range
   *   { usfm: 'JHN', chapter: 1 }                                the whole chapter
   *   toChapter        for a range that runs into a later chapter
   *   directOnly       leave out "compare" notes and mentions in editors' remarks
   *   era              'ANF' or 'NPNF' for one era only (default both)
   *   from, to         only works written in these years (a work counts if its date range reaches them)
   *   place            only works written in this place or region ('Carthage', 'North Africa')
   *   placeCertain     with place: leave out works whose place is only proposed
   *   limit            most citations (default 300, at most 3000); `truncated` says if there were more
   * Citations come in verse order for a range, and in the order of the volumes for one verse.
   */
  forPassage(a) {
    a = a || {};
    if (a.usfm == null || a.usfm === '') fail('missing book: give its USFM code, such as JHN');
    const usfm = String(a.usfm).toUpperCase();
    if (!/^[1-4A-Z][A-Z0-9]{2}$/.test(usfm)) fail(`'${a.usfm}' is not a USFM book code (such as JHN or 1CO)`);
    const chapter = whole(a.chapter, 'chapter', 1, 999);
    const toChapter = a.toChapter == null ? chapter : whole(a.toChapter, 'toChapter', chapter, 999);
    const fromVerse = a.fromVerse == null ? 0 : whole(a.fromVerse, 'fromVerse', 0, 999);
    const toVerse = a.toVerse == null ? (a.fromVerse == null || toChapter !== chapter ? 999 : fromVerse)
                                      : whole(a.toVerse, 'toVerse', 0, 999);
    const lo = chapter * 1000 + fromVerse;
    const hi = toChapter * 1000 + toVerse;
    if (hi < lo) fail('the range runs backwards');
    const limit = a.limit == null ? 300 : whole(a.limit, 'limit', 1, 3000);
    const r = fathers.scriptureByKey(usfm, lo, hi, { directOnly: !!a.directOnly, byVerse: lo !== hi, limit, era: era(a.era), ...whenWhere(a) });
    if (r.error) fail(r.error);
    return {
      usfm, lo, hi,
      count: r.count,
      truncated: r.truncated,
      citations: r.citations,
      link_note: fathers.targetWarning || undefined,
    };
  },

  /** A reference such as 'AH 3.3.2', 'Irenaeus, Against Heresies III.iii.2' or 'ANF 1:415'. */
  resolve(a) {
    a = a || {};
    const ref = text(a.ref, 'reference', 300);
    const opts = {};
    if (a.recension === 'shorter' || a.recension === 'longer' || a.recension === 'both') opts.recension = a.recension;
    if (a.maxChars != null) opts.maxChars = whole(a.maxChars, 'maxChars', 1000, 200000);
    return fathers.resolve(ref, opts);
  },

  /** Full-text search: every word must occur; case and diacritics are ignored. era, from, to, place: as for forPassage. */
  search(a) {
    a = a || {};
    const q = text(a.q, 'search words', 500);
    const opts = { limit: a.limit == null ? 25 : whole(a.limit, 'limit', 1, 100) };
    if (typeof a.author === 'string' && a.author.trim()) opts.author = a.author.trim();
    if (typeof a.work === 'string' && a.work.trim()) opts.work = a.work.trim();
    if (a.includeNotes) opts.includeNotes = true;
    opts.era = era(a.era);
    Object.assign(opts, whenWhere(a));
    const r = fathers.search(q, opts);
    if (r && r.error) fail(r.error);
    return r;
  },

  /** Is this quotation in ANF? status exact | close | loose | not_found, with where it is. era, from, to, place: as for forPassage. */
  verify(a) {
    a = a || {};
    const quote = text(a.quote, 'quotation', 5000);
    return fathers.verify(quote, { includeNotes: !!a.includeNotes, era: era(a.era), ...whenWhere(a) });
  },

  /** Work and author names a citation may use, for finding citations in running text. */
  citationNames() {
    return fathers.citationNames();
  },

  /** Every work (of one era, given era), with its pages, common abbreviations and any authorship caution. */
  listWorks(a) {
    a = a || {};
    const r = fathers.listWorks({ era: era(a.era), ...whenWhere(a) });
    if (r && r.error) fail(r.error);
    return r;
  },

  /** The regions and places the works were written in, with how many works each: for the place filter. */
  places() {
    return fathers.places();
  },

  /**
   * A document River shows in a reader tab (manifest: contributes.documents): a chapter or other
   * part of a volume, with its footnotes, Scripture references and printed page numbers.
   *   { ref: 'anf01/ix.iv.iv' }        a part, as this op returned it before
   *   { ref: 'AH 3.3.2' }              a citation: the part it is in, with the cited paragraphs marked
   *   { ref: '…', typed: true }        typed into River's address bar: null if it isn't a citation
   */
  document(a) {
    a = a || {};
    const ref = text(a.ref, 'reference', 4000);   // long enough for a list: 'AH 3.3.2; 3.4.1; …'
    return documents.open(ref, !!a.typed);
  },

  /** Full-text search for River's search box (manifest: contributes.search). */
  searchDocuments(a) {
    a = a || {};
    const q = text(a.q, 'search words', 500);
    const limit = a.limit == null ? 50 : whole(a.limit, 'limit', 1, 100);
    return documents.search(q, limit);
  },
};
