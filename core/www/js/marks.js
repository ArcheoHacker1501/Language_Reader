/* Language Reader — saved words marked in the text, in whatever form they stand (4.0).
 * A word of the page is marked when its base form is one of the reader's saved words of that language,
 * or when it is written exactly like the form that was saved. The page itself is not changed: the marks
 * are drawn with the CSS Custom Highlight API where the browser has it.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util;
  const CAN = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight === 'function';
  const NAME = 'lr-saved';
  let lang = '', saved = new Set(), bases = new Map();   // token (lower case) -> base form (lower case) or ''
  let sig = null;                                         // the saved words the marks were made for
  let ranges = new Map();                                 // section -> Range[]
  let run = 0, timer = null, loading = null, seg = null, segLang = null;
  const low = (w) => { try { return w.toLocaleLowerCase(lang === 'hr' || lang === 'sr' ? 'hr' : lang); } catch (_) { return w.toLowerCase(); } };
  const on = () => CAN && LR.settings.get('markSaved') !== false;

  /** Word tokens of a text: [{s, e, w}]. */
  function tokens(text) {
    const out = [];
    if (segLang !== lang) {
      segLang = lang;
      try { seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(lang && lang !== 'xx' ? lang : undefined, { granularity: 'word' }) : null; } catch (_) { seg = null; }
    }
    if (seg) { for (const p of seg.segment(text)) if (p.isWordLike) out.push({ s: p.index, e: p.index + p.segment.length, w: p.segment }); }
    else { const re = /[\p{L}\p{M}][\p{L}\p{M}\p{N}'’\-]*/gu; let m; while ((m = re.exec(text))) out.push({ s: m.index, e: m.index + m[0].length, w: m[0] }); }
    return out;
  }
  /** The saved words of the book's language: their base forms and the forms that were saved. */
  async function loadSaved() {
    const next = new Set();
    if (lang) {
      for (const v of await LR.vocab.all()) {
        if (v.lang !== lang || !v.word) continue;
        next.add('b:' + low(v.word));
        if (v.form) next.add('f:' + low(v.form));
      }
    }
    saved = next;
    sig = Array.from(next).sort().join('\n');
  }
  const hit = (key) => saved.has('f:' + key) || saved.has('b:' + key) || (bases.get(key) ? saved.has('b:' + bases.get(key)) : false);
  function publish() {
    if (!CAN) return;
    let n = 0;
    const hl = new Highlight();
    ranges.forEach((l) => { for (const r of l) { hl.add(r); n++; } });
    if (n) CSS.highlights.set(NAME, hl); else CSS.highlights.delete(NAME);
  }

  /** Mark the saved words of one section that is on the page. */
  async function section(i) {
    if (!on()) return;
    const R = LR.reader, book = R.book();
    if (book && book.lang !== lang) { lang = book.lang; bases = new Map(); loading = loadSaved(); }
    if (loading) await loading;
    const my = run;
    if (!book || !saved.size) { if (ranges.delete(i)) publish(); return; }
    const el = R.secEl(i);
    if (!el || !el.classList.contains('ready')) return;
    const found = [], todo = new Map();
    for (const p of el.querySelectorAll('[data-b]')) {
      const b = Number(p.dataset.b), blk = R.getBlock(b);
      if (!blk || blk.t === 'img' || !blk.x) continue;
      for (const tk of tokens(blk.x)) {
        const key = low(tk.w);
        if (!bases.has(key) && !saved.has('f:' + key) && !saved.has('b:' + key)) { if (!todo.has(key)) todo.set(key, tk.w); }
        found.push({ b, s: tk.s, e: tk.e, key });
      }
    }
    // base forms of the words not met before, a few at a time so that reading stays smooth
    const list = Array.from(todo.entries());
    for (let k = 0; k < list.length; k += 60) {
      for (const [key, w] of list.slice(k, k + 60)) {
        let base = '';
        try { const r = await LR.lemma.of({ word: w, src: lang }); if (r && r.known && r.lemma) base = low(r.lemma); } catch (_) { base = ''; }
        bases.set(key, base);
      }
      await new Promise((res) => setTimeout(res, 0));
      if (my !== run) return;
    }
    if (my !== run || !el.isConnected) return;
    const out = [];
    for (const f of found) { if (hit(f.key)) { const r = R.rangeFor(f.b, f.s, f.e); if (r) out.push(r); } }
    ranges.set(i, out);
    publish();
  }
  /**
   * The saved words may have changed (or, with `force`, the marks are wanted anew).
   * Nothing is done when the words are the same as before: an answer in the flashcards changes a word's
   * history, not the marks.
   */
  function refresh(force) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const book = LR.reader && LR.reader.book();
      if (!book || !on()) { run++; ranges = new Map(); publish(); sig = null; return; }
      if (book.lang !== lang) { lang = book.lang; bases = new Map(); sig = null; }
      const before = sig;
      loading = loadSaved(); await loading;
      if (force !== true && sig === before) return;
      const my = ++run;
      const rendered = LR.reader._state().rendered;
      let dropped = false;
      for (const k of Array.from(ranges.keys())) if (rendered.indexOf(k) < 0) { ranges.delete(k); dropped = true; }
      if (dropped) publish();
      for (const i of rendered) { if (my !== run) return; await section(i); }
    }, 120);
  }
  function clear() { run++; clearTimeout(timer); ranges = new Map(); publish(); lang = ''; bases = new Map(); sig = null; }
  /** A paragraph was drawn again (a highlight was added or removed): the marks of its section are set anew. */
  const redraw = new Set();
  let redrawTimer = null;
  function blockChanged(b) {
    const R = LR.reader;
    if (!on() || !R || !R.book() || !saved.size) return;
    if (typeof b === 'number' && R.secOf) redraw.add(R.secOf(b)); else R._state().rendered.forEach((i) => redraw.add(i));
    clearTimeout(redrawTimer);
    redrawTimer = setTimeout(async () => { const todo = Array.from(redraw); redraw.clear(); for (const i of todo) await section(i); }, 150);
  }

  LR.marks = { section, refresh, clear, blockChanged, supported: CAN, _count: () => { let n = 0; ranges.forEach((l) => { n += l.length; }); return n; }, _texts: () => { const o = []; ranges.forEach((l) => l.forEach((r) => o.push(r.toString()))); return o; }, _runs: () => run };
  LR.bus.on('vocab', () => refresh(false));
  LR.bus.on('setting', (ev) => { if (ev.key === 'markSaved') refresh(true); });
})(typeof window !== 'undefined' ? window : globalThis);
