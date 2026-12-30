/* Language Reader — the book view: rendering, scrolling and paging, position, bookmarks, highlights.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util, $ = U.$, h = U.h, t = (k, v) => LR.t(k, v);
  const R = LR.reader = {};
  const HL_COLORS = ['yellow', 'green', 'blue', 'pink'];

  let els = null;
  let book = null, secs = [], secEls = [];
  const blocksCache = new Map(), prefix = new Map(), renderP = new Map();
  let urls = [];
  let mode = 'scroll', cur = 0, pages = [0], page = 0;
  let pos = { b: 0, o: 0 };
  let hl = new Map(), bms = [];
  let io = null, ro = null, busy = false, suppressClickUntil = 0, pxPerChar = 0.9, wheelLock = 0;

  /* ---------- small helpers ---------- */
  const rtl = () => !!(book && (LR.langs.get(book.lang) || {}).rtl);
  function secOf(b) {
    let lo = 0, hi = secs.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (secs[mid].b0 <= b) lo = mid; else hi = mid - 1; }
    return lo;
  }
  async function getBlocks(i) {
    if (blocksCache.has(i)) return blocksCache.get(i);
    const mine = book;
    const row = await LR.db.get('sections', [mine.id, i]);
    const blocks = row ? row.blocks : [];
    if (book !== mine) return blocks;      // the book was closed meanwhile: its text must not be kept for the one opened next
    const pre = new Array(blocks.length + 1); pre[0] = 0;
    for (let k = 0; k < blocks.length; k++) pre[k + 1] = pre[k] + (blocks[k].x.length || (blocks[k].t === 'img' ? 300 : 0));
    blocksCache.set(i, blocks); prefix.set(i, pre);
    return blocks;
  }
  function getBlock(b) {
    const s = secOf(b), blocks = blocksCache.get(s);
    return blocks ? blocks[b - secs[s].b0] || null : null;
  }
  const blockEl = (b) => els.flow.querySelector('[data-b="' + b + '"]');
  const fs = () => parseFloat(getComputedStyle(els.flow).fontSize) || 18;

  function pctOf(p) {
    const s = secOf(p.b), pre = prefix.get(s);
    const within = pre ? pre[Math.min(pre.length - 1, p.b - secs[s].b0)] + p.o : 0;
    return book.chars ? U.clamp((secs[s].c0 + within) / book.chars, 0, 1) : 0;
  }

  /* ---------- block → HTML ---------- */
  function segHtml(text, marks, hls) {
    const cuts = new Set([0, text.length]);
    const add = (v) => { if (v > 0 && v < text.length) cuts.add(v); };
    (marks || []).forEach((m) => { add(m[0]); add(m[1]); });
    (hls || []).forEach((x) => { add(x.s); add(x.e); });
    const pts = Array.from(cuts).sort((a, b) => a - b);
    let out = '';
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], z = pts[i + 1];
      if (z <= a) continue;
      const cls = [];
      (marks || []).forEach((m) => { if (m[0] <= a && m[1] >= z) cls.push('m-' + m[2]); });
      let top = null;
      (hls || []).forEach((x) => { if (x.s <= a && x.e >= z && (!top || x.ts >= top.ts)) top = x; });
      if (top) cls.push('hl', 'hl-' + top.color, top.note ? 'has-note' : '');
      out += '<span data-o="' + a + '"' + (cls.length ? ' class="' + cls.join(' ').trim() + '"' : '') + (top ? ' data-h="' + top.id + '"' : '') + '>' + U.esc(text.slice(a, z)) + '</span>';
    }
    return out || '<span data-o="0"></span>';
  }
  function blockHtml(blk, b) {
    if (blk.t === 'img') {
      const ratio = blk.w && blk.h ? ' style="aspect-ratio:' + blk.w + '/' + blk.h + ';width:' + blk.w + 'px"' : '';
      return '<figure class="b fig" data-b="' + b + '"><img alt="" draggable="false" data-src="' + U.esc(blk.src) + '"' + ratio + '></figure>';
    }
    const inner = segHtml(blk.x, blk.m, hl.get(b));
    if (blk.t === 'h1' || blk.t === 'h2' || blk.t === 'h3') {
      const tag = { h1: 'h2', h2: 'h3', h3: 'h4' }[blk.t];
      return '<' + tag + ' class="b hd ' + blk.t + '" data-b="' + b + '">' + inner + '</' + tag + '>';
    }
    const cls = ['b'];
    if (blk.t === 'sep') cls.push('sep');
    if (blk.a === 'c') cls.push('ctr');
    if (blk.sm) cls.push('sm');
    if (blk.li) cls.push('li');
    if (blk.q) cls.push('q');
    if (blk.pre) cls.push('pre');
    if (blk.x.indexOf('\n') >= 0) cls.push('br');
    return '<p class="' + cls.join(' ') + '" data-b="' + b + '">' + inner + '</p>';
  }
  function refreshBlock(b) {
    const el = blockEl(b), blk = getBlock(b);
    if (el && blk && blk.t !== 'img') { el.innerHTML = segHtml(blk.x, blk.m, hl.get(b)); if (LR.marks) LR.marks.blockChanged(b); }
  }

  /* ---------- sections ---------- */
  function estHeight(s) {
    const f = fs(), lh = Number(LR.settings.get('lineHeight')) || 1.6;
    const pad = secEls[0] ? parseFloat(getComputedStyle(secEls[0]).paddingLeft) || 24 : 24;
    const colW = Math.max(240, Math.min((els.flow.clientWidth || 600) - 2 * pad, (Number(LR.settings.get('measure')) || 34) * f));
    const cpl = Math.max(12, colW / (f * 0.5));
    return Math.max(80, Math.round((s.chars / cpl + s.n * 0.9) * f * lh * pxPerChar / 0.9));
  }
  function ensureSection(i) {
    if (i < 0 || i >= secs.length) return Promise.resolve(null);
    if (renderP.has(i)) return renderP.get(i);
    const myBook = book;
    const p = (async () => {
      const blocks = await getBlocks(i);
      if (book !== myBook) return null;
      const el = secEls[i];
      const vpTop = els.viewport.getBoundingClientRect().top;
      const r0 = el.getBoundingClientRect();
      const above = mode === 'scroll' && r0.height > 0 && r0.bottom <= vpTop + 1;
      const b0 = secs[i].b0;
      let html = '';
      for (let k = 0; k < blocks.length; k++) html += blockHtml(blocks[k], b0 + k);
      el.innerHTML = '<div class="sec-body">' + html + '</div>';
      el.classList.add('ready');
      el.style.minHeight = '';
      resolveImages(el);
      if (above) { const d = el.getBoundingClientRect().height - r0.height; if (Math.abs(d) > 0.5) els.viewport.scrollTop += d; }
      if (mode === 'scroll' && secs[i].chars > 2000) { const hh = el.getBoundingClientRect().height; if (hh > 0) pxPerChar = U.clamp(0.9 * hh / estHeightRaw(secs[i]), 0.4, 2.5); }
      LR.ink.renderSection(i, el);
      if (LR.marks) LR.marks.section(i);
      return el;
    })();
    renderP.set(i, p);
    return p;
  }
  function estHeightRaw(s) { const save = pxPerChar; pxPerChar = 0.9; const v = estHeight(s); pxPerChar = save; return v; }

  async function resolveImages(el) {
    const mine = book;
    for (const img of U.$$('img[data-src]', el)) {
      if (book !== mine) return;      // the book was closed while its pictures were being fetched
      try {
        const row = await LR.db.get('assets', [mine.id, img.dataset.src]);
        if (book !== mine) return;
        if (row && row.blob) { const u = URL.createObjectURL(row.blob); urls.push(u); img.src = u; }
        else img.closest('figure').classList.add('missing');
      } catch (_) { /* leave empty */ }
    }
  }

  /* ---------- DOM ↔ position ---------- */
  function locate(el, off) {
    const spans = el.querySelectorAll('span[data-o]');
    if (!spans.length) return null;
    let lo = 0, hi = spans.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (+spans[mid].dataset.o <= off) lo = mid; else hi = mid - 1; }
    const sp = spans[lo], tn = sp.firstChild;
    if (!tn) return { node: sp, off: 0 };
    return { node: tn, off: U.clamp(off - +sp.dataset.o, 0, tn.nodeValue.length) };
  }
  function rangeFor(b, s, e) {
    const el = blockEl(b);
    if (!el) return null;
    const a = locate(el, s), z = locate(el, e);
    if (!a || !z) return null;
    const r = document.createRange();
    try { r.setStart(a.node, a.off); r.setEnd(z.node, z.off); } catch (_) { return null; }
    return r;
  }
  function charRect(b, o) {
    const el = blockEl(b);
    if (!el) return null;
    if (el.tagName === 'FIGURE') return el.getBoundingClientRect();
    const blk = getBlock(b), len = blk ? blk.x.length : 0;
    let r = rangeFor(b, Math.min(o, Math.max(0, len - 1)), Math.min(len, o + 1));
    let rects = r ? r.getClientRects() : [];
    for (const rc of rects) if (rc.width > 0 || rc.height > 0) return rc;
    r = rangeFor(b, 0, Math.min(1, len));
    rects = r ? r.getClientRects() : [];
    return rects[0] || el.getBoundingClientRect();
  }
  function caretAt(x, y) {
    if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); return r ? { node: r.startContainer, off: r.startOffset } : null; }
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p ? { node: p.offsetNode, off: p.offset } : null; }
    return null;
  }
  function domToPos(node, off) {
    const elx = node.nodeType === 3 ? node.parentElement : node;
    if (!elx || !els.flow.contains(elx)) return null;
    const blk = elx.closest('[data-b]');
    if (!blk) return null;
    const b = +blk.dataset.b;
    if (node.nodeType === 3) { const sp = elx.closest('span[data-o]'); return { b, o: sp ? +sp.dataset.o + off : 0 }; }
    if (elx.matches('span[data-o]')) return { b, o: +elx.dataset.o + (off > 0 ? elx.textContent.length : 0) };
    const kids = blk.querySelectorAll('span[data-o]');
    if (!kids.length) return { b, o: 0 };
    if (off >= kids.length) { const last = kids[kids.length - 1]; return { b, o: +last.dataset.o + last.textContent.length }; }
    return { b, o: +kids[off].dataset.o };
  }
  function pointToPos(x, y) { const c = caretAt(x, y); return c ? domToPos(c.node, c.off) : null; }
  /** The character exactly under a point, or null when the point is not on text. */
  function charAtPoint(x, y) {
    const p = pointToPos(x, y);
    if (!p) return null;
    for (const o of [p.o, p.o - 1]) {
      if (o < 0) continue;
      const r = rangeFor(p.b, o, o + 1);
      if (!r) continue;
      for (const rc of r.getClientRects()) if (x >= rc.left - 1 && x <= rc.right + 1 && y >= rc.top - 2 && y <= rc.bottom + 2) return { b: p.b, o };
    }
    return null;
  }
  function colRect() {
    const body = secEls[cur] && secEls[cur].firstElementChild;
    const any = body || els.flow.querySelector('.sec.ready .sec-body') || els.flow;
    return any.getBoundingClientRect();
  }

  /* ---------- paged mode ---------- */
  function collectLines(secEl) {
    const out = [];
    const body = secEl.firstElementChild;
    if (!body) return out;
    const top = secEl.getBoundingClientRect().top;
    const rng = document.createRange();
    for (const el of body.children) {
      if (el.tagName === 'FIGURE') { const r = el.getBoundingClientRect(); out.push({ t: r.top - top, b: r.bottom - top, hd: false }); continue; }
      const hd = el.classList.contains('hd');
      rng.selectNodeContents(el);
      // The range reports every inline box and then every piece of text, so the same line turns
      // up several times and out of order: sort by position before grouping into lines.
      const rects = [];
      for (const r of rng.getClientRects()) if (r.height >= 1) rects.push([r.top - top, r.bottom - top]);
      rects.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      let last = null;
      for (const [tp, bt] of rects) {
        if (last && tp < last.b - Math.min(bt - tp, last.b - last.t) * 0.5) { if (bt > last.b) last.b = bt; }
        else { last = { t: tp, b: bt, hd }; out.push(last); }
      }
    }
    return out;
  }
  function paginate(lines, H) {
    const starts = [0];
    let start = 0;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (ln.b - start > H && ln.t > start + 1) {
        let j = i;
        while (j > 0 && lines[j - 1].hd && lines[j - 1].t > start + 1) j--; // a heading stays with the text after it
        const ns = lines[j].t - 3;
        if (ns > start + 4) { start = ns; starts.push(start); if (j < i) i = j - 1; }
      }
    }
    return starts;
  }
  function layoutPages() {
    const el = secEls[cur];
    if (!el || !el.classList.contains('ready')) { pages = [0]; return; }
    els.flow.style.transform = 'translateY(0)';
    const H = els.clip.clientHeight;
    pages = paginate(collectLines(el), Math.max(120, H));
  }
  function pageOf(p) {
    if (secOf(p.b) !== cur) return 0;
    const rc = charRect(p.b, p.o);
    if (!rc) return 0;
    const y = rc.top - secEls[cur].getBoundingClientRect().top;
    let k = 0;
    while (k + 1 < pages.length && pages[k + 1] <= y + 2) k++;
    return k;
  }
  function showPage(k, quiet) {
    page = U.clamp(k, 0, pages.length - 1);
    const el = secEls[cur];
    const total = el ? el.getBoundingClientRect().height : 0;
    const end = page + 1 < pages.length ? pages[page + 1] : total;
    els.flow.style.transform = 'translateY(' + (-((el ? el.offsetTop : 0) + pages[page])) + 'px)';
    const visible = Math.max(0, end - pages[page]);
    els.cover.style.top = Math.ceil(visible) + 'px';
    els.cover.hidden = page + 1 >= pages.length;
    if (!quiet) {
      const cr = els.clip.getBoundingClientRect(), c = colRect();
      const p = pointToPos(rtl() ? c.right - 2 : c.left + 2, cr.top + 12) || pointToPos(c.left + c.width / 2, cr.top + 12);
      if (p && secOf(p.b) === cur) { pos = p; schedSave(); }
    }
    afterMove();
  }
  async function showSection(i) {
    cur = U.clamp(i, 0, secs.length - 1);
    secEls.forEach((el, k) => el.classList.toggle('cur', k === cur));
    await ensureSection(cur);
    await U.raf();
    LR.ink.reposition(cur);
  }
  async function turn(dir) {
    if (!book || busy) return;
    if (mode !== 'paged') { els.viewport.scrollBy({ top: dir * els.viewport.clientHeight * 0.88, behavior: 'smooth' }); return; }
    if (dir > 0 && page + 1 < pages.length) return flip(() => showPage(page + 1));
    if (dir < 0 && page > 0) return flip(() => showPage(page - 1));
    const target = cur + dir;
    if (target < 0 || target >= secs.length) { bump(dir); return; }
    busy = true;
    const mine = book;
    try {
      els.clip.classList.add('turning');
      await showSection(target);
      if (book !== mine) return;      // the book was closed while the chapter was being fetched
      layoutPages();
      showPage(dir > 0 ? 0 : pages.length - 1);
      ensureSection(cur + 1);
    } finally { els.clip.classList.remove('turning'); busy = false; }
  }
  function flip(fn) {
    els.clip.classList.add('turning');
    setTimeout(() => { fn(); els.clip.classList.remove('turning'); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 70);
  }
  function bump(dir) {
    els.sheet.classList.add(dir > 0 ? 'bump-end' : 'bump-start');
    setTimeout(() => els.sheet.classList.remove('bump-end', 'bump-start'), 260);
  }

  /* ---------- scroll mode ---------- */
  function scrollToPos(p) {
    const rc = charRect(p.b, p.o);
    if (!rc) return;
    const vp = els.viewport.getBoundingClientRect();
    els.viewport.scrollTop += rc.top - vp.top - 18;
  }
  function topPos() {
    const vp = els.viewport.getBoundingClientRect(), c = colRect();
    const x = rtl() ? c.right - 2 : c.left + 2;
    for (const dy of [14, 40, 80, 140]) { const p = pointToPos(x, vp.top + dy); if (p) return p; }
    return null;
  }
  const onScroll = U.throttle(() => {
    if (!book || mode !== 'scroll' || busy) return;
    const p = topPos();
    if (p) { pos = p; cur = secOf(p.b); schedSave(); afterMove(); }
  }, 160);

  /* ---------- navigation ---------- */
  async function goTo(p, opts) {
    if (!book) return;
    busy = true;
    // `mine`: a place belongs to the book it was asked for. When that book is closed (or another one opened) while
    // its text is being fetched, the place is dropped: it must not become the place of the other book.
    const mine = book;
    try {
      p = { b: U.clamp(p.b | 0, 0, book.nBlocks - 1), o: Math.max(0, p.o | 0) };
      const s = secOf(p.b);
      if (mode === 'paged') {
        await showSection(s);
        if (book !== mine) return;
        layoutPages();
        pos = p;
        showPage(pageOf(p), true);
      } else {
        cur = s;
        await ensureSection(s);
        await U.raf();
        if (book !== mine) return;
        scrollToPos(p);
        if (s > 0) ensureSection(s - 1).then(() => U.raf()).then(() => { if (book === mine && !(opts && opts.loose)) scrollToPos(p); });
        ensureSection(s + 1);
        pos = p;
      }
      schedSave();
      afterMove();
      if (opts && opts.flash) flashBlock(p.b);
    } finally { busy = false; }
  }
  function flashBlock(b) { const el = blockEl(b); if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); } }

  async function setMode(m, skipGo) {
    mode = m === 'paged' ? 'paged' : 'scroll';
    els.reader.dataset.mode = mode;
    els.flow.style.transform = '';
    els.cover.hidden = true;
    if (mode === 'scroll') { secEls.forEach((el) => el.classList.remove('cur')); secEls.forEach((el, i) => { if (!el.classList.contains('ready')) el.style.minHeight = estHeight(secs[i]) + 'px'; }); }
    else els.viewport.scrollTop = 0;
    $('#r-mode').innerHTML = LR.icon(mode === 'paged' ? 'scroll' : 'pages');
    $('#r-mode').title = t(mode === 'paged' ? 'reader.toScroll' : 'reader.toPaged');
    if (!skipGo) await goTo(pos);
  }

  async function relayout() {
    if (!book) return;
    const p = { b: pos.b, o: pos.o }, mine = book;
    await U.raf();
    if (book !== mine) return;
    if (mode === 'paged') { layoutPages(); showPage(pageOf(p), true); }
    else { secEls.forEach((el, i) => { if (!el.classList.contains('ready')) el.style.minHeight = estHeight(secs[i]) + 'px'; }); scrollToPos(p); }
    pos = p;
    LR.ink.reposition();
    afterMove();
  }

  /* ---------- position, progress ---------- */
  const persist = U.debounce(() => {
    if (!book) return;
    LR.db.put('books', book).catch((e) => console.warn(e));
  }, 700);
  function schedSave() {
    if (!book) return;
    book.pos = { b: pos.b, o: pos.o, pct: pctOf(pos), ts: Date.now() };
    try { localStorage.setItem('lr.pos.' + book.id, JSON.stringify(book.pos)); } catch (_) { /* storage may be off */ }
    persist();
  }
  function restorePos() {
    let p = book.pos || null;
    try { const l = JSON.parse(localStorage.getItem('lr.pos.' + book.id) || 'null'); if (l && (!p || (l.ts || 0) > (p.ts || 0))) p = l; } catch (_) { /* ignore */ }
    return p ? { b: U.clamp(p.b | 0, 0, book.nBlocks - 1), o: Math.max(0, p.o | 0) } : { b: 0, o: 0 };
  }
  function viewRange() {
    if (mode === 'paged') {
      const c = colRect(), cr = els.clip.getBoundingClientRect();
      const bottom = els.cover.hidden ? cr.bottom - 8 : cr.top + parseFloat(els.cover.style.top) - 6;
      const end = pointToPos(c.right - 8, bottom) || pos;
      return [pos, end];
    }
    const vp = els.viewport.getBoundingClientRect(), c = colRect();
    return [pos, pointToPos(c.right - 8, vp.bottom - 14) || pos];
  }
  const cmp = (a, b) => (a.b - b.b) || (a.o - b.o);
  function bookmarkInView() {
    const [a, z] = viewRange();
    return bms.find((m) => cmp(m, a) >= 0 && cmp(m, z) <= 0) || null;
  }
  function afterMove() {
    if (!book) return;
    const s = secs[secOf(pos.b)];
    const pct = pctOf(pos);
    $('#r-chapter').textContent = s && s.title ? s.title : '';
    els.runhead.textContent = s && s.title ? s.title : book.title;
    els.folio.textContent = mode === 'paged' ? t('reader.pageOf', { n: page + 1, total: pages.length }) : '';
    $('#r-where').textContent = (Math.round(pct * 1000) / 10).toFixed(1) + '%';
    const slider = $('#r-progress');
    if (document.activeElement !== slider || !slider.matches(':active')) slider.value = Math.round(pct * 1000);
    const on = !!bookmarkInView();
    const bb = $('#r-bookmark');
    bb.innerHTML = LR.icon(on ? 'bookmarkOn' : 'bookmark');
    bb.classList.toggle('on', on);
    bb.title = t(on ? 'reader.removeBookmark' : 'reader.addBookmark');
    els.reader.classList.toggle('at-start', mode === 'paged' && cur === 0 && page === 0);
    els.reader.classList.toggle('at-end', mode === 'paged' && cur === secs.length - 1 && page === pages.length - 1);
  }
  async function goToFraction(f) {
    const target = U.clamp(f, 0, 1) * book.chars;
    let s = 0;
    while (s + 1 < secs.length && secs[s + 1].c0 <= target) s++;
    const mine = book;
    await getBlocks(s);
    if (book !== mine) return;
    const pre = prefix.get(s), within = target - secs[s].c0;
    let k = 0;
    while (k + 1 < pre.length - 1 && pre[k + 1] <= within) k++;
    await goTo({ b: secs[s].b0 + k, o: 0 }, { loose: true });
  }

  /* ---------- annotations: highlights, bookmarks ---------- */
  function indexHl(rec) { const arr = hl.get(rec.b) || []; arr.push(rec); hl.set(rec.b, arr); }
  function unindexHl(rec) { const arr = (hl.get(rec.b) || []).filter((x) => x.id !== rec.id); if (arr.length) hl.set(rec.b, arr); else hl.delete(rec.b); }
  const allHl = () => Array.from(hl.values()).reduce((a, x) => a.concat(x), []);

  /* A selection dragged with a finger or the mouse often stops inside a word: widen it to whole words. */
  const WORD_CH = /[\p{L}\p{N}\p{M}]/u;
  function snapToWords(a, z) {
    if ((LR.langs.get(book.lang) || {}).cjk) return;
    const A = getBlock(a.b), Z = getBlock(z.b);
    if (A && A.x) { let o = Math.min(a.o, A.x.length); if (o < A.x.length && WORD_CH.test(A.x[o])) while (o > 0 && WORD_CH.test(A.x[o - 1])) o--; a.o = o; }
    if (Z && Z.x) { let o = Math.min(z.o, Z.x.length); if (o > 0 && WORD_CH.test(Z.x[o - 1])) while (o < Z.x.length && WORD_CH.test(Z.x[o])) o++; z.o = o; }
  }

  async function addHighlight(a, z, color) {
    if (cmp(a, z) > 0) { const x = a; a = z; z = x; }
    a = { b: a.b, o: a.o }; z = { b: z.b, o: z.o };
    snapToWords(a, z);
    const gid = U.uid(), ts = Date.now(), made = [], mine = book;
    for (let b = a.b; b <= z.b; b++) {
      if (book !== mine) break;       // the book was closed while a long highlight was being stored
      const blk = getBlock(b);
      if (!blk || blk.t === 'img') continue;
      const s = b === a.b ? a.o : 0, e = b === z.b ? Math.min(z.o, blk.x.length) : blk.x.length;
      if (e <= s) continue;
      for (const old of (hl.get(b) || []).filter((x) => x.s >= s && x.e <= e)) { unindexHl(old); await LR.db.del('ann', old.id); }
      if (book !== mine) break;
      const rec = { id: U.uid(), type: 'hl', bookId: mine.id, gid, b, s, e, color: color || 'yellow', note: '', text: blk.x.slice(s, e).slice(0, 400), ts };
      indexHl(rec); made.push(rec);
      await LR.db.put('ann', rec);
      refreshBlock(b);
    }
    return made[0] || null;
  }
  function findHl(id) { return allHl().find((x) => x.id === id) || null; }
  async function updateHighlight(id, patch) {
    const rec = findHl(id);
    if (!rec) return;
    for (const x of allHl().filter((y) => y.gid === rec.gid)) { Object.assign(x, patch); await LR.db.put('ann', x); refreshBlock(x.b); }
  }
  async function removeHighlight(id) {
    const rec = findHl(id);
    if (!rec) return;
    for (const x of allHl().filter((y) => y.gid === rec.gid)) { unindexHl(x); await LR.db.del('ann', x.id); refreshBlock(x.b); }
  }
  async function toggleBookmark() {
    const ex = bookmarkInView();
    if (ex) { bms = bms.filter((m) => m.id !== ex.id); await LR.db.del('ann', ex.id); U.toast(t('reader.bookmarkRemoved')); }
    else {
      const blk = getBlock(pos.b), s = secs[secOf(pos.b)];
      const rec = { id: U.uid(), type: 'bm', bookId: book.id, b: pos.b, o: pos.o, text: blk ? blk.x.slice(pos.o, pos.o + 90).trim() : '', sec: s ? s.title : '', pct: pctOf(pos), ts: Date.now() };
      bms.push(rec); bms.sort(cmp);
      await LR.db.put('ann', rec);
      U.toast(t('reader.bookmarkAdded'));
    }
    afterMove();
  }

  /* ---------- selection bar ---------- */
  function selectionInfo() {
    const sel = root.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const r = sel.getRangeAt(0);
    if (!els.flow.contains(r.commonAncestorContainer)) return null;
    const a = domToPos(r.startContainer, r.startOffset), z = domToPos(r.endContainer, r.endOffset);
    if (!a || !z || cmp(a, z) === 0) return null;
    return { a, z, text: sel.toString().trim() };
  }
  const onSelection = U.debounce(() => {
    if (!book) return;
    const info = LR.ink.isDrawing() ? null : selectionInfo();
    const bar = $('#selbar');
    if (!info || !info.text) { bar.hidden = true; return; }
    bar.hidden = false;
    bar._info = info;
  }, 220);
  function buildSelbar() {
    const bar = $('#selbar');
    bar.innerHTML = '';
    const act = (fn) => () => { const info = bar._info || selectionInfo(); if (info) fn(info); };
    HL_COLORS.forEach((c) => bar.appendChild(h('button', { class: 'dot hl-' + c, type: 'button', title: t('hl.' + c), 'aria-label': t('hl.' + c), onclick: act(async (i) => { await addHighlight(i.a, i.z, c); root.getSelection().removeAllRanges(); bar.hidden = true; }) })));
    bar.appendChild(h('span', { class: 'sep-v' }));
    bar.appendChild(h('button', { class: 'tbtn', type: 'button', html: LR.icon('translate', 18) + '<span>' + U.esc(t('sel.translate')) + '</span>', onclick: act((i) => {
      if (i.a.b !== i.z.b) { U.toast(t('sel.oneParagraph')); return; }
      const blk = getBlock(i.a.b);
      const s = Math.min(i.a.o, i.z.o), e = Math.max(i.a.o, i.z.o);
      openCardFor(i.a.b, { start: s, end: e, word: blk.x.slice(s, e) }, true);
      root.getSelection().removeAllRanges(); bar.hidden = true;
    }) }));
    bar.appendChild(h('button', { class: 'tbtn', type: 'button', html: LR.icon('speaker', 18) + '<span>' + U.esc(t('sel.listen')) + '</span>', onclick: act((i) => { const lang = book.lang; LR.tts.speak(i.text.slice(0, 600), lang).catch((e) => LR.card.speechError(e, lang)); }) }));
    bar.appendChild(h('button', { class: 'tbtn', type: 'button', html: LR.icon('copy', 18) + '<span>' + U.esc(t('sel.copy')) + '</span>', onclick: act((i) => {
      const done = () => U.toast(t('sel.copied'));
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(i.text).then(done, () => { document.execCommand('copy'); done(); });
      else { document.execCommand('copy'); done(); }
    }) }));
  }

  /* ---------- taps ---------- */
  function openCardFor(b, w, phrase) {
    const blk = getBlock(b);
    if (!blk) return;
    const sent = LR.seg.sentenceAt(blk.x, w.start, book.lang);
    const range = rangeFor(b, w.start, w.end);
    const rects = range ? Array.from(range.getClientRects()) : [];
    const existing = (hl.get(b) || []).filter((x) => x.s <= w.start && x.e >= w.end).sort((x, y) => y.ts - x.ts)[0] || null;
    LR.card.open({
      book, b, word: w, phrase: !!phrase, sentence: sent, rects, highlight: existing,
      onHighlight: async (color, whole) => {
        if (whole) return addHighlight({ b, o: sent.start }, { b, o: sent.end }, color);
        return addHighlight({ b, o: w.start }, { b, o: w.end }, color);
      },
      onRemoveHighlight: (id) => removeHighlight(id),
      onNote: (id, note) => updateHighlight(id, { note }),
      onRecolor: (id, color) => updateHighlight(id, { color })
    });
  }
  function tapAt(x, y) {
    if (!book) return;
    const p = charAtPoint(x, y);
    if (p) {
      const blk = getBlock(p.b);
      const w = blk && blk.t !== 'img' ? LR.seg.wordAt(blk.x, p.o, book.lang) : null;
      if (w) { openCardFor(p.b, w, false); return; }
    }
    if (LR.card.isOpen()) { LR.card.close(); return; }
    const vp = els.viewport.getBoundingClientRect(), fx = (x - vp.left) / vp.width;
    if (mode === 'paged' && (fx < 0.24 || fx > 0.76)) { turn((fx > 0.5 ? 1 : -1) * (rtl() ? -1 : 1)); return; }
    els.reader.classList.toggle('immersive');
    setTimeout(relayout, 240);
  }
  function onTap(e) {
    if (!book || Date.now() < suppressClickUntil) return;
    const sel = root.getSelection();
    if (sel && !sel.isCollapsed) return;
    if (e.target.closest && e.target.closest('a,button,input')) return;
    tapAt(e.clientX, e.clientY);
  }

  /* ---------- drawer: contents, bookmarks, highlights ---------- */
  function openDrawer(tab) {
    tab = tab || 'toc';
    const body = h('div', { class: 'drawer-body' });
    const tabs = h('div', { class: 'tabs', role: 'tablist' });
    const names = { toc: t('drawer.contents'), bm: t('drawer.bookmarks'), hl: t('drawer.highlights'), words: t('drawer.words') };
    const draw = (which) => {
      tab = which;
      U.$$('button', tabs).forEach((b) => b.classList.toggle('on', b.dataset.tab === which));
      body.innerHTML = '';
      if (which === 'toc') {
        const entries = book.toc && book.toc.length ? book.toc : secs.filter((s) => !s.cont).map((s, i) => ({ title: s.title || t('toc.part', { n: i + 1 }), level: 1, b: s.b0 }));
        let active = null;
        entries.forEach((e) => { if (e.b <= pos.b) active = e; });
        if (!entries.length) body.appendChild(h('p', { class: 'muted pad' }, t('drawer.noContents')));
        entries.forEach((e) => body.appendChild(h('button', { class: 'row lvl' + e.level + (e === active ? ' on' : ''), type: 'button', onclick: () => { ov.close(); goTo({ b: e.b, o: 0 }, { loose: true }); } },
          h('span', { class: 'row-main' }, e.title), h('span', { class: 'row-meta' }, Math.round(pctOf({ b: e.b, o: 0 }) * 100) + '%'))));
        const on = $('.row.on', body);
        if (on) setTimeout(() => on.scrollIntoView({ block: 'center' }), 0);
      } else if (which === 'words') {
        LR.vocab.all().then((all) => {
          if (tab !== 'words' || !book) return;
          const mine = all.filter((v) => v.bookId === book.id).sort((a, b) => (a.b - b.b) || ((a.o || 0) - (b.o || 0)));
          body.innerHTML = '';
          if (!mine.length) { body.appendChild(h('p', { class: 'muted pad' }, t('study.empty'))); return; }
          const due = mine.filter((v) => LR.study.isDue(v, Date.now())).length;
          body.appendChild(h('div', { class: 'btn-row left wrap pad' },
            h('button', { class: 'pbtn study-go', type: 'button', html: LR.icon('cards', 18) + '<span>' + U.esc(t('study.study')) + '</span>' + (due ? '<span class="due">' + U.esc(t('study.dueN', { n: due })) + '</span>' : ''), onclick: () => { ov.close(); LR.study.open({ bookId: book.id, title: book.title }); } }),
            h('button', { class: 'tbtn', type: 'button', onclick: () => { ov.close(); LR.ui.openVocab({ bookId: book.id }); } }, t('drawer.wordsMore'))));
          mine.forEach((v) => body.appendChild(h('div', { class: 'row-wrap' },
            h('button', { class: 'row', type: 'button', onclick: () => { ov.close(); goTo({ b: v.b, o: v.o || 0 }, { flash: true }); } },
              h('span', { class: 'row-main' }, h('span', { class: 'quote', lang: book.lang }, v.word), h('span', { class: 'row-sub', lang: v.tgt || '' }, LR.vocab.meaningOf(v) || '—'))),
            U.iconBtn('trash', t('common.delete'), async () => { await LR.vocab.remove(v); draw('words'); }, 'ghost'))));
        });
      } else if (which === 'bm') {
        if (!bms.length) body.appendChild(h('p', { class: 'muted pad' }, t('drawer.noBookmarks')));
        bms.slice().sort(cmp).forEach((m) => {
          const row = h('div', { class: 'row-wrap' },
            h('button', { class: 'row', type: 'button', onclick: () => { ov.close(); goTo({ b: m.b, o: m.o }, { flash: true }); } },
              h('span', { class: 'row-main' }, h('span', { class: 'quote' }, m.text || '…'), h('span', { class: 'row-sub' }, m.sec || '')),
              h('span', { class: 'row-meta' }, Math.round((m.pct || 0) * 100) + '%')),
            U.iconBtn('trash', t('common.delete'), async () => { bms = bms.filter((x) => x.id !== m.id); await LR.db.del('ann', m.id); draw('bm'); afterMove(); }, 'ghost'));
          body.appendChild(row);
        });
      } else {
        const groups = new Map();
        allHl().sort((a, b) => (a.b - b.b) || (a.s - b.s)).forEach((x) => { const g = groups.get(x.gid) || []; g.push(x); groups.set(x.gid, g); });
        if (!groups.size) body.appendChild(h('p', { class: 'muted pad' }, t('drawer.noHighlights')));
        groups.forEach((g) => {
          const first = g[0];
          const row = h('div', { class: 'row-wrap' },
            h('button', { class: 'row', type: 'button', onclick: () => { ov.close(); goTo({ b: first.b, o: first.s }, { flash: true }); } },
              h('span', { class: 'row-main' }, h('span', { class: 'quote mark hl-' + first.color }, g.map((x) => x.text).join(' ').slice(0, 260)), first.note ? h('span', { class: 'row-sub note' }, first.note) : null)),
            U.iconBtn('trash', t('common.delete'), async () => { await removeHighlight(first.id); draw('hl'); }, 'ghost'));
          body.appendChild(row);
        });
        if (groups.size) body.appendChild(h('button', { class: 'tbtn pad', type: 'button', html: LR.icon('download', 18) + '<span>' + U.esc(t('drawer.exportNotes')) + '</span>', onclick: exportNotes }));
      }
    };
    Object.keys(names).forEach((k) => tabs.appendChild(h('button', { type: 'button', role: 'tab', 'data-tab': k, onclick: () => draw(k) }, names[k])));
    const ov = LR.ui.sheet({ title: book.title, side: 'right', content: [tabs, body], cls: 'drawer' });
    draw(tab);
  }
  function exportNotes() {
    const lines = ['# ' + book.title + (book.author ? ' — ' + book.author : ''), ''];
    const seen = new Set();
    allHl().sort((a, b) => (a.b - b.b) || (a.s - b.s)).forEach((x) => {
      if (seen.has(x.gid)) return;
      seen.add(x.gid);
      const text = allHl().filter((y) => y.gid === x.gid).sort((a, b) => a.b - b.b).map((y) => y.text).join(' ');
      lines.push('> ' + text); if (x.note) lines.push('', x.note); lines.push('');
    });
    U.download((book.title || 'notes').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60) + ' - notes.md', lines.join('\n'), 'text/markdown');
  }

  /* ---------- preferences ---------- */
  function applyPrefs() {
    const s = LR.settings;
    const st = els.reader.style;
    st.setProperty('--fs', (Number(s.get('fontSize')) || 19) + 'px');
    st.setProperty('--lh', String(Number(s.get('lineHeight')) || 1.62));
    st.setProperty('--measure', String(Number(s.get('measure')) || 34));
    els.reader.dataset.font = s.get('font') || 'literata';
    els.reader.classList.toggle('justify', !!s.get('justify'));
  }

  /* ---------- open / close ---------- */
  async function open(id) {
    const bk = await LR.db.get('books', id);
    if (!bk) throw new Error('Book not found');
    if (book) await close(true);
    book = bk; secs = book.sections;
    mode = LR.settings.get('mode') === 'paged' ? 'paged' : 'scroll';
    hl = new Map(); bms = [];
    const ink = [];
    for (const a of await LR.db.byIndex('ann', 'bookId', id)) { if (a.type === 'hl') indexHl(a); else if (a.type === 'bm') bms.push(a); else if (a.type === 'ink') ink.push(a); }
    bms.sort(cmp);
    $('#r-book').textContent = book.title;
    els.flow.innerHTML = '';
    els.flow.lang = book.lang || '';
    els.flow.dir = rtl() ? 'rtl' : 'ltr';
    els.reader.classList.remove('immersive');
    applyPrefs();
    LR.ink.setBook(book, ink);
    secEls = secs.map((s, i) => {
      const el = h('section', { class: 'sec', 'data-s': i });
      els.flow.appendChild(el);
      return el;
    });
    secEls.forEach((el, i) => { el.style.minHeight = estHeight(secs[i]) + 'px'; });
    if (io) io.disconnect();
    io = new IntersectionObserver((entries) => {
      if (mode !== 'scroll') return;
      entries.forEach((en) => { if (en.isIntersecting) ensureSection(+en.target.dataset.s); });
    }, { root: els.viewport, rootMargin: '120% 0px' });
    secEls.forEach((el) => io.observe(el));
    pos = restorePos();
    try { await Promise.race([document.fonts.ready, U.sleep(1500)]); } catch (_) { /* fonts API missing */ }
    await setMode(mode, true);
    await goTo(pos);
    book.opened = Date.now();
    persist();
    LR.settings.set('lastBook', id);
    if (LR.lemma) LR.lemma.warm(book.lang);   // base forms: have the table of this language at hand
    els.viewport.focus({ preventScroll: true });
  }
  async function close(keepLast) {
    if (!book) return;
    LR.card.close();
    persist.flush();
    if (io) io.disconnect();
    urls.forEach((u) => URL.revokeObjectURL(u)); urls = [];
    blocksCache.clear(); prefix.clear(); renderP.clear();
    if (LR.marks) LR.marks.clear();
    els.flow.innerHTML = ''; els.flow.style.transform = '';
    secEls = []; LR.ink.setBook(null, []);
    $('#selbar').hidden = true;
    book = null;
    if (!keepLast) LR.settings.set('lastBook', null);
  }

  /* ---------- wiring ---------- */
  function init() {
    els = { reader: $('#reader'), viewport: $('#viewport'), sheet: $('#sheet'), clip: $('#clip'), flow: $('#flow'), cover: $('#clip-cover'), runhead: $('#runhead'), folio: $('#folio') };
    els.viewport.addEventListener('scroll', onScroll, { passive: true });
    els.flow.addEventListener('click', onTap);
    els.sheet.addEventListener('click', (e) => { if (e.target === els.sheet || e.target === els.clip || e.target === els.viewport) onTap(e); });
    els.viewport.addEventListener('click', (e) => { if (e.target === els.viewport) onTap(e); });
    document.addEventListener('selectionchange', onSelection);
    $('#r-back').addEventListener('click', () => LR.app.showLibrary());
    $('#r-toc').addEventListener('click', () => openDrawer('toc'));
    $('#r-bookmark').addEventListener('click', toggleBookmark);
    $('#r-mode').addEventListener('click', () => { const m = mode === 'paged' ? 'scroll' : 'paged'; LR.settings.set('mode', m); });
    $('#r-type').addEventListener('click', (e) => LR.ui.readerPrefs(e.currentTarget));
    $('#r-pen').addEventListener('click', () => LR.ink.toggleBar());
    $('#pg-prev').addEventListener('click', () => turn(rtl() ? 1 : -1));
    $('#pg-next').addEventListener('click', () => turn(rtl() ? -1 : 1));
    const slider = $('#r-progress');
    slider.addEventListener('change', () => goToFraction(slider.value / 1000));
    slider.addEventListener('input', () => { $('#r-where').textContent = (slider.value / 10).toFixed(1) + '%'; });

    els.viewport.addEventListener('wheel', (e) => {
      if (mode !== 'paged' || !book || LR.card.isOpen()) return;
      e.preventDefault();
      const now = Date.now();
      if (now < wheelLock || Math.abs(e.deltaY) < 8) return;
      wheelLock = now + 220;
      turn(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });

    // swipe between pages with a finger
    let sw = null;
    els.viewport.addEventListener('pointerdown', (e) => { sw = e.pointerType === 'touch' && e.isPrimary ? { x: e.clientX, y: e.clientY, t: Date.now() } : null; }, { passive: true });
    els.viewport.addEventListener('pointerup', (e) => {
      if (!sw || mode !== 'paged' || LR.ink.fingerDraws() || LR.ink.isDrawing()) { sw = null; return; }
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y, dt = Date.now() - sw.t;
      sw = null;
      const sel = root.getSelection();
      if (sel && !sel.isCollapsed) return;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.6 && dt < 700) { suppressClickUntil = Date.now() + 350; turn((dx < 0 ? 1 : -1) * (rtl() ? -1 : 1)); }
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
      if (!book || els.reader.hidden || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (LR.ui.anyOverlay() || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || ''))) return;
      const k = e.key;
      if (k === 'Escape') { if (LR.card.isOpen()) LR.card.close(); return; }
      if (mode === 'paged') {
        if (k === 'ArrowRight') { e.preventDefault(); turn(rtl() ? -1 : 1); }
        else if (k === 'ArrowLeft') { e.preventDefault(); turn(rtl() ? 1 : -1); }
        else if (k === 'PageDown' || k === ' ' || k === 'ArrowDown') { e.preventDefault(); turn(1); }
        else if (k === 'PageUp' || k === 'ArrowUp') { e.preventDefault(); turn(-1); }
        else if (k === 'Home') { e.preventDefault(); goTo({ b: secs[cur].b0, o: 0 }); }
      } else if (k === 'ArrowRight' || k === 'ArrowLeft') { e.preventDefault(); turn(k === 'ArrowRight' ? 1 : -1); }
    });

    if (root.ResizeObserver) {
      let w = 0, hh = 0;
      ro = new ResizeObserver(U.debounce(() => {
        const r = els.viewport.getBoundingClientRect();
        if (Math.abs(r.width - w) < 1 && Math.abs(r.height - hh) < 1) return;
        w = r.width; hh = r.height;
        if (book && !busy) relayout();
      }, 140));
      ro.observe(els.viewport);
    }
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', U.debounce(() => { if (book && !busy) relayout(); }, 200));

    LR.bus.on('setting', (ev) => {
      if (!book) return;
      if (ev.key === 'mode') setMode(ev.value);
      else if (['fontSize', 'font', 'lineHeight', 'measure', 'justify'].includes(ev.key)) { applyPrefs(); relayout(); }
    });
    LR.bus.on('lang', () => { buildSelbar(); if (book) { setMode(mode, true); afterMove(); } });
    LR.bus.on('pause', () => { if (book) { schedSave(); persist.flush(); } });
    root.addEventListener('pagehide', () => { if (book) { schedSave(); persist.flush(); } });
    document.addEventListener('visibilitychange', () => { if (document.hidden && book) { schedSave(); persist.flush(); } });
    buildSelbar();
  }

  Object.assign(R, {
    init, open, close, goTo, turn, relayout, setMode, openDrawer, toggleBookmark, tapAt, addHighlight, removeHighlight,
    book: () => book, mode: () => mode, pos: () => pos, fs,
    getBlock, blockEl, rangeFor, charRect, pointToPos, charAtPoint, colRect, secOf, secEl: (i) => secEls[i], secEls: () => secEls,
    suppressClick(ms) { suppressClickUntil = Date.now() + (ms || 350); },
    HL_COLORS, pctOf,
    _state: () => ({ mode, cur, page, pages: pages.slice(), pos, sections: secs.length, rendered: Array.from(renderP.keys()) })
  });
})(typeof window !== 'undefined' ? window : globalThis);
