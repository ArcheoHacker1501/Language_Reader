/* Language Reader — local storage (IndexedDB) and settings. Everything stays on this device.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};
  const NAME = 'language-reader', VERSION = 2;
  let dbp = null, mem = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve) => {
      let req;
      try { req = root.indexedDB.open(NAME, VERSION); } catch (e) { useMemory(e); resolve(null); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        const mk = (name, opts) => (db.objectStoreNames.contains(name) ? req.transaction.objectStore(name) : db.createObjectStore(name, opts));
        mk('books', { keyPath: 'id' });
        mk('sections', { keyPath: ['bookId', 'idx'] });
        mk('assets', { keyPath: ['bookId', 'path'] });
        const ann = mk('ann', { keyPath: 'id' });
        if (!ann.indexNames.contains('bookId')) ann.createIndex('bookId', 'bookId');
        const vocab = mk('vocab', { keyPath: 'id' });
        if (!vocab.indexNames.contains('lang')) vocab.createIndex('lang', 'lang');
        mk('kv');
        mk('cache');
        // version 2: language packs for offline translation (one row per pack, one per model file)
        mk('packs', { keyPath: 'id' });
        mk('packfiles', { keyPath: ['bookId', 'path'] });
      };
      req.onsuccess = () => { const db = req.result; db.onversionchange = () => db.close(); resolve(db); };
      req.onerror = () => { useMemory(req.error); resolve(null); };
      req.onblocked = () => { /* another tab holds an old version; wait */ };
    });
    return dbp;
  }
  function useMemory(err) {
    console.warn('IndexedDB unavailable, keeping data in memory for this session', err);
    mem = { books: new Map(), sections: new Map(), assets: new Map(), ann: new Map(), vocab: new Map(), kv: new Map(), cache: new Map(), packs: new Map(), packfiles: new Map() };
  }
  const KEYPATH = { books: 'id', sections: ['bookId', 'idx'], assets: ['bookId', 'path'], ann: 'id', vocab: 'id', packs: 'id', packfiles: ['bookId', 'path'] };
  const memKey = (store, value, key) => {
    if (key !== undefined) return JSON.stringify(key);
    const kp = KEYPATH[store];
    return JSON.stringify(Array.isArray(kp) ? kp.map((k) => value[k]) : value[kp]);
  };
  const wrap = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

  async function run(store, mode, fn) {
    const db = await open();
    if (!db) return fn(null);
    const tx = db.transaction(store, mode);
    const done = new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('aborted')); });
    const result = await fn(tx.objectStore(store));
    if (mode === 'readwrite') await done;
    return result;
  }

  const DB = LR.db = {
    open,
    isPersistent: () => !mem,
    get: (store, key) => run(store, 'readonly', (os) => (os ? wrap(os.get(key)) : mem[store].get(JSON.stringify(key)))),
    put: (store, value, key) => run(store, 'readwrite', (os) => {
      if (os) return wrap(key === undefined ? os.put(value) : os.put(value, key));
      mem[store].set(memKey(store, value, key), value);
    }),
    putMany: (store, values) => run(store, 'readwrite', (os) => {
      if (os) { values.forEach((v) => os.put(v)); return; }
      values.forEach((v) => mem[store].set(memKey(store, v), v));
    }),
    del: (store, key) => run(store, 'readwrite', (os) => (os ? wrap(os.delete(key)) : void mem[store].delete(JSON.stringify(key)))),
    all: (store) => run(store, 'readonly', (os) => (os ? wrap(os.getAll()) : Array.from(mem[store].values()))),
    count: (store) => run(store, 'readonly', (os) => (os ? wrap(os.count()) : mem[store].size)),
    clear: (store) => run(store, 'readwrite', (os) => (os ? wrap(os.clear()) : void mem[store].clear())),
    byIndex: (store, index, value) => run(store, 'readonly', (os) => (os ? wrap(os.index(index).getAll(value)) : Array.from(mem[store].values()).filter((v) => v[index] === value))),
    /** All rows of a compound-key store that belong to one book. */
    ofBook: (store, bookId) => run(store, 'readonly', (os) => (os ? wrap(os.getAll(IDBKeyRange.bound([bookId], [bookId, []]))) : Array.from(mem[store].values()).filter((v) => v.bookId === bookId))),
    delOfBook: (store, bookId) => run(store, 'readwrite', (os) => {
      if (os) return wrap(os.delete(IDBKeyRange.bound([bookId], [bookId, []])));
      for (const [k, v] of mem[store]) if (v.bookId === bookId) mem[store].delete(k);
    })
  };

  /* ---------- settings ---------- */
  const DEFAULTS = {
    ui: 'en',            // interface language
    target: '',          // translation language; '' = same as the interface
    theme: 'auto',       // auto | light | sepia | dark
    mode: 'scroll',      // scroll | paged
    fontSize: 19, font: 'literata', lineHeight: 1.62, measure: 34, justify: true,
    engine: 'offline',   // offline (language packs on this device, online when a pack is missing) | free | ai
    rev: 2,              // settings revision, for one-time adjustments after an update
    mmEmail: '', wiktionary: true,
    aiPreset: 'anthropic', aiBase: '', aiModel: '', aiKey: '',
    ttsRate: 0.9, ttsVoices: {},
    penColor: 'blue', penSize: 1, penTool: 'pen', fingerDraw: false,
    lastBook: null, seenIntro: false
  };
  let settings = Object.assign({}, DEFAULTS);
  let saveTimer = 0;
  LR.settings = {
    defaults: DEFAULTS,
    async load() {
      try {
        const s = await DB.get('kv', 'settings');
        if (s && typeof s === 'object') {
          settings = Object.assign({}, DEFAULTS, s);
          // 2.0: packs on the device come first; until one is installed nothing changes for the reader
          if (!(s.rev >= 2)) { if (settings.engine === 'free') settings.engine = 'offline'; settings.rev = 2; DB.put('kv', settings, 'settings').catch((e) => console.warn(e)); }
        }
      } catch (e) { console.warn(e); }
      return settings;
    },
    get: (k) => settings[k],
    all: () => Object.assign({}, settings),
    set(k, v) {
      if (settings[k] === v) return;
      settings[k] = v;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { DB.put('kv', settings, 'settings').catch((e) => console.warn(e)); }, 150);
      LR.bus.emit('setting', { key: k, value: v });
    },
    /** Language used for meanings and sentence translations. */
    target: () => settings.target || settings.ui || 'en',
    replaceAll(obj) {
      settings = Object.assign({}, DEFAULTS, obj || {});
      // a backup made before 2.0 knows only the online engines: treat it like the update itself
      if (obj && !(obj.rev >= 2) && settings.engine === 'free') settings.engine = 'offline';
      settings.rev = DEFAULTS.rev;
      return DB.put('kv', settings, 'settings');
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
