'use strict';
// River Bible module: the Fathers as documents River reads in its own reader tabs, and search
// results that open them. Runs in River's sandbox like server.js (no Node APIs). See River's
// modules/README.md, "Documents" and "Search", for the shapes returned here.
//
// A document is one CCEL division of a volume (a chapter, a letter, an introduction, or for a
// division that only holds others, such as a book of Against Heresies, its table of contents), or
// a passage: a run of paragraphs, perhaps only some of their sentences. References:
//
//   anf                          the volumes (ANF and NPNF)
//   anf01, npnf101               a volume's contents
//   anf01/ix.iv.iv               Against Heresies 3.3 (Irenaeus), the whole chapter
//   anf01/ix.iv.iv#ix.iv.iv-p3   the whole chapter, with that paragraph (or '#a~b', those) marked
//   anf01/ix.iv.iv-p2            Against Heresies 3.3.2 alone
//   anf01/ix.iv.xxiv-p1~ix.iv.xxv-p7    from one paragraph to another, across chapters
//   anf01/ix.iv.iv-p2[1-2]       sentences 1 to 2 of that passage
//   npnf101/vi.VIII.XII          Confessions 8.12 (NPNF ids keep CCEL's capitals)
//
// Anything else is read as a citation ('AH 3.3.2', 'AH 3.23-3.24', 'Irenaeus, Adv. Haer.
// III.iii.2', 'ANF 1:415'), optionally with sentences ('AH 3.3.2[1]', 'AH 3.24.1[1-2]'), and
// opens just the passage cited.
//
// Several references separated by ';' open as one list, each passage under its own heading, the way
// River opens '1 Pet 1:2; Jas 5:4'. A part that is only numbers continues the work before it:
// 'AH 3.3.2; 3.4.1', 'Clement of Alexandria, The Instructor 2.7; 3.11; Stromata 6.14'.

const { words } = require('./fathers-queries');

// USFM book code -> the English name River uses, so River can open the passage.
const BOOK_NAMES = {
  GEN: 'Genesis', EXO: 'Exodus', LEV: 'Leviticus', NUM: 'Numbers', DEU: 'Deuteronomy', JOS: 'Joshua', JDG: 'Judges',
  RUT: 'Ruth', '1SA': '1 Samuel', '2SA': '2 Samuel', '1KI': '1 Kings', '2KI': '2 Kings', '1CH': '1 Chronicles',
  '2CH': '2 Chronicles', EZR: 'Ezra', NEH: 'Nehemiah', EST: 'Esther', JOB: 'Job', PSA: 'Psalms', PRO: 'Proverbs',
  ECC: 'Ecclesiastes', SNG: 'Song of Solomon', ISA: 'Isaiah', JER: 'Jeremiah', LAM: 'Lamentations', EZK: 'Ezekiel',
  DAN: 'Daniel', HOS: 'Hosea', JOL: 'Joel', AMO: 'Amos', OBA: 'Obadiah', JON: 'Jonah', MIC: 'Micah', NAM: 'Nahum',
  HAB: 'Habakkuk', ZEP: 'Zephaniah', HAG: 'Haggai', ZEC: 'Zechariah', MAL: 'Malachi',
  MAT: 'Matthew', MRK: 'Mark', LUK: 'Luke', JHN: 'John', ACT: 'Acts', ROM: 'Romans', '1CO': '1 Corinthians',
  '2CO': '2 Corinthians', GAL: 'Galatians', EPH: 'Ephesians', PHP: 'Philippians', COL: 'Colossians',
  '1TH': '1 Thessalonians', '2TH': '2 Thessalonians', '1TI': '1 Timothy', '2TI': '2 Timothy', TIT: 'Titus',
  PHM: 'Philemon', HEB: 'Hebrews', JAS: 'James', '1PE': '1 Peter', '2PE': '2 Peter', '1JN': '1 John', '2JN': '2 John',
  '3JN': '3 John', JUD: 'Jude', REV: 'Revelation',
  TOB: 'Tobit', JDT: 'Judith', ESG: 'Greek Esther', WIS: 'Wisdom of Solomon', SIR: 'Sirach', BAR: 'Baruch',
  LJE: 'Letter of Jeremiah', S3Y: 'Prayer of Azariah', SUS: 'Susanna', BEL: 'Bel and the Dragon', '1MA': '1 Maccabees',
  '2MA': '2 Maccabees', '3MA': '3 Maccabees', '4MA': '4 Maccabees', '1ES': '1 Esdras', '2ES': '2 Esdras',
  MAN: 'Prayer of Manasseh', PS2: 'Psalm 151',
};

