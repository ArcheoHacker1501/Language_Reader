/* Language Reader — handwriting on the page.
 * Strokes are stored in "em" units relative to a character of the text (or to the margin beside a
 * line), so notes stay attached to their words when the font size, the window or the view changes.
 * A stylus always writes; a mouse or a finger writes while the pen bar is open.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util, $ = U.$, h = U.h, t = (k, v) => LR.t(k, v);
  const NS = 'http://www.w3.org/2000/svg';
  const PEN_COLORS = ['blue', 'black', 'red', 'green'];
  const MARK_COLORS = ['yellow', 'green', 'blue', 'pink'];
  const PEN_W = [0.045, 0.075, 0.125], MARK_W = [0.55, 0.85, 1.15];

  let vp = null, live = null, livePath = null;
  let book = null;
  const groups = new Map();           // id → group
  let barOpen = false, armedUntil = 0, armTimer = 0;
  let stroke = null;                  // stroke being drawn
  let lastGroup = null, lastStrokeEnd = 0;
  const undo = [];
  const touches = new Map();
  let penTouchUntil = 0;

  const R = () => LR.reader;
  const S = (k) => LR.settings.get(k);
  const r3 = (v) => Math.round(v * 1000) / 1000;

  /* ---------- geometry ---------- */
  function pathD(p) {
    const n = p.length / 2;
    if (n === 1) return 'M' + p[0] + ' ' + p[1] + 'l0.001 0';
    let d = 'M' + p[0] + ' ' + p[1];
    for (let i = 1; i < n - 1; i++) d += 'Q' + p[2 * i] + ' ' + p[2 * i + 1] + ' ' + r3((p[2 * i] + p[2 * i + 2]) / 2) + ' ' + r3((p[2 * i + 1] + p[2 * i + 3]) / 2);
    return d + 'L' + p[2 * n - 2] + ' ' + p[2 * n - 1];
  }
  function simplify(pts, eps) {
    if (pts.length <= 2) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let max = 0, idx = -1;
      const ax = pts[a][0], ay = pts[a][1], dx = pts[b][0] - ax, dy = pts[b][1] - ay, len = Math.hypot(dx, dy) || 1e-9;
      for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len; if (d > max) { max = d; idx = i; } }
      if (max > eps && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  function distSeg(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const tt = l2 ? U.clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0;
    return Math.hypot(px - ax - tt * dx, py - ay - tt * dy);
  }
  function bboxOf(g) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of g.strokes) for (let i = 0; i < s.p.length; i += 2) { x0 = Math.min(x0, s.p[i]); x1 = Math.max(x1, s.p[i]); y0 = Math.min(y0, s.p[i + 1]); y1 = Math.max(y1, s.p[i + 1]); }
    return { x0, y0, x1, y1 };
  }

  /* ---------- anchors ---------- */
  function secIndexAt(x, y) {
    const list = R().secEls();
    for (let i = 0; i < list.length; i++) {
      const el = list[i];
      if (!el.classList.contains('ready')) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && y >= r.top && y <= r.bottom) return i;
    }
    let best = -1, bd = Infinity;
    for (let i = 0; i < list.length; i++) {
      const el = list[i];
      if (!el.classList.contains('ready')) continue;
      const r = el.getBoundingClientRect();
      if (!r.height) continue;
      const d = y < r.top ? r.top - y : y - r.bottom;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  function nearestBlock(secEl, y) {
    let best = null, bd = Infinity;
    for (const el of secEl.firstElementChild.children) {
      const r = el.getBoundingClientRect();
      const d = y < r.top ? r.top - y : (y > r.bottom ? y - r.bottom : 0);
      if (d < bd) { bd = d; best = el; }
    }
    return best ? { b: +best.dataset.b, o: 0 } : null;
  }
  function anchorFor(x, y, secIdx) {
    const secEl = R().secEl(secIdx);
    const body = secEl.firstElementChild.getBoundingClientRect();
    const kind = x < body.left ? 'ml' : (x > body.right ? 'mr' : 't');
    const px = kind === 'ml' ? body.left + 3 : (kind === 'mr' ? body.left + 3 : x);
    let p = R().pointToPos(U.clamp(px, body.left + 3, body.right - 3), y);
    if (!p || R().secOf(p.b) !== secIdx) p = nearestBlock(secEl, y);
    if (!p) return null;
    return { b: p.b, o: p.o, kind };
  }
  /** Where a group's (0,0) is on screen right now. */
  function originClient(g) {
    const secEl = R().secEl(R().secOf(g.b));
    if (!secEl || !secEl.firstElementChild) return null;
    const rc = R().charRect(g.b, g.o);
    if (!rc || (!rc.width && !rc.height && !rc.top)) return null;
    let x = rc.left;
    if (g.kind !== 't') { const body = secEl.firstElementChild.getBoundingClientRect(); x = g.kind === 'ml' ? body.left : body.right; }
    return { x, y: rc.top, secEl };
  }

  /* ---------- rendering ---------- */
  function svgOf(secEl) {
    let svg = secEl.querySelector(':scope > svg.ink');
    if (!svg) { svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'ink'); svg.setAttribute('aria-hidden', 'true'); secEl.appendChild(svg); }
    return svg;
  }
  function strokeEl(s) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', pathD(s.p));
    p.setAttribute('class', (s.t === 'marker' ? 'mk mk-' : 'pn pn-') + s.c);
    p.setAttribute('stroke-width', s.w);
    return p;
  }
  function place(g) {
    const o = originClient(g);
    const old = document.querySelector('g[data-g="' + g.id + '"]');
    if (!o) { if (old) old.style.display = 'none'; return null; }
    const sr = o.secEl.getBoundingClientRect();
    if (!sr.height) return null;
    const svg = svgOf(o.secEl);
    let el = old;
    if (!el || el.parentNode !== svg) {
      if (el) el.remove();
      el = document.createElementNS(NS, 'g');
      el.setAttribute('data-g', g.id);
      g.strokes.forEach((s) => el.appendChild(strokeEl(s)));
      svg.appendChild(el);
    }
    el.style.display = '';
    el.setAttribute('transform', 'translate(' + r3(o.x - sr.left) + ' ' + r3(o.y - sr.top) + ') scale(' + R().fs() + ')');
    return el;
  }
  function renderSection(i) {
    for (const g of groups.values()) if (R().secOf(g.b) === i) place(g);
  }
  function reposition(only) {
    if (!book) return;
    for (const g of groups.values()) { if (only != null && R().secOf(g.b) !== only) continue; const el = R().secEl(R().secOf(g.b)); if (el && el.classList.contains('ready')) place(g); }
  }

  /* ---------- storage ---------- */
  const dirty = new Set();
  const flush = U.debounce(() => {
    dirty.forEach((id) => { const g = groups.get(id); if (g) LR.db.put('ann', g).catch((e) => console.warn(e)); else LR.db.del('ann', id).catch(() => {}); });
    dirty.clear();
  }, 500);
  function touch(id) { dirty.add(id); flush(); }

  function setBook(bk, list) {
    flush.flush();
    book = bk; groups.clear(); undo.length = 0; lastGroup = null;
    (list || []).forEach((g) => groups.set(g.id, g));
    if (!bk && barOpen) toggleBar(false);
  }

  /* ---------- tools ---------- */
  function toolState() {
    const tool = S('penTool') || 'pen';
    const size = U.clamp(Number(S('penSize')) || 0, 0, 2);
    let color = S('penColor') || 'blue';
    if (tool === 'marker' && !MARK_COLORS.includes(color)) color = 'yellow';
    if (tool !== 'marker' && !PEN_COLORS.includes(color)) color = 'blue';
    return { tool, size, color, w: tool === 'marker' ? MARK_W[size] : PEN_W[size] };
  }
  function buildBar() {
    const bar = $('#inkbar');
    bar.innerHTML = '';
    const st = toolState();
    const btn = (icon, label, on, fn, cls) => { const b = U.iconBtn(icon, label, fn, (cls || '') + (on ? ' on' : '')); bar.appendChild(b); return b; };
    btn('pen', t('ink.pen'), st.tool === 'pen', () => { LR.settings.set('penTool', 'pen'); buildBar(); });
    btn('marker', t('ink.marker'), st.tool === 'marker', () => { LR.settings.set('penTool', 'marker'); buildBar(); });
    btn('eraser', t('ink.eraser'), st.tool === 'eraser', () => { LR.settings.set('penTool', 'eraser'); buildBar(); });
    bar.appendChild(h('span', { class: 'sep-v' }));
    if (st.tool !== 'eraser') {
      (st.tool === 'marker' ? MARK_COLORS : PEN_COLORS).forEach((c) => bar.appendChild(h('button', { class: 'dot ' + (st.tool === 'marker' ? 'hl-' : 'pc-') + c + (c === st.color ? ' on' : ''), type: 'button', title: t('color.' + c), 'aria-label': t('color.' + c), onclick: () => { LR.settings.set('penColor', c); buildBar(); } })));
      bar.appendChild(h('span', { class: 'sep-v' }));
      [0, 1, 2].forEach((i) => bar.appendChild(h('button', { class: 'wbtn' + (i === st.size ? ' on' : ''), type: 'button', title: t('ink.size' + i), 'aria-label': t('ink.size' + i), onclick: () => { LR.settings.set('penSize', i); buildBar(); } }, h('i', { style: { height: (2 + i * 2.5) + 'px' } }))));
      bar.appendChild(h('span', { class: 'sep-v' }));
    }
    btn('finger', t('ink.finger'), !!S('fingerDraw'), () => { LR.settings.set('fingerDraw', !S('fingerDraw')); buildBar(); syncTouchAction(); });
    btn('undo', t('ink.undo'), false, doUndo);
    btn('close', t('common.close'), false, () => toggleBar(false));
  }
  function toggleBar(force) {
    barOpen = force == null ? !barOpen : !!force;
    const bar = $('#inkbar');
    bar.hidden = !barOpen;
    $('#r-pen').classList.toggle('on', barOpen);
    if (barOpen) { buildBar(); if (!S('seenPenHint')) { LR.settings.set('seenPenHint', true); U.toast(t('ink.hint'), { ms: 6000 }); } }
    syncTouchAction();
  }
  function syncTouchAction() {
    if (!vp) return;
    const armed = Date.now() < armedUntil;
    vp.classList.toggle('no-touch-pan', armed || (barOpen && !!S('fingerDraw')));
  }
  function arm(ms) {
    armedUntil = Math.max(armedUntil, Date.now() + ms);
    syncTouchAction();
    clearTimeout(armTimer);
    armTimer = setTimeout(syncTouchAction, armedUntil - Date.now() + 30);
  }

  /* ---------- drawing ---------- */
  function draws(e) {
    if (!book || LR.ui.anyOverlay()) return false;
    if (e.pointerType === 'pen') return true;
    if (!barOpen) return false;
    if (e.pointerType === 'mouse') return e.button === 0;
    return !!S('fingerDraw') && touches.size <= 1;
  }
  function liveStart(st, x, y) {
    const r = live.getBoundingClientRect();
    livePath = document.createElementNS(NS, 'path');
    livePath.setAttribute('class', (st.tool === 'marker' ? 'mk mk-' : 'pn pn-') + st.color);
    livePath.setAttribute('stroke-width', st.w * R().fs());
    livePath.setAttribute('d', 'M' + (x - r.left) + ' ' + (y - r.top) + 'l0.01 0');
    live.appendChild(livePath);
  }
  function liveUpdate() {
    if (!stroke || !livePath) return;
    stroke.raf = 0;
    const r = live.getBoundingClientRect(), p = [];
    for (const q of stroke.pts) p.push(r3(q[0] - r.left), r3(q[1] - r.top));
    livePath.setAttribute('d', pathD(p));
  }
  function liveEnd() { if (livePath) { livePath.remove(); livePath = null; } }

  function down(e) {
    if (e.pointerType === 'touch') touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType === 'pen') { arm(4000); penTouchUntil = Date.now() + 800; }
    if (stroke && e.pointerType === 'touch' && touches.size >= 2) { cancelStroke(); return; } // second finger: pan instead
    if (stroke || !draws(e)) return;
    if (e.target.closest && e.target.closest('button, input, a')) return;
    const st = toolState();
    const erasing = st.tool === 'eraser' || e.button === 5 || (e.buttons & 32) === 32;
    e.preventDefault();
    try { vp.setPointerCapture(e.pointerId); } catch (_) { /* not capturable */ }
    stroke = { id: e.pointerId, type: e.pointerType, st, erasing, pts: [[e.clientX, e.clientY]], pr: e.pressure > 0 && e.pointerType === 'pen' ? [e.pressure] : [], t0: Date.now(), len: 0, raf: 0 };
    document.body.classList.add('inking');
    if (erasing) eraseAt(e.clientX, e.clientY);
    else liveStart(st, e.clientX, e.clientY);
  }
  function move(e) {
    if (e.pointerType === 'pen' && e.buttons === 0) { arm(1600); return; }          // stylus hovering above the screen
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
      const tp = touches.get(e.pointerId);
      if (!stroke && vp.classList.contains('no-touch-pan') && R().mode() === 'scroll' && (touches.size >= 2 || !S('fingerDraw') || !barOpen)) vp.scrollTop -= e.clientY - tp.y; // fingers still scroll
      tp.x = e.clientX; tp.y = e.clientY;
    }
    if (!stroke || e.pointerId !== stroke.id) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of (evs.length ? evs : [e])) {
      const last = stroke.pts[stroke.pts.length - 1];
      const d = Math.hypot(ev.clientX - last[0], ev.clientY - last[1]);
      if (d < 0.7) continue;
      stroke.len += d;
      stroke.pts.push([ev.clientX, ev.clientY]);
      if (ev.pressure > 0 && stroke.type === 'pen') stroke.pr.push(ev.pressure);
      if (stroke.erasing) eraseAt(ev.clientX, ev.clientY);
    }
    if (!stroke.erasing && !stroke.raf) stroke.raf = requestAnimationFrame(liveUpdate);
  }
  function up(e) {
    touches.delete(e.pointerId);
    if (!stroke || e.pointerId !== stroke.id) return;
    const s = stroke;
    stroke = null;
    document.body.classList.remove('inking');
    try { vp.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    if (s.raf) cancelAnimationFrame(s.raf);
    liveEnd();
    R().suppressClick(450);
    if (s.erasing) return;
    const now = Date.now();
    const isTap = s.len < 5 && now - s.t0 < 400;
    if (isTap && now - lastStrokeEnd > 1500) {           // a tap on a word looks the word up
      const x = s.pts[0][0], y = s.pts[0][1];
      setTimeout(() => R().tapAt(x, y), 0);
      return;
    }
    commit(s);
  }
  function cancelStroke() {
    if (!stroke) return;
    if (stroke.raf) cancelAnimationFrame(stroke.raf);
    try { vp.releasePointerCapture(stroke.id); } catch (_) { /* ignore */ }
    stroke = null;
    document.body.classList.remove('inking');
    liveEnd();
  }
  function cancel(e) { touches.delete(e.pointerId); if (stroke && e.pointerId === stroke.id) cancelStroke(); }

  function commit(s) {
    const fs = R().fs();
    const pts = simplify(s.pts, 0.55);
    const p0 = pts[0];
    const secIdx = secIndexAt(p0[0], p0[1]);
    if (secIdx < 0) return;
    const now = Date.now();
    let g = lastGroup && groups.has(lastGroup.id) ? lastGroup : null, o = null;
    if (g && now - lastStrokeEnd < 2500 && R().secOf(g.b) === secIdx) {
      o = originClient(g);
      if (o) {
        const bb = bboxOf(g), lx = (p0[0] - o.x) / fs, ly = (p0[1] - o.y) / fs;
        if (lx < bb.x0 - 4 || lx > bb.x1 + 4 || ly < bb.y0 - 3 || ly > bb.y1 + 3) g = null;
      } else g = null;
    } else g = null;
    if (!g) {
      const a = anchorFor(p0[0], p0[1], secIdx);
      if (!a) return;
      g = { id: U.uid(), type: 'ink', bookId: book.id, b: a.b, o: a.o, kind: a.kind, strokes: [], ts: now };
      groups.set(g.id, g);
      o = originClient(g);
      if (!o) { groups.delete(g.id); return; }
    }
    let w = s.st.w;
    if (s.pr.length && s.st.tool !== 'marker') { const avg = s.pr.reduce((a, b) => a + b, 0) / s.pr.length; w = r3(w * (0.65 + 0.7 * avg)); }
    const rec = { t: s.st.tool === 'marker' ? 'marker' : 'pen', c: s.st.color, w, p: [] };
    for (const q of pts) rec.p.push(r3((q[0] - o.x) / fs), r3((q[1] - o.y) / fs));
    g.strokes.push(rec);
    const el = place(g);
    if (el && el.childNodes.length < g.strokes.length) el.appendChild(strokeEl(rec));
    undo.push({ op: 'add', gid: g.id });
    if (undo.length > 80) undo.shift();
    lastGroup = g; lastStrokeEnd = now;
    touch(g.id);
  }

  function eraseAt(x, y) {
    const fs = R().fs(), tol = 0.42;
    for (const g of Array.from(groups.values())) {
      const secEl = R().secEl(R().secOf(g.b));
      if (!secEl || !secEl.classList.contains('ready') || !secEl.getBoundingClientRect().height) continue;
      const o = originClient(g);
      if (!o) continue;
      const lx = (x - o.x) / fs, ly = (y - o.y) / fs;
      const bb = bboxOf(g);
      if (lx < bb.x0 - 1.5 || lx > bb.x1 + 1.5 || ly < bb.y0 - 1.5 || ly > bb.y1 + 1.5) continue;
      for (let i = g.strokes.length - 1; i >= 0; i--) {
        const s = g.strokes[i], p = s.p, lim = tol + s.w / 2;
        let hit = p.length === 2 && Math.hypot(lx - p[0], ly - p[1]) < lim;
        for (let k = 0; !hit && k + 3 < p.length; k += 2) hit = distSeg(lx, ly, p[k], p[k + 1], p[k + 2], p[k + 3]) < lim;
        if (!hit) continue;
        g.strokes.splice(i, 1);
        undo.push({ op: 'del', gid: g.id, stroke: s, index: i, group: g });
        const el = document.querySelector('g[data-g="' + g.id + '"]');
        if (el && el.childNodes[i]) el.childNodes[i].remove();
        if (!g.strokes.length) { groups.delete(g.id); if (el) el.remove(); }
        touch(g.id);
      }
    }
  }
  function doUndo() {
    const a = undo.pop();
    if (!a) return;
    if (a.op === 'add') {
      const g = groups.get(a.gid);
      if (!g) return;
      g.strokes.pop();
      const el = document.querySelector('g[data-g="' + g.id + '"]');
      if (el && el.lastChild) el.lastChild.remove();
      if (!g.strokes.length) { groups.delete(g.id); if (el) el.remove(); if (lastGroup === g) lastGroup = null; }
      touch(a.gid);
    } else {
      let g = groups.get(a.gid);
      if (!g) { g = a.group; g.strokes = []; groups.set(g.id, g); }
      g.strokes.splice(Math.min(a.index, g.strokes.length), 0, a.stroke);
      const el = document.querySelector('g[data-g="' + g.id + '"]');
      if (el) el.remove();
      place(g);
      touch(g.id);
    }
  }

  function init() {
    vp = $('#viewport'); live = $('#ink-live');
    vp.addEventListener('pointerdown', down, true);
    vp.addEventListener('pointermove', move, true);
    vp.addEventListener('pointerup', up, true);
    vp.addEventListener('pointercancel', cancel, true);
    vp.addEventListener('pointerleave', (e) => { if (e.pointerType === 'touch') touches.delete(e.pointerId); }, true);
    // A stylus that does not report hovering would start a scroll; cancelling its touchstart keeps the stroke.
    vp.addEventListener('touchstart', (e) => {
      const tch = e.changedTouches && e.changedTouches[0];
      const stylus = (tch && tch.touchType === 'stylus') || Date.now() < penTouchUntil;
      if (stylus && e.cancelable) e.preventDefault();
    }, { passive: false, capture: true });
    document.addEventListener('selectstart', (e) => { if (stroke) e.preventDefault(); });
    LR.bus.on('lang', () => { if (barOpen) buildBar(); });
    LR.bus.on('pause', () => flush.flush());
    root.addEventListener('pagehide', () => flush.flush());
  }

  LR.ink = {
    init, setBook, renderSection, reposition, toggleBar,
    isDrawing: () => !!stroke,
    fingerDraws: () => barOpen && !!S('fingerDraw'),
    count: () => groups.size,
    _groups: () => Array.from(groups.values())
  };
})(typeof window !== 'undefined' ? window : globalThis);
