/* Language Reader — PDF → reflowable text.
 * Reads the text layer with pdf.js and rebuilds lines, paragraphs, headings and chapters.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};

  const LIG = { '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl', '\uFB05': 'ft', '\uFB06': 'st' };
  const clean = (s) => s.replace(/[\uFB00-\uFB06]/g, (c) => LIG[c]).replace(/[\u0000-\u0008\u000B-\u001F\uFFFE\uFFFF]/g, '').replace(/[\u00A0\u2000-\u200A\u202F\u3000\t]/g, ' ');
  const CJK = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;

  function median(arr) {
    if (!arr.length) return 0;
    const a = arr.slice().sort((x, y) => x - y);
    return a[Math.floor(a.length / 2)];
  }
  function quantile(arr, q) {
    if (!arr.length) return 0;
    const a = arr.slice().sort((x, y) => x - y);
    return a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))];
  }
  /** Most common value after rounding to `step`, weighted. */
  function mode(pairs, step) {
    const m = new Map();
    let best = 0, bestW = -1;
    for (const [v, w] of pairs) {
      const k = Math.round(v / step) * step;
      const nw = (m.get(k) || 0) + w;
      m.set(k, nw);
      if (nw > bestW) { bestW = nw; best = k; }
    }
    return best;
  }

  /* ---------- 1. text items → lines ---------- */
  function buildLines(items, pageNo, styleOf) {
    const raw = [];
    let cur = null;
    for (const it of items) {
      const str = it.str;
      if (!str) continue;
      const tr = it.transform;
      if (Math.abs(tr[1]) > Math.abs(tr[0]) * 1.5) continue; // text rotated by ~90°: watermarks, spine text
      const size = Math.hypot(tr[0], tr[1]) || Math.abs(tr[3]) || it.height || 10;
      const x = tr[4], y = tr[5], w = it.width || 0;
      const ref = cur ? Math.max(size, cur.size || size) : size;
      if (!(cur && Math.abs(y - cur.y) <= ref * 0.45 && x >= cur.xLast - ref * 1.5)) {
        cur = { y, size: 0, segs: [], page: pageNo, xLast: x };
        raw.push(cur);
      }
      if (!str.trim()) {
        cur.segs.push({ x, w, s: ' ', sp: true });
      } else {
        const st = styleOf(it.fontName);
        cur.segs.push({ x, w, s: str, size, b: st.b, i: st.i });
        if (!cur.size) { cur.size = size; cur.y = y; }
      }
      cur.xLast = Math.max(cur.xLast, x + w);
    }
    const lines = [];
    for (const l of raw) { const f = finishLine(l); if (f) lines.push(f); }
    return mergeSameBaseline(lines);
  }

  function finishLine(l) {
    const segs = l.segs.slice().sort((a, b) => a.x - b.x);
    let text = '', prevRight = null, x0 = Infinity, x1 = -Infinity;
    const runs = []; // [start, end, 'b'|'i']
    const sizeW = new Map();
    let boldChars = 0, italChars = 0, chars = 0;
    for (const sg of segs) {
      if (sg.sp) { if (text && !text.endsWith(' ')) text += ' '; prevRight = sg.x + sg.w; continue; }
      const s = clean(sg.s);
      if (!s) continue;
      if (text && prevRight != null && !text.endsWith(' ') && !s.startsWith(' ') && sg.x - prevRight > sg.size * 0.18) text += ' ';
      const start = text.length;
      text += s;
      if (sg.b) runs.push([start, text.length, 'b']);
      if (sg.i) runs.push([start, text.length, 'i']);
      const n = s.trim().length;
      chars += n; if (sg.b) boldChars += n; if (sg.i) italChars += n;
      const k = Math.round(sg.size * 2) / 2;
      sizeW.set(k, (sizeW.get(k) || 0) + n);
      x0 = Math.min(x0, sg.x); x1 = Math.max(x1, sg.x + sg.w);
      prevRight = sg.x + sg.w;
    }
    // collapse runs of spaces and trim, keeping run offsets aligned
    const map = new Array(text.length + 1);
    let out = '';
    for (let i = 0; i < text.length; i++) {
      map[i] = out.length;
      const c = text[i];
      if (c === ' ' && (out === '' || out.endsWith(' '))) continue;
      out += c;
    }
    map[text.length] = out.length;
    const trimmed = out.replace(/\s+$/, '');
    if (!trimmed) return null;
    let size = 0, sw = -1;
    sizeW.forEach((w, k) => { if (w > sw) { sw = w; size = k; } });
    return {
      text: trimmed, runs: mergeRuns(runs.map((r) => [Math.min(map[r[0]], trimmed.length), Math.min(map[r[1]], trimmed.length), r[2]])),
      x0, x1, y: l.y, size: size || l.size, page: l.page, col: 0,
      bold: chars > 0 && boldChars / chars > 0.85, italic: chars > 0 && italChars / chars > 0.85
    };
  }

  function mergeRuns(runs) {
    const out = [];
    for (const t of ['b', 'i']) {
      let last = null;
      for (const r of runs.filter((x) => x[2] === t && x[1] > x[0]).sort((a, b) => a[0] - b[0])) {
        if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
        else { last = [r[0], r[1], t]; out.push(last); }
      }
    }
    return out;
  }

  /** Pieces of one text line can arrive out of order; put them back together. */
  function mergeSameBaseline(lines) {
    const out = [];
    const sorted = lines.slice().sort((a, b) => (b.y - a.y) || (a.x0 - b.x0));
    for (const ln of sorted) {
      const pv = out[out.length - 1];
      if (pv && Math.abs(pv.y - ln.y) <= Math.min(pv.size, ln.size) * 0.3 && ln.x0 >= pv.x1 - 1 && ln.x0 - pv.x1 < Math.max(pv.size, ln.size) * 3) {
        const off = pv.text.length + 1;
        pv.text += ' ' + ln.text;
        for (const r of ln.runs) pv.runs.push([r[0] + off, r[1] + off, r[2]]);
        pv.x1 = ln.x1;
        pv.bold = pv.bold && ln.bold; pv.italic = pv.italic && ln.italic;
      } else out.push(ln);
    }
    return out;
  }

  /* ---------- 2. reading order (one or two columns) ---------- */
  const byY = (arr) => arr.slice().sort((a, b) => (b.y - a.y) || (a.x0 - b.x0));

  function orderLines(lines) {
    if (lines.length < 12) return byY(lines);
    const xs0 = Math.min.apply(null, lines.map((l) => l.x0)), xs1 = Math.max.apply(null, lines.map((l) => l.x1));
    const W = xs1 - xs0;
    if (W < 200) return byY(lines);
    const N = 120, cov = new Array(N).fill(0);
    for (const l of lines) {
      const a = Math.max(0, Math.floor((l.x0 - xs0) / W * N)), b = Math.min(N - 1, Math.floor((l.x1 - xs0) / W * N));
      for (let i = a; i <= b; i++) cov[i]++;
    }
    const thr = Math.max(1, Math.floor(lines.length * 0.06));
    const lo = Math.floor(N * 0.3), hi = Math.ceil(N * 0.7);
    let best = null, s = -1;
    for (let i = lo; i <= hi + 1; i++) {
      const empty = i <= hi && cov[i] <= thr;
      if (empty) { if (s < 0) s = i; }
      else if (s >= 0) { if (!best || i - s > best[1] - best[0]) best = [s, i]; s = -1; }
    }
    if (!best || best[1] - best[0] < 2) return byY(lines);
    const gx = xs0 + ((best[0] + best[1]) / 2) / N * W;
    const left = [], right = [], span = [];
    for (const l of lines) { if (l.x1 <= gx + 2) left.push(l); else if (l.x0 >= gx - 2) right.push(l); else span.push(l); }
    if (left.length < 5 || right.length < 5 || span.length > lines.length * 0.3) return byY(lines);
    const out = [];
    let top = Infinity;
    const emit = (yTop, yBot) => {
      const inBand = (l) => l.y < yTop && l.y > yBot;
      byY(left.filter(inBand)).forEach((l) => { l.col = 1; out.push(l); });
      byY(right.filter(inBand)).forEach((l) => { l.col = 2; out.push(l); });
    };
    for (const sp of byY(span)) { emit(top, sp.y); out.push(sp); top = sp.y; }
    emit(top, -Infinity);
    return out;
  }

  /* ---------- 3. running headers, footers, page numbers ---------- */
  function stripRunningLines(pages) {
    if (pages.length < 4) return;
    const sig = (l) => l.text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
    const counts = new Map();
    const edge = (pg) => {
      const ls = byY(pg.lines);
      if (ls.length < 3) return [];
      return [ls[0], ls[1], ls[ls.length - 2], ls[ls.length - 1]].filter((l) => l.y > pg.h * 0.88 || l.y < pg.h * 0.12);
    };
    for (const pg of pages) {
      const seen = new Set();
      for (const l of edge(pg)) {
        const k = sig(l) + '@' + Math.round(l.y / 6);
        if (!seen.has(k)) { seen.add(k); counts.set(k, (counts.get(k) || 0) + 1); }
      }
    }
    const need = Math.max(3, Math.round(pages.length * 0.2));
    for (const pg of pages) {
      const drop = new Set();
      for (const l of edge(pg)) {
        const k = sig(l) + '@' + Math.round(l.y / 6);
        const pageNo = /^[\s\-–—·•|]*(#|page #|# of #|#\s*\/\s*#|[ivxlcdm]{1,7})[\s\-–—·•|]*$/i.test(sig(l));
        if ((counts.get(k) || 0) >= need && (l.text.length < 90 || pageNo)) drop.add(l);
      }
      if (drop.size) pg.lines = pg.lines.filter((l) => !drop.has(l));
    }
  }

  /* ---------- 4. lines → paragraphs ---------- */
  function regionsFor(pages, bodySize) {
    const fall = { left: [], right: [] };
    for (const pg of pages) {
      pg.regs = {};
      for (const col of [0, 1, 2]) {
        const ls = pg.lines.filter((l) => l.col === col && Math.abs(l.size - bodySize) < bodySize * 0.12);
        if (ls.length >= 4) {
          const reg = { left: quantile(ls.map((l) => l.x0), 0.08), right: quantile(ls.map((l) => l.x1), 0.92) };
          pg.regs[col] = reg;
          if (col === 0 && ls.length >= 8) { fall.left.push(reg.left); fall.right.push(reg.right); }
        }
      }
    }
    const gl = fall.left.length ? median(fall.left) : null, gr = fall.right.length ? median(fall.right) : null;
    for (const pg of pages) {
      for (const l of pg.lines) {
        let reg = pg.regs[l.col];
        if (!reg) {
          const all = pg.lines.filter((x) => x.col === l.col);
          const pl = Math.min.apply(null, all.map((x) => x.x0)), pr = Math.max.apply(null, all.map((x) => x.x1));
          reg = pg.regs[l.col] = (l.col === 0 && gl != null) ? { left: Math.min(gl, pl), right: Math.max(gr, pr) } : { left: pl, right: pr };
        }
        l.reg = reg;
      }
    }
  }

  function isCentered(l) {
    const w = l.reg.right - l.reg.left;
    const c = (l.x0 + l.x1) / 2, rc = (l.reg.left + l.reg.right) / 2;
    return w > 100 && Math.abs(c - rc) < w * 0.04 && (l.x0 - l.reg.left) > l.size * 1.5 && (l.reg.right - l.x1) > l.size * 1.5;
  }

  function firstWordWidth(l) {
    const m = l.text.match(/^\S+/);
    const n = m ? m[0].length : 1;
    return n * ((l.x1 - l.x0) / Math.max(1, l.text.length));
  }

  function assemble(pages, st) {
    const paras = [];
    let cur = null, pv = null;
    const flush = () => { if (cur) { paras.push(cur); cur = null; } };
    for (const pg of pages) {
      for (const ln of pg.lines) {
        const kind = ln.size >= st.body * 1.15 ? 'h' : (ln.size <= st.body * 0.84 ? 's' : 'p');
        const centered = kind !== 'h' && isCentered(ln);
        let brk;
        if (!cur || !pv) brk = true;
        else if (kind !== cur.kind || centered !== cur.centered) brk = true;
        else if (kind === 'h') {
          const gap = pv.y - ln.y;
          brk = !(pv.page === ln.page && Math.abs(pv.size - ln.size) < 0.6 && gap > 0 && gap < ln.size * 1.7);
        } else if (centered) brk = true;
        else {
          const same = pv.page === ln.page && pv.col === ln.col;
          const lead = st.lead * (ln.size / st.body);
          const pvShort = (pv.reg.right - pv.x1) > firstWordWidth(ln) + ln.size * 0.3;
          const ind = ln.x0 - ln.reg.left, pvInd = pv.x0 - pv.reg.left;
          const indented = ind > ln.size * 0.5 && ind - pvInd > ln.size * 0.5 && ind < ln.size * 8;
          if (same) { const gap = pv.y - ln.y; brk = gap > lead * 1.45 || gap < -1 || indented || pvShort; }
          else brk = indented || pvShort;
        }
        if (brk) { flush(); cur = { kind, centered, lines: [] }; }
        cur.lines.push(ln);
        pv = ln;
      }
    }
    flush();
    return paras;
  }

  function joinLines(lines) {
    let text = '';
    const marks = [];
    for (const ln of lines) {
      let t = ln.text, shift;
      if (!text) shift = 0;
      else {
        const softEnd = /\u00AD$/.test(text);
        const hyph = /[\p{L}][-\u2010]$/u.test(text) && /^\p{Ll}/u.test(t);
        if (softEnd) { text = text.slice(0, -1); }
        else if (hyph) { text = text.slice(0, -1); }
        else if (!(CJK.test(text.slice(-1)) && CJK.test(t[0]))) text += ' ';
        shift = text.length;
      }
      for (const r of ln.runs) marks.push([r[0] + shift, r[1] + shift, r[2]]);
      text += t;
    }
    // discretionary hyphens inside a line carry no meaning once the text reflows
    if (text.indexOf('\u00AD') >= 0) {
      const map = []; let out = '';
      for (let i = 0; i < text.length; i++) { map[i] = out.length; if (text[i] !== '\u00AD') out += text[i]; }
      map[text.length] = out.length;
      for (const m of marks) { m[0] = map[m[0]]; m[1] = map[m[1]]; }
      text = out;
    }
    return { text, marks: mergeRuns(marks) };
  }

  function toBlocks(paras, st) {
    const hSizes = Array.from(new Set(paras.filter((p) => p.kind === 'h').map((p) => Math.round(p.lines[0].size * 2) / 2))).sort((a, b) => b - a);
    const blocks = [];
    for (const p of paras) {
      const first = p.lines[0];
      const j = joinLines(p.lines);
      const text = j.text.trim();
      if (!text) continue;
      const blk = { t: 'p', x: text, pg: first.page, y: first.y };
      if (p.kind === 'h') {
        const rank = hSizes.indexOf(Math.round(first.size * 2) / 2);
        blk.t = rank <= 0 ? 'h1' : (rank === 1 ? 'h2' : 'h3');
      } else {
        if (p.kind === 's') blk.sm = 1;
        if (p.centered) blk.a = 'c';
        if (/^[\s*·•◆◇○●~_=#\-–—]{1,12}$/.test(text) && !/\p{L}|\d/u.test(text)) { blk.t = 'sep'; }
        else if (p.lines.length === 1 && first.bold && text.length <= 100 && p.kind === 'p') blk.t = 'h3';
        else {
          const m = j.marks.filter((r) => !(r[0] <= 0 && r[1] >= text.length && r[2] === 'b' && blk.t !== 'p'));
          if (m.length) blk.m = m.map((r) => [Math.max(0, r[0]), Math.min(text.length, r[1]), r[2]]).filter((r) => r[1] > r[0]);
        }
      }
      blocks.push(blk);
    }
    // A drop cap arrives as a one-letter "heading" before a paragraph that starts lower-case.
    for (let i = 0; i < blocks.length - 1; i++) {
      const a = blocks[i], b = blocks[i + 1];
      if (/^h/.test(a.t) && a.x.length <= 2 && /^\p{Lu}+$/u.test(a.x) && b.t === 'p' && /^\p{Ll}/u.test(b.x)) {
        b.x = a.x + b.x;
        if (b.m) b.m = b.m.map((r) => [r[0] + a.x.length, r[1] + a.x.length, r[2]]);
        blocks.splice(i, 1);
      }
    }
    return blocks;
  }

  /* ---------- 5. table of contents ---------- */
  async function readOutline(doc, blocks) {
    let outline = null;
    try { outline = await doc.getOutline(); } catch (_) { /* no outline */ }
    if (!outline || !outline.length) return [];
    const flat = [];
    const walk = (items, level) => { for (const it of items) { flat.push({ title: (it.title || '').trim(), dest: it.dest, level }); if (it.items && it.items.length && level < 3) walk(it.items, level + 1); } };
    walk(outline, 1);
    const toc = [];
    for (const e of flat.slice(0, 600)) {
      try {
        let dest = e.dest;
        if (typeof dest === 'string') dest = await doc.getDestination(dest);
        if (!Array.isArray(dest) || !e.title) continue;
        const ref = dest[0];
        const pageNo = (typeof ref === 'object' && ref !== null ? await doc.getPageIndex(ref) : Number(ref)) + 1;
        const kind = dest[1] && dest[1].name;
        let top = Infinity;
        if (kind === 'XYZ' && typeof dest[3] === 'number') top = dest[3];
        else if ((kind === 'FitH' || kind === 'FitBH') && typeof dest[2] === 'number') top = dest[2];
        let b = blocks.findIndex((k) => k.pg > pageNo || (k.pg === pageNo && k.y <= top + 8));
        if (b < 0) continue;
        toc.push({ title: e.title, level: e.level, b });
      } catch (_) { /* skip unresolved destination */ }
    }
    return toc;
  }

  function headingToc(blocks) {
    const toc = [];
    const hasBig = blocks.some((b) => b.t === 'h1' || b.t === 'h2');
    blocks.forEach((b, i) => {
      if (b.t === 'h1') toc.push({ title: b.x, level: 1, b: i });
      else if (b.t === 'h2') toc.push({ title: b.x, level: 2, b: i });
      else if (b.t === 'h3' && !hasBig) toc.push({ title: b.x, level: 1, b: i });
    });
    return toc.filter((e) => e.title.length <= 160);
  }

  /* ---------- main ---------- */
  async function importPdf(data, onProgress) {
    const pdfjs = root.pdfjsLib;
    if (!pdfjs) throw new Error('pdf.js is not loaded');
    let doc;
    try {
      doc = await pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false, disableFontFace: true, useSystemFonts: true }).promise;
    } catch (e) {
      const err = new Error(e && e.name === 'PasswordException' ? 'pdf-password' : 'pdf-invalid');
      err.code = err.message; err.cause = e;
      throw err;
    }
    const n = doc.numPages;
    const fontStyles = {};
    const styleFromName = (name) => ({ b: /bold|black|heavy|semibold|demi(?!\w*light)/i.test(name || ''), i: /italic|oblique|slanted|kursiv/i.test(name || '') });
    const pages = [];
    let cover = null, totalChars = 0;

    for (let p = 1; p <= n; p++) {
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const unknown = new Set();
      for (const it of tc.items) if (it.fontName && it.str && !(it.fontName in fontStyles)) unknown.add(it.fontName);
      if (unknown.size) {
        try { await page.getOperatorList(); } catch (_) { /* fonts stay unknown */ }
        unknown.forEach((fn) => {
          let nm = '';
          try { const f = page.commonObjs.get(fn); nm = (f && f.name) || ''; } catch (_) { /* not resolved */ }
          fontStyles[fn] = styleFromName(nm);
        });
      }
      const lines = orderLines(buildLines(tc.items, p, (fn) => fontStyles[fn] || { b: false, i: false }));
      lines.forEach((l) => { totalChars += l.text.length; });
      pages.push({ no: p, w: vp.width, h: vp.height, lines });
      if (p === 1 && typeof document !== 'undefined') cover = await renderCover(page).catch(() => null);
      page.cleanup();
      if (onProgress) onProgress(p / n * 0.9, { page: p, pages: n });
      if (p % 12 === 0) await new Promise((r) => setTimeout(r, 0));
    }

    if (totalChars < Math.max(200, n * 25)) {
      const err = new Error('pdf-no-text'); err.code = 'pdf-no-text';
      try { doc.destroy(); } catch (_) { /* ignore */ }
      throw err;
    }

    stripRunningLines(pages);
    const sizePairs = [], leadPairs = [];
    for (const pg of pages) {
      let pv = null;
      for (const l of pg.lines) {
        sizePairs.push([l.size, l.text.length]);
        if (pv && pv.col === l.col && Math.abs(pv.size - l.size) < 0.6) { const g = pv.y - l.y; if (g > l.size * 0.8 && g < l.size * 2.6) leadPairs.push([g, 1]); }
        pv = l;
      }
    }
    const body = mode(sizePairs, 0.5) || 11;
    const st = { body, lead: mode(leadPairs, 0.25) || body * 1.2 };
    regionsFor(pages, body);
    const blocks = toBlocks(assemble(pages, st), st);

    let toc = await readOutline(doc, blocks);
    if (toc.length < 2) toc = headingToc(blocks);

    let meta = {};
    try { const m = await doc.getMetadata(); meta = (m && m.info) || {}; } catch (_) { /* no metadata */ }
    try { doc.destroy(); } catch (_) { /* ignore */ }
    if (onProgress) onProgress(0.95, {});
    return {
      title: (meta.Title || '').trim(), author: (meta.Author || '').trim(), lang: meta.Language || null,
      pages: n, cover, blocks, toc, breaks: []
    };
  }

  async function renderCover(page) {
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(2, 480 / vp1.width);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82));
  }

  LR.importPdf = importPdf;
})(typeof window !== 'undefined' ? window : globalThis);