// volumes are anfNN, npnf1NN, npnf2NN; CCEL's NPNF division ids have capitals and underscores ('vi.VIII.I', 'ii.I_1')
const DOC_REF_RE = /^((?:anf|npnf[12]|pearse|archive|web)\d\d)(?:\/([a-z0-9._]+)(?:#([a-z0-9._\-]*)(?:~([a-z0-9._\-]+))?)?)?$/i;
// series whose volumes are named by title and translator, not by number (Pearse's texts; archive.org scans; other websites)
const LABELED = new Set(['Pearse', 'Archive', 'Web']);

/** 'ANF 1'; a Pearse volume, one work, by its title: 'Macarius Magnes, Apocriticus'. */
function volName(v) {
  return LABELED.has(v.series) ? v.title : `${v.series} ${v.vol_num}`;
}
const PASSAGE_RE = /^((?:anf|npnf[12]|pearse|archive|web)\d\d)\/([a-z0-9._]+-p\d+)(?:~([a-z0-9._]+-p\d+))?(?:\[(\d+)(?:-(\d+))?\])?$/i;
// Sentences after a citation: 'AH 3.3.2[1]', 'AH 3.24.1 [1-2]'.
const SENTENCES_RE = /\s*\[\s*(\d+)\s*(?:[-–—]\s*(\d+)\s*)?\]\s*$/;

// ---------------------------------------------------------------- sentences

// Words a full stop follows without ending the sentence ('cf. Matt.', 'St. Paul'); single letters
// (initials) are also passed over.
const ABBR = new Set(('cf viz ver vers vol vols chap chaps ch ib ibid id ed edd eds st mr dr comp lib ep epp op cit sc ' +
  'gen ex exod lev num deut josh judg sam kgs chron neh esth ps pss prov eccl eccles cant isa jer lam ezek dan hos obad ' +
  'mic nah hab zeph hag zech mal matt mk lk jn rom cor gal eph phil col thess tim tit philem heb jas pet rev ecclus wisd ' +
  'macc esd tob bar sir p pp n nn l ll fol bk bks c cc no art sect sec cap capp hom serm tr trans').split(' '));
const CLOSERS = '"\'”’)]';
const OPENERS = '"\'“‘([';

/**
 * A paragraph's sentences, as [start, end] offsets (end before the space that follows). A sentence
 * ends at . ? or ! (and any closing quotes or brackets) followed by a capital, but never inside
 * balanced (…) or […], or after an abbreviation. The printed section number ('2. ', 'II. ') is
 * not part of the first sentence.
 */
function sentences(text) {
  const inside = new Uint8Array(text.length);
  const open = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') open.push([c, i]);
    else if ((c === ')' || c === ']') && open.length) {
      const want = c === ')' ? '(' : '[';
      for (let k = open.length - 1; k >= 0; k--) {
        if (open[k][0] !== want) continue;
        for (let x = open[k][1] + 1; x < i; x++) inside[x] = 1;
        open.length = k;
        break;
      }
    }
  }
  const out = [];
  const lead = /^\s*(?:\d+|[IVXLC]+)\.\s+/.exec(text);
  let start = lead ? lead[0].length : 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if ((c !== '.' && c !== '?' && c !== '!') || inside[i]) continue;
    let j = i + 1;
    while (j < text.length && ('.?!' + CLOSERS).includes(text[j])) j++;
    if (j >= text.length || !/\s/.test(text[j])) continue;
    let k = j;
    while (k < text.length && /\s/.test(text[k])) k++;
    let m = k;
    while (m < text.length && OPENERS.includes(text[m])) m++;
    if (m >= text.length || !/\p{Lu}/u.test(text[m])) continue;
    if (c === '.' && text[i + 1] !== '.') {
      const w = /(\p{L}+)$/u.exec(text.slice(Math.max(0, i - 12), i));
      if (w && (w[1].length === 1 || ABBR.has(w[1].toLowerCase()))) continue;
    }
    out.push([start, j]);
    start = k;
    i = k - 1;
  }
  const tail = text.slice(start).trimEnd();
  if (tail) out.push([start, start + tail.length]);
  return out;
}

/**
 * 'AH 3.3.2; 3.4.1; Justin, Apology 3' -> ['AH 3.3.2', 'AH 3.4.1', 'Justin, Apology 3']: the citations
 * of a list, each whole. A part with no letters in it continues the work of the part before.
 */
const LIST_MAX = 100;
function listParts(ref) {
  const out = [];
  let work = '';
  for (const raw of ref.split(';')) {
    const p = raw.trim();
    if (!p) continue;
    const full = !/\p{L}/u.test(p) && work ? `${work} ${p}` : p;
    out.push(full);
    const m = /^(.*\p{L}.*?)\s+[\d.–—-]+(?:\s*\[[^\]]*\])?$/u.exec(full);
    work = m ? m[1] : '';
  }
  return out;
}

function fail(message, statusCode) {
  const e = new Error(message);
  e.statusCode = statusCode || 404;
  throw e;
}

/** 'JHN', 3016, 3016 -> 'John 3:16'; verse 0 means the whole chapter. */
function bibleRef(usfm, startKey, endKey) {
  const name = BOOK_NAMES[usfm];
  if (!name || !startKey) return null;
  const c1 = Math.floor(startKey / 1000), v1 = startKey % 1000;
  const c2 = Math.floor(endKey / 1000), v2 = endKey % 1000;
  const book = name === 'Psalms' ? 'Psalm' : name;
  if (v1 === 0) return c2 > c1 ? `${book} ${c1}-${c2}` : `${book} ${c1}`;
  if (c2 !== c1) return `${book} ${c1}:${v1}-${c2}:${v2 || 999}`;
  return v2 > v1 ? `${book} ${c1}:${v1}-${v2}` : `${book} ${c1}:${v1}`;
}

