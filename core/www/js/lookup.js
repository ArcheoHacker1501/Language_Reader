/* Language Reader — word and sentence look-ups.
 *
 * Free engine: MyMemory machine translation (documented public API). The tapped word is wrapped in a
 * <b> tag inside its sentence; the translation engine carries the tag over to the matching words, which
 * gives the meaning of the word in this exact sentence. English Wiktionary adds dictionary senses.
 *
 * AI engine (optional, the user's own API key): one request returns lemma, contextual meaning, other
 * meanings, a grammar note and the sentence translation.
 *
 * Offline engine (offline.js): language packs on the device translate the sentence with every word
 * tagged, which answers both the word in its sentence and the whole sentence without a connection.
 * It comes first when the reader chose it and a pack is installed, and steps in for the online
 * services when they cannot be reached.
 *
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};
  const U = LR.util;
  const MM_URL = 'https://api.mymemory.translated.net/get';
  const WIKT = 'https://en.wiktionary.org';
  // Wikimedia asks API clients to identify themselves; set LR.config.contact (config.js) to your project URL.
  const UA = 'LanguageReader/' + LR.version + ' (' + ((LR.config && LR.config.contact) || 'open-source reading app') + ')';

  /* ---------- cache ---------- */
  const memCache = new Map();
  async function cacheGet(key) {
    if (memCache.has(key)) return memCache.get(key);
    try { const v = await LR.db.get('cache', key); if (v !== undefined) { memCache.set(key, v); return v; } } catch (_) { /* ignore */ }
    return undefined;
  }
  function cachePut(key, value) {
    memCache.set(key, value);
    if (memCache.size > 4000) memCache.delete(memCache.keys().next().value);
    LR.db.put('cache', value, key).catch(() => {});
  }
  const pending = new Map();
  /** Run fn once per key even when several callers ask at the same time. */
  function once(key, fn) {
    if (pending.has(key)) return pending.get(key);
    const p = Promise.resolve().then(fn).finally(() => pending.delete(key));
    pending.set(key, p);
    return p;
  }

  function fail(code, extra) { const e = new Error(code); e.code = code; Object.assign(e, extra || {}); return e; }

  function decodeEntities(s) {
    return String(s).replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (m, g) => {
      const k = g.toLowerCase();
      if (k === 'amp') return '&'; if (k === 'lt') return '<'; if (k === 'gt') return '>';
      if (k === 'quot') return '"'; if (k === 'apos') return "'"; if (k === 'nbsp') return ' ';
      const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    });
  }

  /* ---------- MyMemory ---------- */
  const mmCode = (c) => ({ zh: 'zh-CN', nb: 'no', sr: 'sr-Cyrl-RS' }[c] || c);

  async function mmRaw(text, src, tgt) {
    const key = 'mm|' + src + '|' + tgt + '|' + text;
    const hit = await cacheGet(key);
    if (hit !== undefined) return hit;
    return once(key, async () => {
      const p = new URLSearchParams({ q: text, langpair: mmCode(src) + '|' + mmCode(tgt), mt: '1', onlyprivate: '1' });
      const email = (LR.settings.get('mmEmail') || '').trim();
      if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) p.set('de', email);
      let j;
      try { j = await U.fetchJson(MM_URL + '?' + p.toString(), { headers: { Accept: 'application/json' } }, 15000); }
      catch (e) {
        if (e.code === 'http' && (e.status === 429 || e.status === 403)) throw fail('quota');
        throw fail(e.code === 'http' ? 'service' : 'offline', { status: e.status });
      }
      const t = j && j.responseData ? j.responseData.translatedText : null;
      const status = Number(j && j.responseStatus);
      if ((j && j.quotaFinished) || /MYMEMORY WARNING|YOU USED ALL AVAILABLE FREE TRANSLATIONS/i.test(t || '') || status === 429 || status === 403) throw fail('quota');
      if (status !== 200 || typeof t !== 'string' || !t) throw fail('service', { status, detail: j && j.responseDetails });
      cachePut(key, t);
      return t;
    });
  }

  /** Plain translation of a text of any length. */
  async function mtText(text, src, tgt) {
    if (src === tgt) return text;
    const parts = LR.seg.splitBytes(text, 440);
    const out = [];
    for (const p of parts) out.push(stripTags(decodeEntities(await mmRaw(p, src, tgt))));
    return out.join(' ').replace(/\s+/g, ' ').trim();
  }

  const stripTags = (s) => s.replace(/<\s*\/?\s*b\s*>/gi, '').replace(/\s{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
  const safeSrc = (s) => s.replace(/</g, '‹').replace(/>/g, '›').replace(/&/g, '＆');

  /**
   * Translate `sentence` with the word [wStart, wEnd) marked. Returns the words the engine put inside
   * the mark (the meaning in context) and the translation without the mark.
   */
  async function mtMarked(sentence, wStart, wEnd, src, tgt) {
    const tagged = safeSrc(sentence.slice(0, wStart)) + '<b>' + safeSrc(sentence.slice(wStart, wEnd)) + '</b>' + safeSrc(sentence.slice(wEnd));
    if (LR.seg.bytes(tagged) > 480) throw fail('too-long');
    const raw = await mmRaw(tagged, src, tgt);
    const m = raw.match(/<\s*b\s*>([\s\S]*?)<\s*\/\s*b\s*>/i);
    const plain = stripTags(decodeEntities(raw));
    let inside = m ? decodeEntities(m[1]).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() : '';
    inside = inside.replace(/^[\s"'“”«»‹›(\[,.;:!?¿¡-]+|[\s"'“”«»‹›)\],.;:!?-]+$/g, '');
    // An engine that marks (nearly) the whole clause has not really aligned the word.
    if (inside && plain.length > 24 && inside.length > plain.length * 0.7) inside = '';
    return { context: inside, plain };
  }

  function tidyGloss(s, sourceWord, tgt) {
    let t = stripTags(decodeEntities(s)).trim().replace(/^["'“”«»]+|["'“”«»]+$/g, '');
    if (t.split(/\s+/).length <= 6) t = t.replace(/[.。!]+$/, '');
    // "kapı" sent on its own comes back as "Door": undo the capital (German nouns keep theirs)
    const srcLower = !!sourceWord && sourceWord[0] !== sourceWord[0].toUpperCase();
    if (tgt !== 'de' && srcLower && /^\p{Lu}\p{Ll}/u.test(t) && !/^I\b/.test(t)) t = t[0].toLowerCase() + t.slice(1);
    return t;
  }

  /* ---------- Wiktionary (English definitions of words in any language) ---------- */
  const WK_LANG = { hr: ['sh', 'hr'], sr: ['sh', 'sr'], nb: ['nb', 'no'], zh: ['zh', 'cmn'], el: ['el'], la: ['la'] };
  let wkFails = 0, wkPausedUntil = 0;

  async function wkFetch(url) {
    if (Date.now() < wkPausedUntil) throw fail('paused');
    try {
      const j = await U.fetchJson(url, { headers: { 'Api-User-Agent': UA, Accept: 'application/json' } }, 9000);
      wkFails = 0;
      return j;
    } catch (e) {
      if (e.code === 'http' && e.status === 404) { wkFails = 0; return null; }
      if (++wkFails >= 3) { wkPausedUntil = Date.now() + 10 * 60 * 1000; wkFails = 0; }
      throw e;
    }
  }

  function htmlToText(html) {
    const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    doc.querySelectorAll('style, script, .mw-ext-cite-error, sup.reference, .maintenance-line, .citation-whole, ul, ol, dl').forEach((n) => n.remove());
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  }
  function formOfLemma(html) {
    const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    const a = doc.querySelector('.form-of-definition-link a, .form-of-definition-link');
    const t = a ? (a.textContent || '').trim() : '';
    return t && t.length < 60 ? t : '';
  }

  async function wkDefinition(term, src) {
    const key = 'wk|' + src + '|' + term;
    const hit = await cacheGet(key);
    if (hit !== undefined) return hit;
    return once(key, async () => {
      const j = await wkFetch(WIKT + '/api/rest_v1/page/definition/' + encodeURIComponent(term.replace(/ /g, '_')) + '?redirect=true');
      let res = null;
      if (j && typeof j === 'object') {
        const keys = WK_LANG[src] || [src];
        const entries = [];
        for (const k of keys) if (Array.isArray(j[k])) entries.push.apply(entries, j[k]);
        if (entries.length) {
          res = { term, entries: [], lemma: '' };
          for (const en of entries.slice(0, 5)) {
            const defs = [];
            let forms = 0;
            for (const d of (en.definitions || []).slice(0, 8)) {
              const txt = htmlToText(d.definition || '');
              if (!txt) continue;
              const lemma = formOfLemma(d.definition || '');
              if (lemma) { forms++; if (!res.lemma) res.lemma = lemma; }
              defs.push(txt.length > 180 ? txt.slice(0, 177) + '…' : txt);
            }
            if (defs.length) res.entries.push({ pos: (en.partOfSpeech || '').toLowerCase(), defs, formOf: forms > 0 && forms === defs.length });
          }
          if (!res.entries.length) res = null;
        }
      }
      cachePut(key, res);
      return res;
    });
  }

  /** Which of these page titles exist on English Wiktionary (one request). */
  async function wkExisting(titles) {
    const j = await wkFetch(WIKT + '/w/api.php?action=query&format=json&formatversion=2&origin=*&titles=' + encodeURIComponent(titles.join('|')));
    const ok = new Set();
    if (j && j.query && Array.isArray(j.query.pages)) j.query.pages.forEach((p) => { if (!p.missing && !p.invalid) ok.add(p.title); });
    return ok;
  }

  function lower(word, lang) { try { return word.toLocaleLowerCase(lang); } catch (_) { return word.toLowerCase(); } }

  /**
   * Dictionary forms an inflected word might come from, most likely first.
   * Turkish piles suffixes on short stems, so its verbs get a guess of their own: cut the word at the
   * first tense marker and add -mak/-mek (kaçıyordu → kaç + mak), before trying plain shorter stems.
   */
  function stemCandidates(word, lang) {
    const out = [];
    if (lang === 'tr') {
      const m = word.match(/^(.{2,}?)(m[ae]|m)?(?:[ıiuü]yor|[ae]c[ae][kğ]|m[ıiuü]ş|[dt][ıiuü]|[ae]r|[ıiuü]r|m[ae]l[ıi]|s[ae]|[ae]bil|[ae]r[ae]k|[ıiuü]p|[ıiuü]nc[ae]|[dt][ıiuü][kğ])/);
      if (m) {
        const stem = m[1];
        const back = /[aıou][^aeıioöuü]*$/.test(stem);
        out.push(stem + (back ? 'mak' : 'mek'));
      }
    }
    const min = lang === 'tr' || lang === 'fi' || lang === 'hu' ? 2 : 3;
    for (let n = word.length - 1; n >= min && out.length < 44; n--) {
      const s = word.slice(0, n);
      out.push(s);
      if (lang === 'tr') {
        const swap = { b: 'p', c: 'ç', d: 't', 'ğ': 'k', g: 'k' }[s.slice(-1)];
        if (swap) out.push(s.slice(0, -1) + swap);
      }
    }
    return Array.from(new Set(out)).slice(0, 46);
  }

  async function dictionary(word, src) {
    if (!LR.settings.get('wiktionary')) return null;
    const base = word.replace(/[’ʼ]/g, "'");
    const tries = [base];
    const lc = lower(base, src);
    if (lc !== base) tries.push(lc);
    const ap = lc.indexOf("'");
    if (ap > 1) tries.push(lc.slice(0, ap), base.slice(0, ap)); // İsa'ya → İsa
    let found = null;
    for (const t of Array.from(new Set(tries))) { found = await wkDefinition(t, src); if (found) break; }
    if (!found && !(LR.langs.get(src) || {}).cjk && lc.length >= 4) {
      const key = 'wkstem|' + src + '|' + lc;
      let stem = await cacheGet(key);
      if (stem === undefined) {
        stem = '';
        const cands = stemCandidates(lc, src);
        const exist = await wkExisting(cands);
        let fetches = 0;
        for (const c of cands) {
          if (!exist.has(c) || fetches >= 3) continue;
          fetches++;
          const d = await wkDefinition(c, src);
          if (d) { stem = c; break; }
        }
        cachePut(key, stem);
      }
      if (stem) { found = await wkDefinition(stem, src); if (found) found = Object.assign({}, found, { approx: true }); }
    }
    if (!found) return null;
    // "geldi: past of gelmek" → also show what gelmek means
    if (found.lemma && found.entries.every((e) => e.formOf) && found.lemma !== found.term) {
      try {
        const lemmaDef = await wkDefinition(found.lemma, src);
        if (lemmaDef) return { term: found.lemma, lemma: found.lemma, form: found.entries[0].defs[0], entries: lemmaDef.entries.filter((e) => !e.formOf).concat(lemmaDef.entries.filter((e) => e.formOf)).slice(0, 4), approx: found.approx };
      } catch (_) { /* keep the form entry */ }
    }
    return { term: found.term, lemma: found.approx ? found.term : (found.lemma || ''), form: '', entries: found.entries, approx: found.approx };
  }

  /* ---------- AI engine ---------- */
  const AI_PRESETS = {
    anthropic: { label: 'Anthropic (Claude)', kind: 'anthropic', base: 'https://api.anthropic.com', model: 'claude-haiku-5-5', keyHint: 'sk-ant-…', keyUrl: 'https://platform.claude.com/' },
    openai: { label: 'OpenAI', kind: 'openai', base: 'https://api.openai.com/v1', model: 'gpt-5.6-luna', keyHint: 'sk-…', keyUrl: 'https://platform.openai.com/api-keys' },
    gemini: { label: 'Google Gemini', kind: 'openai', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.8-flash', keyHint: 'AIza…', keyUrl: 'https://aistudio.google.com/apikey' },
    openrouter: { label: 'OpenRouter', kind: 'openai', base: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-haiku-5-5', keyHint: 'sk-or-…', keyUrl: 'https://openrouter.ai/keys' },
    ollama: { label: 'Ollama (this computer)', kind: 'openai', base: 'http://localhost:11434/v1', model: 'llama3.2', keyHint: '', keyUrl: 'https://ollama.com/' },
    custom: { label: 'Other (OpenAI-compatible)', kind: 'openai', base: '', model: '', keyHint: '', keyUrl: '' }
  };
  function aiConfig() {
    const s = LR.settings;
    const preset = AI_PRESETS[s.get('aiPreset')] || AI_PRESETS.anthropic;
    return { kind: preset.kind, base: (s.get('aiBase') || preset.base || '').replace(/\/+$/, ''), model: (s.get('aiModel') || preset.model || '').trim(), key: (s.get('aiKey') || '').trim(), preset };
  }
  const aiReady = () => { const c = aiConfig(); return !!(c.base && c.model && (c.key || /localhost|127\.0\.0\.1/.test(c.base))); };

  const AI_SCHEMA = {
    type: 'object', additionalProperties: false,
    properties: {
      lemma: { type: 'string' }, pos: { type: 'string' }, context: { type: 'string' },
      meanings: { type: 'array', items: { type: 'string' } }, note: { type: 'string' }, sentence: { type: 'string' }
    },
    required: ['lemma', 'pos', 'context', 'meanings', 'note', 'sentence']
  };

  function aiPrompt(q) {
    const sl = LR.langs.get(q.src), tl = LR.langs.get(q.tgt);
    const S = sl ? sl.en : q.src, T = tl ? tl.en : q.tgt;
    const system = 'You are a careful bilingual dictionary for language learners. You answer with one JSON object and nothing else.';
    const user = [
      'Text language: ' + S + '. Explain in: ' + T + '.',
      'Sentence: ' + JSON.stringify(q.sentence),
      (q.phrase ? 'Selected phrase: ' : 'Word: ') + JSON.stringify(q.word),
      '',
      'Return a JSON object with exactly these keys:',
      '"lemma": the dictionary form of the ' + (q.phrase ? 'phrase (or the phrase itself)' : 'word') + ', in ' + S + ';',
      '"pos": its part of speech, written in ' + T + ', lower case;',
      '"context": what it means in THIS sentence, as a short ' + T + ' translation (one to six words, no explanation);',
      '"meanings": up to five other common meanings of the lemma, each a short ' + T + ' translation; leave out the one given in "context";',
      '"note": one short remark in ' + T + ' on the form used here (tense, case, suffixes, idiom), or "";',
      '"sentence": a natural ' + T + ' translation of the whole sentence.'
    ].join('\n');
    return { system, user };
  }

  function parseJsonLoose(text) {
    if (!text) throw fail('ai-format');
    let t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(t); } catch (_) { /* try to cut out the object */ }
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (_) { /* fall through */ } }
    throw fail('ai-format');
  }

  async function aiCall(system, user, schema, maxTokens) {
    const c = aiConfig();
    if (!aiReady()) throw fail('ai-setup');
    let url, headers, body;
    if (c.kind === 'anthropic') {
      url = c.base + '/v1/messages';
      headers = { 'content-type': 'application/json', 'x-api-key': c.key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' };
      body = { model: c.model, max_tokens: maxTokens || 1024, system, messages: [{ role: 'user', content: user }], output_config: { effort: 'low' } };
      if (schema) body.output_config.format = { type: 'json_schema', schema };
    } else {
      url = c.base + '/chat/completions';
      headers = { 'content-type': 'application/json' };
      if (c.key) headers.authorization = 'Bearer ' + c.key;
      body = { model: c.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
      if (schema) body.response_format = { type: 'json_object' };
    }
    let j;
    const send = async () => U.fetchJson(url, { method: 'POST', headers, body: JSON.stringify(body) }, 45000);
    try { j = await send(); }
    catch (e) {
      // Older models and compatible servers may not know the optional fields: retry once without them.
      if (e.code === 'http' && e.status === 400 && (body.output_config || body.response_format)) {
        delete body.output_config; delete body.response_format;
        try { j = await send(); } catch (e2) { throw aiError(e2); }
      } else throw aiError(e);
    }
    let text = '';
    if (c.kind === 'anthropic') text = (j && Array.isArray(j.content) ? j.content : []).filter((b) => b && b.type === 'text').map((b) => b.text).join('');
    else text = j && j.choices && j.choices[0] && j.choices[0].message ? (typeof j.choices[0].message.content === 'string' ? j.choices[0].message.content : (j.choices[0].message.content || []).map((p) => p.text || '').join('')) : '';
    if (!text) throw fail('ai-format');
    return text;
  }
  function aiError(e) {
    if (e.code !== 'http') return fail(e.code === 'timeout' ? 'timeout' : 'offline');
    const msg = e.body && (e.body.error && (e.body.error.message || e.body.error) || e.body.message) || '';
    if (e.status === 401 || e.status === 403) return fail('ai-key', { detail: String(msg).slice(0, 200) });
    if (e.status === 404) return fail('ai-model', { detail: String(msg).slice(0, 200) });
    if (e.status === 429) return fail('ai-rate', { detail: String(msg).slice(0, 200) });
    return fail('ai-error', { status: e.status, detail: String(msg).slice(0, 200) });
  }

  async function aiWord(q) {
    const c = aiConfig();
    const key = 'ai|' + c.model + '|' + q.src + '|' + q.tgt + '|' + U.hash(q.sentence) + '|' + q.wStart + '|' + q.word;
    const hit = await cacheGet(key);
    if (hit !== undefined) return hit;
    return once(key, async () => {
      const p = aiPrompt(q);
      const o = parseJsonLoose(await aiCall(p.system, p.user, AI_SCHEMA, 1024));
      const str = (v) => (typeof v === 'string' ? v.trim() : '');
      const res = {
        lemma: str(o.lemma), pos: str(o.pos), context: str(o.context), note: str(o.note), sentence: str(o.sentence),
        meanings: (Array.isArray(o.meanings) ? o.meanings : []).map(str).filter(Boolean).slice(0, 6)
      };
      if (!res.context && !res.sentence) throw fail('ai-format');
      cachePut(key, res);
      return res;
    });
  }

  async function aiTest() {
    const text = await aiCall('You answer with one JSON object and nothing else.', 'Return {"ok": true}.', null, 64);
    return /ok/i.test(text);
  }

  /* ---------- public pipeline ---------- */
  /**
   * q: {word, sentence, wStart, wEnd, src, tgt, phrase?}
   * onUpdate(result) is called every time a part of the card becomes available.
   */
  function lookupWord(q, onUpdate) {
    const res = {
      word: q.word, engine: 'free', lemma: '', pos: '', note: '',
      context: { state: 'loading', text: '', kind: '' },   // kind: context | literal
      literal: '', meanings: [], dict: null, dictState: 'loading',
      sentenceT: null, error: null, notice: null, hint: null
    };
    let dead = false;
    const emit = () => { if (!dead) onUpdate(res); };
    const engine = LR.settings.get('engine');
    const useAI = engine === 'ai' && aiReady();
    const OFF = LR.offline;
    const packs = !!(OFF && OFF.ready(q.src, q.tgt));

    const free = async () => {
      res.engine = 'free';
      const win = LR.seg.clauseWindow(q.sentence, q.wStart, q.wEnd, 230);
      const whole = win.start === 0 && win.end === q.sentence.length;
      const marked = (async () => {
        try {
          const r = await mtMarked(q.sentence.slice(win.start, win.end), q.wStart - win.start, q.wEnd - win.start, q.src, q.tgt);
          if (whole && r.plain) { res.sentenceT = r.plain; cachePut('st|' + q.src + '|' + q.tgt + '|' + q.sentence, r.plain); }
          return r;
        } catch (e) { if (e.code === 'quota' || e.code === 'offline') throw e; return null; }
      })();
      const literal = q.phrase ? Promise.resolve('') : mmRaw(q.word, q.src, q.tgt).then((t) => tidyGloss(t, q.word, q.tgt)).catch(() => '');
      try {
        const m = await marked;
        if (m && m.context) { res.context = { state: 'done', text: m.context, kind: 'context' }; emit(); }
        const lit = await literal;
        res.literal = lit;
        if (!(m && m.context)) {
          if (lit) res.context = { state: 'done', text: lit, kind: 'literal' };
          else res.context = { state: 'error', text: '', kind: '' };
        }
        if (res.literal && res.context.text && res.literal.toLowerCase() === res.context.text.toLowerCase()) res.literal = '';
        res.error = null;
      } catch (e) {
        res.context = { state: 'error', text: '', kind: '' };
        res.error = e.code || 'service';
      }
      emit();
      return res.context.state === 'done';
    };

    /** The pack on this device: one translation of the sentence answers the word and the sentence. */
    const offline = async () => {
      const before = res.engine;
      res.engine = 'offline';
      try {
        const win = q.sentence.length > 1400 ? LR.seg.clauseWindow(q.sentence, q.wStart, q.wEnd, 1400) : { start: 0, end: q.sentence.length };
        const whole = win.start === 0 && win.end === q.sentence.length;
        const an = await OFF.analyze(q.sentence.slice(win.start, win.end), q.src, q.tgt);
        if (whole && an.t) { res.sentenceT = an.t; cachePut('st|' + q.src + '|' + q.tgt + '|' + q.sentence, an.t); }
        const inCtx = tidyGloss(OFF.meaningOf(an, q.wStart - win.start, q.wEnd - win.start, q.tgt), q.word, q.tgt);
        if (inCtx) { res.context = { state: 'done', text: inCtx, kind: 'context' }; res.error = null; emit(); }
        let lit = '';
        try { lit = tidyGloss(await OFF.alone(q.word, q.src, q.tgt), q.word, q.tgt); } catch (_) { lit = ''; }
        if (!inCtx) {
          if (!lit) throw fail('service');
          res.context = { state: 'done', text: lit, kind: 'literal' }; res.error = null;
        }
        res.literal = lit && lit.toLowerCase() !== res.context.text.toLowerCase() && !q.phrase ? lit : '';
        emit();
        return true;
      } catch (e) {
        console.warn('offline look-up', e && (e.detail || e.message));
        res.engine = before;
        return false;
      }
    };

    const dict = async () => {
      if (q.phrase || q.src === 'xx' || (root.navigator && navigator.onLine === false)) { res.dictState = 'none'; emit(); return; }
      try {
        const d = await dictionary(q.word, q.src);
        res.dict = d; res.dictState = d ? 'done' : 'none';
        if (d && d.lemma && !res.lemma) res.lemma = d.lemma;
        if (d && d.entries[0] && !res.pos) res.pos = d.entries[0].pos;
      } catch (_) { res.dictState = 'none'; }
      emit();
    };

    (async () => {
      if (q.src === q.tgt) {   // reading in the translation language: only the dictionary can help
        res.context = { state: 'error', text: '', kind: '' }; res.error = 'same';
        emit();
        await dict();
        return;
      }
      if (useAI) {
        res.engine = 'ai';
        emit();
        try {
          const a = await aiWord(q);
          res.lemma = a.lemma; res.pos = a.pos; res.note = a.note; res.meanings = a.meanings;
          res.context = { state: a.context ? 'done' : 'error', text: a.context, kind: 'context' };
          if (a.sentence) { res.sentenceT = a.sentence; cachePut('st|' + q.src + '|' + q.tgt + '|' + q.sentence, a.sentence); }
          res.dictState = 'none';
          emit();
          return;
        } catch (e) {
          res.notice = e.code || 'ai-error';
          res.noticeDetail = e.detail || '';
          emit();
        }
      }
      const d = dict();
      if (engine === 'offline' && packs && await offline()) { await d; return; }
      // no pack for this language yet: the card can offer it
      if (engine === 'offline' && OFF && OFF.supported() && !packs) res.hint = 'no-pack';
      const ok = await free();
      if (!ok && packs && !dead) {
        const err = res.error;
        res.context = { state: 'loading', text: '', kind: '' }; res.error = null;
        emit();
        if (!(await offline())) { res.context = { state: 'error', text: '', kind: '' }; res.error = err || 'service'; emit(); }
      }
      await d;
    })().catch((e) => console.warn(e)).finally(() => { res.settled = true; emit(); });

    return { cancel() { dead = true; }, result: res };
  }

  /** Translation of a whole sentence (used when the reader presses "Show translation"). */
  async function translateSentence(sentence, src, tgt) {
    const key = 'st|' + src + '|' + tgt + '|' + sentence;
    const hit = await cacheGet(key);
    if (hit !== undefined) return hit;
    return once(key, async () => {
      let t = '';
      if (LR.settings.get('engine') === 'ai' && aiReady()) {
        try {
          const T = (LR.langs.get(tgt) || {}).en || tgt, S = (LR.langs.get(src) || {}).en || src;
          t = (await aiCall('You are a translator. You answer with the translation only.', 'Translate this ' + S + ' text into natural ' + T + ':\n\n' + sentence, null, 1500)).trim();
        } catch (_) { t = ''; }
      }
      const OFF = LR.offline, packs = !!(OFF && OFF.ready(src, tgt));
      if (!t && packs && LR.settings.get('engine') === 'offline') { try { t = await OFF.text(sentence, src, tgt); } catch (_) { t = ''; } }
      if (!t) {
        try { t = await mtText(sentence, src, tgt); }
        catch (e) {
          if (!packs) throw e;
          try { t = await OFF.text(sentence, src, tgt); } catch (_) { throw e; }
        }
      }
      cachePut(key, t);
      return t;
    });
  }

  async function clearCache() { memCache.clear(); await LR.db.clear('cache'); }

  LR.lookup = { word: lookupWord, sentence: translateSentence, aiTest, aiReady, aiConfig, AI_PRESETS, clearCache, _mtMarked: mtMarked, _dictionary: dictionary };
})(typeof window !== 'undefined' ? window : globalThis);
