#!/usr/bin/env node
// verify_sources.js — check a workbook's patristic references against fathers.sqlite.
//
//   node tools/verify_sources.js WORKBOOK.xlsx [--sheet Sources] [--db fathers.sqlite] [--out report.tsv]
//        [--map tools/canon-research.map.json]
//
// The sheet needs the columns Source ID, Author / source, Work (English), Work (standard title), Reference and
// "What it says / significance"; a Text column is used for rows whose author is a collection ("Apostolic Fathers
// (the text itself)"). For each row the script looks the reference up, then checks every phrase the row quotes
// ('great and wonderful') against the passage it found. Quotes from a modern translation will often not match
// ANF/NPNF's wording: QUOTE_NOT_MATCHED says only that the words differ, not that the reference is wrong.
//
// Report (TSV): Source ID, Status, Reference, Looked up as, Database citation, Pages, Scan, Quotes, Note.
// Statuses:
//   CONFIRMED          the passage is there, and every quoted phrase is in it (word for word or nearly)
//   LOCATED            the passage is there; the row quotes nothing to check
//   QUOTE_ELSEWHERE    the passage is there, but a quoted phrase is in another passage (the Quotes column says where)
//   QUOTE_NOT_MATCHED  the passage is there, but a quoted phrase is not in ANF/NPNF's wording of it
//   WORK_ONLY          the work is there, but the reference names a part it does not number ("NT list",
//                      "passim"); quotes were checked against the whole work
//   FOUND_BY_QUOTE     the reference could not be looked up, but a quoted phrase was found (the citation given)
//   PASSAGE_MISSING    the work is there, but not that chapter (a book the edition does not translate)
//   NOT_IN_DATABASE    the work is not in ANF/NPNF, or not under any title the database knows
//   NO_LOCATION        nothing to look up: a manuscript or version, or no reference
//
// --map: a JSON object from a work's title, as the workbook gives it (standard title, English title or Text), to
// the reference that finds it in the database, for works ANF/NPNF print under another name or inside another
// work: {"Fragmentum Muratorianum": {"ref": "Caius, Fragments 3", "whole": true, "note": "..."}}. The mapped
// reference replaces the row's own, which cannot be followed inside it (the fragment's line numbers, say);
// refs: {row reference: database reference}, where one title holds several works.
// whole: the mapped passage is the whole list, so report WORK_ONLY. {"absent": true, "note": "..."} marks a title
// the database would wrongly match (ANF's "Gospel of Thomas" is the Infancy Gospel).
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const Database = require(path.join(ROOT, 'node', 'node_modules', 'better-sqlite3'));
const { Fathers, words, align } = require(path.join(ROOT, 'node', 'fathers-queries'));

// ---------------------------------------------------------------- arguments
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const sheetName = opt('--sheet', 'Sources');
const dbPath = opt('--db', path.join(ROOT, 'fathers.sqlite'));
const outPath = opt('--out', null);
const mapPath = opt('--map', null);
const xlsxPath = args[0];
if (!xlsxPath) { console.error('usage: verify_sources.js WORKBOOK.xlsx [--sheet Sources] [--db fathers.sqlite] [--out report.tsv] [--map works.map.json]'); process.exit(2); }
const workMap = mapPath ? JSON.parse(fs.readFileSync(mapPath, 'utf8')) : {};