// Where a printed label ('1 Pet. v. 1-5') is in a text that may print it with an en dash.
function findLabel(text, label, near) {
  if (!label) return -1;
  const flat = (s) => s.replace(/[–—]/g, '-');
  const t = flat(text), l = flat(label);
  if (near != null && t.substr(near, l.length) === l) return near;
  const hits = [];
  for (let i = t.indexOf(l); i >= 0; i = t.indexOf(l, i + 1)) hits.push(i);
  if (!hits.length) return -1;
  if (near == null) return hits[0];
  return hits.reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a));
}

// The first clause of a long CCEL division title: 'Chapter III.—A refutation…' -> 'Chapter III'.
function shortTitle(t) {
  if (!t) return '';
  const s = t.split(/\.?—|\.\s/)[0].replace(/\.$/, '').trim();
  return s.length > 80 ? s.slice(0, 77) + '…' : s;
}

class FatherDocuments {
  constructor(fathers) {
    this.f = fathers;
    this._divs = new Map();   // vol -> { list (by ord), byId, withText:Set }
    this._paras = new Map();  // vol -> { list (reading order), pos: para_id -> index, count: div_id -> n }
  }

  /** A volume's text paragraphs (not notes) in reading order, with what's needed to cite them. */
  paras(vol) {
    if (!this._paras.has(vol)) {
      const list = this.q(`SELECT para_rowid, para_id, div_id, work_id, book, chapter, section, kind FROM {p}paragraphs
                           WHERE vol_id=? AND kind != 'note' ORDER BY para_rowid`).all(vol);
      const pos = new Map(list.map((p, i) => [p.para_id, i]));
      // count: each division's paragraphs; textCount: those that aren't editorial (a chapter's heading line).
      const count = new Map(), textCount = new Map();
      for (const p of list) {
        count.set(p.div_id, (count.get(p.div_id) || 0) + 1);
        if (p.kind !== 'editorial') textCount.set(p.div_id, (textCount.get(p.div_id) || 0) + 1);
      }
      this._paras.set(vol, { list, pos, count, textCount });
    }
    return this._paras.get(vol);
  }

  q(sql) { return this.f.q(sql); }

  volumes() {
    return this.q("SELECT vol_id, series, vol_num, title, label FROM {p}volumes ORDER BY CASE series WHEN 'ANF' THEN 1 WHEN 'NPNF1' THEN 2 WHEN 'NPNF2' THEN 3 WHEN 'Pearse' THEN 4 WHEN 'Archive' THEN 5 ELSE 6 END, vol_num").all();
  }

  divs(vol) {
    if (!this._divs.has(vol)) {
      const list = this.q('SELECT div_id, parent_id, level, ord, title, book, chapter, work_id, first_page, last_page FROM {p}divisions WHERE vol_id=? ORDER BY ord').all(vol);
      const byId = new Map(list.map((d) => [d.div_id, d]));
      const withText = new Set(this.q('SELECT DISTINCT div_id FROM {p}paragraphs WHERE vol_id=?').all(vol).map((r) => r.div_id));
      this._divs.set(vol, { list, byId, withText });
    }
    return this._divs.get(vol);
  }

  volTitle(vol) {
    const v = this.f.volume(vol);
    return v ? volName(v) : vol;
  }

  /** The citation for a division: 'Irenaeus, Against Heresies 3.3', or its own title. */
  divTitle(vol, d) {
    const w = d.work_id != null ? this.f.work(d.work_id) : null;
    if (!w) return `${this.volTitle(vol)}: ${shortTitle(d.title) || d.div_id}`;
    const who = w.author && w.author !== 'Anonymous' && !w.editorial ? `${w.author}, ` : '';
    const nums = [d.book, d.chapter].filter((x) => x != null);
    if (d.chapter === 0) return `${who}${w.title}${d.book != null ? ' ' + d.book : ''}, Preface`;
    if (nums.length) return `${who}${w.title} ${nums.join('.')}`;
    const own = shortTitle(d.title);
    if (!own || own.toLowerCase() === w.title.toLowerCase()) return `${who}${w.title}`;
    return `${who}${w.title}: ${own}`;
  }

  link(vol, d) {
    return { ref: `${vol}/${d.div_id}`, title: this.divTitle(vol, d) };
  }

