/* Language Reader — the offline translation engine, running in a Web Worker.
 *
 * Wraps the Bergamot translator (vendor/bergamot, MPL-2.0), the engine behind Firefox Translations.
 * The page sends model files once ("load") and then texts to translate. With html:true the engine
 * carries inline tags from the source text over to the matching words of the translation; the
 * reader uses that to find what one word of a sentence became in the translation.
 *
 * Messages in:  {id, cmd:'init', base}                      base: URL of vendor/bergamot/
 *               {id, cmd:'load', key, model, lex, vocabs[], config?}   (ArrayBuffers, transferred)
 *               {id, cmd:'unload', key}
 *               {id, cmd:'translate', keys:[k] | [k1,k2], texts:[…], html}
 * Messages out: {id, ok:true, result} or {id, ok:false, error, fatal?}
 *
 * Licensed under GPL-3.0-or-later. */
'use strict';

// The Emscripten glue reads and extends this global.
var Module = {};

(function () {
  const GEMM = {
    int8_prepare_a: 'int8PrepareAFallback',
    int8_prepare_b: 'int8PrepareBFallback',
    int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
    int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
    int8_prepare_bias: 'int8PrepareBiasFallback',
    int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
    int8_select_columns_of_b: 'int8SelectColumnsOfBFallback'
  };
  const DEFAULTS = {
    'beam-size': 1, normalize: '1.0', 'word-penalty': 0, 'max-length-break': 128, 'mini-batch-words': 1024,
    workspace: 128, 'max-length-factor': '2.0', 'skip-cost': true, 'cpu-threads': 0, quiet: true,
    'quiet-translation': true, 'gemm-precision': 'int8shiftAlphaAll', alignment: 'soft'
  };
  const ALLOWED = new Set(['gemm-precision', 'beam-size', 'normalize', 'word-penalty', 'max-length-factor']);

  let booting = null, service = null, dead = null, lastErr = '';
  const models = new Map();

  function boot(base) {
    if (booting) return booting;
    booting = new Promise((resolve, reject) => {
      const fail = (e) => { dead = e instanceof Error ? e : new Error(String(e)); reject(dead); };
      if (typeof WebAssembly !== 'object') { fail(new Error('no-wasm')); return; }
      fetch(base + 'bergamot-translator-worker.wasm').then((r) => {
        if (!r.ok) throw new Error('engine file: HTTP ' + r.status);
        return r.arrayBuffer();
      }).then((binary) => {
        Module = self.Module = {
          print() { /* the engine is asked to be quiet */ },
          printErr(s) { lastErr = String(s).slice(0, 300); },
          // The engine expects its matrix routines as a separate module (Firefox supplies native ones);
          // everywhere else the copies compiled into the binary are used.
          instantiateWasm(info, accept) {
            const gemm = {};
            Object.keys(GEMM).forEach((k) => { gemm[k] = function () { return Module.asm[GEMM[k]].apply(null, arguments); }; });
            WebAssembly.instantiate(binary, Object.assign({}, info, { wasm_gemm: gemm }))
              .then((r) => accept(r.instance, r.module)).catch(fail);
            return {};
          },
          onRuntimeInitialized() {
            try { service = new Module.BlockingService({ cacheSize: 0 }); resolve(); } catch (e) { fail(e); }
          },
          onAbort(what) { fail(new Error('engine stopped: ' + (lastErr || what || ''))); }
        };
        try { importScripts(base + 'bergamot-translator-worker.js'); } catch (e) { fail(e); }
      }).catch(fail);
    });
    return booting;
  }

  function aligned(buffer, alignment) {
    const bytes = new Int8Array(buffer);
    const mem = new Module.AlignedMemory(bytes.byteLength, alignment);
    mem.getByteArrayView().set(bytes);
    return mem;
  }

  function yaml(extra) {
    const cfg = Object.assign({}, DEFAULTS);
    if (extra) Object.keys(extra).forEach((k) => { if (ALLOWED.has(k) && /^[\w.\-]{1,40}$/.test(String(extra[k]))) cfg[k] = extra[k]; });
    return Object.keys(cfg).map((k) => k + ': ' + cfg[k]).join('\n') + '\n';
  }

  function load(m) {
    if (models.has(m.key)) return true;
    const vocabs = new Module.AlignedMemoryList();
    const seen = [];
    m.vocabs.forEach((v) => { if (seen.indexOf(v) < 0) { seen.push(v); vocabs.push_back(aligned(v, 64)); } });
    const model = new Module.TranslationModel(yaml(m.config), aligned(m.model, 256), aligned(m.lex, 64), vocabs, null);
    models.set(m.key, model);
    return true;
  }

  function unload(key) {
    const m = models.get(key);
    if (m) { models.delete(key); try { m.delete(); } catch (_) { /* already gone */ } }
    return true;
  }

  function translate(m) {
    const list = m.keys.map((k) => { const x = models.get(k); if (!x) throw new Error('not-loaded:' + k); return x; });
    const input = new Module.VectorString(), options = new Module.VectorResponseOptions();
    let responses = null;
    try {
      // An empty paragraph makes the engine fail, so every text carries at least one character.
      m.texts.forEach((t) => { input.push_back(String(t).trim() ? String(t) : '.'); options.push_back({ qualityScores: false, alignment: !!m.html, html: !!m.html }); });
      responses = list.length > 1 ? service.translateViaPivoting(list[0], list[1], input, options) : service.translate(list[0], input, options);
      const out = [];
      for (let i = 0; i < m.texts.length; i++) out.push(String(m.texts[i]).trim() ? responses.get(i).getTranslatedText() : '');
      return out;
    } finally {
      input.delete(); options.delete();
      if (responses) responses.delete();
    }
  }

  self.onmessage = function (ev) {
    const m = ev.data || {};
    const reply = (ok, payload) => self.postMessage(Object.assign({ id: m.id, ok }, payload));
    const run = () => {
      if (dead) throw dead;
      if (m.cmd === 'init') return { loaded: Array.from(models.keys()), heap: Module.HEAP8 ? Module.HEAP8.length : 0 };
      if (m.cmd === 'load') return load(m);
      if (m.cmd === 'unload') return unload(m.key);
      if (m.cmd === 'translate') return translate(m);
      throw new Error('unknown command');
    };
    boot(m.base || self.LR_BERGAMOT_BASE || '../vendor/bergamot/').then(() => {
      try { reply(true, { result: run() }); }
      catch (e) {
        // A failure inside the engine leaves it unusable: say so, the page starts a fresh worker.
        const msg = String((e && e.message) || e);
        const fatal = !!dead || !/^not-loaded:|^unknown command/.test(msg);
        if (fatal && !dead) dead = new Error(lastErr || msg);
        reply(false, { error: msg, fatal });
      }
    }, (e) => reply(false, { error: String((e && e.message) || e), fatal: true }));
  };
})();
