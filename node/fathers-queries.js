'use strict';
/**
 * fathers-queries.js — lookups against fathers.sqlite (built by import_ccel_thml.py).
 *
 * Shared by the MCP server and (later) River Bible. Works on its own database handle or on a
 * database ATTACHed to River Bible's main one:
 *
 *   const Database = require('better-sqlite3');
 *   const { Fathers } = require('./fathers-queries');
 *   const f = new Fathers(new Database('fathers.sqlite', { readonly: true }), { links });
 *   // or, inside River Bible:  db.exec("ATTACH 'fathers.sqlite' AS fathers");
 *   //                          const f = new Fathers(db, { schema: 'fathers', links });
 *
 *   f.resolve('Irenaeus, Adv. Haer. III.iii.2')      // a reference, 'ANF 1:415' or 'NPNF1 2:398'
 *   f.search('apostolical tradition', { author: 'Irenaeus' })
 *   f.verify('it is a matter of necessity that every Church should agree with this Church')
 *   f.scripture('John 1:14', { directOnly: true })
 *   f.scriptureByKey('JHN', 1014, 1014, { byVerse: true })   // River Bible's form
 *
 * Every result carries the printed page(s), a link to CCEL's scan of each page, and a link to
 * the passage on the configured site (CCEL or earlychristianbible.org; see links.json).
 */

// ------------------------------------------------------------------ text helpers

const LIG = { 'æ': 'ae', 'Æ': 'ae', 'œ': 'oe', 'Œ': 'oe', 'ς': 'σ' };