  /** A document from a reference River sent. typed: the reader typed it; null if it isn't ours. */
  open(ref, typed) {
    ref = String(ref).trim();
    if (ref.includes(';')) {
      const parts = listParts(ref);
      if (parts.length > LIST_MAX) fail(`a list can have at most ${LIST_MAX} references`, 400);
      return this.list(parts, typed);
    }
    if (ref.toLowerCase() === 'anf') return this.volumeList();
    const m = DOC_REF_RE.exec(ref);
    if (m) {
      const vol = m[1].toLowerCase();
      if (!this.f.volume(vol)) fail(`${vol} is not imported`);
      if (!m[2]) return this.volumeContents(vol);
      return this.division(vol, m[2], m[3] ? [m[3], m[4] || m[3]] : null);
    }
    const pm = PASSAGE_RE.exec(ref);
    if (pm) {
      const vol = pm[1].toLowerCase();
      if (!this.f.volume(vol)) fail(`${vol} is not imported`);
      return this.passage(vol, pm[2], pm[3] || pm[2], pm[4] ? [+pm[4], +(pm[5] || pm[4])] : null);
    }
    const sm = SENTENCES_RE.exec(ref);
    const cite = sm ? ref.slice(0, sm.index).trim() : ref;
    const sent = sm ? [+sm[1], +(sm[2] || sm[1])] : null;
    // Typed into River's address bar: only something with a number in it is taken as a citation,
    // so a word that happens to be a title ('Apology') still searches.
    if (typed && !/\d/.test(cite)) return null;
    const res = this.f.resolve(cite, { ids: true, recension: 'both', maxChars: 1e9 });
    if (res.error) {
      if (typed && /^no imported work matches/.test(res.error)) return null;
      fail(res.error + (res.candidates ? ': ' + res.candidates.slice(0, 8).join('; ') : ''));
    }
    const notices = [].concat(res.notes || []);
    if (res.page_check && !res.page_check.agrees) {
      notices.push(`The citation gives ${res.page_check.claimed}, but the passage is on ${res.page_check.actual || res.pages}.`);
    }
    if (sent && !(sent[0] >= 1 && sent[1] >= sent[0])) fail(`${ref}: the sentences are numbered from 1, first to last`);
    if (res.chapters) {
      // A whole book: its contents.
      if (sent) fail(`${ref}: give a chapter or section to number sentences in, not a whole book`);
      const d0 = this.divs(res.vol_id).byId.get(res.chapters[0].div_id);
      const parent = d0 && d0.parent_id ? d0.parent_id : d0 && d0.div_id;
      return this.division(res.vol_id, parent, null, []);
    }
    const ps = (res.passages || []).filter((p) => p.div_id);
    if (!ps.length) fail(`nothing to show for ${ref}`);
    const vol = ps[0].vol_id;
    const P = this.paras(vol);
    const at = ps.map((p) => P.pos.get(p.para_id)).filter((i) => i != null);
    if (!at.length) {
      // Only notes were cited (rare): their chapter, with the paragraph they belong to marked.
      return this.division(vol, ps[0].div_id, [ps[0].para_id, ps[0].para_id], notices);
    }
    const i = Math.min(...at), j = Math.max(...at);
    return this.passage(vol, P.list[i].para_id, P.list[j].para_id, sent, notices);
  }

  /**
   * Several citations as one document: each passage under a heading with its title, in the order
   * given (a passage given twice is shown once). A part that can't be found is a notice, not a
   * failure, unless none can. typed: the reader typed it; null if the first part isn't a citation.
   */
  list(parts, typed) {
    const docs = [], notices = [], seen = new Set();
    let firstError = null;
    for (const p of parts) {
      let d;
      try { d = this.open(p, typed); } catch (e) { firstError = firstError || e; notices.push(`${p}: ${e.message}`); continue; }
      if (d == null) {
        if (!docs.length && !notices.length) return null;
        notices.push(`${p}: not a citation`);
        continue;
      }
      if (seen.has(d.ref)) continue;
      seen.add(d.ref);
      docs.push(d);
    }
    if (!docs.length) throw firstError || fail(`nothing to show for ${parts.join('; ')}`);
    if (docs.length === 1 && !notices.length) return docs[0];
    const blocks = [], focus = [];
    for (const d of docs) {
      blocks.push({ type: 'heading', text: d.title });
      for (const b of d.blocks) blocks.push(b);
      for (const f of d.focus || []) focus.push(f);
      for (const n of d.notices || []) {
        const t = `${d.title}: ${n}`;
        if (!notices.includes(t)) notices.push(t);
      }
    }
    const who = new Set(docs.map((d) => (/^([^,]+), /.exec(d.title) || [])[1] || ''));
    const author = who.size === 1 ? [...who][0] : '';
    const title = `${author ? author + ': ' : ''}${docs.length} passage${docs.length === 1 ? '' : 's'}`;
    return {
      ref: docs.map((d) => d.ref).join('; '),
      title,
      heading: title,
      subtitle: docs.map((d) => d.title.replace(author ? author + ', ' : '', '')).join(' · ').slice(0, 480),
      notices: notices.slice(0, 20),
      focus,
      blocks,
      up: null, prev: null, next: null,
      links: [],
    };
  }

  /** The reference of a passage: 'anf01/ix.iv.iv-p2', 'anf01/a~b', with '[1]' or '[1-2]' for sentences. */
  passageRef(vol, a, b, sent) {
    return `${vol}/${a}${b !== a ? '~' + b : ''}` +
      (sent ? `[${sent[0]}${sent[1] !== sent[0] ? '-' + sent[1] : ''}]` : '');
  }

  /** True when sel (consecutive index entries) is every paragraph of the divisions it touches. */
  isWhole(vol, sel) {
    // All of each division, or all its text: a chapter cited by number ('On Fasting 10') starts after
    // the chapter's heading line ('Chapter X.—Of Stations…'), and is still the whole chapter.
    const P = this.paras(vol);
    const n = new Map(), t = new Map();
    for (const p of sel) {
      n.set(p.div_id, (n.get(p.div_id) || 0) + 1);
      if (p.kind !== 'editorial') t.set(p.div_id, (t.get(p.div_id) || 0) + 1);
    }
    return [...n].every(([d, k]) => P.count.get(d) === k || (t.get(d) > 0 && P.textCount.get(d) === t.get(d)));
  }