// ---------------------------------------------------------------- a small .xlsx reader (no dependencies)
function unzip(buf) {
  const files = {};
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + csize);
    files[name] = method === 8 ? zlib.inflateRawSync(data) : data;
    p += 46 + nlen + elen + clen;
  }
  return files;
}
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&');
const runText = (x) => [...x.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('');

function readSheet(file, name) {
  const z = unzip(fs.readFileSync(file));
  const wb = z['xl/workbook.xml'].toString();
  const rels = z['xl/_rels/workbook.xml.rels'].toString();
  const sheet = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((t) => unxml((/name="([^"]*)"/.exec(t) || [])[1] || '') === name);
  if (!sheet) throw new Error(`no sheet '${name}'`);
  const rid = /r:id="([^"]+)"/.exec(sheet)[1];
  const target = new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*>`).exec(rels)[0].match(/Target="([^"]+)"/)[1];
  const sheetFile = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  const shared = z['xl/sharedStrings.xml']
    ? [...z['xl/sharedStrings.xml'].toString().matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => runText(m[1])) : [];
  const rows = [];
  for (const rm of z[sheetFile].toString().matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /r="([A-Z]+)\d+"/.exec(cm[1])[1];
      const col = [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const type = (/t="([^"]+)"/.exec(cm[1]) || [])[1];
      const body = cm[2] || '';
      const v = (/<v>([\s\S]*?)<\/v>/.exec(body) || [])[1];
      row[col] = type === 's' ? shared[+v] : type === 'inlineStr' ? runText(body) : v != null ? unxml(v) : '';
    }
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------- reading a row
const PASSIM_RE = /\b(?:passim|whole work|throughout)\b/i;
const NUMBER_RE = /\d|\b[ivxlc]+\.?$/i;

// 'Gregory of Nazianzus (attributed)' -> 'Gregory of Nazianzus'; a collection or a manuscript -> no author
function cleanAuthor(a) {
  a = String(a || '').replace(/\s*\((?:attributed|attached list)\)$/i, '').trim();
  return /\(the text itself\)|^Manuscript|^Anonymous$|^New Testament/i.test(a) ? '' : a;
}
const isCollection = (row) => /\(the text itself\)/i.test(String(row.author || ''));
const usableTitle = (t) => t && !/^[—–-]$/.test(String(t).trim()) && !/see Reference|^Apocryphal text$|^Apostolic Fathers$/i.test(t);

// the titles a row's work goes by: standard title, English title, and for a collection the Text column
function titles(row) {
  const out = [];
  for (const t of [row.std, row.work, isCollection(row) ? row.text : null]) {
    if (!usableTitle(t)) continue;
    const s = String(t).replace(/\s*\((?:[^()]|\([^()]*\))*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    for (const x of [String(t).trim(), s]) if (x && !out.includes(x)) out.push(x);
  }
  return out;
}

// '3.24.18; 3.25.2, 3.25.4' -> ['3.24.18', '3.25.2', '3.25.4']; '1 Clement 36.2–5; 17.1' -> ['1 Clement 36.2–5', '1 Clement 17.1']
function splitRefs(ref) {
  const s = String(ref || '').replace(/\((?:[^()]|\([^()]*\))*\)/g, ' ').replace(/\be\.g\.\s*/gi, '').replace(/\s+/g, ' ').trim();
  const parts = s.split(/\s*;\s*|,\s*(?=\d)/).map((x) => x.trim()).filter(Boolean);
  let prefix = '';
  return parts.map((p) => {
    const m = /^(.*?[A-Za-z.][A-Za-z.\s,'’-]*?)\s+((?:[ivxlc]+|\d+)(?:[.:]\d+)*(?:\s*[–-]\s*\d+(?:\.\d+)*)?)$/i.exec(p);
    if (m && /[a-z]{2}/i.test(m[1]) && !/^(?:ch|chs|c|cap|can|canon|no|nos|vv?|logia|lines?|sec|§)\.?$/i.test(m[1].trim())) { prefix = m[1]; return p; }
    if (/^\d/.test(p) && prefix) return `${prefix} ${p}`;   // a bare number after a titled one: the same work
    return p;
  }).map((p) => p.replace(/^(?:ch|chs|c|cap|no|nos|vv?|sec|§)\.?\s+(?=\d)/i, '').replace(/^canon\s+(?=\d)/i, 'Canon '));
}

// the phrases a row quotes: 'great and wonderful', ‘…’, “…”
function quotesIn(text) {
  const out = [];
  const re = /(?:^|[\s(—–-])(['‘“"])(.+?)(['’”"])(?=[\s.,;:)!?—–-]|$)/g;
  for (const m of String(text || '').matchAll(re)) {
    const q = m[2].trim().replace(/[.,;:]$/, '');
    if (words(q).length >= 2) out.push(q);
  }
  return out;
}

// ---------------------------------------------------------------- looking up
const f = new Fathers(new Database(dbPath, { readonly: true }));
const MISSING_RE = /no such passage|cannot be found|has \d+ chapters|only \d+/;
const WORK_FOUND_RE = /give a (?:book|chapter|section)|too long to return whole|is not numbered|names only the work/;
// the most telling of several failures: the work was found > the passage is missing > nothing matched
const errorRank = (e) => (WORK_FOUND_RE.test(e) ? 2 : MISSING_RE.test(e) ? 1 : 0);

function tryRefs(tries) {
  let best = null;
  for (const t of [...new Set(tries.filter(Boolean))]) {
    const r = f.resolve(t, { maxChars: 200000 });
    if (!r.error && r.passages && r.passages.length) return { ok: true, as: t, r };
    const error = r.error || 'names only the work, not a passage';
    if (!best || errorRank(error) > errorRank(best.error)) best = { as: t, error };
  }
  return { ok: false, ...(best || { as: '', error: 'nothing to look up' }) };
}

// 'Acts of Paul and Thecla 5–6' -> 'Acts of Paul and Thecla'; 'Polycarp, To the Philippians' stays
const titleOf = (part) => part.replace(/\s+(?:ch\.?\s*)?(?:[ivxlc]+|\d+)(?:[.:]\d+)*(?:\s*[–-]\s*\d+(?:\.\d+)*)?$/i, '').trim();

// a numbered reference: 'Ad Autolycum 2.22' as given, or with the row's author and work titles
function lookUp(part, author, ts) {
  const tries = [];
  const titled = /[a-z]{2}/i.test(part.replace(/\b(?:canon|line|lines)\b/gi, ''));
  if (titled && NUMBER_RE.test(part)) tries.push(author && `${author}, ${part}`, part);
  else if (author) tries.push(`${author}, ${part}`);   // 'Council of Laodicea, Canon 60': the author's one work
  for (const w of ts) tries.push(author ? `${author}, ${w} ${part}` : null, `${w} ${part}`);
  return tryRefs(tries);
}

// the work itself, for a reference to a part the edition does not number; short works come back whole
function lookUpWork(author, ts) {
  const tries = [];
  for (const w of ts) tries.push(author ? `${author}, ${w}` : null, w);
  return tryRefs(tries);
}

const normWords = (s) => words(String(s || ''));

// is the phrase in this text? 'exact' | 'close' | null
function phraseIn(q, text) {
  const qw = normWords(q), tw = normWords(text);
  if (!qw.length || !tw.length) return null;
  if ((' ' + tw.join(' ') + ' ').includes(' ' + qw.join(' ') + ' ')) return 'exact';
  if (qw.length >= 3 && align(qw, tw).score >= 0.8) return 'close';
  return null;
}

// a phrase in the same work, or the same author's other works. Shorter phrases, and other authors' works,
// find too much that is beside the point ('Epistle of Barnabas', 'the elder John').
// Where the whole work was checked and the phrase is not in it, three words will do in the work's other
// translations (Phillips' Doctrine of Addai beside ANF's); in a cited passage they find chance phrases elsewhere.
const QUOTE_SEARCH_MIN = 4, QUOTE_SEARCH_MIN_WHOLE = 3;
function findQuote(q, author, workTitle, whole = false) {
  const n = words(q).length;
  if (n < (whole ? QUOTE_SEARCH_MIN_WHOLE : QUOTE_SEARCH_MIN)) return null;
  for (const o of [workTitle ? { ...(author ? { author } : {}), work: workTitle } : null, author ? { author } : null]) {
    if (!o || (!o.work && n < QUOTE_SEARCH_MIN)) continue;
    const v = f.verify(q, o);
    if (v.status === 'exact' || v.status === 'close') return { status: v.status, citation: v.matches[0].citation };
  }
  return null;
}

function checkQuotes(quotes, text, author, workTitle, whole = false) {
  const out = [];
  let elsewhere = false, unmatched = false;
  for (const q of quotes) {
    const hit = phraseIn(q, text);
    if (hit) { out.push(`${hit}: '${q}'`); continue; }
    const v = findQuote(q, author, workTitle, whole);
    if (v) { elsewhere = true; out.push(`elsewhere: '${q}' at ${v.citation}`); }
    else { unmatched = true; out.push(`not matched: '${q}'`); }
  }
  return { out, elsewhere, unmatched };
}

const citationOf = (x) => (x.r.passages[0] ? x.r.passages[0].citation.replace(/ \((?:ANF|NPNF)[^)]*\)$/, '') : x.r.reference);
const passageText = (found) => found.map((x) => x.r.passages.map((p) => p.text || '').join(' ')).join(' ');

function report(status, found, extra = {}) {
  return {
    status,
    as: found.map((x) => x.as).join(' | '),
    citation: found.map(citationOf).join(' | '),
    pages: found.map((x) => x.r.pages || '').join(' | '),
    scan: found.map((x) => ((x.r.passages[0] || {}).scan_urls || x.r.scan_urls || [])[0] || '').join(' | '),
    ...extra,
  };
}

function checkRow(row) {
  const author = cleanAuthor(row.author);
  const ts = titles(row);
  const quotes = quotesIn(row.says);
  const mapped = ts.map((t) => workMap[t]).find(Boolean);
  const notes = [];
  let refText = String(row.ref || '').trim();
  if (/^Manuscript/i.test(String(row.author || ''))) return { status: 'NO_LOCATION', note: 'a manuscript or version' };
  // a label with the chapter in brackets: 'apocrypha list (ch. 5)' is chapter 5
  const chm = refText.match(/^[a-z][^()\d]*\((?:ch|chap|cap|c)\.?\s*(\d+(?:\.\d+)?)\)$/i);
  if (chm) refText = chm[1];

  let found = [], misses = [], wholeWork = false;
  if (mapped && mapped.absent) return { status: 'NOT_IN_DATABASE', note: mapped.note || 'not in the database' };
  if (mapped) {
    const m = typeof mapped === 'string' ? { ref: mapped } : mapped;
    if (m.note) notes.push(m.note);
    // refs: the row's own reference -> the database reference ('on Jude' in the Adumbrations is its own work)
    const ref = (m.refs && m.refs[refText]) || m.ref;
    const l = tryRefs([ref]);
    if (l.ok) { found.push({ part: ref, ...l }); wholeWork = !!m.whole; }
    else misses.push({ part: ref, ...l });
  } else {
    const parts = refText ? splitRefs(refText) : [];
    for (const part of parts) {
      if (!NUMBER_RE.test(part) || PASSIM_RE.test(part)) continue;   // 'NT list', 'Pauline section', 'passim'
      const l = lookUp(part, author, ts);
      (l.ok ? found : misses).push({ part, ...l });
    }
    // nothing numbered found: the work itself ('NT list' of a short letter, a 'passim', a work ANF does not number)
    const unnumbered = !parts.length || parts.some((p) => !NUMBER_RE.test(p) || PASSIM_RE.test(p))
                       || PASSIM_RE.test(refText) || misses.some((m) => /not numbered/.test(m.error));
    // titles inside the reference itself: 'Polycarp, To the Philippians (passim)', 'Acts of Paul and Thecla 5–6'
    // ('prologue', 'NT list' are labels, not titles: a title has two words or more, and comes first)
    const refTitles = parts.map(titleOf).filter((t) => (t.match(/[a-z]{3,}/gi) || []).length >= 2 && !PASSIM_RE.test(t)
                                                && t.split(' ').length <= 8 && !/\b(?:list|section|lines?|entry)\b/i.test(t));
    // a reference that names no work the database knows ('on 2 John' in the Adumbrations): try the work itself
    const noWork = misses.length && misses.every((m) => errorRank(m.error) === 0);
    if (!found.length && (unnumbered || noWork) && (ts.length || refTitles.length)) {
      const l = tryRefs([...refTitles.map((t) => (author ? `${author}, ${t}` : t)),
                         ...ts.flatMap((w) => [author ? `${author}, ${w}` : null, w])]);
      if (l.ok) { found.push({ part: '(the work)', ...l }); wholeWork = true; }
      else if (/give a (?:book|chapter|section)|too long to return whole|names only the work/.test(l.error)) {
        // the work is there but too long to check whole: look for the quoted phrases in it
        const label = l.error.replace(/(?:: give a| is not numbered).*$/, '');
        const workTitle = label.includes(', ') ? label.slice(label.indexOf(', ') + 2) : label;
        const res = quotes.map((q) => [q, findQuote(q, author, workTitle)]);
        return { status: 'WORK_ONLY', as: l.as, citation: label,
                 quotes: res.map(([q, v]) => (v ? `${v.status}: '${q}' at ${v.citation}` : `not checked: '${q}'`)).join(' ; '),
                 note: 'the work is in the database; the reference names no passage, and the work is too long to give whole' };
      } else if (!misses.length) misses.push({ part: '(the work)', ...l });
    }
  }

  if (!found.length) {
    const m = misses[0] || { as: '', error: 'no reference to look up' };
    // the passage cannot be looked up; a quoted phrase may still be found
    for (const q of quotes) {
      const v = findQuote(q, author, null);
      if (v) return { status: 'FOUND_BY_QUOTE', as: m.as, citation: v.citation, quotes: `${v.status}: '${q}'`, note: m.error };
    }
    if (!misses.length) return { status: 'NO_LOCATION', note: 'no reference to look up' };
    return { status: MISSING_RE.test(m.error) ? 'PASSAGE_MISSING' : 'NOT_IN_DATABASE', as: m.as, note: m.error };
  }

  const workTitle = found[0].r.work ? found[0].r.work.title : null;
  const q = checkQuotes(quotes, passageText(found), author, workTitle, wholeWork);
  const status = q.elsewhere ? 'QUOTE_ELSEWHERE' : q.unmatched ? 'QUOTE_NOT_MATCHED'
    : wholeWork ? 'WORK_ONLY' : quotes.length ? 'CONFIRMED' : 'LOCATED';
  if (wholeWork && status !== 'WORK_ONLY') notes.push('checked against the whole work: the reference names a part it does not number');
  if (misses.length) notes.push(`not found: ${misses.map((m) => m.part).join('; ')}`);
  for (const x of found) for (const n of x.r.notes || []) notes.push(n);
  return report(status, found, { quotes: q.out.join(' ; '), note: [...new Set(notes)].join(' / ') });
}

// ---------------------------------------------------------------- main
const rows = readSheet(xlsxPath, sheetName);
const header = rows[0].map((h) => String(h || '').trim());
// a column by its name, or by the first of several names (the OT workbook says 'Book' and 'What it says')
const col = (names, optional) => {
  names = [].concat(names);
  const i = header.findIndex((h) => names.some((n) => h.toLowerCase() === n.toLowerCase()));
  if (i < 0 && !optional) throw new Error(`no column '${names.join("' or '")}' in sheet '${sheetName}'`);
  return i;
};
const C = { id: col('Source ID'), text: col(['Text', 'Book'], true), author: col('Author / source'), work: col('Work (English)'),
            std: col('Work (standard title)'), ref: col('Reference'), says: col(['What it says / significance', 'What it says']) };

const out = [['Source ID', 'Status', 'Reference', 'Looked up as', 'Database citation', 'Pages', 'Scan', 'Quotes', 'Note']];
const counts = {};
for (const r of rows.slice(1)) {
  if (!r[C.id]) continue;
  const row = { id: r[C.id], text: C.text >= 0 ? r[C.text] : '', author: r[C.author], work: r[C.work], std: r[C.std],
                ref: r[C.ref], says: r[C.says] };
  const res = checkRow(row);
  counts[res.status] = (counts[res.status] || 0) + 1;
  out.push([row.id, res.status, row.ref, res.as || '', res.citation || '', res.pages || '', res.scan || '', res.quotes || '', res.note || '']);
}
const tsv = out.map((r) => r.map((c) => String(c ?? '').replace(/[\t\n\r]+/g, ' ')).join('\t')).join('\n') + '\n';
if (outPath) fs.writeFileSync(outPath, tsv); else process.stdout.write(tsv);
const order = ['CONFIRMED', 'LOCATED', 'QUOTE_ELSEWHERE', 'QUOTE_NOT_MATCHED', 'WORK_ONLY', 'FOUND_BY_QUOTE',
               'PASSAGE_MISSING', 'NOT_IN_DATABASE', 'NO_LOCATION'];
console.error(`${out.length - 1} rows: ` + order.filter((k) => counts[k]).map((k) => `${k} ${counts[k]}`).join(', '));