/** Normalize one char the way the importer's text_search column is built. */
function normChar(ch) {
  if (LIG[ch]) return LIG[ch];
  return ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function norm(s) {
  let out = '';
  for (const ch of s) out += normChar(ch);
  return out;
}

/** Normalized string plus a map from each normalized index to the original index. */
function normWithMap(s) {
  let out = '';
  const map = [];
  let i = 0;
  for (const ch of s) {
    const n = normChar(ch);
    for (let k = 0; k < n.length; k++) map.push(i);
    out += n;
    i += ch.length;
  }
  map.push(s.length);
  return { s: out, map };
}

const WORD_RE = /[\p{L}\p{N}]+/gu;

function words(s) {
  return norm(s).match(WORD_RE) || [];
}

/** Tokens of a paragraph with their original-text offsets. */
function tokensWithOffsets(text) {
  const { s, map } = normWithMap(text);
  const out = [];
  for (const m of s.matchAll(WORD_RE)) {
    out.push({ w: m[0], start: map[m.index], end: map[m.index + m[0].length] });
  }
  return out;
}

function aliasNorm(s) {
  return norm(s).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const ROMAN = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
function roman(s) {
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  s = s.toLowerCase();
  if (!/^[ivxlc]+$/.test(s)) return null;
  let t = 0;
  for (let k = 0; k < s.length; k++) {
    const v = ROMAN[s[k]];
    const nx = ROMAN[s[k + 1]];
    t += nx && nx > v ? -v : v;
  }
  return t;
}

// Archaic and spelling variants that should not count against a quotation's accuracy.
const CANON = {
  hath: 'has', doth: 'does', hast: 'have', dost: 'do', saith: 'says', sayeth: 'says', ye: 'you', thee: 'you',
  thou: 'you', thy: 'your', thine: 'your', unto: 'to', shew: 'show', shewed: 'showed', shewn: 'shown',
  spake: 'spoke', art: 'are', wilt: 'will', shalt: 'shall', canst: 'can', didst: 'did', wast: 'was',
  saviour: 'savior', honour: 'honor', labour: 'labor', favour: 'favor', judgement: 'judgment',
  colour: 'color', behaviour: 'behavior', neighbour: 'neighbor', catholick: 'catholic',
};
const canon = (w) => CANON[w] || w;

const WHOLE_WORK_MAX = 120;
const SHORT_NUMBERED_MAX = 8;   // paragraphs: a numbered work this short (the Muratorian Fragment, 5) is given whole when cited by title alone
// other numberings of a work's chapters (chapter_numbers.scheme), as notes name them
const NUMBERINGS = {
  ben: { name: 'Benedictine', unit: 'Sermon', cited: 'Serm.', edNote: '' },
  lxx: { name: 'Greek and Latin', unit: 'Psalm', cited: 'En. Ps.', edNote: ' (numbered as in the English Bible)' },
};   // paragraphs: an unnumbered work up to this size is returned whole for its title alone
const STOP = new Set(('the of and to a in that is for it as was with be by on not he his which this are or from ' +
  'but have an they their at all who we him so them were had been has i you ye our us your my me if one there ' +
  'what when into also no its would should shall will may then than these those such do does did unto upon thou thee').split(' '));

// ------------------------------------------------------------------ Bible references

const BIBLE_BOOKS = {
  GEN: 'genesis|gen|gn|ge', EXO: 'exodus|exod|exo|ex', LEV: 'leviticus|lev|lv', NUM: 'numbers|num|nm|nb',
  DEU: 'deuteronomy|deut|deu|dt', JOS: 'joshua|josh|jos', JDG: 'judges|judg|jdg|jg', RUT: 'ruth|ru|rth',
  '1SA': '1 samuel|1 sam|1 sa|1 kingdoms|i samuel|i sam', '2SA': '2 samuel|2 sam|2 sa|2 kingdoms|ii samuel|ii sam',
  '1KI': '1 kings|1 kgs|1 ki|3 kingdoms|i kings|i kgs', '2KI': '2 kings|2 kgs|2 ki|4 kingdoms|ii kings|ii kgs',
  '1CH': '1 chronicles|1 chron|1 chr|1 ch|i chronicles|i chron', '2CH': '2 chronicles|2 chron|2 chr|2 ch|ii chronicles|ii chron',
  EZR: 'ezra|ezr', NEH: 'nehemiah|neh', EST: 'esther|esth|est', JOB: 'job|jb', PSA: 'psalms|psalm|ps|pss|psa',
  PRO: 'proverbs|prov|pro|prv|pr', ECC: 'ecclesiastes|eccl|ecc|eccles|qoh|qoheleth',
  SNG: 'song of songs|song of solomon|song|canticles|cant|sng|song of sol', ISA: 'isaiah|isa|is', JER: 'jeremiah|jer',
  LAM: 'lamentations|lam', EZK: 'ezekiel|ezek|ezk', DAN: 'daniel|dan|dn', HOS: 'hosea|hos', JOL: 'joel|jl',
  AMO: 'amos|am', OBA: 'obadiah|obad|ob', JON: 'jonah|jon', MIC: 'micah|mic', NAM: 'nahum|nah',
  HAB: 'habakkuk|hab', ZEP: 'zephaniah|zeph|zep', HAG: 'haggai|hag', ZEC: 'zechariah|zech|zec', MAL: 'malachi|mal',
  TOB: 'tobit|tob', JDT: 'judith|jdt', WIS: 'wisdom of solomon|wisdom|wis', SIR: 'sirach|ecclesiasticus|sir|ecclus',
  BAR: 'baruch|bar', SUS: 'susanna|sus', BEL: 'bel and the dragon|bel', '1MA': '1 maccabees|1 macc|i maccabees',
  '2MA': '2 maccabees|2 macc|ii maccabees',
  // the Vulgate's 3 and 4 Esdras are 1 and 2 Esdras; 4 Ezra is 2 Esdras 3–14, numbered alike
  '1ES': '1 esdras|1 esd|1 esdr|i esdras|i esd|3 esdras|3 esd|iii esdras',
  '2ES': '2 esdras|2 esd|2 esdr|ii esdras|ii esd|4 esdras|4 esd|iv esdras|4 ezra|iv ezra',
  MAT: 'matthew|matt|mat|mt', MRK: 'mark|mk|mrk|mar', LUK: 'luke|lk|luk', JHN: 'john|jn|jhn|joh',
  ACT: 'acts|act|ac', ROM: 'romans|rom|ro', '1CO': '1 corinthians|1 cor|1 co|i corinthians|i cor',
  '2CO': '2 corinthians|2 cor|2 co|ii corinthians|ii cor', GAL: 'galatians|gal', EPH: 'ephesians|eph',
  PHP: 'philippians|phil|php', COL: 'colossians|col', '1TH': '1 thessalonians|1 thess|1 th|i thess',
  '2TH': '2 thessalonians|2 thess|2 th|ii thess', '1TI': '1 timothy|1 tim|1 ti|i tim', '2TI': '2 timothy|2 tim|2 ti|ii tim',
  TIT: 'titus|tit', PHM: 'philemon|phlm|phm|philem', HEB: 'hebrews|heb', JAS: 'james|jas|jam',
  '1PE': '1 peter|1 pet|1 pe|i pet', '2PE': '2 peter|2 pet|2 pe|ii pet', '1JN': '1 john|1 jn|1 jo|i john',
  '2JN': '2 john|2 jn|2 jo|ii john', '3JN': '3 john|3 jn|3 jo|iii john', JUD: 'jude|jud', REV: 'revelation|rev|apocalypse|apoc|rv',
};
const BIBLE_NAMES = {};
for (const [code, names] of Object.entries(BIBLE_BOOKS)) for (const n of names.split('|')) BIBLE_NAMES[n] = code;

/** 'John 1:14' -> {book:'JHN', lo:1014, hi:1014}; 'Ps 22' -> whole chapter; 'Matt 5:3-7:27' -> cross-chapter. */
function parseBibleRef(ref) {
  const m = /^\s*((?:[1-4]|i{1,3}|iv)?\s*[a-z][a-z .]*?)\.?\s+(\d+)(?:\s*[:.,]\s*(\d+))?(?:\s*[-–]\s*(\d+)(?:\s*[:.]\s*(\d+))?)?\s*$/i.exec(ref);
  if (!m) return null;
  const name = m[1].toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim().replace(/^([1-4]|i{1,3}|iv)\s*/, '$1 ');
  const book = BIBLE_NAMES[name];
  if (!book) return null;
  const c1 = +m[2];
  if (m[3] === undefined) {
    const c2 = m[4] ? +m[4] : c1;
    return { book, lo: c1 * 1000, hi: c2 * 1000 + 999 };
  }
  const v1 = +m[3];
  let hi = c1 * 1000 + v1;
  if (m[4] && m[5]) hi = +m[4] * 1000 + +m[5];
  else if (m[4]) hi = c1 * 1000 + +m[4];
  return { book, lo: c1 * 1000 + v1, hi };
}

// ------------------------------------------------------------------ citation parsing

const SERIES_ORDER = ['ANF', 'NPNF1', 'NPNF2', 'Pearse', 'Archive', 'Web'];
// series cited by their volumes' labels ('Freese 1920:126'), not by number: Roger Pearse's Additional Texts (tertullian.org),
// books scanned at archive.org, and texts transcribed on other websites
const LABELED = new Set(['Pearse', 'Archive', 'Web']);
/** 'https://www.lectionarycentral.com/GregoryMoralia/Book01.html' -> 'lectionarycentral.com' */
function siteName(url) {
  const m = /^https?:\/\/(?:www\.)?([^/:]+)/i.exec(url || '');
  return m ? m[1] : 'the web';
}
const SERIES_RE = /^\s*(ANF|NPNF\s*[12]?)\s*([IVXLC]+|\d+)\s*[:.,]\s*(?:pp?\.?\s*)?([ivxlc]+|\d+)(?:\s*[-–]\s*(\d+))?\s*$/i;
const CLAIMED_PAGE_RE = /[([]\s*(ANF|NPNF\s*[12]?)\s*([IVXLC]+|\d+)\s*[:.,]\s*(?:pp?\.?\s*)?([ivxlc]+|\d+)(?:\s*[-–]\s*(\d+))?\s*[)\]]\s*$/i;
// words that may sit between a title and its numbers: 'ch. 3', 'book III', 'sect. 2', '§ 4'
const NOISE = new Set(['ch', 'chap', 'chapter', 'chapters', 'cap', 'capp', 'c', 'cc', 'sec', 'sect', 'section', 'sections',
  'book', 'bk', 'lib', 'liber', 'para', 'par', 'paragraph', 'no', 'n', 'nr', 'and', 'p']);
const PREFACE = new Set(['pref', 'praef', 'praefatio', 'preface', 'prooem', 'prol', 'prologue']);
const FILLER = ['saint', 'st', 'letter', 'epistle', 'epistola', 'ep', 'to', 'the', 'ad', 'of'];
const SEP_WORDS = /\s+(?:and|ff|f|etc)\.?\s*$/i;

// the two eras a search can be limited to: written before the Council of Nicaea (325), or after it
const ERAS = ['ANF', 'NPNF'];
/** 'anf', 'ante-nicene', 'NPNF', 'post' -> 'ANF' / 'NPNF'; '', 'all', 'both', null -> null (both eras); else undefined */
function eraKey(e) {
  if (e == null) return null;
  const k = String(e).trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (!k || k === 'all' || k === 'both') return null;
  if (k === 'anf' || k === 'ante' || k === 'antenicene') return 'ANF';
  if (k === 'npnf' || k === 'post' || k === 'nicene' || k === 'postnicene' || k === 'niceneandpostnicene') return 'NPNF';
  return undefined;
}

/** 180 -> '180', -150 -> '150 BC'; a range [a, b] -> '180–189', '150 BC–AD 200' */
function yearsLabel(a, b) {
  const y = (n, ad) => (n < 0 ? `${-n} BC` : `${ad ? 'AD ' : ''}${n}`);
  if (a === b) return y(a);
  return `${y(a)}–${y(b, a < 0 && b > 0)}`;
}

function seriesKey(s) {
  s = s.replace(/\s+/g, '').toUpperCase();
  return s === 'NPNF' ? 'NPNF1' : s;
}

class Fathers {
  /**
   * @param db      better-sqlite3 Database
   * @param opts.schema  name of an ATTACHed database holding the fathers tables (optional)
   * @param opts.links   parsed links.json
   * @param opts.target  link target name (default: links.default)
   * @param opts.era     'ANF' or 'NPNF': search, quotation checks, Scripture citations and the work list cover only
   *                     that era unless a call names another (a citation is still looked up wherever it is)
   */
  constructor(db, opts = {}) {
    this.db = db;
    this.p = opts.schema ? `${opts.schema}.` : '';
    this.links = opts.links || { default: 'ccel', targets: { ccel: { enabled: true, passage: '{ccel_base}/{vol}.{div_id}.html', citation: '{ccel_base}/{vol}.{div_id}.html#fna_{note_id}' } } };
    this.setTarget(opts.target);
    this._stmts = new Map();
    this._volCache = new Map();
    this._pageOrd = new Map();
    this._authorAliases = null;
    this._workAliases = null;
    const era = eraKey(opts.era);
    if (era === undefined) throw new Error(`unknown era '${opts.era}'; give ANF or NPNF`);
    this.era = era;
    this._hasEra = null;
  }

  /**
   * The era a call is limited to: its own opts.era ('ANF', 'NPNF', or 'all' for both), else the instance's.
   * @returns 'ANF' | 'NPNF' | null, or { error } for a name it doesn't know
   */
  eraOf(opts = {}) {
    if (opts.era === undefined) return this.era;
    const e = eraKey(opts.era);
    return e === undefined ? { error: `unknown era '${opts.era}': give ANF (before the Council of Nicaea), NPNF (after it) or all` } : e;
  }

  /** Every work's date and place (work_context, from work_context.json), by work_id. */
  contexts() {
    if (!this._contexts) {
      this._contexts = new Map();
      const has = this.q("SELECT 1 FROM {p}sqlite_master WHERE type='table' AND name='work_context'").get();
      if (has) for (const r of this.q('SELECT * FROM {p}work_context').all()) this._contexts.set(r.work_id, r);
    }
    return this._contexts;
  }

  /**
   * When and where a work was written, roughly: { years: '180–189', year_from, year_to, date_uncertain?,
   * place: 'Lyons', region: 'Gaul', place_uncertain?, note? }, or null if nothing is recorded.
   */
  written(workId) {
    const c = workId == null ? null : this.contexts().get(workId);
    if (!c) return null;
    const out = {};
    if (c.year_from != null) {
      out.years = yearsLabel(c.year_from, c.year_to);
      out.year_from = c.year_from;
      out.year_to = c.year_to;
      if (c.date_uncertain) out.date_uncertain = true;
    }
    if (c.place) {
      out.place = c.place;
      out.region = c.region;
      if (c.place_uncertain) out.place_uncertain = true;
    }
    if (c.note) out.note = c.note;
    return out;
  }

  /**
   * The works a date or place filter lets through, as a Set of work_ids; null when opts set no filter.
   *   opts.from, opts.to   years (BC negative): works whose date range overlaps them (works with no date drop out)
   *   opts.place           a place or region, matched inside either ('Carthage', 'North Africa', 'egypt');
   *                        a work with several proposed places matches each
   *   opts.dateCertain     with from/to: leave out works whose dating is disputed
   *   opts.placeCertain    with place: leave out works whose place is only proposed
   * @returns Set | null | { error }
   */
  contextFilter(opts = {}) {
    const year = (v, name) => {
      if (v == null || v === '') return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < -1000 || n > 2000) throw new Error(`${name} must be a year, such as 180 (BC negative)`);
      return n;
    };
    let from, to;
    try { from = year(opts.from, 'from'); to = year(opts.to, 'to'); } catch (e) { return { error: e.message }; }
    if (from != null && to != null && from > to) return { error: `from (${from}) is after to (${to})` };
    const place = typeof opts.place === 'string' && opts.place.trim() ? norm(opts.place.trim()) : null;
    if (from == null && to == null && !place) return null;
    const ids = new Set();
    for (const [id, c] of this.contexts()) {
      if (from != null || to != null) {
        if (c.year_from == null) continue;
        if (to != null && c.year_from > to) continue;
        if (from != null && c.year_to < from) continue;
        if (opts.dateCertain && c.date_uncertain) continue;
      }
      if (place) {
        if (!c.place && !c.region) continue;
        if (!norm(`${c.place || ''}; ${c.region || ''}`).includes(place)) continue;
        if (opts.placeCertain && c.place_uncertain) continue;
      }
      ids.add(id);
    }
    return ids;
  }

  /** ' AND <workCol> IN (…)' for a contextFilter() result, or '' for none. */
  contextSql(workCol, ids) {
    if (!ids) return '';
    if (!ids.size) return ' AND 0';
    return ` AND ${workCol} IN (${[...ids].sort((a, b) => a - b).join(',')})`;
  }

  /** The places and regions recorded, with how many works each has: for choosing a place filter. */
  places() {
    const regions = new Map(), places = new Map();
    const shown = new Set(this.q('SELECT work_id FROM {p}works WHERE editorial = 0').all().map((r) => r.work_id));
    for (const [id, c] of this.contexts()) {
      if (!shown.has(id)) continue;
      for (const r of (c.region || '').split(';').map((x) => x.trim()).filter(Boolean)) regions.set(r, (regions.get(r) || 0) + 1);
      for (const p of (c.place || '').split(';').map((x) => x.trim()).filter(Boolean)) places.set(p, (places.get(p) || 0) + 1);
    }
    const list = (m) => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, works]) => ({ name, works }));
    return { regions: list(regions), places: list(places) };
  }

  /** ' AND <volCol> IN (…the era's volumes…)', or '' for both eras. A database from before the era column goes by series. */
  eraSql(volCol, era) {
    if (!era) return '';
    if (this._hasEra === null) {
      try { this.q('SELECT era FROM {p}volumes LIMIT 1').get(); this._hasEra = true; } catch (e) { this._hasEra = false; }
    }
    const cond = this._hasEra ? `era = '${era}'` : (era === 'ANF' ? "series = 'ANF'" : "series <> 'ANF'");
    return ` AND ${volCol} IN (SELECT vol_id FROM {p}volumes WHERE ${cond})`;
  }

  setTarget(name) {
    const want = name || this.links.default;
    let t = this.links.targets[want];
    this.targetWarning = null;
    if (!t) throw new Error(`unknown link target '${want}'; known: ${Object.keys(this.links.targets).join(', ')}`);
    if (!t.enabled) {
      this.targetWarning = `link target '${want}' is not enabled yet; links point to '${this.links.default}'`;
      t = this.links.targets[this.links.default];
    }
    this.target = t;
    this.targetName = t === this.links.targets[want] ? want : this.links.default;
  }

  q(sql) {
    const full = sql.replace(/\{p\}/g, this.p);
    if (!this._stmts.has(full)) {
      // date and place filters put their works' ids in the SQL, so keep the cache from growing without end
      if (this._stmts.size > 2000) this._stmts.clear();
      this._stmts.set(full, this.db.prepare(full));
    }
    return this._stmts.get(full);
  }

  // ---------------------------------------------------------------- volumes, pages, links

  volume(vol) {
    if (!this._volCache.has(vol)) this._volCache.set(vol, this.q('SELECT * FROM {p}volumes WHERE vol_id=?').get(vol));
    return this._volCache.get(vol);
  }

  pageOrd(vol, page) {
    if (!this._pageOrd.has(vol)) {
      const m = new Map();
      for (const r of this.q('SELECT page, ord, scan_url, anchor_id FROM {p}pages WHERE vol_id=?').all(vol)) m.set(r.page, r);
      this._pageOrd.set(vol, m);
    }
    return this._pageOrd.get(vol).get(String(page));
  }

  scanUrl(vol, page) {
    const r = this.pageOrd(vol, page);
    return r ? r.scan_url : null;
  }

  link(vol, fields) {
    const v = this.volume(vol);
    const f = { ccel_base: v.ccel_base, vol, div_id: '', para_id: '', note_id: '', anchor: '', page: '', work_slug: '', loc: '', ...fields };
    f.anchor = f.note_id || f.para_id || '';
    // a volume outside CCEL links to its own pages: Pearse's tertullian.org page, at the printed page's anchor
    const own = (this.links.series || {})[v.series];
    const target = own || this.target;
    const tpl = f.note_id ? target.citation : target.passage;
    if (tpl.includes('{page_anchor}')) {
      if (!f.page && f.para_id) {   // River names the paragraph, not its page
        f.page = (this.q('SELECT page_start FROM {p}paragraphs WHERE vol_id=? AND para_id=?').get(vol, f.para_id) || {}).page_start || '';
      }
      if (!f.page && f.div_id) {
        // the page its first paragraph is on: a division's own first_page is the page before, where the page mark
        // follows the heading (Photius' 'cod. 126')
        const r = this.q("SELECT page_start FROM {p}paragraphs WHERE vol_id=? AND (div_id=? OR div_id LIKE ?) AND kind IN ('text', 'editorial') AND page_start IS NOT NULL ORDER BY ord LIMIT 1")
          .get(vol, f.div_id, `${f.div_id}.%`)
          || this.q('SELECT first_page AS page_start FROM {p}divisions WHERE vol_id=? AND div_id=?').get(vol, f.div_id) || {};
        f.page = r.page_start || '';
      }
      f.page_anchor = ((f.page && this.pageOrd(vol, f.page)) || {}).anchor_id || '';
      if (/^https?:/.test(f.page_anchor)) return f.page_anchor;   // a work on a page of its own (Jerome's prefaces)
    }
    return tpl.replace(/\{(\w+)\}/g, (_, k) => (f[k] == null ? '' : String(f[k]))).replace(/#$/, '');
  }

  /** Where link() goes, for a link's label: 'CCEL', 'tertullian.org', 'archive.org', or a Web volume's site: 'lectionarycentral.com'. */
  linkSite(vol) {
    const v = this.volume(vol), s = v.series;
    if (s === 'Web') return siteName(v.ccel_base);
    return s === 'Pearse' ? 'tertullian.org' : s === 'Archive' ? 'archive.org' : 'CCEL';
  }

  volLabel(vol) {
    const v = this.volume(vol);
    return v.label || `${v.series} ${v.vol_num}`;   // a Pearse volume is named by its translation: 'Crafer 1919'
  }

  pageRange(pages) {
    const uniq = [...new Set(pages)];
    return uniq.length === 1 ? uniq[0] : `${uniq[0]}–${uniq[uniq.length - 1]}`;
  }

  /** Pages a paragraph covers, or only those a [start,end) slice of its text falls on. */
  paraPages(r, start = 0, end = Infinity) {
    const breaks = r.page_breaks ? JSON.parse(r.page_breaks) : [];
    let first = r.page_start;
    for (const [off, pg] of breaks) if (off <= start) first = pg;
    const pages = [first];
    for (const [off, pg] of breaks) if (off > start && off < end) pages.push(pg);
    return pages;
  }

  locLabel(r) {
    return [r.book, r.chapter, r.section].filter((x) => x != null).join('.');
  }

  // ---------------------------------------------------------------- formatting a paragraph

  passage(r, w, slice = null) {
    const pages = slice ? this.paraPages(r, slice[0], slice[1]) : this.paraPages(r);
    const loc = this.locLabel(r);
    const out = {
      citation: `${w.author}, ${w.title}${loc ? ' ' + loc : ''} (${this.volLabel(r.vol_id)}:${this.pageRange(pages)})`,
      kind: r.kind,
      text: slice ? r.text.slice(slice[0], slice[1]) : r.text,
      pages,
      scan_urls: [...new Set(pages)].map((p) => this.scanUrl(r.vol_id, p)),
      link: this.link(r.vol_id, { div_id: r.div_id, para_id: r.para_id, page: pages[0], work_slug: w.slug, loc }),
    };
    if (r.recension) out.recension = r.recension;
    const when = this.written(r.work_id);
    if (when) out.written = when;
    // Ignatius: the caution is about the longer recension; a shorter-recension passage needs none
    const a = r.work_id != null && r.recension !== 'shorter' ? this.authorship(r.work_id) : null;
    if (a) out.authorship = a;
    if (r.kind === 'note') out.caution = "footnote by the translator or editor, not the Father's words";
    if (r.kind === 'editorial') out.caution = "editorial material (introduction or elucidation), not the Father's words";
    return out;
  }

  work(workId) {
    return this.q('SELECT * FROM {p}works WHERE work_id=?').get(workId);
  }

  /** A work whose authorship is spurious, disputed or pseudepigraphal: {status, note, advice}; otherwise null. */
  authorship(workId) {
    if (!this._authorship) {
      this._authorship = new Map();
      const has = this.q("SELECT 1 FROM {p}sqlite_master WHERE type='table' AND name='work_authorship'").get();
      if (has) {
        for (const r of this.q(`SELECT a.work_id, a.status, a.note, w.author FROM {p}work_authorship a
                                JOIN {p}works w USING (work_id)`).all()) {
          this._authorship.set(r.work_id, {
            status: r.status,
            note: r.note,
            advice: `Authorship caution (${r.status}): research who wrote this before attributing it to ` +
                    `${r.author === 'Anonymous' ? 'anyone' : r.author.replace(/^Pseudo-/, '')}. Present it as ` +
                    '"attributed to" or under its accepted author, and say the attribution is doubtful.',
          });
        }
      }
    }
    return this._authorship.get(workId) || null;
  }

  // ---------------------------------------------------------------- aliases

  aliases() {
    if (!this._workAliases) {
      this._authorAliases = new Map();
      for (const r of this.q('SELECT * FROM {p}author_aliases').all()) {
        if (!this._authorAliases.has(r.alias_norm)) this._authorAliases.set(r.alias_norm, []);
        this._authorAliases.get(r.alias_norm).push(r);
      }
      this._workAliases = new Map();
      // numbering: the alias cites the work by another numbering of its chapters (chapter_numbers)
      const numbered = this.q("SELECT 1 FROM pragma_table_info('work_aliases', ?) WHERE name='numbering'")
        .get(this.p ? this.p.slice(0, -1) : 'main');
      for (const r of this.q(`SELECT a.alias_norm, ${numbered ? 'a.numbering' : 'NULL AS numbering'}, w.*
                              FROM {p}work_aliases a JOIN {p}works w USING (work_id) WHERE w.editorial = 0`).all()) {
        if (!this._workAliases.has(r.alias_norm)) this._workAliases.set(r.alias_norm, []);
        this._workAliases.get(r.alias_norm).push(r);
      }
    }
    return { authors: this._authorAliases, works: this._workAliases };
  }

  /** Longest run of leading tokens that is a known alias. Returns [{n, hits}] longest first. */
  prefixMatches(tokens, map, maxLen = 8) {
    const out = [];
    for (let n = Math.min(maxLen, tokens.length); n >= 1; n--) {
      const hits = map.get(tokens.slice(0, n).join(' '));
      if (hits) out.push({ n, hits });
    }
    return out;
  }

  // ---------------------------------------------------------------- resolve

  /**
   * Resolve a citation: 'Irenaeus, Adv. Haer. III.iii.2', 'AH 3.3.1-3', 'Dial. 81.4',
   * 'Ign. Smyrn. 8', 'ANF 1:415', 'Haer. 3.3.2 (ANF 1:415)'.
   * @param opts.maxChars  cap on returned text (default 15000); passages past it are listed without text
   * @param opts.recension Ignatius: 'shorter' (default), 'longer' or 'both'
   * @param opts.ids       also give each passage's vol_id, div_id and para_id (and each chapter's div_id)
   */
  // a Pearse volume named by its translation label: '(Phillips 1876:44)', 'Freese 1920:cod. 126', '(Metlen 1937)'
  pearseClaim(ref) {
    if (this._labelRe === undefined) {
      const labels = this.q("SELECT label FROM {p}volumes WHERE series IN ('Pearse', 'Archive', 'Web') AND label IS NOT NULL").all().map((r) => r.label);
      const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      this._labelRe = labels.length ? new RegExp(`[,;]?\\s*\\(?\\s*(${labels.map(esc).join('|')})` +
        `(?:\\s*:\\s*([^–\\-)]+?)(?:\\s*[–-]\\s*([^)]+?))?)?\\s*\\)?\\s*$`, 'i') : null;
    }
    const m = this._labelRe && this._labelRe.exec(ref);
    if (!m) return null;
    const v = this.q("SELECT series, vol_num FROM {p}volumes WHERE series IN ('Pearse', 'Archive', 'Web') AND lower(label)=lower(?)").get(m[1]);
    return { claimed: { series: v.series, vol: v.vol_num, from: (m[2] || '').trim() || null, to: m[3] ? m[3].trim() : null },
             rest: ref.slice(0, m.index).trim() };
  }

  resolve(ref, opts = {}) {
    const original = ref;
    let claimed = null;
    const pc = this.pearseClaim(ref);
    if (pc) {
      const { claimed: c, rest } = pc;
      // a page of the volume: 'Phillips 1876:44', or 'Doctrine of Addai (Phillips 1876:44)' when the work is not numbered
      if (c.from && (!rest || !/\d/.test(rest))) {
        const res = this.byPage(c.series, c.vol, c.from, c.to, opts);
        if (!res.error && rest) {
          const w = this.byWork(rest, { ...opts, claimedVol: c });
          // (a work too long to give whole, or needing a chapter, was still found); in a volume of several works
          // (Pusey 1881) the page must be that work's
          const named = w.work || w._work;
          if (w.vol_id !== res.vol_id || (named && !res.passages.some((p) => p.citation.startsWith(`${named.author}, ${named.title} `)))) {
            res.notes = (res.notes || []).concat([`'${rest}' is not the work in ${this.volLabel(res.vol_id)}; this is its page ${c.from}.`]);
          }
        }
        res.query = original;
        return res;
      }
      const res = this.byWork(rest, { ...opts, claimedVol: c });
      res.query = original;
      if (c.from && !res.error) res.page_check = this.checkClaim(res, c);
      return res;
    }
    const cm = CLAIMED_PAGE_RE.exec(ref);
    if (cm && !SERIES_RE.test(ref)) {
      claimed = { series: seriesKey(cm[1]), vol: roman(cm[2]), from: cm[3].toLowerCase(), to: cm[4] || null };
      ref = ref.slice(0, cm.index).trim().replace(/[,;]$/, '');
    }
    const sm = SERIES_RE.exec(ref);
    const res = sm ? this.byPage(seriesKey(sm[1]), roman(sm[2]), sm[3].toLowerCase(), sm[4], opts)
                   : this.byWork(ref, { ...opts, claimedVol: claimed });
    res.query = original;
    if (claimed && !res.error) res.page_check = this.checkClaim(res, claimed);
    if (this.targetWarning) res.link_note = this.targetWarning;
    return res;
  }

  checkClaim(res, c) {
    const vol = this.q('SELECT vol_id FROM {p}volumes WHERE series=? AND vol_num=?').get(c.series, c.vol);
    const name = vol && LABELED.has(c.series) ? this.volLabel(vol.vol_id) : `${c.series} ${c.vol}`;
    if (!vol || vol.vol_id !== res.vol_id) {
      return { claimed: `${name}:${c.from}${c.to ? '–' + c.to : ''}`, agrees: false,
               detail: `the passage is in ${this.volLabel(res.vol_id)}, not ${name}` };
    }
    const lo = this.pageOrd(res.vol_id, c.from);
    const hi = this.pageOrd(res.vol_id, c.to || c.from);
    const actual = res.page_list.map((p) => this.pageOrd(res.vol_id, p)).filter(Boolean).map((r) => r.ord);
    const agrees = !!lo && !!hi && actual.some((o) => o >= lo.ord && o <= hi.ord);
    return { claimed: `${name}:${c.from}${c.to ? '–' + c.to : ''}`, actual: res.pages, agrees };
  }

  byPage(series, volNum, page, pageTo, opts) {
    const v = this.q('SELECT vol_id FROM {p}volumes WHERE series=? AND vol_num=?').get(series, volNum);
    if (!v) return { error: `${series} ${volNum} is not imported yet` };
    if (LABELED.has(series) && !this.pageOrd(v.vol_id, page)) {
      // 'cod. 126' may be cited as '126'; 'pref.' as 'pref'
      // a label in another case ('kings' for 'Kings')
      const ci = this.q('SELECT page FROM {p}pages WHERE vol_id=? AND lower(page)=lower(?)').get(v.vol_id, page);
      const alt = [`cod. ${page}`, `${page}.`, ci && ci.page].find((x) => x && this.pageOrd(v.vol_id, x));
      if (alt) page = alt;
    }
    const vol = v.vol_id;
    const lo = this.pageOrd(vol, page);
    const hi = pageTo ? this.pageOrd(vol, pageTo) : lo;
    if (!lo || !hi) return { error: `page ${page}${pageTo ? '–' + pageTo : ''} not found in ${series} ${volNum}` };
    if (lo.ord > hi.ord) return { error: `${series} ${volNum}:${page}–${pageTo}: the page range runs backwards` };
    const rows = this.q(`SELECT p.*, po1.ord AS o1, po2.ord AS o2 FROM {p}paragraphs p
                         JOIN {p}pages po1 ON po1.vol_id=p.vol_id AND po1.page=p.page_start
                         JOIN {p}pages po2 ON po2.vol_id=p.vol_id AND po2.page=p.page_end
                         WHERE p.vol_id=? AND p.kind IN ('text','editorial') AND po1.ord <= ? AND po2.ord >= ?
                         ORDER BY p.ord`).all(vol, hi.ord, lo.ord);
    const label = `${LABELED.has(series) ? this.volLabel(vol) : `${series} ${volNum}`}:${page}${pageTo ? '–' + pageTo : ''}`;
    return this.pack(vol, rows, label, opts, { only_pages: [lo.ord, hi.ord] });
  }

  parseWorkRef(ref, claimedVol = null) {
    // tokens with separators kept: 'Adv. Haer. III.iii.2–4' -> adv haer iii iii 2 - 4
    let s = norm(ref).replace(/[–—]/g, '-').replace(SEP_WORDS, '');
    s = s.replace(/\b(ps|pseudo)\.?\s*-\s*/g, '$1 ');   // 'Ps.-Tert.', 'Pseudo-Tertullian': not a range
    s = s.replace(/§/g, ' ').replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2');
    // 'Anti-Marcionite': one name, not a range ('iii-iv' stays a range)
    s = s.replace(/\b([a-z]+)-([a-z]+)\b/g, (m, x, y) => (roman(x) != null && roman(y) != null ? m : `${x} ${y}`));
    const tokens = s.replace(/-/g, ' - ').replace(/[^a-z0-9\- ]+/g, ' ').split(/\s+/).filter(Boolean);
    const { authors, works } = this.aliases();

    // author ('St.' / 'Saint' in front of a name is dropped so the longest name form can match)
    let author = null;
    while (tokens.length > 1 && (tokens[0] === 'st' || tokens[0] === 'saint')) tokens.shift();
    let rest = tokens;
    const am = this.prefixMatches(tokens, authors, 5);
    for (const { n, hits } of am) {
      author = { names: [...new Set(hits.map((h) => h.author))], hits };
      rest = tokens.slice(n);
      break;
    }

    const isNumTail = (toks) => toks.length > 0 && toks.every((t) => t === '-' || NOISE.has(t) || PREFACE.has(t) || roman(t) != null);
    const tryWork = (toks, refiled = false) => {
      for (let skip = 0; skip <= 4; skip++) {
        if (skip > 0 && !FILLER.includes(toks[skip - 1])) break;
        const sub = toks.slice(skip);
        for (const { n, hits } of this.prefixMatches(sub, works)) {
          let cands = hits;
          // refiled: the citation names the traditional author of a work filed under Pseudo-X or Anonymous
          if (author && refiled) {
            cands = cands.filter((h) => author.names.some((a) => h.author === `Pseudo-${a}`) || this.authorship(h.work_id));
          } else if (author) cands = cands.filter((h) => author.names.includes(h.author));
          if (!cands.length) continue;
          const tail = sub.slice(n);
          if (isNumTail(tail) || !tail.length) return { cands, tail };   // no tail: the whole work
        }
      }
      return null;
    };

    let found = tryWork(rest);
    if (!found && author && (isNumTail(rest) || !rest.length)) {
      // 'Irenaeus 3.3.2' -> the author's default work
      const slugs = [...new Set(author.hits.map((h) => h.default_work).filter(Boolean))];
      if (slugs.length === 1) {
        const cands = this.q(`SELECT * FROM {p}works WHERE slug=? AND author IN (${author.names.map(() => '?').join(',')})`)
          .all(slugs[0], ...author.names);
        if (cands.length) found = { cands, tail: rest };
      }
      if (!found) {
        const list = this.q(`SELECT DISTINCT title FROM {p}works WHERE editorial=0 AND author IN (${author.names.map(() => '?').join(',')})`)
          .all(...author.names).map((r) => r.title);
        return { error: `which work of ${author.names[0]}? The citation gives ${rest.length ? 'only numbers' : 'only the author'}.`,
                 candidates: list };
      }
    }
    if (!found && !author) {
      // the same alias might fit if the citation's author is unknown to us; say so plainly
      const t = rest.filter((x) => roman(x) == null && x !== '-' && !NOISE.has(x)).join(' ');
      return { error: `no imported work matches '${t || ref}'. Imported: ${this.importedVolumes().join(', ')}.` };
    }
    let refiledNote = null;
    if (!found && author && rest.length) {
      const f2 = tryWork(rest, true);
      if (f2 && new Set(f2.cands.map((c) => c.work_id)).size === 1) {
        found = f2;
        refiledNote = `The citation names ${author.names[0]}, but this work is filed under ${f2.cands[0].author}: ` +
                      'its authorship is doubtful (see "authorship").';
      }
    }
    if (!found) {
      const t = rest.filter((x) => roman(x) == null && x !== '-' && !NOISE.has(x)).join(' ');
      return { error: `no work '${t}' by ${author.names[0]} in the imported volumes` };
    }
    let workIds = [...new Set(found.cands.map((c) => c.work_id))];
    let alternates = [];
    let alsoNote = null;
    if (workIds.length > 1) {
      // one author's work in two volumes (1 Clement in ANF 1 and, newly translated, in ANF 9): the earlier
      // volume first, the later as a fallback; a claimed page '(ANF 9:229)' picks its volume
      let ws = workIds.map((id) => this.work(id));
      const claimedVolId = claimedVol ? (this.q('SELECT vol_id FROM {p}volumes WHERE series=? AND vol_num=?')
        .get(claimedVol.series, claimedVol.vol) || {}).vol_id : null;
      if (claimedVolId && ws.some((w) => w.vol_id === claimedVolId) && new Set(ws.map((w) => w.author)).size > 1) {
        ws = ws.filter((w) => w.vol_id === claimedVolId);   // 'Dial. 5 (NPNF2 3:…)': the volume picks the work
        workIds = ws.map((w) => w.work_id);
      }
      if (!author && new Set(ws.map((w) => w.author)).size > 1) {
        // no author, and a later series made the title ambiguous ('Dial.': Justin in ANF, now also Theodoret and
        // Sulpitius in NPNF²): if it was one author's before, it keeps that meaning; the note names the others
        // A Pearse, Archive or Web volume never takes a bare title from the Fathers (Gregory's Dialogues: 'Dial.' is
        // still Justin's), and among the Fathers the last series is the newcomer
        const rank = (w) => SERIES_ORDER.indexOf(this.volume(w.vol_id).series);
        const fathers = ws.filter((w) => rank(w) < SERIES_ORDER.indexOf('Pearse'));
        const pool = fathers.length ? fathers : ws;
        const max = Math.max(...pool.map(rank));
        let first = pool.filter((w) => rank(w) < max);
        if (!(first.length && new Set(first.map((w) => w.author)).size === 1) && pool !== ws) first = pool;
        if (first.length && first.length < ws.length && new Set(first.map((w) => w.author)).size === 1) {
          alsoNote = 'The title also fits ' + ws.filter((w) => !first.includes(w)).map((w) => `${w.author}, ${w.title}`).join('; ') +
                     '; add the author to cite one of those.';
          ws = first;
          workIds = ws.map((w) => w.work_id);
        }
      }
      if (workIds.length > 1 && (new Set(ws.map((w) => w.author)).size > 1 || new Set(ws.map((w) => w.vol_id)).size < ws.length)) {
        return { error: 'the title fits more than one work; add the author', candidates: found.cands.map((c) => `${c.author}, ${c.title}`) };
      }
      ws.sort((a, b) => a.vol_id.localeCompare(b.vol_id));
      const cv = claimedVol ? this.q('SELECT vol_id FROM {p}volumes WHERE series=? AND vol_num=?').get(claimedVol.series, claimedVol.vol) : null;
      const claimedId = cv ? cv.vol_id : null;
      const i = ws.findIndex((w) => w.vol_id === claimedId);
      if (i > 0) ws.unshift(...ws.splice(i, 1));
      workIds = ws.map((w) => w.work_id);
      alternates = ws.slice(1);
    }

    // numbers and range
    const parts = [[], []];
    let side = 0;
    for (const t of found.tail) {
      if (t === '-') { side = 1; continue; }
      if (NOISE.has(t)) continue;
      if (PREFACE.has(t)) { parts[side].push(0); continue; }
      parts[side].push(roman(t));
    }
    const numbering = (found.cands.find((c) => c.work_id === workIds[0]) || {}).numbering || null;
    return { work: this.work(workIds[0]), alternates, start: parts[0], end: parts[1], refiledNote, numbering, alsoNote };
  }

  /** @param opts.era  as for search() */
  importedVolumes(opts = {}) {
    const era = this.eraOf(opts);
    if (era && era.error) return era;
    return this.q(`SELECT series, vol_num, title, label FROM {p}volumes WHERE 1${this.eraSql('vol_id', era)} ORDER BY CASE series WHEN 'ANF' THEN 1 WHEN 'NPNF1' THEN 2 WHEN 'NPNF2' THEN 3 WHEN 'Pearse' THEN 4 WHEN 'Archive' THEN 5 ELSE 6 END, vol_num`).all()
      .map((v) => (LABELED.has(v.series) ? `${v.title} (${v.label})` : `${v.series} ${v.vol_num}`));
  }

  byWork(ref, opts) {
    const parsed = opts._parsed || this.parseWorkRef(ref, opts.claimedVol);
    if (parsed.error) return parsed;
    const alternates = parsed.alternates || [];
    if (parsed.alsoNote && !opts._alsoDone) {
      const r = this.byWork(ref, { ...opts, _parsed: { ...parsed, alsoNote: null }, _alsoDone: true });
      if (!r.error) r.notes = (r.notes || []).concat([parsed.alsoNote]);
      return r;
    }
    if (parsed.refiledNote && !opts._refiledDone) {
      const r = this.byWork(ref, { ...opts, _parsed: { ...parsed, refiledNote: null }, _refiledDone: true });
      if (!r.error) r.notes = [parsed.refiledNote].concat(r.notes || []);
      return r;
    }
    const vol = (w) => this.volLabel(w.vol_id);
    // one work printed across two volumes (Gregory the Great's Register: books I–VIII in NPNF² 12, IX–XIV in 13)
    const continued = (a) => a.slug === parsed.work.slug && a.author === parsed.work.author
      && this.volume(a.vol_id).series === this.volume(parsed.work.vol_id).series;   // not a Pearse translation of it
    const other = (res) => {   // on success: name the other translation(s) that have the passage
      // a Pearse volume often holds one piece of a work (one letter): name it only if it has this passage
      const has = (a) => !LABELED.has(this.volume(a.vol_id).series)
        || !this.byWork(ref, { ...opts, _parsed: { ...parsed, work: a, alternates: [] } }).error;
      const others = res.error ? [] : alternates.filter((a) => !continued(a) && has(a));
      if (others.length) {
        res.notes = (res.notes || []).concat([`Also in ${others.map((a) => `${vol(a)} (${a.title})`).join(', ')}, ` +
                                              `a different translation; add its volume, e.g. (${vol(others[0])}:…), to use it.`]);
      }
      return res;
    };
    const fallBack = (res) => {   // not in this volume's text: try the other translations, in turn
      if (!res.error || !alternates.length) return res;
      for (const a of alternates) {
        const r = this.byWork(ref, { ...opts, _parsed: { ...parsed, work: a, alternates: [] } });
        if (r.error) continue;
        if (continued(a)) return r;   // the same work, continued in the next volume
        r.notes = (r.notes || []).concat([`${parsed.work.title} in ${vol(parsed.work)} does not have this passage; ` +
                                          `it is given from the translation in ${vol(a)}.`]);
        return r;
      }
      return res;
    };
    if (alternates.length) {
      const first = this.byWork(ref, { ...opts, _parsed: { ...parsed, alternates: [] } });
      if (first.error) return fallBack(first);
      // NPNF gives some letters only as a summary of a few lines (Jerome, Letter 106): where a Pearse volume
      // has the whole text of the passage, give that
      const len = (x) => (x.passages || []).reduce((n, p) => n + (p.text || '').length, 0);
      const pearse = LABELED.has(this.volume(parsed.work.vol_id).series) || opts.claimedVol ? []
        : alternates.filter((a) => !continued(a) && LABELED.has(this.volume(a.vol_id).series));
      for (const alt of pearse) {
        const r = this.byWork(ref, { ...opts, _parsed: { ...parsed, work: alt, alternates: [] } });
        const whole = (x) => (x.notes || []).some((n) => /so the whole chapter is given/.test(n));
        if (!r.error && (len(r) > 3 * len(first) || (whole(first) && !whole(r)))) {
          r.notes = (r.notes || []).concat([`${vol(parsed.work)} gives only a summary of this (` +
            `${first.passages.map((p) => p.citation).join('; ')}); it is given from the translation in ${vol(alt)}.`]);
          return r;
        }
      }
      return other(first);
    }
    const { work: w } = parsed;
    let { start, end } = parsed;
    const notes = [];
    const hasBooks = !!this.q('SELECT 1 FROM {p}paragraphs WHERE work_id=? AND book IS NOT NULL LIMIT 1').get(w.work_id);
    const hasSections = !!this.q('SELECT 1 FROM {p}paragraphs WHERE work_id=? AND section IS NOT NULL LIMIT 1').get(w.work_id);
    // NPNF prints only the paragraph (Benedictine section) numbers of some works ('On the Good of Marriage'):
    // they are the last number of a modern citation ('De bono coniugali 24.32' = section 32)
    const sectionsOnly = hasSections && !this.q('SELECT 1 FROM {p}paragraphs WHERE work_id=? AND chapter IS NOT NULL LIMIT 1').get(w.work_id);
    const depth = sectionsOnly ? (hasBooks ? 2 : 1) : (hasBooks ? 1 : 0) + 1 + (hasSections ? 1 : 0);
    const names = sectionsOnly ? (hasBooks ? ['book', 'section'] : ['section'])
                               : hasBooks ? ['book', 'chapter', 'section'] : ['chapter', 'section'];
    // the edition, for notes: 'NPNF1', or a translation by its label ('LF 1844-50 prints only the section numbers…')
    const series = LABELED.has(this.volume(w.vol_id).series) ? this.volLabel(w.vol_id) : this.volume(w.vol_id).series;
    const where = `${this.volLabel(w.vol_id)}:${w.first_page}–${w.last_page}`;

    if (!start.length) {
      // the title alone: a short unnumbered work comes back whole; otherwise say how to cite it
      const { n, numbered } = this.q(`SELECT COUNT(*) AS n, COUNT(COALESCE(chapter, section)) AS numbered FROM {p}paragraphs
                                     WHERE work_id=? AND kind='text'`).get(w.work_id);
      const label = `${w.author}, ${w.title}`;
      // a short numbered work comes back whole too (the Muratorian Fragment: four paragraphs)
      const shortNumbered = numbered && !hasBooks && n > 0 && n <= SHORT_NUMBERED_MAX;
      if (shortNumbered) {
        const rows = this.q(`SELECT * FROM {p}paragraphs WHERE work_id=? AND kind='text' ORDER BY ord`).all(w.work_id);
        const res = this.pack(w.vol_id, rows, label, opts);
        res.work = { author: w.author, title: w.title, slug: w.slug };
        const max = this.q(`SELECT MAX(${sectionsOnly ? 'section' : 'chapter'}) AS m FROM {p}paragraphs WHERE work_id=?`).get(w.work_id).m;
        res.notes = (res.notes || []).concat([`${w.title} is short: the whole work is given (${max} ${sectionsOnly ? 'sections' : 'chapters'}).`]);
        if (this.workNote(w.work_id)) res.notes.push(this.workNote(w.work_id));
        return res;
      }
      if (!numbered && n > 0 && n <= WHOLE_WORK_MAX) {
        const rows = this.q(`SELECT * FROM {p}paragraphs WHERE work_id=? AND kind='text' ORDER BY ord`).all(w.work_id);
        const res = this.pack(w.vol_id, rows, label, opts);
        res.work = { author: w.author, title: w.title, slug: w.slug };
        res.notes = (res.notes || []).concat([LABELED.has(this.volume(w.vol_id).series)
          ? `${this.volLabel(w.vol_id)} does not number ${w.title}; the whole work is given. Cite the passage by its words (find it with verify_quote or search).`
          : `${series} does not number ${w.title}; the whole work is given. Cite it by page.`]);
        if (this.workNote(w.work_id)) res.notes.push(this.workNote(w.work_id));
        return res;
      }
      if (numbered && sectionsOnly) {
        const max = this.q(`SELECT MAX(section) AS s FROM {p}paragraphs WHERE work_id=?`).get(w.work_id).s;
        return { error: `${label}: give a ${hasBooks ? 'book and section' : 'section'} (${series} numbers its paragraphs, up to ${max})`, vol_id: w.vol_id, _work: { author: w.author, title: w.title } };
      }
      if (numbered) {
        const max = this.q(`SELECT MAX(chapter) AS c FROM {p}paragraphs WHERE work_id=?`).get(w.work_id).c;
        return { error: `${label}: give a ${hasBooks ? 'book and chapter' : 'chapter'} (` +
                 (hasBooks ? `it has books, and up to ${max} chapters` : this.unitsHeld(w.work_id, 'chapter', max)) + ')', vol_id: w.vol_id, _work: { author: w.author, title: w.title } };
      }
      return { error: `${label} is not numbered in ${series} and is too long to return whole (${n} paragraphs, ` +
               `${where}): cite a page, or search within it`, vol_id: w.vol_id, _work: { author: w.author, title: w.title } };   // vol_id: the work was found
    }
    if (end.length && end.length < start.length) end = start.slice(0, start.length - end.length).concat(end);
    // 'Serm. 52', 'En. Ps. 50': the alias cites the chapters by another numbering; turn it into the edition's
    let converted = false;
    if (parsed.numbering && start.length && !hasBooks) {
      const c = this.convertChapter(w, parsed.numbering, start, end);
      if (c.error) return c;
      ({ start, end } = c);
      notes.push(...c.notes);
      converted = true;
    }
    if (sectionsOnly && start.length > depth) {
      // 'De bono coniugali 24.32': the chapter (24) is not printed; the section (32) is
      const keep = (a) => (a.length > depth ? (hasBooks ? [a[0], a[a.length - 1]] : [a[a.length - 1]]) : a);
      const dropped = start.slice(hasBooks ? 1 : 0, start.length - 1);
      notes.push(`${series} prints only the paragraph (section) numbers of ${w.title}, not its chapters, so ` +
                 `chapter ${dropped.join('.')} is left out and section ${start[start.length - 1]} is given.`);
      start = keep(start);
      end = keep(end);
    }
    if (start.length > depth) {
      const extra = start.slice(depth);
      notes.push(`${series} does not number sections within the chapters of ${w.title}; the section number ` +
                 `(${extra.join('.')}) comes from a modern edition, so the whole chapter is given. ` +
                 'Find the sentence in the chapter text.');
      start = start.slice(0, depth);
      if (end.length > depth) end = end.slice(0, depth);
    }
    // a whole book: list its chapters; a book with no chapters (a poem's) is returned as text below
    if (hasBooks && start.length === 1 && this.q(`SELECT 1 FROM {p}paragraphs WHERE work_id=? AND book=? AND kind='text'
                                                   AND chapter IS NOT NULL LIMIT 1`).get(w.work_id, start[0])) {
      return this.bookOverview(w, start[0], opts);
    }

    // 'De principiis, preface 8': a preface printed before the books has no book, and is chapter 0
    const prefaceNames = hasBooks && !sectionsOnly && start[0] === 0 && (!end.length || end[0] === 0)
      && this.q('SELECT 1 FROM {p}paragraphs WHERE work_id=? AND book IS NULL AND chapter=0 LIMIT 1').get(w.work_id)
      ? ['chapter', 'section'] : null;
    const loc = (arr) => {
      const o = {};
      arr.forEach((v, i) => { o[(prefaceNames || names)[i]] = v; });
      return o;
    };
    const s = loc(start);
    const e = end.length ? loc(end) : s;
    const bound = (L, dir) => {
      const cond = ['work_id=?', "kind='text'"];
      const args = [w.work_id];
      for (const k of ['book', 'chapter', 'section']) if (L[k] != null) { cond.push(`${k}=?`); args.push(L[k]); }
      return this.q(`SELECT ${dir}(ord) AS o FROM {p}paragraphs WHERE ${cond.join(' AND ')}`).get(...args).o;
    };
    let lo = bound(s, 'MIN');
    let hi = bound(e, 'MAX');
    if ((lo == null || hi == null) && hasSections && start.length === depth) {
      // the section is not a paragraph of its own: ANF prints the numbers inside the text ('[5] And after…
      // [6] …', 'Didache 9.5'). Give the paragraph where the nearest lower number starts, or else the chapter.
      const up = (L) => { const o = { ...L }; delete o.section; return o; };
      const containing = (L) => {
        const cond = ['work_id=?', "kind='text'", 'section<=?'];
        const args = [w.work_id, L.section];
        for (const k of ['book', 'chapter']) if (L[k] != null) { cond.push(`${k}=?`); args.push(L[k]); }
        return this.q(`SELECT ord AS o FROM {p}paragraphs WHERE ${cond.join(' AND ')} ORDER BY section DESC, ord LIMIT 1`).get(...args)?.o;
      };
      const lastOf = (o, L) => {   // a paragraph and any unnumbered ones after it, up to the next number
        const cond = ['work_id=?', "kind='text'", 'ord>=?'];
        const args = [w.work_id, o];
        for (const k of ['book', 'chapter']) if (L[k] != null) { cond.push(`${k}=?`); args.push(L[k]); }
        const next = this.q(`SELECT MIN(ord) AS o FROM {p}paragraphs WHERE ${cond.join(' AND ')} AND ord>? AND section IS NOT NULL
                             AND section<>(SELECT section FROM {p}paragraphs WHERE work_id=? AND ord=?)`)
          .get(...args, o, w.work_id, o).o;
        return next == null ? bound(up(L), 'MAX') : next - 1;
      };
      let lo2 = lo ?? containing(s);
      let hi2 = hi ?? (() => { const o = containing(e); return o == null ? null : lastOf(o, e); })();
      let how = 'the paragraph that contains it is given';
      if (lo2 == null || hi2 == null) {
        lo2 = lo ?? bound(up(s), 'MIN');
        hi2 = hi ?? bound(up(e), 'MAX');
        how = 'the whole chapter is given';
      }
      if (lo2 != null && hi2 != null) {
        const C = up(s);
        const cond = ['work_id=?', "kind='text'", 'section IS NOT NULL'];
        const args = [w.work_id];
        for (const k of ['book', 'chapter']) if (C[k] != null) { cond.push(`${k}=?`); args.push(C[k]); }
        const numbered = this.q(`SELECT 1 FROM {p}paragraphs WHERE ${cond.join(' AND ')} LIMIT 1`).get(...args);
        notes.push(numbered
          ? `${w.title} has no paragraph numbered ${lo == null ? start.join('.') : end.join('.')}; ${series} prints the ` +
            `numbers inside the text, so ${how}. Find the sentence in the text.`
          : `The text of ${w.title} ${[C.book, C.chapter].filter((x) => x != null).join('.')} has no section numbers ` +
            `(CCEL's text of ${series} lacks them here), so ${how}. Find the sentence in the text.`);
        lo = lo2; hi = hi2;
      }
    }
    const label = `${w.author}, ${w.title} ${start.join('.')}${end.length ? '–' + end.join('.') : ''}`;
    if (lo == null || hi == null) {
      const what = lo == null ? start.join('.') : end.join('.');
      const unit = sectionsOnly ? 'section' : 'chapter';
      const max = this.q(`SELECT MAX(${unit}) AS c FROM {p}paragraphs WHERE work_id=? ${hasBooks ? 'AND book=?' : ''}`)
        .get(...[w.work_id].concat(hasBooks ? [s.book] : [])).c;
      if (!max && !this.q('SELECT 1 FROM {p}paragraphs WHERE work_id=? AND (chapter IS NOT NULL OR section IS NOT NULL) LIMIT 1').get(w.work_id)) {
        return { error: `${w.author}, ${w.title} is not numbered in ${series}, so ${what} cannot be found: cite it by page ` +
                 `(${where}) or give the title alone` };
      }
      return { error: `${w.author}, ${w.title} ${what}: no such passage in this edition` +
               (max ? ` (${hasBooks ? `it has ${max} ${unit}s in that book` : this.unitsHeld(w.work_id, unit, max)})` : '') };
    }
    if (hi < lo) return { error: `${label}: the range runs backwards` };
    const rows = this.q(`SELECT * FROM {p}paragraphs WHERE work_id=? AND kind='text' AND ord BETWEEN ? AND ? ORDER BY ord`)
      .all(w.work_id, lo, hi);
    const res = this.pack(w.vol_id, rows, label, opts);
    res.work = { author: w.author, title: w.title, slug: w.slug };
    const wn = converted ? null : this.workNote(w.work_id);
    if (wn) notes.push(wn);
    for (const c of new Set(rows.map((r) => r.chapter))) {
      const cn = this.chapterNote(w.work_id, c);
      if (cn) notes.push(cn);
    }
    if (notes.length) res.notes = (res.notes || []).concat(notes);
    return res;
  }

  /**
   * A chapter cited by another numbering (chapter_numbers): 'Serm. 52' is NPNF's Sermon 2, 'En. Ps. 50' its
   * Psalm 51. One number may be split over two chapters (En. Ps. 9 = NPNF Pss. 9 and 10) or two numbers
   * printed as one chapter (En. Ps. 114 and 115 = NPNF Ps. 116): say so, since the sections may not match.
   * -> { start, end, notes } in the edition's numbers, or { error }.
   */
  convertChapter(w, scheme, start, end) {
    const S = NUMBERINGS[scheme] || { name: scheme, unit: 'chapter' };
    const ed = this.volLabel(w.vol_id).replace(/ \d+$/, '');
    const has = this.q("SELECT 1 FROM {p}sqlite_master WHERE type='table' AND name='chapter_numbers'").get();
    const chapters = (x) => (has ? this.q(`SELECT chapter FROM {p}chapter_numbers WHERE work_id=? AND scheme=? AND number=?
                                            ORDER BY chapter`).all(w.work_id, scheme, x).map((r) => r.chapter) : []);
    const numbers = (c) => this.q(`SELECT number FROM {p}chapter_numbers WHERE work_id=? AND scheme=? AND chapter=?
                                   ORDER BY number`).all(w.work_id, scheme, c).map((r) => r.number);
    const a = chapters(start[0]);
    const b = end.length ? chapters(end[0]) : a;
    for (const [x, got] of [[start[0], a], [end.length ? end[0] : start[0], b]]) {
      if (!got.length) {
        return { error: `${w.author}, ${w.title}: ${S.name} ${S.unit} ${x} is not in ${this.volLabel(w.vol_id)}, ` +
                        `which translates only some of them` };
      }
    }
    const notes = [];
    const ofEd = (cs) => cs.map((c) => `${S.unit} ${c}`).join(' and ');
    if (a.length > 1 && start.length > 1) {
      // En. Ps. 9.25: NPNF's Psalm 9 has sections 1–20 and its Psalm 10 starts again at 1, so 25 has no match
      const max = (c) => this.q("SELECT MAX(section) AS m FROM {p}paragraphs WHERE work_id=? AND chapter=? AND kind='text'")
        .get(w.work_id, c).m;
      if (start[1] > max(a[0])) {
        return { error: `${S.cited} ${start[0]}.${start.slice(1).join('.')}: ${ed} divides ${S.cited} ${start[0]} into its ` +
                        `${a.map((c) => `${S.unit} ${c} (sections 1–${max(c)})`).join(' and ')}, numbering each from 1, so ` +
                        `section ${start[1]} cannot be matched. Look in ${S.unit} ${a[a.length - 1]}, or search for the words.` };
      }
    }
    notes.push(`${S.cited} ${start[0]}${end.length && end[0] !== start[0] ? '–' + end[0] : ''} is the ${S.name} number; ` +
               `${ed} prints it as its ${ofEd(end.length && end[0] !== start[0] ? [a[0], b[b.length - 1]] : a)}${S.edNote}.`);
    if (a.length > 1) {
      notes.push(`${ed} divides ${S.cited} ${start[0]} into its ${ofEd(a)} and numbers the sections of each from 1` +
                 (start.length > 1 ? `, so section ${start[1]} was looked up in ${S.unit} ${a[0]}; if it is not the ` +
                                     `passage cited, look in ${S.unit} ${a[a.length - 1]}.` : '.'));
    }
    for (const c of new Set([a[0], b[b.length - 1]])) {
      const ns = numbers(c);
      if (ns.length > 1) {
        notes.push(`${ed} prints ${S.cited} ${ns.join(' and ')} together as its ${S.unit} ${c}, with one run of ` +
                   'section numbers, so a section number may not match the Latin edition\'s.');
      }
    }
    const s2 = [a[0], ...start.slice(1)];
    let e2 = end.length ? [b[b.length - 1], ...end.slice(1)] : [];
    if (!end.length && a.length > 1 && start.length === 1) e2 = [a[a.length - 1]];   // the whole of En. Ps. 9
    return { start: s2, end: e2, notes };
  }

  /** The note every lookup of a work carries (numbering that differs from modern citations), or null. */
  /** 'it has 12 chapters', or where the edition holds only some ('only chapter 5 is here': James's Gelasian Decree). */
  unitsHeld(workId, unit, max) {
    const ns = this.q(`SELECT DISTINCT ${unit} AS n FROM {p}paragraphs WHERE work_id=? AND ${unit} IS NOT NULL ORDER BY 1`)
      .all(workId).map((r) => r.n);
    if (ns.length >= max || ns.length > 5) return `it has ${max} ${unit}s`;
    return `only ${unit}${ns.length > 1 ? 's' : ''} ${ns.join(', ')} ${ns.length > 1 ? 'are' : 'is'} here`;
  }

  workNote(workId) {
    if (!this._workNotes) {
      this._workNotes = new Map();
      if (this.q("SELECT 1 FROM {p}sqlite_master WHERE type='table' AND name='work_notes'").get()) {
        for (const r of this.q('SELECT work_id, note FROM {p}work_notes').all()) this._workNotes.set(r.work_id, r.note);
      }
    }
    return this._workNotes.get(workId) || null;
  }

  /** The note a lookup of one chapter carries (chapter_notes: text CCEL lost there), or null. */
  chapterNote(workId, chapter) {
    if (chapter == null) return null;
    if (this._chapterNotes === undefined) {
      this._chapterNotes = this.q("SELECT 1 FROM {p}sqlite_master WHERE type='table' AND name='chapter_notes'").get()
        ? this.q('SELECT note FROM {p}chapter_notes WHERE work_id=? AND chapter=?') : null;
    }
    const r = this._chapterNotes && this._chapterNotes.get(workId, chapter);
    return r ? r.note : null;
  }

  bookOverview(w, book, opts = {}) {
    const chapters = this.q(`SELECT chapter, MIN(page_start) AS page, div_id, (SELECT title FROM {p}divisions d
                               WHERE d.vol_id=p.vol_id AND d.div_id=p.div_id) AS title
                             FROM {p}paragraphs p WHERE work_id=? AND book=? AND kind='text' AND chapter IS NOT NULL
                             GROUP BY chapter ORDER BY chapter`).all(w.work_id, book);
    if (!chapters.length) return { error: `${w.title} has no book ${book}` };
    return {
      reference: `${w.author}, ${w.title} ${book}`,
      vol_id: w.vol_id,
      notes: ['A whole book is too long to return; pick a chapter. Chapters and the page each begins on:'],
      chapters: chapters.map((c) => ({ chapter: c.chapter, title: c.title, page: `${this.volLabel(w.vol_id)}:${c.page}`,
                                       link: this.link(w.vol_id, { div_id: c.div_id, page: c.page }),
                                       ...(opts.ids ? { div_id: c.div_id } : {}) })),
    };
  }

  /** Bundle paragraphs into one result, honouring maxChars and the Ignatius recension choice. */
  pack(vol, rows, label, opts = {}, extra = {}) {
    const maxChars = opts.maxChars ?? 15000;
    const recension = opts.recension || 'shorter';
    const notes = [];
    if (rows.some((r) => r.recension)) {
      if (recension !== 'both') rows = rows.filter((r) => !r.recension || r.recension === recension);
      notes.push(`Ignatius: ANF prints a shorter and a longer recension side by side. The shorter is the middle ` +
                 `recension that modern editions and translations follow. Showing: ${recension}.`);
    } else if (rows.some((r) => r.work_id && /shorter-and-longer/.test(this.work(r.work_id).slug))) {
      notes.push('Ignatius: this chapter is printed in one recension only in ANF.');
    }
    const workCache = new Map();
    const getWork = (id) => {
      if (!workCache.has(id)) workCache.set(id, this.work(id));
      return workCache.get(id);
    };
    let used = 0;
    let truncated = 0;
    const passages = [];
    const pageList = [];
    for (const r of rows) {
      const p = this.passage(r, getWork(r.work_id));
      if (opts.ids) { p.vol_id = r.vol_id; p.div_id = r.div_id; p.para_id = r.para_id; }
      for (const pg of p.pages) pageList.push(pg);
      if (used + p.text.length > maxChars && passages.length) {
        p.text = null;
        truncated++;
      } else used += p.text.length;
      passages.push(p);
    }
    if (truncated) notes.push(`${truncated} passage(s) listed without text to keep the reply short; look them up individually.`);
    let authorship;
    const keys = new Set(passages.map((p) => (p.authorship ? p.authorship.note : '')));
    if (passages.length && keys.size === 1 && passages[0].authorship) {
      authorship = passages[0].authorship;
      for (const p of passages) delete p.authorship;
    }
    let pages = [...new Set(pageList)];
    if (extra.only_pages) {
      // for a page lookup, report the asked-for pages rather than every page the paragraphs touch
      pages = pages.filter((p) => { const o = this.pageOrd(vol, p).ord; return o >= extra.only_pages[0] && o <= extra.only_pages[1]; });
    }
    const out = {
      reference: label,
      vol_id: vol,
      pages: `${this.volLabel(vol)}:${this.pageRange(pages)}`,
      page_list: pages,
      scan_urls: pages.map((p) => ({ page: p, url: this.scanUrl(vol, p) })),
      passages,
    };
    if (authorship) out.authorship = authorship;
    if (notes.length) out.notes = notes;
    return out;
  }

  // ---------------------------------------------------------------- search

  /**
   * Full-text search (all words must occur; diacritics and case ignored; Greek works too).
   * @param opts.author, opts.work  filters (substring match on author / title)
   * @param opts.includeNotes       also search footnotes and editorial material
   */
  search(query, opts = {}) {
    const toks = words(query);
    if (!toks.length) return { error: 'empty query' };
    const era = this.eraOf(opts);
    if (era && era.error) return era;
    const ctx = this.contextFilter(opts);
    if (ctx && ctx.error) return ctx;
    const match = toks.map((t) => `"${t}"`).join(' ');
    return this.ftsRows(match, opts, opts.limit || 10).map(({ r, w }) => {
      const hit = this.firstHit(r.text, toks);
      const p = this.passage(r, w, hit ? [hit.start, hit.end] : null);
      p.text = this.snippet(r.text, hit);
      p.paragraph_pages = this.pageRange(this.paraPages(r));
      return p;
    });
  }

  ftsRows(match, opts, limit) {
    const filtered = !!(opts.author || opts.work);
    const kinds = (opts.includeNotes ? '' : "AND p.kind = 'text'") + this.eraSql('p.vol_id', this.eraOf(opts)) +
      this.contextSql('p.work_id', this.contextFilter(opts));
    const rows = this.q(`SELECT p.*, w.author AS w_author, w.title AS w_title, w.slug AS w_slug
                         FROM {p}paragraphs_fts f JOIN {p}paragraphs p ON p.para_rowid = f.rowid
                         JOIN {p}works w ON w.work_id = p.work_id
                         WHERE paragraphs_fts MATCH ? ${kinds} ORDER BY rank LIMIT ?`)
      .all(match, filtered ? limit * 20 : limit);
    let authors = null;
    if (opts.author) {
      const a = aliasNorm(opts.author);
      authors = new Set((this.aliases().authors.get(a) || []).map((h) => h.author));
      for (const r of rows) if (aliasNorm(r.w_author).includes(a)) authors.add(r.w_author);
    }
    const work = opts.work ? aliasNorm(opts.work) : null;
    const workIds = work ? new Set((this.aliases().works.get(work) || []).map((h) => h.work_id)) : null;
    return rows
      .filter((r) => !authors || authors.has(r.w_author))
      .filter((r) => !work || workIds.has(r.work_id) || aliasNorm(r.w_title).includes(work))
      .slice(0, limit)
      .map((r) => ({ r, w: { author: r.w_author, title: r.w_title, slug: r.w_slug } }));
  }

  firstHit(text, toks) {
    const t = tokensWithOffsets(text);
    const want = new Set(toks);
    const i = t.findIndex((x) => want.has(x.w));
    return i < 0 ? null : { start: t[i].start, end: t[i].end };
  }

  snippet(text, hit, radius = 220) {
    if (!hit || text.length <= radius * 2) return text;
    const a = Math.max(0, hit.start - radius);
    const b = Math.min(text.length, hit.end + radius);
    return (a > 0 ? '…' : '') + text.slice(a, b) + (b < text.length ? '…' : '');
  }

  // ---------------------------------------------------------------- verify

  /**
   * Is this quotation in the imported Fathers, and where exactly?
   *   status 'exact'   – same words in the same order (punctuation, case, diacritics ignored)
   *   status 'close'   – nearly the same; the ANF wording and the differences are returned
   *   status 'loose'   – a paraphrase of a real passage at best; do not present it as a quotation
   *   status 'not_found'
   */
  verify(quote, opts = {}) {
    const qt = words(quote);
    if (qt.length < 3) return { status: 'error', error: 'give at least three words to check' };
    const era = this.eraOf(opts);
    if (era && era.error) return { status: 'error', error: era.error };
    const ctx = this.contextFilter(opts);
    if (ctx && ctx.error) return { status: 'error', error: ctx.error };
    const base = { quote, link_note: this.targetWarning || undefined };

    // 1. exact phrase
    const exact = [];
    for (const { r, w } of this.ftsRows('"' + qt.join(' ') + '"', opts, 20)) {
      const t = tokensWithOffsets(r.text);
      for (let i = 0; i + qt.length <= t.length; i++) {
        let ok = true;
        for (let k = 0; k < qt.length; k++) if (t[i + k].w !== qt[k]) { ok = false; break; }
        if (ok) {
          const slice = [t[i].start, t[i + qt.length - 1].end];
          const p = this.passage(r, w, slice);
          p.context = this.snippet(r.text, { start: slice[0], end: slice[1] }, 160);
          exact.push(p);
          break;
        }
      }
    }
    if (exact.length) return { ...base, status: 'exact', matches: exact };

    // 2. near match: candidate paragraphs sharing the quote's rarer words, then local alignment
    const content = [...new Set(qt.filter((x) => !STOP.has(x) && x.length > 2))]
      .sort((a, b) => b.length - a.length).slice(0, 14);
    if (!content.length) return { ...base, status: 'not_found' };
    // a wide net: with all three series common words fill the first few dozen hits ('glory', 'God', 'man')
    const cands = this.ftsRows(content.map((x) => `"${x}"`).join(' OR '), opts, 400);
    const qc = qt.map(canon);
    let best = null;
    for (const { r, w } of cands) {
      const t = tokensWithOffsets(r.text);
      const al = align(qc, t.map((x) => canon(x.w)));
      // a tie goes to the tighter match: fewer words the quote lacks, then a shorter stretch of text
      // ('man fully alive': Irenaeus' 'the glory of God is a living man' over a longer sentence of Hilary's)
      const tighter = best && al.score === best.al.score &&
        (al.extra.length < best.al.extra.length ||
         (al.extra.length === best.al.extra.length && al.i1 - al.i0 < best.al.i1 - best.al.i0));
      if (!best || al.score > best.al.score || tighter) best = { r, w, t, al };
    }
    if (!best || best.al.score < 0.5) return { ...base, status: 'not_found' };
    const { r, w, t, al } = best;
    const slice = [t[al.i0].start, t[al.i1].end];
    const p = this.passage(r, w, slice);
    p.context = this.snippet(r.text, { start: slice[0], end: slice[1] }, 160);
    const status = al.score >= 0.85 ? 'close' : 'loose';
    const sent = sentenceAround(r.text, slice[0], slice[1]);
    return {
      ...base,
      status,
      similarity: Math.round(al.score * 100) / 100,
      anf_wording: p.text,
      anf_sentence: sent.text,
      anf_sentence_pages: this.pageRange(this.paraPages(r, sent.start, sent.end)),
      differences: { not_in_anf: al.missing, in_anf_not_in_quote: al.extra },
      advice: status === 'close'
        ? 'Quote the wording given here (anf_wording, as the edition prints it), not the version checked.'
        : 'This is at best a paraphrase of the passage shown; do not present the checked words as a quotation.',
      matches: [p],
    };
  }

  // ---------------------------------------------------------------- scripture

  /**
   * Every spot where a Bible passage is cited, quoted or alluded to.
   * @param opts.directOnly  only the Father's own citations and footnotes that simply give the reference
   * @param opts.limit       most citations to return (default 200)
   */
  scripture(passage, opts = {}) {
    const b = parseBibleRef(passage);
    if (!b) return { error: `could not read the Bible reference '${passage}'` };
    if (b.lo > b.hi) return { error: `${passage}: the range runs backwards` };
    const r = this.scriptureByKey(b.book, b.lo, b.hi, opts);
    if (r.error) return r;
    const out = { passage, count: r.count };
    if (r.truncated) out.truncated = true;
    out.citations = r.citations;
    out.notes = ['Only passages the ANF/NPNF translators/editors footnoted (or CCEL tagged) are indexed; ' +
                 'an unfootnoted allusion will not appear. relation: inline = the Father names the passage himself; ' +
                 'reference = a footnote gives it at that spot; compare = a "Comp./cf." note; other = mentioned in an editorial remark.'];
    out.link_note = this.targetWarning || undefined;
    return out;
  }

  /**
   * scripture() for a passage already given as a USFM book code and chapter*1000+verse bounds
   * (verse 0 = a whole-chapter reference) — what River Bible's module sends. A citation is
   * returned when its range overlaps lo..hi, so whole-chapter and range references are found
   * from any verse inside them.
   * @param opts.directOnly  as for scripture()
   * @param opts.limit       most citations to return (default 200, at most 3000)
   * @param opts.byVerse     order by the cited verse first, then by volume and page
   * @returns { count, truncated, citations }; each citation also carries start_key/end_key
   *          (the range it cites) and author/work.
   */
  scriptureByKey(usfm, lo, hi, opts = {}) {
    if (typeof usfm !== 'string' || !/^[1-4A-Z][A-Z0-9]{2}$/.test(usfm)) return { error: `'${usfm}' is not a USFM book code` };
    lo = Math.trunc(Number(lo)); hi = Math.trunc(Number(hi));
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { error: 'lo and hi must be chapter*1000+verse numbers' };
    const era = this.eraOf(opts);
    if (era && era.error) return era;
    const ctx = this.contextFilter(opts);
    if (ctx && ctx.error) return ctx;
    let sql = `SELECT r.*, c.vol_id, c.div_id, c.para_id, c.book, c.chapter, c.section, c.kind AS para_kind,
                      c.recension, c.work_id, n.note_id, n.text AS note_text, w.author, w.title, w.slug
               FROM {p}scripture_refs r
               JOIN {p}paragraphs c ON c.para_rowid = r.cited_para
               LEFT JOIN {p}paragraphs n ON n.para_rowid = r.note_rowid
               JOIN {p}works w ON w.work_id = c.work_id
               JOIN {p}volumes v ON v.vol_id = c.vol_id
               WHERE r.usfm_book = ? AND r.start_key <= ? AND r.end_key >= ?`;
    if (opts.directOnly) sql += " AND (r.source = 'text' OR r.relation = 'reference')";
    sql += this.eraSql('c.vol_id', era) + this.contextSql('c.work_id', ctx);
    sql += opts.byVerse
      ? ' ORDER BY r.start_key, r.end_key, v.series, v.vol_num, c.ord, r.anchor_offset LIMIT ?'
      : ' ORDER BY v.series, v.vol_num, c.ord, r.anchor_offset LIMIT ?';
    const limit = Math.min(Math.max(1, Math.trunc(Number(opts.limit)) || 200), 3000);
    const rows = this.q(sql).all(usfm, hi, lo, limit + 1);
    const truncated = rows.length > limit;
    const citations = rows.slice(0, limit).map((r) => {
      const loc = this.locLabel(r);
      const item = {
        citation: `${r.author}, ${r.title}${loc ? ' ' + loc : ''} (${this.volLabel(r.vol_id)}:${r.anchor_page})`,
        author: r.author,
        work: r.title,
        scripture_as_printed: r.label,
        start_key: r.start_key,
        end_key: r.end_key,
        relation: r.source === 'text' ? 'inline' : r.relation,
        where: r.source === 'text' ? "in the Father's text" : `footnote ${r.note_id}`,
        cited_text: r.cited_text,
        link: this.link(r.vol_id, { div_id: r.div_id, para_id: r.para_id, note_id: r.note_id, page: r.anchor_page, work_slug: r.slug, loc }),
        scan_url: this.scanUrl(r.vol_id, r.anchor_page),
      };
      if (r.recension) item.recension = r.recension;
      const when = this.written(r.work_id);
      if (when) item.written = when;
      const a = r.recension !== 'shorter' ? this.authorship(r.work_id) : null;
      if (a) item.authorship = a;
      if (r.para_kind !== 'text') item.caution = "cited in editorial material, not the Father's own text";
      if (r.source === 'note' && r.relation !== 'reference') item.note_text = r.note_text;
      return item;
    });
    return { count: citations.length, truncated, citations };
  }

  // ---------------------------------------------------------------- catalogue

  /**
   * The names a citation may use, for finding citations in running text (River's embed.js):
   *   works:   every work alias, normalized ('adv haer', 'against heresies')
   *   authors: every author alias, with byDefault true when the author alone names a work
   *            ('Irenaeus 3.3.2' means Against Heresies)
   * Matching text against these is the caller's job; resolve() has the last word on what a match means.
   */
  citationNames() {
    const works = this.q(`SELECT DISTINCT a.alias_norm FROM {p}work_aliases a JOIN {p}works w USING (work_id)
                          WHERE w.editorial = 0 ORDER BY a.alias_norm`).all().map((r) => r.alias_norm);
    const authors = this.q(`SELECT alias_norm, max(default_work IS NOT NULL) AS d FROM {p}author_aliases
                            GROUP BY alias_norm ORDER BY alias_norm`).all()
      .map((r) => ({ alias: r.alias_norm, byDefault: !!r.d }));
    return { works, authors };
  }

  /** @param opts.era, opts.from, opts.to, opts.place, opts.placeCertain, opts.dateCertain  as for search() */
  listWorks(opts = {}) {
    const era = this.eraOf(opts);
    if (era && era.error) return era;
    const ctx = this.contextFilter(opts);
    if (ctx && ctx.error) return ctx;
    return this.q(`SELECT w.vol_id, w.author, w.title, w.slug, w.first_page, w.last_page,
                     (SELECT group_concat(alias_norm, ', ') FROM (SELECT alias_norm FROM {p}work_aliases a
                        WHERE a.work_id = w.work_id ORDER BY length(alias_norm) LIMIT 4)) AS abbreviations, w.work_id
                   FROM {p}works w WHERE w.editorial = 0${this.eraSql('w.vol_id', era)}${this.contextSql('w.work_id', ctx)} ORDER BY w.work_id`).all()
      .map(({ work_id: id, ...w }) => {
        const a = this.authorship(id);
        const when = this.written(id);
        return { ...w, pages: `${this.volLabel(w.vol_id)}:${w.first_page}–${w.last_page}`,
                 ...(when ? { written: when } : {}),
                 ...(a ? { authorship: { status: a.status, note: a.note } } : {}) };
      });
  }
}