  /** 'Irenæus, Against Heresies 3.24.2', '… 3.24.1–3', '… 3.23–3.24', '… 3.24.1[1–2]'. */
  passageTitle(vol, sel, sent) {
    const D = this.divs(vol);
    const first = sel[0], last = sel[sel.length - 1];
    const d1 = D.byId.get(first.div_id), d2 = D.byId.get(last.div_id);
    const w = first.work_id != null ? this.f.work(first.work_id) : null;
    const a = this.f.locLabel(first), b = this.f.locLabel(last);
    let t;
    if (this.isWhole(vol, sel) || !w || !a) {
      t = this.divTitle(vol, d1);
      if (d2 !== d1) {
        const n2 = [d2.book, d2.chapter].filter((x) => x != null).join('.');
        t += n2 && d1.chapter != null ? '–' + n2 : ' – ' + (shortTitle(d2.title) || d2.div_id);
      }
    } else {
      const who = w.author && w.author !== 'Anonymous' && !w.editorial ? `${w.author}, ` : '';
      t = `${who}${w.title} ${a}`;
      if (b && b !== a) {
        const pa = a.split('.'), pb = b.split('.');
        const sameChapter = pa.length === pb.length && pa.slice(0, -1).join('.') === pb.slice(0, -1).join('.');
        t += '–' + (sameChapter ? pb[pb.length - 1] : b);
      }
    }
    if (sent) t += sent[0] === sent[1] ? `[${sent[0]}]` : `[${sent[0]}–${sent[1]}]`;
    return t;
  }

  /** The section (or, where a chapter has no sections, the chapter) paragraph k is in, as [from, to]. */
  unitAround(vol, k) {
    const L = this.paras(vol).list;
    const key = (p) => p.div_id + '|' + (p.section == null ? '' : p.section);
    const kk = key(L[k]);
    let a = k, b = k;
    while (a > 0 && key(L[a - 1]) === kk) a--;
    while (b < L.length - 1 && key(L[b + 1]) === kk) b++;
    return [a, b];
  }

  /** A link to the paragraphs from index a to b: the division's own reference when that's all of it. */
  rangeLink(vol, a, b, sent) {
    const sel = this.paras(vol).list.slice(a, b + 1);
    const one = sel[0].div_id === sel[sel.length - 1].div_id;
    if (one && !sent && this.isWhole(vol, sel)) return this.link(vol, this.divs(vol).byId.get(sel[0].div_id));
    return { ref: this.passageRef(vol, sel[0].para_id, sel[sel.length - 1].para_id, sent), title: this.passageTitle(vol, sel, sent) };
  }

