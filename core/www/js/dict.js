/* Language Reader — dictionaries that work without a connection (4.0).
 * A dictionary file (dict-<from>-<to>.lrdict, made by tools/build-dicts.js from Wiktionary data) holds the
 * dictionary words of one language with their meanings in another. It is kept in this device's storage,
 * cut into small pieces: looking a word up reads one piece.
 * Licensed under GPL-3.0-or-later.
 */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util;
  const FORMAT = 'lr-dict-1', MAX_BYTES = 400 * 1048576;
  const ALIAS = { hr: 'sh', sr: 'sh', bs: 'sh', no: 'nb' };    // Wiktionary files Croatian and Serbian under one entry
  const code = (c) => ALIAS[c] || c;
  let index = null, loading = null;
  const pieces = new Map();    // "id|n" -> object of one piece; a few are kept
  function fail(c, extra) { const e = new Error(c); e.code = c; Object.assign(e, extra || {}); return e; }

  function init() {
    if (!loading) loading = (async () => { index = new Map(); try { (await LR.db.all('dicts')).forEach((d) => index.set(d.id, d)); } catch (e) { console.warn(e); } })();
    return loading;
  }
  const list = () => (index ? Array.from(index.values()).sort((a, b) => a.id.localeCompare(b.id)) : []);
  const find = (from, to) => (index ? index.get('dict-' + code(from) + '-' + code(to)) || null : null);
  /** The dictionary to use for a book language and the reader's language: explanations in that language, else in English. */
  const best = (src, tgt) => find(src, tgt) || (code(tgt) !== 'en' ? find(src, 'en') : null);

  const POS = { adj: 'adjective', adv: 'adverb', num: 'numeral', pron: 'pronoun', conj: 'conjunction', intj: 'interjection', det: 'determiner', postp: 'postposition', prep: 'preposition', name: 'proper noun', abbrev: 'abbreviation' };
  const norm = (w) => String(w).normalize('NFC').toLowerCase();
  function hash(key) { let h = 0x811c9dc5; for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
  async function piece(d, n) {
    const k = d.id + '|' + n;
    if (pieces.has(k)) { const v = pieces.get(k); pieces.delete(k); pieces.set(k, v); return v; }
    let obj = {};
    try { const row = await LR.db.get('dictfiles', [d.id, n]); if (row && row.text) obj = JSON.parse(row.text); } catch (e) { console.warn('dictionary piece', e); }
    pieces.set(k, obj);
    if (pieces.size > 24) pieces.delete(pieces.keys().next().value);
    return obj;
  }
  /**
   * The entries of a word: resolves to null, or {id, to, word, entries: [{pos, defs: [...]}]}.
   * The word is looked up as written, then without regard to capitals.
   */
  async function lookup(word, src, tgt) {
    await init();
    word = String(word || '').trim();
    if (!word) return null;
    // The dictionary that explains in the reader's language first; a word it does not have is looked up in the
    // English one as well when that is on the device too (the English Wiktionary knows many more words).
    const dicts = [find(src, tgt), code(tgt) !== 'en' ? find(src, 'en') : null].filter(Boolean);
    if (!dicts.length) return null;
    const keys = [norm(word)];
    try { const l = word.normalize('NFC').toLocaleLowerCase(src); if (keys.indexOf(l) < 0) keys.push(l); } catch (_) { /* unknown locale */ }
    for (const d of dicts) {
      for (const key of keys) {
        // (only what the piece itself holds: "constructor" is a word too, and every object has something under that name)
        const part = await piece(d, hash(key) % d.buckets);
        const rows = Object.prototype.hasOwnProperty.call(part, key) ? part[key] : null;
        if (!Array.isArray(rows) || !rows.length) continue;
        // the spelling of the text first: "Essen" before "essen" when the text has a capital
        const exact = rows.filter((r) => r[0] === word), use = exact.length ? exact.concat(rows.filter((r) => r[0] !== word)) : rows;
        return { id: d.id, to: d.to, word: use[0][0], entries: use.map((r) => ({ word: r[0], pos: POS[r[1]] || r[1] || '', defs: r[2] || [] })) };
      }
    }
    return null;
  }

  /* ---------- adding and removing ---------- */
  const pieceName = (n) => 'b/' + n.toString(16).padStart(4, '0') + '.json';
  /**
   * Adds a dictionary file. The pieces are unpacked and stored a few at a time, so that a large dictionary
   * never stands in memory whole; the dictionary is listed only when all of it is stored.
   */
  async function importBytes(bytes) {
    await init();
    const dec = new TextDecoder();
    const unzip = (pick) => { try { return root.fflate.unzipSync(bytes, { filter: (f) => pick(f.name) }); } catch (_) { throw fail('dict-invalid'); } };
    const names = new Set();
    let meta = null;
    try { meta = JSON.parse(dec.decode(unzip((n) => { names.add(n); return n === 'dict.json'; })['dict.json'])); } catch (e) { if (e && e.code) throw e; meta = null; }
    if (!meta || meta.format !== FORMAT) throw fail(meta && /^lr-dict-/.test(String(meta.format)) ? 'dict-newer' : 'dict-invalid');
    const id = 'dict-' + meta.from + '-' + meta.to;
    if (!/^dict-[a-z]{2,3}-[a-z]{2,6}$/.test(id) || !(Number.isInteger(meta.buckets) && meta.buckets >= 1 && meta.buckets <= 65536)) throw fail('dict-invalid');
    for (let n = 0; n < meta.buckets; n++) if (!names.has(pieceName(n))) throw fail('dict-invalid');
    /** The pieces from..from+63 as rows; a piece that is not what it should be stops everything. */
    const batch = (from) => {
      const want = new Map();
      for (let n = from; n < Math.min(meta.buckets, from + 64); n++) want.set(pieceName(n), n);
      const files = unzip((name) => want.has(name));
      const rows = [];
      for (const [name, n] of want) {
        if (!files[name] || files[name][0] !== 123 || files[name][files[name].length - 1] !== 125) throw fail('dict-invalid');      // { … }
        rows.push({ id, n, text: dec.decode(files[name]), bytes: files[name].length });
      }
      return rows;
    };
    // first the whole file is read once and checked; only then does the dictionary already on the device make room
    for (let from = 0; from < meta.buckets; from += 64) batch(from);
    await remove(id, true);
    let size = 0;
    try {
      for (let from = 0; from < meta.buckets; from += 64) {
        const rows = batch(from).map((r) => { size += r.bytes; return { id: r.id, n: r.n, text: r.text }; });
        await LR.db.putMany('dictfiles', rows);
      }
      const rec = { id, from: meta.from, to: meta.to, ver: String(meta.ver || ''), entries: Number(meta.entries) || 0, buckets: meta.buckets, bytes: size, source: String(meta.source || ''), licence: String(meta.licence || ''), added: Date.now() };
      await LR.db.put('dicts', rec);
      index.set(id, rec);
      if (root.navigator && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      LR.bus.emit('dicts');
      return rec;
    } catch (e) {
      // half a dictionary is of no use: take the stored pieces away again
      try { await LR.db.delPrefix('dictfiles', id); } catch (_) { /* nothing more to do */ }
      LR.bus.emit('dicts');
      throw e && e.code ? e : fail('dict-storage');
    }
  }
  async function remove(id, quiet) {
    await init();
    for (const k of Array.from(pieces.keys())) if (k.indexOf(id + '|') === 0) pieces.delete(k);
    index.delete(id);
    try { await LR.db.del('dicts', id); } catch (_) { /* gone */ }
    try { await LR.db.delPrefix('dictfiles', id); } catch (e) { console.warn('dictionary', e); }
    if (!quiet) LR.bus.emit('dicts');
  }
  async function importFiles(fileList) {
    const out = [];
    for (const f of Array.from(fileList || [])) out.push(await importBytes(new Uint8Array(await U.readFile(f))));
    return out;
  }

  /* ---------- the list of dictionaries that can be downloaded ---------- */
  const host = () => (LR.config && LR.config.dicts) || {};
  let catalogP = null;
  function catalog(force) {
    if (catalogP && !force) return catalogP;
    const base = host().base;
    if (!base) return Promise.reject(fail('no-host'));
    catalogP = (async () => {
      let j = null;
      try { j = await U.fetchJson(LR.platform.remoteUrl(base + 'dict-catalog.json'), { cache: 'no-store' }, 20000); }
      catch (e) {
        const kept = await LR.db.get('kv', 'dict-catalog').catch(() => null);
        if (kept && kept.dicts) return Object.assign({}, kept, { stale: true });
        throw fail(e.code === 'http' ? 'catalog-missing' : 'offline', { status: e.status });
      }
      if (!j || j.format !== 1 || !Array.isArray(j.dicts)) throw fail('catalog-missing');
      const clean = { generated: j.generated || '', dicts: j.dicts.filter((d) => d && d.id && d.from && d.to && d.file && /^[\w.-]+$/.test(d.file)) };
      LR.db.put('kv', clean, 'dict-catalog').catch(() => {});
      return clean;
    })();
    catalogP.catch(() => { catalogP = null; });
    return catalogP;
  }
  /** The catalog entry to offer for a book language and the reader's language (explanations in that language, else English). */
  function inCatalog(cat, src, tgt) {
    const pick = (to) => cat.dicts.find((d) => d.from === code(src) && d.to === code(to)) || null;
    return pick(tgt) || (code(tgt) !== 'en' ? pick('en') : null);
  }
  async function sha256(bytes) {
    if (!(root.crypto && root.crypto.subtle)) return '';
    const d = new Uint8Array(await root.crypto.subtle.digest('SHA-256', bytes));
    return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function install(entry, onProgress, signal) {
    let res;
    try { res = await fetch(LR.platform.remoteUrl(host().base + entry.file), { signal, cache: 'no-store' }); }
    catch (e) { throw fail(e && e.name === 'AbortError' ? 'cancelled' : 'download'); }
    if (!res.ok) throw fail('download', { status: res.status });
    const total = Number(res.headers.get('content-length')) || entry.size || 0;
    let bytes;
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader(), chunks = [];
      let got = 0;
      for (;;) {
        let step;
        try { step = await reader.read(); } catch (e) { throw fail(e && e.name === 'AbortError' ? 'cancelled' : 'download'); }
        if (step.done) break;
        chunks.push(step.value); got += step.value.length;
        if (got > MAX_BYTES) { try { reader.cancel(); } catch (_) { /* ignore */ } throw fail('dict-invalid'); }
        if (onProgress && total) onProgress(Math.min(0.9, got / total * 0.9));
      }
      bytes = new Uint8Array(got);
      let o = 0;
      for (const c of chunks) { bytes.set(c, o); o += c.length; }
    } else bytes = new Uint8Array(await res.arrayBuffer());
    if (entry.sha256) { const h = await sha256(bytes); if (h && h !== String(entry.sha256).toLowerCase()) throw fail('dict-damaged'); }
    const rec = await importBytes(bytes);
    if (onProgress) onProgress(1);
    return rec;
  }

  /** Short meanings fit for a flashcard: up to three, the first ones of the entry. */
  function brief(hit, pos) {
    if (!hit) return [];
    const order = pos ? hit.entries.filter((e) => e.pos === pos).concat(hit.entries.filter((e) => e.pos !== pos)) : hit.entries;
    const out = [];
    for (const e of order) for (const d of e.defs) {
      let g = String(d).replace(/^\([^)]{1,40}\)\s*/, '').replace(/[.;:]\s*$/, '').trim();
      if (!g || g.length > 70 || out.indexOf(g) >= 0) continue;
      out.push(g);
      if (out.length >= 3) return out;
    }
    return out;
  }

  LR.dict = { init, brief, list, find, best, lookup, importBytes, importFiles, remove, catalog, inCatalog, install, host, code, _hash: hash, _norm: norm };
})(typeof window !== 'undefined' ? window : globalThis);
