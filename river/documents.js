'use strict';
// River Bible module: the Fathers as documents River reads in its own reader tabs, and search
// results that open them. Runs in River's sandbox like server.js (no Node APIs). See River's
// modules/README.md, "Documents" and "Search", for the shapes returned here.
//
// A document is one CCEL division of a volume: a chapter, a letter, an introduction, or (for a
// division that only holds others, such as a book of Against Heresies) its table of contents.
// Its reference is '<vol_id>/<div_id>', with '#<para_id>' or '#<para_id>~<para_id>' for the
// paragraph(s) to show first:
//
//   anf               the volumes
//   anf01             a volume's contents
//   anf01/ix.iv.iv    Against Heresies 3.3 (Irenaeus)
//   anf01/ix.iv.iv#ix.iv.iv-p3
//
// Anything else is read as a citation ('AH 3.3.2', 'Irenaeus, Adv. Haer. III.iii.2', 'ANF 1:415')
// and opens the division it falls in, with the cited paragraphs marked.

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

const DOC_REF_RE = /^(anf\d\d)(?:\/([a-z0-9.]+)(?:#([a-z0-9.\-]*)(?:~([a-z0-9.\-]+))?)?)?$/i;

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
  }

  q(sql) { return this.f.q(sql); }

  volumes() {
    return this.q('SELECT vol_id, series, vol_num, title FROM {p}volumes ORDER BY series, vol_num').all();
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
    return v ? `${v.series} ${v.vol_num}` : vol;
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
    if (ref.toLowerCase() === 'anf') return this.volumeList();
    const m = DOC_REF_RE.exec(ref);
    if (m) {
      const vol = m[1].toLowerCase();
      if (!this.f.volume(vol)) fail(`${vol} is not imported`);
      if (!m[2]) return this.volumeContents(vol);
      return this.division(vol, m[2], m[3] ? [m[3], m[4] || m[3]] : null);
    }
    // Typed into River's address bar: only something with a number in it is taken as a citation,
    // so a word that happens to be a title ('Apology') still searches.
    if (typed && !/\d/.test(ref)) return null;
    const res = this.f.resolve(ref, { ids: true, recension: 'both', maxChars: 1e9 });
    if (res.error) {
      if (typed && /^no imported work matches/.test(res.error)) return null;
      fail(res.error + (res.candidates ? ': ' + res.candidates.slice(0, 8).join('; ') : ''));
    }
    const notices = [].concat(res.notes || []);
    if (res.page_check && !res.page_check.agrees) {
      notices.push(`The citation gives ${res.page_check.claimed}, but the passage is on ${res.page_check.actual || res.pages}.`);
    }
    if (res.chapters) {
      // A whole book: its contents.
      const d0 = this.divs(res.vol_id).byId.get(res.chapters[0].div_id);
      const parent = d0 && d0.parent_id ? d0.parent_id : d0 && d0.div_id;
      return this.division(res.vol_id, parent, null, []);
    }
    const ps = (res.passages || []).filter((p) => p.div_id);
    if (!ps.length) fail(`nothing to show for ${ref}`);
    const first = ps[0];
    const inDiv = ps.filter((p) => p.div_id === first.div_id);
    const doc = this.division(first.vol_id, first.div_id, [inDiv[0].para_id, inDiv[inDiv.length - 1].para_id], notices);
    if (ps.length > inDiv.length) {
      doc.notices.push(`The passage runs on past this part; read on with Next.`);
    }
    return doc;
  }

  volumeList() {
    return {
      ref: 'anf',
      title: 'Ante-Nicene Fathers',
      subtitle: 'The volumes in this module',
      blocks: this.volumes().map((v) => ({ type: 'link', text: `${v.series} ${v.vol_num}`, detail: v.title || '', ref: v.vol_id })),
    };
  }

  volumeContents(vol) {
    const v = this.f.volume(vol);
    const top = this.divs(vol).list.filter((d) => d.level === 1);
    const vols = this.volumes();
    const i = vols.findIndex((x) => x.vol_id === vol);
    const nav = (x) => (x ? { ref: x.vol_id, title: `${x.series} ${x.vol_num}` } : null);
    return {
      ref: vol,
      title: `${v.series} ${v.vol_num}`,
      heading: `${v.series} ${v.vol_num}${v.title ? ': ' + v.title : ''}`,
      subtitle: 'Contents',
      blocks: top.map((d) => ({ type: 'link', text: d.title || d.div_id, detail: d.first_page ? `p. ${d.first_page}` : '', ref: `${vol}/${d.div_id}` })),
      up: { ref: 'anf', title: 'Ante-Nicene Fathers' },
      prev: nav(vols[i - 1]), next: nav(vols[i + 1]),
      links: [{ label: 'This volume at CCEL', url: `${v.ccel_base}.html` }],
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

    // Scripture references: inline ones mark their label in the text; note ones in the note.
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

    const blocks = [];
    let lastPage = null;
    let lastLabel = null;
    for (const r of text) {
      const marks = bibleMarks(r.text, refsByPara.get(r.para_rowid), true);
      if (r.page_start !== lastPage) marks.push({ type: 'page', at: 0, page: r.page_start });
      for (const [off, pg] of r.page_breaks ? JSON.parse(r.page_breaks) : []) marks.push({ type: 'page', at: off, page: pg });
      lastPage = r.page_end;
      for (const n of notesByParent.get(r.para_rowid) || []) {
        marks.push({ type: 'note', at: n.note_anchor == null ? r.text.length : n.note_anchor, text: n.text,
                     marks: bibleMarks(n.text, refsByNote.get(n.para_rowid), false) });
      }
      let label = r.section != null ? this.f.locLabel(r) : '';
      if (label === lastLabel) label = '';
      else if (label) lastLabel = label;
      if (r.recension) label = (label ? label + ' ' : '') + r.recension;
      blocks.push({ type: 'paragraph', id: r.para_id, text: r.text, label,
                    style: r.kind === 'editorial' ? 'editorial' : r.bracketed ? 'editorial' : '', marks });
    }
    // A note whose paragraph isn't here (rare): show it at the end rather than lose it.
    const shown = new Set(text.map((r) => r.para_rowid));
    const orphans = notes.filter((n) => !shown.has(n.note_parent));
    if (orphans.length) {
      blocks.push({ type: 'heading', text: 'Notes' });
      for (const n of orphans) blocks.push({ type: 'paragraph', id: n.para_id, text: n.text, style: 'editorial',
                                             marks: bibleMarks(n.text, refsByNote.get(n.para_rowid), false) });
    }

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
      links: [{ label: 'Read at CCEL', url: this.f.link(vol, { div_id: divId }) }],
    };
    if (w) {
      const a = this.f.authorship(w.work_id);
      if (a && !rows.some((r) => r.recension === 'shorter')) out.notices.unshift(`Authorship (${a.status}): ${a.note}`);
    }
    if (rows.some((r) => r.recension === 'shorter') && rows.some((r) => r.recension === 'longer') &&
        !out.notices.some((n) => /^Ignatius:/.test(n))) {
      out.notices.push('Ignatius: ANF prints a shorter and a longer recension of this chapter. The shorter is the middle ' +
                       'recension that modern editions follow; the longer is a later expansion.');
    }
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

module.exports = { FatherDocuments, bibleRef };