  /**
   * The paragraphs from aId to bId (reading order, across divisions), and nothing else; sent:
   * [first, last] sentence of them, counted from 1. Nothing is marked: all that's shown was asked for.
   */
  passage(vol, aId, bId, sent, notices) {
    const P = this.paras(vol);
    let i = P.pos.get(aId), j = P.pos.get(bId);
    if (i == null || j == null) fail(`${this.volTitle(vol)} has no paragraph '${i == null ? aId : bId}'`);
    if (j < i) [i, j] = [j, i];
    const sel = P.list.slice(i, j + 1);
    const divIds = [...new Set(sel.map((p) => p.div_id))];
    const whole = this.isWhole(vol, sel);
    if (whole && divIds.length === 1 && !sent) return this.division(vol, divIds[0], null, notices);

    const lo = sel[0].para_rowid, hi = sel[sel.length - 1].para_rowid;
    const text = this.q(`SELECT * FROM {p}paragraphs WHERE vol_id=? AND kind != 'note' AND para_rowid BETWEEN ? AND ?
                         ORDER BY para_rowid`).all(vol, lo, hi);
    const notes = this.q(`SELECT * FROM {p}paragraphs WHERE vol_id=? AND kind = 'note' AND note_parent BETWEEN ? AND ?
                          ORDER BY para_rowid`).all(vol, lo, hi);

    // Sentences: which part of which paragraph. A paragraph's notes go with the sentence they follow.
    // Where ANF prints two recensions (Ignatius), each is counted on its own: [1] is the first
    // sentence of both.
    let excerpt = null, total = 0;
    if (sent) {
      const byText = new Map();
      for (const r of text) {
        const k = r.recension || '';
        if (!byText.has(k)) byText.set(k, []);
        for (const [s, e] of sentences(r.text)) byText.get(k).push({ r, s, e });
      }
      total = Math.max(0, ...[...byText.values()].map((a) => a.length));
      if (sent[0] > total) {
        fail(`${this.passageTitle(vol, sel, null)} has ${total} sentence${total === 1 ? '' : 's'}`);
      }
      sent = [sent[0], Math.min(sent[1], total)];
      excerpt = new Map();
      for (const all of byText.values()) {
        for (let k = sent[0] - 1; k < Math.min(sent[1], all.length); k++) {
          const { r, s, e } = all[k];
          const after = all[k + 1] && all[k + 1].r === r ? all[k + 1].s : r.text.length;
          const x = excerpt.get(r.para_id);
          if (x) { x[1] = e; x[2] = after; } else excerpt.set(r.para_id, [s, e, after]);
        }
      }
    }

    const { blocks, pages } = this.paraBlocks(vol, text, notes, excerpt, divIds.length > 1);
    const D = this.divs(vol);
    const d1 = D.byId.get(divIds[0]);
    const w = d1.work_id != null ? this.f.work(d1.work_id) : null;
    const title = this.passageTitle(vol, sel, sent);

    // Previous / next: the same kind of step as what's shown. Sentences step by sentence, then on
    // into the neighbouring section; sections by section; whole chapters by chapter.
    const L = P.list;
    let prev = null, next = null;
    if (whole && !sent) {
      if (i > 0) prev = this.link(vol, D.byId.get(L[i - 1].div_id));
      if (j < L.length - 1) next = this.link(vol, D.byId.get(L[j + 1].div_id));
    } else {
      if (sent && sent[0] > 1) prev = this.rangeLink(vol, i, j, [sent[0] - 1, sent[0] - 1]);
      else if (i > 0) {
        // The unit before this one, never overlapping what's shown. A heading line just before the
        // passage, in its own chapter, isn't a step of its own: step past it.
        let k = i - 1;
        while (k > 0 && L[k].kind === 'editorial' && L[k].div_id === L[i].div_id) k--;
        const [a, b] = this.unitAround(vol, k);
        prev = this.rangeLink(vol, a, Math.min(b, i - 1));
      }
      if (sent && sent[1] < total) next = this.rangeLink(vol, i, j, [sent[1] + 1, sent[1] + 1]);
      else if (j < L.length - 1) {
        const [a, b] = this.unitAround(vol, j + 1);
        next = this.rangeLink(vol, Math.max(a, j + 1), b);
      }
    }

    // Up: the whole chapter, with this passage marked in it.
    let up;
    if (whole) {
      const parent = d1.parent_id ? D.byId.get(d1.parent_id) : null;
      up = parent ? this.link(vol, parent) : { ref: vol, title: `${this.volTitle(vol)} contents` };
    } else {
      const inD1 = sel.filter((p) => p.div_id === d1.div_id);
      const a = inD1[0].para_id, b = inD1[inD1.length - 1].para_id;
      up = { ref: `${vol}/${d1.div_id}#${a}${b !== a ? '~' + b : ''}`, title: this.divTitle(vol, d1) };
    }

    const by = w && w.author && !w.editorial ? `${w.author} · ` : '';
    const pageText = pages[0] ? `${this.volTitle(vol)}:${pages[0]}${pages[1] && pages[1] !== pages[0] ? '–' + pages[1] : ''}` : this.volTitle(vol);
    const out = {
      ref: this.passageRef(vol, aId === sel[0].para_id ? aId : sel[0].para_id, sel[sel.length - 1].para_id, sent),
      title,
      heading: divIds.length === 1 ? d1.title || this.divTitle(vol, d1) : title.replace(/^[^,]*, /, ''),
      subtitle: `${by}${w && d1.title !== w.title ? w.title + ' · ' : ''}${pageText}`,
      notices: [].concat(notices || []),
      focus: [],
      blocks,
      up, prev, next,
      links: [{ label: `Read at ${this.f.linkSite(vol)}`, url: this.f.link(vol, { div_id: d1.div_id, para_id: sel[0].para_id }) }],
    };
    this.addNotices(out, w, text);
    const scan = pages[0] ? this.f.scanUrl(vol, pages[0]) : null;
    if (scan) out.links.push({ label: `Page scan (p. ${pages[0]})`, url: scan });
    if (this.f.targetWarning) out.notices.push(this.f.targetWarning);
    return out;
  }

  /** Authorship and Ignatius's two recensions, as notices. */
  addNotices(out, w, rows) {
    if (w) {
      const a = this.f.authorship(w.work_id);
      if (a && !rows.some((r) => r.recension === 'shorter')) out.notices.unshift(`Authorship (${a.status}): ${a.note}`);
    }
    if (rows.some((r) => r.recension === 'shorter') && rows.some((r) => r.recension === 'longer') &&
        !out.notices.some((n) => /^Ignatius:/.test(n))) {
      out.notices.push('Ignatius: ANF prints a shorter and a longer recension of this chapter. The shorter is the middle ' +
                       'recension that modern editions follow; the longer is a later expansion.');
    }
  }

