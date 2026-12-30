/* Language Reader — EPUB → reflowable text blocks.
 * Unzips the book in the app, follows the spine and extracts paragraphs, headings and images.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};

  const BLOCK = new Set(['p', 'div', 'section', 'article', 'aside', 'header', 'footer', 'main', 'body', 'blockquote', 'pre', 'figure', 'figcaption',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'center', 'address', 'hgroup', 'details', 'summary', 'nav', 'form', 'fieldset']);
  const SKIP = new Set(['script', 'style', 'head', 'template', 'iframe', 'object', 'embed', 'audio', 'video', 'canvas', 'noscript', 'rt', 'rp', 'math', 'select', 'button', 'input', 'textarea']);
  const MARK = { em: 'i', i: 'i', cite: 'i', dfn: 'i', var: 'i', b: 'b', strong: 'b', sup: 'sup', sub: 'sub' };
  const HEAD = { h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h3', h5: 'h3', h6: 'h3' };

  function dirname(p) { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i + 1); }
  function resolvePath(base, rel) {
    if (!rel) return '';
    rel = rel.split('#')[0].split('?')[0];
    try { rel = decodeURIComponent(rel); } catch (_) { /* keep as is */ }
    if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) return '';
    const parts = (rel.startsWith('/') ? rel.slice(1) : base + rel).split('/');
    const out = [];
    for (const s of parts) { if (s === '..') out.pop(); else if (s !== '.' && s !== '') out.push(s); }
    return out.join('/');
  }

  function parseXml(text, type) {
    const doc = new DOMParser().parseFromString(text, type || 'application/xml');
    return doc;
  }
  function parseHtmlish(text) {
    let doc = new DOMParser().parseFromString(text, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length || !doc.body) doc = new DOMParser().parseFromString(text, 'text/html');
    return doc;
  }
  const kids = (el, name) => Array.from(el.getElementsByTagName('*')).filter((e) => e.localName === name);
  const firstKid = (el, name) => kids(el, name)[0] || null;

  function decode(bytes) {
    let enc = 'utf-8';
    if (bytes.length > 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) enc = 'utf-16le';
    else if (bytes.length > 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) enc = 'utf-16be';
    else {
      const head = String.fromCharCode.apply(null, bytes.subarray(0, Math.min(200, bytes.length)));
      const m = head.match(/encoding=["']([\w-]+)["']/i);
      if (m && !/^utf-?8$/i.test(m[1])) enc = m[1];
    }
    try { return new TextDecoder(enc).decode(bytes).replace(/^\uFEFF/, ''); }
    catch (_) { return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, ''); }
  }

  /* ---------- XHTML → blocks ---------- */
  function extractBlocks(doc, ctx) {
    const blocks = [];
    const ids = Object.create(null);       // element id → index of the next block (no inherited names: an id may be "constructor")
    let buf = '', marks = [], pendingSpace = false;

    const flush = (type, extra) => {
      let text = buf.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n');
      const lead = text.length - text.replace(/^[\s\n]+/, '').length;
      text = text.replace(/^[\s\n]+/, '').replace(/[\s\n]+$/, '');
      if (text) {
        const blk = Object.assign({ t: type || 'p', x: text }, extra || {});
        const m = marks.map((r) => [Math.max(0, r[0] - lead), Math.min(text.length, r[1] - lead), r[2]]).filter((r) => r[1] > r[0]);
        if (m.length) blk.m = m;
        blocks.push(blk);
      }
      buf = ''; marks = []; pendingSpace = false;
    };
    const addText = (s, pre) => {
      if (pre) { buf += s; return; }
      for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f') { pendingSpace = true; continue; }
        if (pendingSpace && buf && !buf.endsWith(' ') && !buf.endsWith('\n')) buf += ' ';
        pendingSpace = false;
        buf += c;
      }
    };
    const pushImage = (src) => {
      const path = resolvePath(ctx.base, src);
      if (path && ctx.hasFile(path)) { ctx.images.add(path); blocks.push({ t: 'img', x: '', src: path }); }
    };

    const walk = (node, st) => {
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3 || child.nodeType === 4) { addText(child.nodeValue, st.pre); continue; }
        if (child.nodeType !== 1) continue;
        const tag = (child.localName || '').toLowerCase();
        const id = child.getAttribute('id') || child.getAttribute('xml:id');
        if (id) ids[id] = blocks.length; // the block being built (or the next one) will get this index
        if (tag === 'a' && child.getAttribute('name')) ids[child.getAttribute('name')] = blocks.length;
        if (SKIP.has(tag)) continue;
        if (tag === 'br') { if (!buf.endsWith('\n')) buf += '\n'; pendingSpace = false; continue; }
        if (tag === 'hr') { flush(st.type, st.extra); blocks.push({ t: 'sep', x: '* * *' }); continue; }
        if (tag === 'img') { flush(st.type, st.extra); pushImage(child.getAttribute('src')); continue; }
        if (tag === 'svg') {
          const im = firstKid(child, 'image');
          if (im) { flush(st.type, st.extra); pushImage(im.getAttribute('xlink:href') || im.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || im.getAttribute('href')); }
          continue;
        }
        if (BLOCK.has(tag)) {
          flush(st.type, st.extra);
          const ns = { type: st.type, extra: st.extra, pre: st.pre };
          if (HEAD[tag]) { ns.type = HEAD[tag]; ns.extra = null; }
          else if (tag === 'li') { ns.type = 'p'; ns.extra = Object.assign({}, st.extra, { li: 1 }); }
          else if (tag === 'blockquote') { ns.extra = Object.assign({}, st.extra, { q: 1 }); }
          else if (tag === 'pre') { ns.pre = true; ns.extra = Object.assign({}, st.extra, { pre: 1 }); }
          else if (tag === 'figcaption' || tag === 'caption') { ns.extra = Object.assign({}, st.extra, { a: 'c', sm: 1 }); }
          else if (tag === 'td' || tag === 'th') { /* cells become their own paragraphs */ }
          walk(child, ns);
          flush(ns.type, ns.extra);
          continue;
        }
        const mk = MARK[tag];
        if (mk) {
          if (pendingSpace && buf && !buf.endsWith(' ') && !buf.endsWith('\n')) { buf += ' '; pendingSpace = false; }
          const start = buf.length;
          walk(child, st);
          if (buf.length > start) marks.push([start, buf.length, mk]);
        } else walk(child, st);
      }
    };
    const body = doc.body || firstKid(doc, 'body') || doc.documentElement;
    if (body) { walk(body, { type: 'p', extra: null, pre: false }); flush('p', null); }
    return { blocks, ids };
  }

  /* ---------- table of contents ---------- */
  function readNav(doc, base) {
    const out = [];
    const navs = kids(doc, 'nav');
    const nav = navs.find((n) => /(^|\s)toc(\s|$)/.test(n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || n.getAttribute('role') || '')) || navs[0];
    if (!nav) return out;
    const walk = (ol, level) => {
      for (const li of Array.from(ol.children).filter((c) => c.localName === 'li')) {
        const a = Array.from(li.children).find((c) => c.localName === 'a' || c.localName === 'span');
        if (a) {
          const href = a.getAttribute('href') || '';
          const title = a.textContent.replace(/\s+/g, ' ').trim();
          if (title) out.push({ title, level, path: resolvePath(base, href), frag: (href.split('#')[1] || '') });
        }
        const sub = Array.from(li.children).find((c) => c.localName === 'ol');
        if (sub && level < 3) walk(sub, level + 1);
      }
    };
    const ol = Array.from(nav.children).find((c) => c.localName === 'ol') || firstKid(nav, 'ol');
    if (ol) walk(ol, 1);
    return out;
  }
  function readNcx(doc, base) {
    const out = [];
    const walk = (parent, level) => {
      for (const np of Array.from(parent.children).filter((c) => c.localName === 'navPoint')) {
        const label = firstKid(np, 'text');
        const content = Array.from(np.children).find((c) => c.localName === 'content');
        const src = content ? content.getAttribute('src') || '' : '';
        const title = label ? label.textContent.replace(/\s+/g, ' ').trim() : '';
        if (title && src) out.push({ title, level, path: resolvePath(base, src), frag: (src.split('#')[1] || '') });
        if (level < 3) walk(np, level + 1);
      }
    };
    const map = firstKid(doc, 'navMap');
    if (map) walk(map, 1);
    return out;
  }

  /* ---------- main ---------- */
  async function importEpub(data, onProgress) {
    const fflate = root.fflate;
    if (!fflate) throw new Error('fflate is not loaded');
    const fail = (code, cause) => { const e = new Error(code); e.code = code; e.cause = cause; return e; };
    let files;
    try {
      files = fflate.unzipSync(new Uint8Array(data), { filter: (f) => !/\.(ttf|otf|woff2?|css|js|mp3|mp4|m4a|ogg|smil)$/i.test(f.name) });
    } catch (e) { throw fail('epub-invalid', e); }
    const lower = Object.create(null);
    Object.keys(files).forEach((k) => { lower[k.toLowerCase()] = k; });
    const get = (p) => files[p] || files[lower[(p || '').toLowerCase()]] || null;
    const hasFile = (p) => !!get(p);

    const containerBytes = get('META-INF/container.xml');
    if (!containerBytes) throw fail('epub-invalid');
    const rootEl = firstKid(parseXml(decode(containerBytes)), 'rootfile');
    const opfPath = rootEl ? rootEl.getAttribute('full-path') : null;
    if (!opfPath || !get(opfPath)) throw fail('epub-invalid');

    const encBytes = get('META-INF/encryption.xml');
    if (encBytes) {
      const enc = parseXml(decode(encBytes));
      const locked = kids(enc, 'CipherReference').some((c) => /\.(x?html?|xml)$/i.test(c.getAttribute('URI') || ''));
      if (locked) throw fail('epub-drm');
    }

    const opf = parseXml(decode(get(opfPath)));
    const base = dirname(opfPath);
    const dc = (name) => { const el = firstKid(opf, name); return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; };
    const manifest = Object.create(null);
    kids(opf, 'item').forEach((it) => {
      const id = it.getAttribute('id');
      if (id) manifest[id] = { href: resolvePath(base, it.getAttribute('href') || ''), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' };
    });
    const spineEl = firstKid(opf, 'spine');
    const spine = spineEl ? kids(spineEl, 'itemref').map((r) => manifest[r.getAttribute('idref')]).filter(Boolean) : [];
    if (!spine.length) throw fail('epub-invalid');

    // table of contents: EPUB 3 nav document, else EPUB 2 NCX
    let tocRaw = [];
    const navItem = Object.values(manifest).find((m) => /(^|\s)nav(\s|$)/.test(m.props));
    if (navItem && get(navItem.href)) { try { tocRaw = readNav(parseHtmlish(decode(get(navItem.href))), dirname(navItem.href)); } catch (_) { /* fall through */ } }
    if (!tocRaw.length) {
      const ncxId = spineEl && spineEl.getAttribute('toc');
      const ncx = (ncxId && manifest[ncxId]) || Object.values(manifest).find((m) => m.type === 'application/x-dtbncx+xml');
      if (ncx && get(ncx.href)) { try { tocRaw = readNcx(parseXml(decode(get(ncx.href))), dirname(ncx.href)); } catch (_) { /* no toc */ } }
    }

    // cover image
    let coverPath = null;
    const coverProp = Object.values(manifest).find((m) => /(^|\s)cover-image(\s|$)/.test(m.props));
    if (coverProp) coverPath = coverProp.href;
    if (!coverPath) {
      const meta = kids(opf, 'meta').find((m) => (m.getAttribute('name') || '').toLowerCase() === 'cover');
      const it = meta && manifest[meta.getAttribute('content')];
      if (it && /^image\//.test(it.type)) coverPath = it.href;
    }

    const blocks = [], breaks = [], toc = [];
    const images = new Set();
    const fileStart = Object.create(null), fileIds = Object.create(null);
    for (let s = 0; s < spine.length; s++) {
      const item = spine[s];
      const bytes = get(item.href);
      if (!bytes || /^image\//.test(item.type)) {
        if (bytes && /^image\//.test(item.type)) { breaks.push(blocks.length); fileStart[item.href] = blocks.length; images.add(item.href); blocks.push({ t: 'img', x: '', src: item.href }); }
        continue;
      }
      let res;
      try { res = extractBlocks(parseHtmlish(decode(bytes)), { base: dirname(item.href), hasFile, images }); }
      catch (_) { continue; }
      fileStart[item.href] = blocks.length;
      const idMap = Object.create(null);
      Object.keys(res.ids).forEach((k) => { idMap[k] = blocks.length + Math.min(res.ids[k], Math.max(0, res.blocks.length - 1)); });
      fileIds[item.href] = idMap;
      if (res.blocks.length) { breaks.push(blocks.length); for (const b of res.blocks) blocks.push(b); }
      if (onProgress) onProgress((s + 1) / spine.length * 0.8, { page: s + 1, pages: spine.length });
      if (s % 8 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    if (!blocks.some((b) => b.x && b.x.length > 0)) throw fail('epub-empty');

    for (const e of tocRaw) {
      if (!(e.path in fileStart)) continue;
      let b = fileStart[e.path];
      if (e.frag && fileIds[e.path] && e.frag in fileIds[e.path]) b = fileIds[e.path][e.frag];
      if (b >= blocks.length) continue;
      toc.push({ title: e.title, level: e.level, b });
    }
    if (!toc.length) {
      for (const b of breaks) {
        let title = '';
        for (let i = b; i < Math.min(b + 4, blocks.length); i++) if (/^h[123]$/.test(blocks[i].t) && blocks[i].x.length <= 140) { title = blocks[i].x; break; }
        if (title) toc.push({ title, level: 1, b });
      }
    }

    // image assets (cover first)
    const assets = [];
    const mimeOf = (p) => { const it = Object.values(manifest).find((m) => m.href === p); if (it && it.type) return it.type; const ext = (p.split('.').pop() || '').toLowerCase(); return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' }[ext] || 'application/octet-stream'; };
    let cover = null;
    if (coverPath && get(coverPath)) cover = new Blob([get(coverPath)], { type: mimeOf(coverPath) });
    let budget = 60 * 1024 * 1024;
    images.forEach((p) => {
      const bytes = get(p);
      if (!bytes || bytes.length > 12 * 1024 * 1024 || budget - bytes.length < 0) return;
      budget -= bytes.length;
      assets.push({ path: p, blob: new Blob([bytes], { type: mimeOf(p) }) });
    });
    if (!cover) {
      const firstImg = blocks.slice(0, 6).find((b) => b.t === 'img');
      const a = firstImg && assets.find((x) => x.path === firstImg.src);
      if (a) cover = a.blob;
    }
    if (onProgress) onProgress(0.9, {});
    return { title: dc('title'), author: dc('creator'), lang: dc('language') || null, pages: null, cover, blocks, toc, breaks, assets };
  }

  LR.importEpub = importEpub;
})(typeof window !== 'undefined' ? window : globalThis);
