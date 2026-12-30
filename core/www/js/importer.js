/* Language Reader — import pipeline: file → blocks → sections → stored book.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};
  const MAX_SECTION = 70000, SPLIT_AT = 45000;

  function sniff(buf, name) {
    const b = new Uint8Array(buf, 0, Math.min(1024, buf.byteLength));
    let head = '';
    for (let i = 0; i < b.length; i++) head += String.fromCharCode(b[i]);
    if (head.indexOf('%PDF-') >= 0) return 'pdf';
    if (b[0] === 0x50 && b[1] === 0x4B) return 'epub';
    const ext = (name || '').toLowerCase().split('.').pop();
    return ext === 'pdf' || ext === 'epub' ? ext : null;
  }

  function isBody(blk) { return !/^h[123]$/.test(blk.t) && blk.t !== 'sep'; }

  /** Cut the flat block list into sections (chapters) that are rendered and paginated on their own. */
  function buildSections(blocks, toc, breaks) {
    const titleAt = new Map();
    const glue = (a, b) => (!a ? b : (!b || b === a || b.startsWith(a + ' ') ? (b || a) : a + ' ' + b));
    let part = '';
    for (const e of toc) {
      if (e.level > 2) continue;
      let title = e.title;
      if (e.level === 1) part = e.title;
      else if (part && title.length <= 6) title = part + ' ' + title; // "II" → "Part One II"
      titleAt.set(e.b, glue(titleAt.get(e.b), title));
    }
    const starts = new Set([0]);
    (breaks || []).forEach((b) => { if (b > 0 && b < blocks.length) starts.add(b); });
    titleAt.forEach((_, b) => { if (b > 0 && b < blocks.length) starts.add(b); });
    const order = Array.from(starts).sort((a, b) => a - b);

    let secs = order.map((b0, i) => ({ b0, n: (i + 1 < order.length ? order[i + 1] : blocks.length) - b0, title: titleAt.get(b0) || '' }));
    // A section that holds nothing but a heading ("Part One") joins the chapter that follows it.
    const merged = [];
    for (let i = 0; i < secs.length; i++) {
      const s = secs[i];
      const onlyHeads = blocks.slice(s.b0, s.b0 + s.n).every((b) => !isBody(b));
      const next = secs[i + 1];
      if (onlyHeads && next && s.n <= 4 && s.title) {
        next.n += s.n; next.b0 = s.b0;
        next.title = glue(s.title, next.title);
      } else merged.push(s);
    }
    secs = merged;
    // Very long sections are cut at paragraph boundaries so that each stays quick to lay out.
    const out = [];
    for (const s of secs) {
      let chars = 0;
      for (let i = s.b0; i < s.b0 + s.n; i++) chars += blocks[i].x.length;
      if (chars <= MAX_SECTION) { out.push(s); continue; }
      let from = s.b0, acc = 0, first = true;
      for (let i = s.b0; i < s.b0 + s.n; i++) {
        acc += blocks[i].x.length;
        const left = chars - acc;
        if (acc >= SPLIT_AT && left > SPLIT_AT * 0.4 && i + 1 < s.b0 + s.n && !/^h/.test(blocks[i].t)) {
          out.push({ b0: from, n: i + 1 - from, title: s.title, cont: !first });
          from = i + 1; chars -= acc; acc = 0; first = false;
        }
      }
      out.push({ b0: from, n: s.b0 + s.n - from, title: s.title, cont: !first });
    }
    let c0 = 0;
    for (const s of out) {
      s.c0 = c0; s.chars = 0;
      for (let i = s.b0; i < s.b0 + s.n; i++) s.chars += blocks[i].x.length || (blocks[i].t === 'img' ? 300 : 0);
      c0 += s.chars;
    }
    return out;
  }

  async function imageSizes(raw) {
    if (!raw.assets || typeof createImageBitmap !== 'function') return;
    const byPath = new Map(raw.assets.map((a) => [a.path, a]));
    for (const b of raw.blocks) {
      if (b.t !== 'img') continue;
      const a = byPath.get(b.src);
      if (!a) continue;
      if (!a.size) { try { const bmp = await createImageBitmap(a.blob); a.size = [bmp.width, bmp.height]; bmp.close && bmp.close(); } catch (_) { a.size = [0, 0]; } }
      if (a.size[0]) { b.w = a.size[0]; b.h = a.size[1]; }
    }
  }

  /** Read and process a file. Nothing is stored until save() is called. */
  async function prepare(file, onProgress) {
    const buf = await LR.util.readFile(file);
    const kind = sniff(buf, file.name);
    if (!kind) { const e = new Error('unsupported'); e.code = 'unsupported'; throw e; }
    let raw;
    if (kind === 'pdf') {
      if (!root.pdfjsLib) await LR.util.loadScript('vendor/pdf.min.js');
      root.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
      raw = await LR.importPdf(buf, onProgress);
    } else {
      raw = await LR.importEpub(buf, onProgress);
    }
    await imageSizes(raw);
    for (const b of raw.blocks) { delete b.y; delete b.pg; }
    const sections = buildSections(raw.blocks, raw.toc, raw.breaks);
    let sample = '';
    for (let i = Math.min(raw.blocks.length - 1, 8); i < raw.blocks.length && sample.length < 20000; i++) sample += raw.blocks[i].x + ' ';
    if (sample.length < 400) sample = raw.blocks.map((b) => b.x).join(' ').slice(0, 20000);
    const det = LR.langs.detect(sample);
    const declared = LR.langs.normalize(raw.lang);
    const lang = (det && det.confidence >= 0.5 ? det.code : null) || declared || (det ? det.code : null);
    const baseName = (file.name || 'Book').replace(/\.(pdf|epub)$/i, '').replace(/[_]+/g, ' ').trim();
    if (onProgress) onProgress(1, {});
    return {
      kind, fileName: file.name || '', title: raw.title || baseName, author: raw.author || '',
      lang, detected: det ? det.code : null, declared,
      blocks: raw.blocks, sections, toc: raw.toc.filter((e) => e.level <= 3), cover: raw.cover || null, assets: raw.assets || [],
      chars: sections.reduce((s, x) => s + x.chars, 0)
    };
  }

  async function shrinkCover(blob) {
    if (!blob || typeof createImageBitmap !== 'function' || typeof document === 'undefined') return blob;
    try {
      const bmp = await createImageBitmap(blob);
      const scale = Math.min(1, 480 / bmp.width);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const out = await new Promise((r) => c.toBlob((b) => r(b), 'image/jpeg', 0.84));
      return out || blob;
    } catch (_) { return blob; }
  }

  async function save(draft, over) {
    over = over || {};
    const id = LR.util.uid();
    const cover = await shrinkCover(draft.cover);
    const book = {
      id, title: (over.title || draft.title || '').trim() || 'Untitled', author: (over.author != null ? over.author : draft.author || '').trim(),
      lang: over.lang || draft.lang || 'en', format: draft.kind, fileName: draft.fileName, added: Date.now(), opened: 0,
      chars: draft.chars, nBlocks: draft.blocks.length,
      fp: LR.util.hash(draft.chars + '|' + draft.blocks.slice(0, 80).map((b) => b.x).join('|').slice(0, 6000)), // recognises the same book in a backup
      sections: draft.sections.map((s) => ({ b0: s.b0, n: s.n, c0: s.c0, chars: s.chars, title: s.title, cont: !!s.cont })),
      toc: draft.toc, hasCover: !!cover, pos: null
    };
    const rows = draft.sections.map((s, idx) => ({ bookId: id, idx, blocks: draft.blocks.slice(s.b0, s.b0 + s.n) }));
    const assets = (draft.assets || []).map((a) => ({ bookId: id, path: a.path, blob: a.blob }));
    if (cover) assets.push({ bookId: id, path: '\u0000cover', blob: cover });
    try {
      for (let i = 0; i < rows.length; i += 20) await LR.db.putMany('sections', rows.slice(i, i + 20));
      for (const a of assets) await LR.db.put('assets', a);
      await LR.db.put('books', book);
    } catch (e) {
      // the book did not go in whole (no room left, usually): what was written of it must not stay behind,
      // where no shelf would ever show it and it would only take up room
      try { await LR.db.delOfBook('sections', id); await LR.db.delOfBook('assets', id); } catch (_) { /* nothing more can be done */ }
      throw e;
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    LR.bus.emit('books-changed');
    return book;
  }

  async function remove(bookId) {
    await LR.db.delOfBook('sections', bookId);
    await LR.db.delOfBook('assets', bookId);
    const anns = await LR.db.byIndex('ann', 'bookId', bookId);
    for (const a of anns) await LR.db.del('ann', a.id);
    await LR.db.del('books', bookId);
    try { localStorage.removeItem('lr.pos.' + bookId); } catch (_) { /* ignore */ }
    if (LR.settings.get('lastBook') === bookId) LR.settings.set('lastBook', null);
    LR.bus.emit('books-changed');
  }

  LR.importer = { prepare, save, remove, sniff, buildSections };
})(typeof window !== 'undefined' ? window : globalThis);