  /**
   * Paragraph blocks for text rows (reading order) and their notes, with Scripture links and page
   * numbers. excerpt: para_id -> [start, end, notes up to] to show only part of each paragraph (one
   * not in it is left out). headings: a heading before each division's paragraphs.
   * Returns { blocks, pages: [first page, last page] }.
   */
  paraBlocks(vol, text, notes, excerpt, headings) {
    const rows = text.concat(notes);
    const refsByPara = new Map();
    const refsByNote = new Map();
    if (rows.length) {
      let lo = Infinity, hi = -Infinity;
      for (const r of rows) { lo = Math.min(lo, r.para_rowid); hi = Math.max(hi, r.para_rowid); }
      const all = this.q(`SELECT source, cited_para, note_rowid, anchor_offset, label, usfm_book, start_key, end_key
                          FROM {p}scripture_refs WHERE cited_para BETWEEN ? AND ? AND usfm_book IS NOT NULL`).all(lo, hi);
      for (const s of all) {
        const map = s.source === 'note' ? refsByNote : refsByPara;
        const key = s.source === 'note' ? s.note_rowid : s.cited_para;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(s);
      }
    }
    const bibleMarks = (str, list, inline) => {
      const out = [];
      for (const s of list || []) {
        const ref = bibleRef(s.usfm_book, s.start_key, s.end_key);
        if (!ref) continue;
        const at = findLabel(str, s.label, inline ? s.anchor_offset : null);
        if (at < 0) continue;
        out.push({ type: 'bible', start: at, end: at + s.label.length, ref });
      }
      return out;
    };
    const notesByParent = new Map();
    for (const n of notes) {
      if (!notesByParent.has(n.note_parent)) notesByParent.set(n.note_parent, []);
      notesByParent.get(n.note_parent).push(n);
    }

    const blocks = [];
    const pages = [null, null];
    const shown = new Set();
    let lastPage = null, lastLabel = null, lastDiv = null;
    for (const r of text) {
      const x = excerpt ? excerpt.get(r.para_id) : null;
      if (excerpt && !x) continue;
      shown.add(r.para_rowid);
      if (headings && r.div_id !== lastDiv) {
        const d = this.divs(vol).byId.get(r.div_id);
        if (d) blocks.push({ type: 'heading', text: d.title || this.divTitle(vol, d) });
        lastLabel = null;
      }
      lastDiv = r.div_id;
      const s = x ? x[0] : 0, e = x ? x[1] : r.text.length, upTo = x ? x[2] : r.text.length;
      const str = r.text.slice(s, e);
      const marks = [];
      for (const m of bibleMarks(r.text, refsByPara.get(r.para_rowid), true)) {
        if (m.start >= s && m.end <= e) marks.push({ type: 'bible', start: m.start - s, end: m.end - s, ref: m.ref });
      }
      const breaks = r.page_breaks ? JSON.parse(r.page_breaks) : [];
      let page = r.page_start;
      for (const [off, pg] of breaks) if (off <= s) page = pg;
      if (pages[0] == null) pages[0] = page;
      if (page !== lastPage) marks.push({ type: 'page', at: 0, page });
      for (const [off, pg] of breaks) if (off > s && off < e) { marks.push({ type: 'page', at: off - s, page: pg }); page = pg; }
      lastPage = x ? page : r.page_end;
      pages[1] = lastPage;
      for (const n of notesByParent.get(r.para_rowid) || []) {
        const at = n.note_anchor == null ? r.text.length : n.note_anchor;
        if (x && !(at <= upTo && (at > s || at === s && s === 0))) continue;
        marks.push({ type: 'note', at: Math.max(0, Math.min(at - s, str.length)), text: n.text,
                     marks: bibleMarks(n.text, refsByNote.get(n.para_rowid), false) });
      }
      let label = r.section != null ? this.f.locLabel(r) : '';
      if (label === lastLabel) label = '';
      else if (label) lastLabel = label;
      if (r.recension) label = (label ? label + ' ' : '') + r.recension;
      blocks.push({ type: 'paragraph', id: r.para_id, text: str, label,
                    style: r.kind === 'editorial' ? 'editorial' : r.bracketed ? 'editorial' : '', marks });
    }
    // A note whose paragraph isn't here (rare): show it at the end rather than lose it.
    const orphans = excerpt ? [] : notes.filter((n) => !shown.has(n.note_parent));
    if (orphans.length) {
      blocks.push({ type: 'heading', text: 'Notes' });
      for (const n of orphans) blocks.push({ type: 'paragraph', id: n.para_id, text: n.text, style: 'editorial',
                                             marks: bibleMarks(n.text, refsByNote.get(n.para_rowid), false) });
    }
    return { blocks, pages };
  }

  volumeList() {
    return {
      ref: 'anf',
      title: 'Church Fathers',
      subtitle: 'The volumes in this module: Ante-Nicene Fathers (ANF), Nicene and Post-Nicene Fathers (NPNF), works from '
        + "Roger Pearse's Additional Texts (tertullian.org), public-domain books scanned at archive.org, and public-domain translations transcribed on other websites",
      blocks: this.volumes().map((v) => ({ type: 'link', text: volName(v), detail: LABELED.has(v.series) ? `tr. ${v.label}` : v.title || '',
                                           ref: v.vol_id })),
    };
  }

  volumeContents(vol) {
    const v = this.f.volume(vol);
    const top = this.divs(vol).list.filter((d) => d.level === 1);
    const vols = this.volumes();
    const i = vols.findIndex((x) => x.vol_id === vol);
    const nav = (x) => (x ? { ref: x.vol_id, title: volName(x) } : null);
    return {
      ref: vol,
      title: volName(v),
      heading: LABELED.has(v.series) ? `${v.title} (tr. ${v.label})` : `${v.series} ${v.vol_num}${v.title ? ': ' + v.title : ''}`,
      subtitle: 'Contents',
      blocks: top.map((d) => ({ type: 'link', text: d.title || d.div_id, detail: d.first_page ? `p. ${d.first_page}` : '', ref: `${vol}/${d.div_id}` })),
      up: { ref: 'anf', title: 'Church Fathers' },
      prev: nav(vols[i - 1]), next: nav(vols[i + 1]),
      links: [LABELED.has(v.series)
        ? { label: v.series === 'Pearse' ? 'This work at tertullian.org' : v.series === 'Archive' ? 'This book at archive.org'
            : `This work at ${this.f.linkSite(vol)}`, url: v.ccel_base }
        : { label: 'This volume at CCEL', url: `${v.ccel_base}.html` }],
    };
  }

