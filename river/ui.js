// River Bible module: the "Fathers" sidebar pane. Runs in River's sandboxed frame: no network,
// talks to River only through the `river` object (see River's modules/README.md).
(function () {
  'use strict';

  var root = document.getElementById('root');
  var MODES = [
    { id: 'passage', label: 'Passage', hint: 'Where the Fathers cite the passage in view' },
    { id: 'ref', label: 'Reference', hint: 'Look up a reference such as AH 3.3.2, Conf. 8.12.29 or ANF 1:415' },
    { id: 'search', label: 'Search', hint: 'Search the text of ANF 1–9, NPNF¹ and NPNF² 1–14, and the Pearse, archive.org and other online texts' },
    { id: 'quote', label: 'Quote', hint: 'Check whether a quotation is really in the Fathers (ANF, NPNF)' },
  ];
  var RELATION = {
    inline: ['cites', "The Father names the passage himself"],
    reference: ['footnote', 'A footnote gives this passage at this spot: the Father is quoting or alluding to it'],
    compare: ['cf.', 'A “compare” note by the translator or editor'],
    other: ['note', "Mentioned in a translator's or editor's remark"],
  };
  var STATUS = {
    exact: ['Found', 'The same words in the same order (punctuation, case and accents ignored).'],
    close: ['Close', 'Nearly the same words. Quote the wording below, not the version you checked.'],
    loose: ['Paraphrase at best', 'Only loosely like the passage below. Do not present these words as a quotation.'],
    not_found: ['Not found', 'Nothing like this is in the imported volumes (ANF 1–9, NPNF¹ and NPNF² 1–14, and the Pearse, archive.org and other online texts).'],
  };

  // ------------------------------------------------------------ state

  var state = {
    mode: 'passage',
    directOnly: true,
    ref: '',
    q: '', author: '', includeNotes: false,
    quote: '',
    anf: true, npnf: true,      // the eras searched: before the Council of Nicaea, and from it on (at least one)
    from: '', to: '', place: '', placeCertain: false,   // only works written in these years, in this place or region
  };
  var restored = false;
  var ctx = null;
  var passageKey = null;        // what the passage view last loaded
  var seq = 0;                  // newest request; older replies are dropped
  var results = {};             // per mode: what to show when switching back to it
  var works = null;
  var worksKey = null;          // the filters `works` was loaded for
  var placeNames = null;        // the places op's answer, for the place list

  // what the ops are asked for: 'ANF', 'NPNF', or undefined for both
  function era() { return state.anf && state.npnf ? undefined : state.anf ? 'ANF' : 'NPNF'; }
  // the era, date and place filters, added to an op's arguments
  function withEra(args) {
    var e = era();
    if (e) args.era = e;
    if (state.from !== '') args.from = Number(state.from);
    if (state.to !== '') args.to = Number(state.to);
    if (state.place) { args.place = state.place; if (state.placeCertain) args.placeCertain = true; }
    return args;
  }
  function filterKey() { return JSON.stringify(withEra({})); }
  function yearText(y) { y = Number(y); return y < 0 ? -y + ' BC' : String(y); }
  // the date and place filter in words: 'written 180–300, in North Africa'
  function whenWhereText() {
    var parts = [];
    if (state.from !== '' && state.to !== '') parts.push(yearText(state.from) + '–' + yearText(state.to));
    else if (state.from !== '') parts.push('from ' + yearText(state.from));
    else if (state.to !== '') parts.push('by ' + yearText(state.to));
    if (state.place) parts.push('in ' + state.place + (state.placeCertain ? ' (certain)' : ''));
    return parts.join(', ');
  }
  // the texts searched, for the pane's messages
  function scope() {
    var e = era();
    var s = e === 'ANF' ? 'the Ante-Nicene Fathers (ANF 1–9 and the translations of that era)'
      : e === 'NPNF' ? 'the Nicene and Post-Nicene Fathers (NPNF¹ and NPNF² 1–14, and the Pearse, archive.org and other online texts)'
      : 'ANF 1–9, NPNF¹ and NPNF² 1–14, and the Pearse, archive.org and other online texts';
    var w = whenWhereText();
    return w ? s + ', written ' + w : s;
  }

  function save() {
    river.setState({
      mode: state.mode, directOnly: state.directOnly, ref: state.ref, anf: state.anf, npnf: state.npnf,
      from: state.from, to: state.to, place: state.place, placeCertain: state.placeCertain,
      q: state.q, author: state.author, includeNotes: state.includeNotes,
      quote: state.quote.slice(0, 5000),
    });
  }

  // ------------------------------------------------------------ DOM helpers

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    add(e, kids);
    return e;
  }
  function add(e, kids) {
    if (kids == null) return e;
    if (!Array.isArray(kids)) kids = [kids];
    kids.forEach(function (c) {
      if (c == null || c === false) return;
      if (Array.isArray(c)) add(e, c);
      else e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return e;
  }
  function link(url, label, title) {
    return url ? el('a', { href: url, title: title || url, class: 'f-link' }, label) : null;
  }
  function empty(msg) { return el('div', { class: 'river-empty' }, msg); }
  function loading() { return el('div', { class: 'f-loading river-dim' }, 'Loading…'); }
  function errorBox(msg) { return el('div', { class: 'f-error' }, String(msg)); }

  // Wraps the words of `query` found in `text` (case-insensitive) in <mark>.
  function highlighted(text, query) {
    var ws = String(query || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    ws = ws.filter(function (w) { return w.length > 1; });
    if (!ws.length) return [text];
    var re = new RegExp('(^|[^\\p{L}\\p{N}])(' + ws.map(function (w) {
      return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('|') + ')(?=$|[^\\p{L}\\p{N}])', 'giu');
    var out = [], last = 0, m;
    while ((m = re.exec(text))) {
      var start = m.index + m[1].length;
      if (start > last) out.push(text.slice(last, start));
      out.push(el('mark', null, m[2]));
      last = start + m[2].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  // Shows `inner` (a string or element) inside the context text, marked.
  function inContext(context, inner) {
    var i = context && inner ? context.indexOf(inner) : -1;
    if (i < 0) return [context || inner];
    return [context.slice(0, i), el('mark', null, inner), context.slice(i + inner.length)];
  }

  function authorshipNote(a) {
    if (!a) return null;
    return el('details', { class: 'f-caution' }, [
      el('summary', null, 'Authorship: ' + a.status),
      el('div', null, a.note),
    ]);
  }

  function scanLinks(urls, pages) {
    if (!urls || !urls.some(Boolean)) return null;   // a Pearse volume has no page scans (an archive.org one does)
    return urls.map(function (u, i) {
      var p = pages && pages[i] != null ? pages[i] : (/Page_([^.]+)\.html/.exec(u) || [])[1];
      return link(u, urls.length === 1 ? 'Page scan' : 'p. ' + (p || i + 1), 'The printed page at CCEL');
    });
  }

  // When and where the work was written: '180–189 · Lyons, Gaul', with the doubts marked and the note as a tooltip.
  function writtenLine(w) {
    if (!w || (!w.years && !w.place)) return null;
    var bits = [];
    if (w.years) bits.push((w.date_uncertain ? 'c. ' : '') + w.years + (w.date_uncertain ? ' (date disputed)' : ''));
    if (w.place) bits.push(w.place.replace(/; /g, ' or ') + (w.region && w.region !== w.place ? ', ' + w.region.replace(/; /g, ' / ') : '') +
      (w.place_uncertain ? ' (place uncertain)' : ''));
    return el('div', { class: 'f-written f-small river-dim', title: w.note || 'When and where the work was written, roughly' }, 'Written ' + bits.join(' · '));
  }

  // One passage of ANF text (resolve, search and verify all return these).
  function passageCard(p, opts) {
    opts = opts || {};
    var body = opts.body != null ? opts.body : [p.text];
    var tags = [];
    if (p.recension) tags.push(el('span', { class: 'f-tag', title: 'Ignatius: ANF prints two recensions side by side' }, p.recension + ' recension'));
    if (p.caution) tags.push(el('span', { class: 'f-tag f-tag-warn', title: p.caution }, p.kind === 'note' ? 'footnote' : 'editorial'));
    return el('div', { class: 'river-card f-card' }, [
      el('div', { class: 'f-cite' }, [p.citation, tags.length ? ' ' : null, tags]),
      writtenLine(p.written),
      p.text == null && opts.body == null
        ? el('div', { class: 'river-dim f-small' }, 'Text left out to keep the reply short: look this passage up on its own.')
        : el('div', { class: 'f-text river-serif' }, body),
      authorshipNote(p.authorship),
      el('div', { class: 'f-links' }, [link(p.link, 'Read in context', 'This passage on the web'), scanLinks(p.scan_urls, p.pages)]),
    ]);
  }

  function notes(list) {
    if (!list || !list.length) return null;
    return el('div', { class: 'f-notes river-dim' }, list.map(function (n) { return el('p', null, n); }));
  }

  // ------------------------------------------------------------ frame

  var tabs = el('div', { class: 'f-tabs', role: 'tablist' });
  var eras = el('div', { class: 'f-eras', role: 'group', 'aria-label': 'Which Fathers' });
  var form = el('div', { class: 'f-form' });
  var out = el('div', { class: 'f-out' });
  add(root, [tabs, eras, form, out]);

  // ANF, NPNF or both: untick the one ticked alone and the other takes its place, so one is always on
  var eraBoxes = {};
  [['anf', 'ANF', 'The Ante-Nicene Fathers: the writers before the Council of Nicaea (325)'],
   ['npnf', 'NPNF', 'The Nicene and Post-Nicene Fathers: the writers from the Council of Nicaea (325) on, with the Pearse, archive.org and other online texts of that time']]
    .forEach(function (e) {
      var box = eraBoxes[e[0]] = el('input', { type: 'checkbox', onchange: function () { setEra(e[0], box.checked); } });
      eras.appendChild(el('label', { class: 'f-check', title: e[2] + '. Looking up a reference finds it in either.' }, [box, ' ' + e[1]]));
    });
  // the date and place filter: a button that opens the fields, labelled with what is set
  var wwButton = el('button', { type: 'button', class: 'river-btn f-ww-btn', 'aria-expanded': 'false',
    title: 'Only works written in certain years, or in a certain place or region', onclick: function () { toggleWhenWhere(); } });
  eras.appendChild(wwButton);
  var fromBox = el('input', { class: 'river-input f-year', type: 'number', placeholder: 'from', 'aria-label': 'Written from (year; BC negative)', step: '1' });
  var toBox = el('input', { class: 'river-input f-year', type: 'number', placeholder: 'to', 'aria-label': 'Written up to (year)', step: '1' });
  var placeBox = el('select', { class: 'river-input f-place', 'aria-label': 'Written in' });
  var certainBox = el('input', { type: 'checkbox' });
  var ww = el('div', { class: 'f-ww', hidden: true }, [
    el('div', { class: 'f-row' }, [el('span', { class: 'f-small river-dim' }, 'Written'), fromBox, '–', toBox,
      el('button', { type: 'button', class: 'river-btn f-small', title: 'Clear the date and place', onclick: function () { clearWhenWhere(); } }, 'Clear')]),
    el('div', { class: 'f-row' }, [el('span', { class: 'f-small river-dim' }, 'in'), placeBox]),
    el('label', { class: 'f-check', title: 'Leave out works whose place is only proposed' }, [certainBox, ' Only where the place is certain']),
    el('div', { class: 'f-small river-dim' }, 'Dates and places are approximate, as scholars now place the works; works with none recorded drop out.'),
  ]);
  root.insertBefore(ww, form);
  [fromBox, toBox].forEach(function (b) {
    b.addEventListener('change', readWhenWhere);
    b.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); readWhenWhere(); } });
  });
  placeBox.addEventListener('change', readWhenWhere);
  certainBox.addEventListener('change', readWhenWhere);

  function fillPlaces() {
    var keep = state.place;
    placeBox.textContent = '';
    placeBox.appendChild(el('option', { value: '' }, 'anywhere'));
    if (placeNames) {
      [['Regions', placeNames.regions], ['Places', placeNames.places]].forEach(function (g) {
        var og = el('optgroup', { label: g[0] });
        g[1].forEach(function (p) { og.appendChild(el('option', { value: p.name }, p.name + ' (' + p.works + ')')); });
        placeBox.appendChild(og);
      });
    }
    if (keep && !Array.prototype.some.call(placeBox.options, function (o) { return o.value === keep; })) placeBox.appendChild(el('option', { value: keep }, keep));
    placeBox.value = keep;
  }
  function showWhenWhere() {
    fromBox.value = state.from; toBox.value = state.to; certainBox.checked = state.placeCertain;
    fillPlaces();
    var w = whenWhereText();
    wwButton.textContent = w ? 'Written ' + w : 'Date & place';
    wwButton.classList.toggle('f-ww-on', !!w);
  }
  function toggleWhenWhere(open) {
    open = open == null ? ww.hidden : open;
    ww.hidden = !open;
    wwButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && !placeNames) river.call('places').then(function (p) { placeNames = p; fillPlaces(); }, function () {});
  }
  function readWhenWhere() {
    var f = fromBox.value.trim(), t = toBox.value.trim();
    var ok = function (v) { return v === '' || /^-?\d{1,4}$/.test(v); };
    if (!ok(f) || !ok(t)) return;
    if (f !== '' && t !== '' && Number(f) > Number(t)) { var x = f; f = t; t = x; }
    state.from = f; state.to = t; state.place = placeBox.value; state.placeCertain = certainBox.checked;
    showWhenWhere();
    refilter();
  }
  function clearWhenWhere() {
    state.from = ''; state.to = ''; state.place = ''; state.placeCertain = false;
    showWhenWhere();
    refilter();
  }

  function showEraBoxes() { eraBoxes.anf.checked = state.anf; eraBoxes.npnf.checked = state.npnf; showWhenWhere(); }
  showEraBoxes();

  function setEra(which, on) {
    state[which] = on;
    if (!state.anf && !state.npnf) state[which === 'anf' ? 'npnf' : 'anf'] = true;
    showEraBoxes();
    refilter();
  }

  // the era, date or place changed: show the current view again with the new filter
  function refilter() {
    save();
    results = {};
    if (state.mode === 'passage') { passageKey = null; showPassage(); }
    else if (state.mode === 'search' && state.q) doSearch(true);
    else if (state.mode === 'quote' && state.quote) doVerify(true);
    else if (state.mode === 'ref' && !(state.ref && /\d/.test(state.ref))) showWorks(inputs.ref ? inputs.ref.value.trim() : '');
  }

  MODES.forEach(function (m) {
    tabs.appendChild(el('button', {
      type: 'button', class: 'river-btn f-tab', role: 'tab', 'data-mode': m.id, title: m.hint,
      onclick: function () { setMode(m.id); },
    }, m.label));
  });

  function setMode(mode, restoring) {
    if (!MODES.some(function (m) { return m.id === mode; })) mode = 'passage';
    state.mode = mode;
    Array.prototype.forEach.call(tabs.children, function (b) {
      var on = b.getAttribute('data-mode') === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    form.textContent = '';
    out.textContent = '';
    seq++;
    if (mode === 'passage') { passageKey = null; showPassage(); }
    else {
      add(form, FORMS[mode]());
      if (results[mode]) add(out, results[mode]);
      else if (mode === 'ref') showWorks('');
    }
    if (!restoring) save();
  }

  function run(mode, fn) {
    var my = ++seq;
    out.textContent = '';
    out.appendChild(loading());
    return fn().then(function (nodes) {
      if (my !== seq) return;
      results[mode] = nodes;
      out.textContent = '';
      add(out, nodes);
    }, function (err) {
      if (my !== seq) return;
      results[mode] = null;
      out.textContent = '';
      out.appendChild(errorBox(err && err.message || err));
    });
  }

  function inputRow(input, buttonLabel, go) {
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (input.tagName !== 'TEXTAREA' || e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); }
    });
    return el('div', { class: 'f-row' }, [input, el('button', { type: 'button', class: 'river-btn f-go', onclick: go }, buttonLabel)]);
  }

  // ------------------------------------------------------------ passage in view

  function target() {
    var t = ctx && ctx.target;
    if (!t || !t.usfm) return null;
    var s = t.standard;
    var std = s || { chapter: t.chapter, fromVerse: t.fromVerse, toVerse: t.toVerse };
    var whole = t.wholeChapter || !t.verseSelected && (std.fromVerse == null);
    var label = t.label;
    if (s && (s.chapter !== t.chapter || s.fromVerse !== t.fromVerse || s.toVerse !== t.toVerse)) {
      label += ' (' + (s.approximate ? 'about ' : '') + 'English ' + s.chapter + (whole ? '' : ':' + s.fromVerse + (s.toVerse !== s.fromVerse ? '–' + s.toVerse : '')) + ')';
    }
    var args = { usfm: t.usfm, chapter: std.chapter };
    if (!whole && std.fromVerse != null) { args.fromVerse = std.fromVerse; args.toVerse = std.toVerse != null ? std.toVerse : std.fromVerse; }
    return { args: args, label: label, whole: whole, noStandard: !s && t.versification && t.versification !== 'English' };
  }

  function showPassage(more) {
    var t = target();
    var key = t ? JSON.stringify([t.args, state.directOnly, filterKey(), !!more]) : 'none';
    if (key === passageKey) return;
    passageKey = key;
    form.textContent = '';
    if (!t) { seq++; out.textContent = ''; out.appendChild(empty('Open a passage to see where the Church Fathers cite it.')); return; }

    add(form, el('div', { class: 'f-passage-head' }, [
      el('div', { class: 'f-passage-label' }, t.label),
      el('label', { class: 'f-check', title: 'Leave out “compare” notes and passages only mentioned in the editors’ remarks' }, [
        el('input', { type: 'checkbox', checked: state.directOnly, onchange: function (e) { state.directOnly = e.target.checked; save(); showPassage(); } }),
        ' Direct citations only',
      ]),
    ]));

    var args = withEra(Object.assign({ directOnly: state.directOnly }, t.args, more ? { limit: 3000 } : null));
    run('passage', function () {
      return river.call('forPassage', args).then(function (r) { return passageResults(r, t); });
    });
  }

  function verseLabel(c, chapter) {
    var a = c.start_key, b = c.end_key;
    var ca = Math.floor(a / 1000), va = a % 1000, cb = Math.floor(b / 1000), vb = b % 1000;
    var wholeChap = va === 0 && vb === 999;
    if (ca === cb && wholeChap) return ca === chapter ? 'The whole chapter' : 'Chapter ' + ca;
    var same = ca === chapter && cb === chapter;
    var A = (same ? '' : ca + ':') + (va === 0 ? 1 : va);
    if (a === b) return (same ? 'Verse ' : '') + A;
    var B = ca === cb ? (vb === 999 ? 'end' : String(vb)) : cb + ':' + (vb === 999 ? 'end' : vb);
    return (same ? 'Verses ' : '') + A + '–' + B;
  }

  function passageResults(r, t) {
    if (!r.count) {
      return [empty(state.directOnly
        ? 'No Father in ' + scope() + ' cites this passage directly. Untick “Direct citations only” to include “compare” notes.'
        : 'No citation of this passage is indexed in ' + scope() + '.'),
        el('p', { class: 'f-small river-dim f-center' }, 'Only passages the ANF and NPNF translators and editors footnoted are indexed.')];
    }
    var nodes = [];
    var authors = {};
    r.citations.forEach(function (c) { authors[c.author] = 1; });
    var nAuthors = Object.keys(authors).length;
    nodes.push(el('div', { class: 'f-summary river-dim' },
      r.count + (r.truncated ? '+' : '') + ' place' + (r.count === 1 ? '' : 's') + ' in ' + nAuthors + ' author' + (nAuthors === 1 ? '' : 's')));
    if (t.noStandard) nodes.push(el('div', { class: 'f-small river-dim' }, 'This translation’s numbering could not be converted to English numbering; the numbers as shown were used.'));

    var group = r.lo !== r.hi;
    var lastKey = null;
    r.citations.forEach(function (c) {
      if (group) {
        var key = c.start_key + '-' + c.end_key;
        if (key !== lastKey) { nodes.push(el('h3', { class: 'f-verse' }, verseLabel(c, t.args.chapter))); lastKey = key; }
      }
      nodes.push(citationCard(c));
    });
    if (r.truncated) {
      nodes.push(el('div', { class: 'f-center' }, el('button', {
        type: 'button', class: 'river-btn', onclick: function () { showPassage(true); },
      }, 'Show all')));
    }
    if (r.link_note) nodes.push(notes([r.link_note]));
    return nodes;
  }

  function citationCard(c) {
    var rel = RELATION[c.relation] || [c.relation, ''];
    var tags = [el('span', { class: 'f-tag f-rel-' + c.relation, title: rel[1] }, rel[0])];
    if (c.recension) tags.push(el('span', { class: 'f-tag', title: 'Ignatius: ANF prints two recensions side by side' }, c.recension + ' recension'));
    return el('div', { class: 'river-card f-card' }, [
      el('div', { class: 'f-cite' }, c.citation),
      writtenLine(c.written),
      c.cited_text ? el('div', { class: 'f-text river-serif' }, c.cited_text) : null,
      el('div', { class: 'f-meta' }, [tags, ' ', el('span', { class: 'river-dim', title: 'The reference as the edition prints it' }, c.scripture_as_printed)]),
      c.note_text ? el('details', { class: 'f-note' }, [el('summary', null, 'The note'), el('div', { class: 'river-serif' }, c.note_text)]) : null,
      authorshipNote(c.authorship),
      el('div', { class: 'f-links' }, [link(c.link, 'Read in context', 'This passage on the web'), link(c.scan_url, 'Page scan', 'The printed page at CCEL')]),
    ]);
  }

  // ------------------------------------------------------------ reference

  function lookUp(ref, restoring) {
    state.ref = ref.trim();
    if (!restoring) save();
    if (!state.ref) { showWorks(''); return; }
    run('ref', function () {
      return river.call('resolve', { ref: state.ref }).then(refResults);
    });
  }

  function refResults(r) {
    if (r.error) {
      return [errorBox(r.error), el('p', { class: 'f-small river-dim' },
        'Try a form such as “AH 3.3.2”, “Irenaeus, Against Heresies III.iii.2”, “Diognetus 5”, “Augustine, Conf. 8.12.29” or “ANF 1:415”.')];
    }
    var nodes = [el('div', { class: 'f-summary' }, [el('strong', null, r.reference), r.pages ? el('span', { class: 'river-dim' }, ' · ' + r.pages) : null])];
    if (r.page_check) {
      var pc = r.page_check;
      nodes.push(el('div', { class: pc.agrees ? 'f-small river-dim' : 'f-error' }, pc.agrees
        ? 'The page given (' + pc.claimed + ') is right.'
        : 'The page given (' + pc.claimed + ') is wrong: ' + (pc.detail || 'the passage is on ' + pc.actual) + '.'));
    }
    nodes.push(authorshipNote(r.authorship));
    nodes.push(notes(r.notes));
    if (r.chapters) {
      nodes.push(el('div', { class: 'f-list' }, r.chapters.map(function (c) {
        var ref = r.query.replace(/[\s.]+$/, '') + '.' + c.chapter;
        return el('div', { class: 'river-card f-card f-click', onclick: function () { input('ref').value = ref; lookUp(ref); } }, [
          el('div', { class: 'f-chapter' }, /^(chapter|preface|book)\b/i.test(c.title || '') ? c.title : [c.chapter + '. ', c.title || '']),
          el('div', { class: 'f-small river-dim' }, c.page),
        ]);
      })));
    }
    (r.passages || []).forEach(function (p) { nodes.push(passageCard(p)); });
    if (r.link_note) nodes.push(notes([r.link_note]));
    return nodes;
  }

  function showWorks(filter) {
    var my = ++seq;
    var render = function () {
      if (my !== seq) return;
      if (worksKey !== filterKey()) { load(); return; }
      var f = filter.toLowerCase();
      var list = works.filter(function (w) {
        return !f || (w.author + ' ' + w.title + ' ' + (w.abbreviations || '')).toLowerCase().indexOf(f) >= 0;
      });
      results.ref = null;
      out.textContent = '';
      add(out, [
        el('div', { class: 'f-summary river-dim' }, 'Works in ' + scope() + ' (' + list.length + '). Pick one, then add a chapter.'),
        el('div', { class: 'f-list' }, list.map(function (w) {
          return el('div', { class: 'river-card f-card f-click', title: w.abbreviations ? 'Also: ' + w.abbreviations : null,
            onclick: function () { var i = input('ref'); i.value = w.title + ' '; i.focus(); } }, [
            el('div', { class: 'f-cite' }, [w.title, w.authorship ? ' ' : null, w.authorship ? el('span', { class: 'f-tag f-tag-warn', title: w.authorship.note }, w.authorship.status) : null]),
            el('div', { class: 'f-small river-dim' }, w.author + ' · ' + w.pages),
            writtenLine(w.written),
          ]);
        })),
      ]);
    };
    var load = function () {
      var want = filterKey();
      out.textContent = '';
      out.appendChild(loading());
      river.call('listWorks', withEra({})).then(function (w) { works = w; worksKey = want; render(); }, function (err) {
        if (my !== seq) return;
        out.textContent = '';
        out.appendChild(errorBox(err.message || err));
      });
    };
    if (works && worksKey === filterKey()) render(); else load();
  }

  // ------------------------------------------------------------ search

  function doSearch(restoring) {
    state.q = input('search').value.trim();
    state.author = input('author').value.trim();
    if (restoring !== true) save();
    if (!state.q) return;
    var q = state.q;
    run('search', function () {
      return river.call('search', withEra({ q: q, author: state.author, includeNotes: state.includeNotes })).then(function (list) {
        if (!list.length) return [empty('Nothing in ' + scope() + ' has all of these words' + (state.author ? ' in ' + state.author : '') + '.')];
        return [el('div', { class: 'f-summary river-dim' }, list.length + (list.length >= 25 ? ' best' : '') + ' match' + (list.length === 1 ? '' : 'es'))]
          .concat(list.map(function (p) { return passageCard(p, { body: highlighted(p.text, q) }); }));
      });
    });
  }

  // ------------------------------------------------------------ quote

  function doVerify(restoring) {
    state.quote = input('quote').value.trim();
    if (restoring !== true) save();
    if (!state.quote) return;
    run('quote', function () {
      return river.call('verify', withEra({ quote: state.quote })).then(function (r) {
        if (r.status === 'error') return [errorBox(r.error)];
        var s = STATUS[r.status] || [r.status, ''];
        if (r.status === 'not_found') s = [s[0], 'Nothing like this is in ' + scope() + '.'];
        var nodes = [el('div', { class: 'f-verdict f-status-' + r.status }, [
          el('strong', null, s[0]), r.similarity != null ? el('span', null, ' · ' + Math.round(r.similarity * 100) + '% alike') : null,
          el('div', { class: 'f-small' }, r.advice || s[1]),
        ])];
        if (r.differences) {
          var d = r.differences;
          if (d.not_in_anf && d.not_in_anf.length) nodes.push(el('div', { class: 'f-small' }, [el('span', { class: 'river-dim' }, 'Not in the text: '), d.not_in_anf.join(', ')]));
          if (d.in_anf_not_in_quote && d.in_anf_not_in_quote.length) nodes.push(el('div', { class: 'f-small' }, [el('span', { class: 'river-dim' }, 'In the text, not in the quotation: '), d.in_anf_not_in_quote.join(', ')]));
        }
        (r.matches || []).forEach(function (p) {
          var body = r.anf_sentence ? inContext(r.anf_sentence, r.anf_wording) : inContext(p.context, p.text);
          nodes.push(passageCard(p, { body: body }));
        });
        if (r.link_note) nodes.push(notes([r.link_note]));
        return nodes;
      });
    });
  }

  // ------------------------------------------------------------ forms

  var inputs = {};
  function input(name) { return inputs[name]; }

  var FORMS = {
    ref: function () {
      var i = inputs.ref = el('input', { class: 'river-input', type: 'search', placeholder: 'AH 3.3.2 · Conf. 8.12.29 · ANF 1:415', 'aria-label': 'Reference' });
      i.value = state.ref;
      i.addEventListener('input', function () { if (!i.value.trim() || !/\d/.test(i.value)) showWorks(i.value.trim()); });
      setTimeout0(function () { i.focus(); });
      return inputRow(i, 'Look up', function () { lookUp(i.value); });
    },
    search: function () {
      var i = inputs.search = el('input', { class: 'river-input', type: 'search', placeholder: 'Words to find', 'aria-label': 'Words to find' });
      var a = inputs.author = el('input', { class: 'river-input', type: 'search', placeholder: 'Author (optional)', 'aria-label': 'Author' });
      i.value = state.q;
      a.value = state.author;
      a.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
      setTimeout0(function () { i.focus(); });
      return [
        inputRow(i, 'Search', doSearch),
        el('div', { class: 'f-row' }, [a]),
        el('label', { class: 'f-check' }, [
          el('input', { type: 'checkbox', checked: state.includeNotes, onchange: function (e) { state.includeNotes = e.target.checked; save(); } }),
          ' Include footnotes and introductions',
        ]),
      ];
    },
    quote: function () {
      var t = inputs.quote = el('textarea', { class: 'river-input f-quote river-serif', rows: '4', placeholder: 'Paste a quotation attributed to a Father', 'aria-label': 'Quotation' });
      t.value = state.quote;
      t.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doVerify(); }
      });
      setTimeout0(function () { t.focus(); });
      return [t, el('div', { class: 'f-row f-right' }, [
        el('span', { class: 'f-small river-dim' }, 'Ctrl+Enter'),
        el('button', { type: 'button', class: 'river-btn f-go', onclick: doVerify }, 'Check'),
      ])];
    },
  };

  // There are no timers in the frame's own globals' worth trusting across hosts; a resolved
  // promise runs after the form is in the page, which is all the focus calls need.
  function setTimeout0(fn) { Promise.resolve().then(fn); }

  // ------------------------------------------------------------ River's context

  river.onContext(function (c) {
    ctx = c;
    if (!restored) {
      restored = true;
      var s = c && c.state;
      if (s && typeof s === 'object') {
        ['mode', 'ref', 'q', 'author', 'quote'].forEach(function (k) { if (typeof s[k] === 'string') state[k] = s[k]; });
        if (typeof s.directOnly === 'boolean') state.directOnly = s.directOnly;
        if (typeof s.includeNotes === 'boolean') state.includeNotes = s.includeNotes;
        if (typeof s.anf === 'boolean' && typeof s.npnf === 'boolean' && (s.anf || s.npnf)) { state.anf = s.anf; state.npnf = s.npnf; }
        ['from', 'to'].forEach(function (k) { if (typeof s[k] === 'string' && /^-?\d{0,4}$/.test(s[k])) state[k] = s[k]; });
        if (typeof s.place === 'string' && s.place.length <= 100) state.place = s.place;
        if (typeof s.placeCertain === 'boolean') state.placeCertain = s.placeCertain;
      }
      showEraBoxes();
      setMode(state.mode, true);
      if (state.mode === 'ref' && state.ref) lookUp(state.ref, true);
      else if (state.mode === 'search' && state.q) doSearch(true);
      else if (state.mode === 'quote' && state.quote) doVerify(true);
      return;
    }
    if (state.mode === 'passage') showPassage();
  });
})();