/** Widen [start,end) to whole sentences (ANF uses ; and : inside long periods, so only . ? ! end one). */
function sentenceAround(text, start, end) {
  const before = text.slice(0, start);
  const m = /[.?!][”’"\])]*\s+(?=[^.?!]*$)/.exec(before);
  const a = m ? m.index + m[0].length : 0;
  const after = /[.?!][”’"\])]*(\s|$)/.exec(text.slice(end));
  const b = after ? end + after.index + after[0].trimEnd().length : text.length;
  return { start: a, end: b, text: text.slice(a, b).trim() };
}

// ------------------------------------------------------------------ local alignment

/**
 * Smith–Waterman over word tokens. Returns the best-matching span of `b` for query `a`:
 * {score: matched words / words in a, i0, i1: token indices in b, missing, extra}.
 */
function align(a, b) {
  const M = 3, X = -1, G = -1;   // a match outweighs a two-word gap: 'glory of God is [a living] man'
  const n = a.length, m = b.length;
  if (!m) return { score: 0 };
  const H = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  let best = 0, bi = 0, bj = 0;
  for (let i = 1; i <= n; i++) {
    const Hi = H[i], Hp = H[i - 1];
    for (let j = 1; j <= m; j++) {
      const v = Math.max(0, Hp[j - 1] + (a[i - 1] === b[j - 1] ? M : X), Hp[j] + G, Hi[j - 1] + G);
      Hi[j] = v;
      if (v > best) { best = v; bi = i; bj = j; }
    }
  }
  if (!best) return { score: 0 };
  // traceback
  let i = bi, j = bj, matched = 0;
  const missing = [], extra = [];
  while (i > 0 && j > 0 && H[i][j] > 0) {
    const v = H[i][j];
    if (a[i - 1] === b[j - 1] && v === H[i - 1][j - 1] + M) { matched++; i--; j--; }
    else if (v === H[i - 1][j - 1] + X) { missing.push(a[i - 1]); extra.push(b[j - 1]); i--; j--; }
    else if (v === H[i - 1][j] + G) { missing.push(a[i - 1]); i--; }
    else { extra.push(b[j - 1]); j--; }
  }
  // words of the quote outside the aligned span also count as missing
  for (let k = 0; k < i; k++) missing.push(a[k]);
  for (let k = bi; k < n; k++) missing.push(a[k]);
  return { score: matched / n, i0: j, i1: bj - 1, missing: missing.reverse(), extra: extra.reverse() };
}

module.exports = { Fathers, ERAS, eraKey, yearsLabel, parseBibleRef, norm, words, align };