  /**
   * One division. focus: [first para_id, last para_id] to mark, or null.
   */
  division(vol, divId, focus, notices) {
    const D = this.divs(vol);
    const d = D.byId.get(divId);
    if (!d) fail(`${this.volTitle(vol)} has no part '${divId}'`);
    const w = d.work_id != null ? this.f.work(d.work_id) : null;
    const rows = this.q('SELECT * FROM {p}paragraphs WHERE vol_id=? AND div_id=? ORDER BY ord').all(vol, divId);
    const text = rows.filter((r) => r.kind !== 'note');
    const notes = rows.filter((r) => r.kind === 'note');

    // Which paragraphs to mark: everything between the two given, in reading order.
    const focusIds = [];
    if (focus) {
      // A footnote's id stands for the paragraph it is in.
      const owner = (id) => {
        const n = notes.find((x) => x.para_id === id);
        const p = n && text.find((x) => x.para_rowid === n.note_parent);
        return p ? p.para_id : id;
      };
      const a = text.findIndex((r) => r.para_id === owner(focus[0]));
      const b = text.findIndex((r) => r.para_id === owner(focus[1]));
      if (a >= 0) for (let i = a; i <= (b >= a ? b : a); i++) focusIds.push(text[i].para_id);
    }

    // Marking the whole chapter would mark nothing in particular.
    if (focusIds.length >= text.length) focusIds.length = 0;

    const { blocks } = this.paraBlocks(vol, text, notes, null, false);

    // The parts inside this one, if any.
    const kids = D.list.filter((x) => x.parent_id === divId);
    if (kids.length) {
      if (blocks.length) blocks.push({ type: 'heading', text: 'Contents' });
      for (const k of kids) {
        blocks.push({ type: 'link', text: k.title || k.div_id, detail: k.first_page ? `p. ${k.first_page}` : '', ref: `${vol}/${k.div_id}` });
      }
    }

    // Previous / next: the neighbouring divisions that have text of their own.
    const at = D.list.indexOf(d);
    let prev = null, next = null;
    for (let i = at - 1; i >= 0 && !prev; i--) if (D.withText.has(D.list[i].div_id)) prev = D.list[i];
    for (let i = at + 1; i < D.list.length && !next; i++) if (D.withText.has(D.list[i].div_id)) next = D.list[i];
    const parent = d.parent_id ? D.byId.get(d.parent_id) : null;

    const pages = d.first_page ? `${this.volTitle(vol)}:${d.first_page}${d.last_page && d.last_page !== d.first_page ? '–' + d.last_page : ''}` : this.volTitle(vol);
    const by = w && w.author && !w.editorial ? `${w.author} · ` : '';
    // Opened at a cited section: the title names it ('Against Heresies 3.3.2', not 3.3).
    let title = this.divTitle(vol, d);
    if (focusIds.length && w) {
      const loc = (id) => { const r = text.find((x) => x.para_id === id); return r && r.section != null ? this.f.locLabel(r) : ''; };
      const a = loc(focusIds[0]), b = loc(focusIds[focusIds.length - 1]);
      if (a) title = title.replace(/ [\d.]+$/, '') + ' ' + a + (b && b !== a ? '–' + b.split('.').pop() : '');
    }
    const out = {
      ref: `${vol}/${divId}` + (focusIds.length ? '#' + focusIds[0] + (focusIds.length > 1 ? '~' + focusIds[focusIds.length - 1] : '') : ''),
      title,
      heading: d.title || this.divTitle(vol, d),
      subtitle: `${by}${w && d.title !== w.title ? w.title + ' · ' : ''}${pages}`,
      notices: [].concat(notices || []),
      focus: focusIds,
      blocks,
      up: parent ? this.link(vol, parent) : { ref: vol, title: `${this.volTitle(vol)} contents` },
      prev: prev ? this.link(vol, prev) : null,
      next: next ? this.link(vol, next) : null,
      links: [{ label: `Read at ${this.f.linkSite(vol)}`, url: this.f.link(vol, { div_id: divId }) }],
    };
    this.addNotices(out, w, rows);
    const scan = d.first_page ? this.f.scanUrl(vol, d.first_page) : null;
    if (scan) out.links.push({ label: `Page scan (p. ${d.first_page})`, url: scan });
    if (this.f.targetWarning) out.notices.push(this.f.targetWarning);
    return out;
  }

  /** Full-text search for River's search box: every word must occur. */
  search(q, limit) {
    const toks = words(q);
    if (!toks.length) return { results: [] };
    const rows = this.f.ftsRows(toks.map((t) => `"${t}"`).join(' '), {}, limit);
    return {
      results: rows.map(({ r, w }) => {
        const hit = this.f.firstHit(r.text, toks);
        const loc = this.f.locLabel(r);
        const pages = this.f.paraPages(r, hit ? hit.start : 0, hit ? hit.end : Infinity);
        return {
          ref: `${r.vol_id}/${r.div_id}#${r.para_id}`,
          title: `${w.author && w.author !== 'Anonymous' ? w.author + ', ' : ''}${w.title}${loc ? ' ' + loc : ''}${r.recension ? ' (' + r.recension + ')' : ''}`,
          detail: `${this.volTitle(r.vol_id)}:${pages[0]}`,
          snippet: this.f.snippet(r.text, hit, 160),
        };
      }),
    };
  }
}

module.exports = { FatherDocuments, bibleRef, sentences };
