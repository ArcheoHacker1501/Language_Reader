/* Language Reader — offline translation: language packs and the on-device engine.
 *
 * A language pack holds one translation model (for example Turkish → English) made by Mozilla for
 * Firefox Translations. Packs are downloaded once, or added from a file, and kept in the app's
 * storage; from then on words and sentences are translated on the device, without a connection.
 * Languages other than English are reached through English (Turkish → English → Italian).
 *
 * The meaning of one word in its sentence comes from a single translation of the whole sentence in
 * which every word is wrapped in a numbered tag: the engine moves each tag to the words that
 * translate it. The result is remembered, so every other word of that sentence is answered at once.
 *
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};
  const U = LR.util;
  const HUB = 'en';
  // book/translation language code → codes the same language may have in a pack
  // (Mozilla has one model into English for Croatian, Serbian and Bosnian together: "hbs")
  const ALIAS = { nb: ['nb', 'no'], zh: ['zh', 'zh_hans', 'zh-hans'], he: ['he', 'iw'], hr: ['hr', 'hbs'], sr: ['sr', 'hbs'], bs: ['bs', 'hbs'] };
  const NAMES = { hbs: 'Hrvatski, srpski, bosanski', no: 'Norsk', zh_hant: '中文（繁體）', zh_hans: '中文（简体）' };
  const ROLES = ['model', 'lex', 'vocab', 'srcvocab', 'trgvocab'];
  const IDLE_MS = 4 * 60 * 1000;     // the engine holds some 400 MB per model: let it go when unused
  const MAX_PACK_BYTES = 400 * 1048576;

  function fail(code, extra) { const e = new Error(code); e.code = code; Object.assign(e, extra || {}); return e; }
  const codes = (c) => ALIAS[c] || [c];

  /* ---------- what this device can do ---------- */
  let simd = null;
  function supported() {
    if (typeof Worker !== 'function' || typeof WebAssembly !== 'object' || !root.indexedDB) return false;
    if (simd === null) {
      // smallest module that uses a SIMD instruction; the engine is built with them
      try { simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); }
      catch (_) { simd = false; }
    }
    return simd;
  }

  /* ---------- installed packs ---------- */
  let index = null;
  async function loadIndex() {
    if (!index) {
      index = new Map();
      try { (await LR.db.all('packs')).forEach((p) => index.set(p.id, p)); } catch (e) { console.warn(e); }
    }
    return index;
  }
  const list = () => (index ? Array.from(index.values()).sort((a, b) => a.id.localeCompare(b.id)) : []);
  function find(from, to) {
    if (!index) return null;
    for (const f of codes(from)) for (const t of codes(to)) { const p = index.get(f + '-' + t); if (p) return p; }
    return null;
  }
  /** The models a translation src → tgt goes through: [{from, to, pack|null}], or [] when src = tgt. */
  function route(src, tgt) {
    if (!src || !tgt || src === tgt) return [];
    const direct = find(src, tgt);
    if (direct || src === HUB || tgt === HUB) return [{ from: src, to: tgt, pack: direct }];
    return [{ from: src, to: HUB, pack: find(src, HUB) }, { from: HUB, to: tgt, pack: find(HUB, tgt) }];
  }
  const ready = (src, tgt) => { const r = route(src, tgt); return supported() && r.length > 0 && r.every((x) => x.pack); };
  const missing = (src, tgt) => route(src, tgt).filter((x) => !x.pack);

  async function sha256(bytes) {
    if (!(root.crypto && root.crypto.subtle)) return '';
    const d = new Uint8Array(await root.crypto.subtle.digest('SHA-256', bytes));
    return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  /** files: {role: Uint8Array}. meta: the pack.json of the pack. */
  async function store(meta, files) {
    await loadIndex();
    const id = String(meta.from) + '-' + String(meta.to);
    if (!/^[a-z]{2,3}([_-][a-z]{2,8})?-[a-z]{2,3}([_-][a-z]{2,8})?$/i.test(id)) throw fail('pack-invalid');
    if (!files.model || !files.lex || !(files.vocab || (files.srcvocab && files.trgvocab))) throw fail('pack-invalid');
    const rec = { id, from: meta.from, to: meta.to, arch: meta.arch || '', config: meta.config || null, source: meta.source || null, license: meta.license || 'MPL-2.0', files: {}, bytes: 0, added: Date.now(), ver: '' };
    for (const role of ROLES) {
      const data = files[role];
      if (!data) continue;
      const want = meta.files && meta.files[role];
      if (want && want.size && want.size !== data.byteLength) throw fail('pack-damaged', { role });
      const hash = await sha256(data);
      if (want && want.sha256 && hash && want.sha256.toLowerCase() !== hash) throw fail('pack-damaged', { role });
      rec.files[role] = { size: data.byteLength, sha256: hash || (want && want.sha256) || '' };
      rec.bytes += data.byteLength;
      if (role === 'model') rec.ver = (rec.files[role].sha256 || String(data.byteLength)).slice(0, 10);
    }
    await unloadFromEngine(id);
    await LR.db.delOfBook('packfiles', id);
    for (const role of ROLES) if (files[role]) await LR.db.put('packfiles', { bookId: id, path: role, blob: new Blob([files[role]], { type: 'application/octet-stream' }) });
    await LR.db.put('packs', rec);
    index.set(id, rec);
    if (root.navigator && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    // the installed web app keeps the translator itself only after it was fetched once: do that now, while online
    if (LR.platform && LR.platform.name === 'web') ['bergamot-translator-worker.js', 'bergamot-translator-worker.wasm'].forEach((f) => { fetch(new URL('vendor/bergamot/' + f, document.baseURI).href).catch(() => {}); });
    LR.bus.emit('packs');
    return rec;
  }

  async function remove(id) {
    await loadIndex();
    await unloadFromEngine(id);
    await LR.db.delOfBook('packfiles', id);
    await LR.db.del('packs', id);
    index.delete(id);
    LR.bus.emit('packs');
  }

  /* ---------- pack files ---------- */
  function unzip(bytes) {
    const F = root.fflate;
    return new Promise((resolve, reject) => {
      let settled = false;
      const sync = () => { try { resolve(F.unzipSync(bytes)); } catch (e) { reject(e); } };
      try {
        // off the main thread where the platform allows workers made from a blob
        F.unzip(bytes, (err, out) => { if (settled) return; settled = true; if (err) sync(); else resolve(out); });
      } catch (_) { if (!settled) { settled = true; sync(); } }
    });
  }
  function gunzipMaybe(bytes) {
    return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b ? root.fflate.gunzipSync(bytes) : bytes;
  }

  /** A .lrpack file (a zip with pack.json and the model files). */
  async function importPack(bytes) {
    let entries;
    try { entries = await unzip(bytes); } catch (_) { throw fail('pack-invalid'); }
    if (!entries['pack.json']) throw fail('pack-invalid');
    let meta;
    try { meta = JSON.parse(root.fflate.strFromU8(entries['pack.json'])); } catch (_) { throw fail('pack-invalid'); }
    if (!meta || meta.format !== 1 || meta.engine !== 'bergamot' || !meta.files) throw fail(meta && meta.format > 1 ? 'pack-newer' : 'pack-invalid');
    const files = {};
    for (const role of ROLES) {
      const f = meta.files[role];
      if (f && f.name && entries[f.name]) files[role] = entries[f.name];
    }
    return store(meta, files);
  }

  /** Model files as Mozilla publishes them: model.tren.intgemm.alphas.bin, lex.50.50.tren.s2t.bin,
   *  vocab.tren.spm — each possibly still gzipped. All files of one language pair in one go. */
  async function importRaw(named) {
    const files = {};
    let pair = '';
    for (const it of named) {
      const name = it.name.replace(/\.gz$/i, '');
      const m = name.match(/^(model|lex|vocab|srcvocab|trgvocab)\.(?:[\d.]+\.)?([a-z_]{4,12})\./i);
      if (!m) continue;
      if (pair && pair !== m[2].toLowerCase()) throw fail('pack-mixed');
      pair = m[2].toLowerCase();
      files[m[1].toLowerCase()] = gunzipMaybe(it.bytes);
    }
    if (!pair) throw fail('pack-invalid');
    // "tren" → tr + en. Every model has English on one side, which also settles longer codes.
    let from, to;
    if (pair.startsWith(HUB) && pair.length > 3) { from = HUB; to = pair.slice(2); }
    else if (pair.endsWith(HUB) && pair.length > 3) { from = pair.slice(0, -2); to = HUB; }
    else if (pair.length === 4) { from = pair.slice(0, 2); to = pair.slice(2); }
    else throw fail('pack-invalid');
    return store({ from, to, files: {}, source: { note: 'model files added by hand' } }, files);
  }

  /** Add packs from files the reader picked: .lrpack files, or the three or four files of one model. */
  async function importFiles(fileList) {
    const out = [], raw = [];
    for (const f of Array.from(fileList || [])) {
      if (f.size > MAX_PACK_BYTES) throw fail('pack-invalid');
      const bytes = new Uint8Array(await U.readFile(f));
      const zip = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
      if (zip) out.push(await importPack(bytes));
      else raw.push({ name: f.name || '', bytes });
    }
    if (raw.length) out.push(await importRaw(raw));
    if (!out.length) throw fail('pack-invalid');
    return out;
  }

  /* ---------- the list of packs that can be downloaded ---------- */
  const host = () => (LR.config && LR.config.packs) || {};
  let catalogP = null;
  /** Resolves to {packs:[{id, from, to, file, size, bytes, sha256, arch}], generated}. */
  function catalog(force) {
    if (catalogP && !force) return catalogP;
    const base = host().base;
    if (!base) return Promise.reject(fail('no-host'));
    catalogP = (async () => {
      let j = null;
      try { j = await U.fetchJson(LR.platform.remoteUrl(base + 'catalog.json'), { cache: 'no-store' }, 20000); }
      catch (e) {
        const kept = await LR.db.get('kv', 'pack-catalog').catch(() => null);
        if (kept && kept.packs) return Object.assign({}, kept, { stale: true });
        throw fail(e.code === 'http' ? 'catalog-missing' : 'offline', { status: e.status });
      }
      if (!j || j.format !== 1 || !Array.isArray(j.packs)) throw fail('catalog-missing');
      const clean = { generated: j.generated || '', packs: j.packs.filter((p) => p && p.id && p.file && /^[\w.-]+$/.test(p.file)) };
      LR.db.put('kv', clean, 'pack-catalog').catch(() => {});
      return clean;
    })();
    catalogP.catch(() => { catalogP = null; });
    return catalogP;
  }
  function inCatalog(cat, from, to) {
    for (const f of codes(from)) for (const t of codes(to)) { const p = cat.packs.find((x) => x.id === f + '-' + t); if (p) return p; }
    return null;
  }

  /** Download one catalog entry and store it. onProgress(fraction 0…1). */
  async function install(entry, onProgress, signal) {
    const url = LR.platform.remoteUrl(host().base + entry.file);
    let res;
    try { res = await fetch(url, { signal, cache: 'no-store' }); }
    catch (e) { throw fail(e && e.name === 'AbortError' ? 'cancelled' : 'download'); }
    if (!res.ok) throw fail('download', { status: res.status });
    const total = Number(res.headers.get('content-length')) || entry.size || 0;
    let bytes;
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader();
      const chunks = [];
      let got = 0;
      for (;;) {
        let step;
        try { step = await reader.read(); } catch (e) { throw fail(e && e.name === 'AbortError' ? 'cancelled' : 'download'); }
        if (step.done) break;
        chunks.push(step.value); got += step.value.length;
        if (got > MAX_PACK_BYTES) { try { reader.cancel(); } catch (_) { /* ignore */ } throw fail('pack-invalid'); }
        if (onProgress && total) onProgress(Math.min(0.97, got / total * 0.97));
      }
      bytes = new Uint8Array(got);
      let o = 0;
      for (const c of chunks) { bytes.set(c, o); o += c.length; }
    } else bytes = new Uint8Array(await res.arrayBuffer());
    if (entry.sha256) { const h = await sha256(bytes); if (h && h !== String(entry.sha256).toLowerCase()) throw fail('pack-damaged'); }
    const rec = await importPack(bytes);
    if (onProgress) onProgress(1);
    return rec;
  }

  /* ---------- engine ---------- */
  let worker = null, seq = 0, idle = 0, chain = Promise.resolve();
  const waiting = new Map(), loaded = new Set();

  function stopEngine() {
    clearTimeout(idle);
    if (worker) { try { worker.terminate(); } catch (_) { /* gone */ } worker = null; }
    loaded.clear();
    waiting.forEach((w) => w.reject(fail('engine')));
    waiting.clear();
  }
  function post(msg, transfer) {
    if (!worker) {
      try { worker = new Worker(new URL('js/offline-worker.js', document.baseURI).href); }
      catch (e) { worker = null; return Promise.reject(fail('engine', { detail: String(e) })); }
      worker.onmessage = (ev) => {
        const d = ev.data || {}, w = waiting.get(d.id);
        if (!w) return;
        waiting.delete(d.id);
        if (d.ok) w.resolve(d.result);
        else { const e = fail('engine', { detail: d.error }); if (d.fatal) stopEngine(); w.reject(e); }
      };
      worker.onerror = (ev) => { console.warn('offline engine', ev && ev.message); stopEngine(); };
    }
    return new Promise((resolve, reject) => {
      const id = ++seq;
      waiting.set(id, { resolve, reject });
      msg.id = id;
      msg.base = new URL('vendor/bergamot/', document.baseURI).href;
      try { worker.postMessage(msg, transfer || []); } catch (e) { waiting.delete(id); reject(fail('engine', { detail: String(e) })); }
    });
  }
  /** Engine work is done strictly one after the other. */
  function serial(fn) {
    const p = chain.then(fn, fn);
    chain = p.catch(() => {});
    return p;
  }
  async function unloadFromEngine(id) {
    if (!worker || !loaded.has(id)) return;
    await serial(async () => { if (worker && loaded.has(id)) { loaded.delete(id); await post({ cmd: 'unload', key: id }).catch(() => {}); } });
  }
  async function ensure(ids) {
    for (const id of Array.from(loaded)) {
      if (ids.indexOf(id) < 0 && loaded.size + ids.filter((x) => !loaded.has(x)).length > 2) { loaded.delete(id); await post({ cmd: 'unload', key: id }); }
    }
    for (const id of ids) {
      if (loaded.has(id)) continue;
      const rec = index.get(id);
      if (!rec) throw fail('no-pack');
      const rows = await LR.db.ofBook('packfiles', id);
      const buf = {};
      for (const r of rows) buf[r.path] = await (r.blob.arrayBuffer ? r.blob.arrayBuffer() : new Response(r.blob).arrayBuffer());
      if (!buf.model || !buf.lex || !(buf.vocab || (buf.srcvocab && buf.trgvocab))) throw fail('pack-damaged');
      const vocabs = buf.vocab ? [buf.vocab] : [buf.srcvocab, buf.trgvocab];
      await post({ cmd: 'load', key: id, model: buf.model, lex: buf.lex, vocabs, config: rec.config || null }, [buf.model, buf.lex].concat(vocabs));
      loaded.add(id);
    }
  }
  /** Translate texts along a route. Returns one string per text (with the tags when html is set). */
  function run(src, tgt, texts, html) {
    return serial(async () => {
      await loadIndex();
      const r = route(src, tgt);
      if (!r.length || !r.every((x) => x.pack)) throw fail('no-pack');
      if (!supported()) throw fail('unsupported');
      const ids = r.map((x) => x.pack.id);
      clearTimeout(idle);
      try {
        await ensure(ids);
        return await post({ cmd: 'translate', keys: ids, texts, html: !!html });
      } finally {
        clearTimeout(idle);
        idle = setTimeout(stopEngine, IDLE_MS);
      }
    });
  }
  function stamp(src, tgt) { return route(src, tgt).map((x) => (x.pack ? x.pack.id + ':' + x.pack.ver : '?')).join('+'); }

  /* ---------- cache (shared with the other look-ups: cleared by the same button) ---------- */
  const mem = new Map();
  async function cacheGet(key) {
    if (mem.has(key)) return mem.get(key);
    try { const v = await LR.db.get('cache', key); if (v !== undefined) { mem.set(key, v); return v; } } catch (_) { /* ignore */ }
    return undefined;
  }
  function cachePut(key, value) {
    mem.set(key, value);
    if (mem.size > 1500) mem.delete(mem.keys().next().value);
    LR.db.put('cache', value, key).catch(() => {});
  }
  const pending = new Map();
  function once(key, fn) {
    if (pending.has(key)) return pending.get(key);
    const p = Promise.resolve().then(fn).finally(() => pending.delete(key));
    pending.set(key, p);
    return p;
  }

  /* ---------- a sentence with every word tagged ---------- */
  const WORD = /[\p{L}\p{M}\p{N}]+/gu;
  function tokens(text, lang) {
    const out = [];
    const cjk = (LR.langs.get(lang) || {}).cjk;
    if (cjk && typeof Intl !== 'undefined' && Intl.Segmenter) {
      try {
        for (const s of new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)) if (s.isWordLike) out.push([s.index, s.index + s.segment.length]);
        return out;
      } catch (_) { /* fall back to runs of letters */ }
    }
    let m;
    WORD.lastIndex = 0;
    while ((m = WORD.exec(text))) out.push([m.index, m.index + m[0].length]);
    return out;
  }
  const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\s+/g, ' ');
  function tag(text, toks) {
    let html = '', at = 0;
    toks.forEach((t, k) => { html += escText(text.slice(at, t[0])) + '<span i="' + k + '">' + escText(text.slice(t[0], t[1])) + '</span>'; at = t[1]; });
    return html + escText(text.slice(at));
  }
  function decode(s) {
    return s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (m, g) => {
      const k = g.toLowerCase();
      if (k === 'amp') return '&'; if (k === 'lt') return '<'; if (k === 'gt') return '>';
      if (k === 'quot') return '"'; if (k === 'apos') return "'"; if (k === 'nbsp') return ' ';
      const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    });
  }
  /** Tagged translation → {t: plain text, o: [[word index, start, end] …] in the order of the translation}. */
  function untag(html) {
    const re = /<span i="(\d+)">|<\/span>|<[^>]*>|[^<]+/g;
    let m, t = '', cur = -1;
    const o = [];
    while ((m = re.exec(html))) {
      const tok = m[0];
      if (m[1] !== undefined) { cur = Number(m[1]); continue; }
      if (tok === '</span>') { cur = -1; continue; }
      if (tok[0] === '<') continue;
      const piece = decode(tok).replace(/\s+/g, ' ');
      const start = t.length;
      t += piece;
      if (cur >= 0 && piece.trim()) {
        const lead = piece.length - piece.trimStart().length, tail = piece.length - piece.trimEnd().length;
        const last = o[o.length - 1];
        if (last && last[0] === cur && !t.slice(last[2], start + lead).trim()) last[2] = start + piece.length - tail;
        else o.push([cur, start + lead, start + piece.length - tail]);
      }
    }
    // the plain text is trimmed: shift the positions accordingly
    const cut = t.length - t.trimStart().length;
    return { t: t.trim(), o: cut ? o.map((x) => [x[0], x[1] - cut, x[2] - cut]) : o };
  }

  /** Translate one sentence and remember which words of the translation belong to which source word.
   *  Returns {t, w: [[start, end] …] (words of the sentence), o: [[word, start, end] …]}. */
  function analyze(sentence, src, tgt) {
    const key = 'of|' + stamp(src, tgt) + '|' + U.hash(sentence) + '|' + sentence.length;
    return cacheGet(key).then((hit) => hit || once(key, async () => {
      const w = tokens(sentence, src);
      const out = await run(src, tgt, [tag(sentence, w)], true);
      const r = untag(out[0] || '');
      const res = { t: r.t, w, o: r.o };
      if (res.t) cachePut(key, res);
      return res;
    }));
  }

  const EDGE = /^[\s"'“”„«»‹›(\[{,.;:!?¿¡…–—-]+|[\s"'“”„«»‹›)\]},.;:!?…–—-]+$/g;
  /** What the words between a and z of the sentence became in the translation ('' when unknown).
   *  tgt is the language of the translation: in text written without spaces (Chinese, Japanese) the
   *  engine cannot mark single words, it hangs a whole clause on one of them, so nothing is given. */
  function meaningOf(an, a, z, tgt) {
    if (tgt && (LR.langs.get(tgt) || {}).cjk) return '';
    const want = new Set();
    an.w.forEach((t, k) => { if (t[0] < z && t[1] > a) want.add(k); });
    if (!want.size) return '';
    let text = '', prevEnd = -1;
    for (const seg of an.o) {
      if (!want.has(seg[0])) continue;
      const piece = an.t.slice(seg[1], seg[2]);
      if (prevEnd >= 0) {
        // words of a selected phrase usually stay together: keep the little words between them
        const gap = an.t.slice(prevEnd, seg[1]).trim();
        if (!gap) text += ' ';
        else if (want.size > 1 && gap.split(/\s+/).length <= 3) text += ' ' + gap + ' ';
        else text += ' … ';
      }
      text += piece;
      prevEnd = seg[2];
    }
    text = text.replace(EDGE, '').replace(/\s+/g, ' ').trim();
    // tags spread over most of a long sentence mean the word was not really matched
    if (text && an.t.length > 24 && text.length > an.t.length * 0.7 && want.size < an.w.length * 0.6) return '';
    return text;
  }

  /** A word or a short phrase translated on its own. */
  function alone(word, src, tgt) {
    const key = 'ofw|' + stamp(src, tgt) + '|' + word;
    return cacheGet(key).then((hit) => (hit !== undefined ? hit : once(key, async () => {
      const out = await run(src, tgt, [escText(word)], true);
      const t = untag(out[0] || '').t;
      cachePut(key, t);
      return t;
    })));
  }

  /** Plain translation of a longer text, sentence by sentence. */
  async function text(input, src, tgt) {
    const parts = LR.seg.sentences(input, src).map((s) => input.slice(s.start, s.end).trim()).filter(Boolean);
    const out = [];
    for (const p of parts.length ? parts : [input]) out.push((await analyze(p, src, tgt)).t);
    return out.join(' ').replace(/\s+/g, ' ').trim();
  }

  function langName(code, ui) {
    const known = LR.langs.get(code);
    if (known) return known.name;
    if (NAMES[code]) return NAMES[code];
    try { const n = new Intl.DisplayNames([ui || 'en'], { type: 'language' }).of(code.replace('_', '-')); if (n && n.toLowerCase() !== code.replace('_', '-')) return n; } catch (_) { /* unknown tag */ }
    return code;
  }

  LR.offline = {
    HUB, supported, init: loadIndex, list, find, route, ready, missing, codes,
    importFiles, remove, catalog, inCatalog, install,
    analyze, meaningOf, alone, text, stopEngine, langName,
    forget: () => mem.clear(),          // "clear the look-up cache" empties what is kept in memory as well
    _tag: tag, _untag: untag, _tokens: tokens, _state: () => ({ worker: !!worker, loaded: Array.from(loaded) })
  };
  if (LR.bus) LR.bus.on('pause', () => { clearTimeout(idle); idle = setTimeout(stopEngine, 45000); });
})(typeof window !== 'undefined' ? window : globalThis);
