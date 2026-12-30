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
 * Since 3.0 every answer has two parts: what a dictionary says about the base form of the word
 * (lemma.js finds it on the device: gidiyordum → gitmek), and what the word means in this sentence.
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

  /** `exact`: the word is a base form already, so no guessing of shorter stems. */
  async function dictionary(word, src, exact) {
    if (!LR.settings.get('wiktionary')) return null;
    const base = word.replace(/[’ʼ]/g, "'");
    const tries = [base];
    const lc = lower(base, src);
    if (lc !== base) tries.push(lc);
    const ap = lc.indexOf("'");
    if (ap > 1) tries.push(lc.slice(0, ap), base.slice(0, ap)); // İsa'ya → İsa
    let found = null;
    for (const t of Array.from(new Set(tries))) { found = await wkDefinition(t, src); if (found) break; }
    if (!found && !exact && !(LR.langs.get(src) || {}).cjk && lc.length >= 4) {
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

  function aiPrompt(q, base) {
    const sl = LR.langs.get(q.src), tl = LR.langs.get(q.tgt);
    const S = sl ? sl.en : q.src, T = tl ? tl.en : q.tgt;
    const system = 'You are a careful bilingual dictionary for language learners. You answer with one JSON object and nothing else.';
    // the word as written is offered on the card as a choice, but it is not a proposal of the analysis
    const forms = base && base.known ? [base.lemma].concat((base.alts || []).filter((a) => a !== base.written)).filter(Boolean).slice(0, 5) : [];
    const user = [
      'Text language: ' + S + '. Explain in: ' + T + '.',
      'Sentence: ' + JSON.stringify(q.sentence),
      (q.phrase ? 'Selected phrase: ' : 'Word: ') + JSON.stringify(q.word),
      forms.length && !q.phrase ? 'A morphological analysis proposes ' + (forms.length > 1 ? 'these dictionary forms' : 'this dictionary form') + ': ' + forms.map((f) => JSON.stringify(f)).join(', ') + '. Use the one that fits this sentence; give another only if none is right.' : null,
      '',
      'Return a JSON object with exactly these keys:',
      '"lemma": the dictionary form of the ' + (q.phrase ? 'phrase (or the phrase itself)' : 'word') + ', in ' + S + (q.phrase ? ';' : ' (verbs in the infinitive' + (q.src === 'tr' ? ' ending in -mak or -mek' : '') + ', nouns in the nominative singular, adjectives in their basic form);'),
      '"pos": its part of speech, written in ' + T + ', lower case;',
      '"meanings": what a bilingual dictionary lists for the lemma: up to five short ' + T + ' translations, the most common first, including the one that fits here;',
      '"context": what it means in THIS sentence, as a short ' + T + ' translation (one to six words, no explanation);',
      '"note": one short remark in ' + T + ' on the form used here (tense, case, suffixes, idiom), or "";',
      '"sentence": a natural ' + T + ' translation of the whole sentence.'
    ].filter((x) => x !== null).join('\n');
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

  async function aiWord(q, base) {
    const c = aiConfig();
    const key = 'ai3|' + c.model + '|' + q.src + '|' + q.tgt + '|' + U.hash(q.sentence) + '|' + q.wStart + '|' + q.word;
    const hit = await cacheGet(key);
    if (hit !== undefined) return hit;
    return once(key, async () => {
      const p = aiPrompt(q, base);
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

  /** The dictionary meanings of a base form the reader picked by hand. */
  async function aiMeanings(lemma, src, tgt) {
    const c = aiConfig();
    const key = 'aim|' + c.model + '|' + src + '|' + tgt + '|' + lemma;
    const hit = await cacheGet(key);
    if (hit !== undefined) return hit;
    return once(key, async () => {
      const S = (LR.langs.get(src) || {}).en || src, T = (LR.langs.get(tgt) || {}).en || tgt;
      const o = parseJsonLoose(await aiCall('You are a careful bilingual dictionary for language learners. You answer with one JSON object and nothing else.',
        S + ' word: ' + JSON.stringify(lemma) + '\nReturn a JSON object with the keys "pos" (its part of speech, written in ' + T + ', lower case) and "meanings" (what a bilingual dictionary lists for it: up to five short ' + T + ' translations, the most common first).',
        { type: 'object', additionalProperties: false, properties: { pos: { type: 'string' }, meanings: { type: 'array', items: { type: 'string' } } }, required: ['pos', 'meanings'] }, 400));
      const res = { pos: typeof o.pos === 'string' ? o.pos.trim() : '', meanings: (Array.isArray(o.meanings) ? o.meanings : []).map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean).slice(0, 6) };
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
   *
   * result.lemma / pos / alts   the base form (and other possible ones); result.base: loading | done
   * result.dictT                what a dictionary says for the base form: {state: loading | done | none, items: []}
   * result.context              what the word means in this sentence
   * result.dict                 the Wiktionary entry of the base form (English definitions)
   */
  function lookupWord(q, onUpdate) {
    const res = {
      word: q.word, engine: 'free', lemma: '', pos: '', note: '', alts: [], known: false, base: q.phrase ? 'done' : 'loading',
      dictT: { state: q.phrase ? 'none' : 'loading', items: [] },
      context: { state: 'loading', text: '', kind: '' },   // kind: context | literal
      dict: null, dictState: 'loading',
      sentenceT: null, error: null, notice: null, hint: null
    };
    let dead = false, glossRun = 0, dictRun = 0;
    const emit = () => { if (!dead) onUpdate(res); };
    const engine = LR.settings.get('engine');
    const useAI = engine === 'ai' && aiReady();
    const OFF = LR.offline;
    const packs = !!(OFF && OFF.ready(q.src, q.tgt));
    const prefer = engine === 'offline' && packs ? 'offline' : 'free';
    const sameWord = (a, b) => lower(String(a || ''), q.src) === lower(String(b || ''), q.src);

    /* the base form, found on the device */
    const baseP = (async () => {
      let b = null;
      if (!q.phrase && LR.lemma) { try { b = await LR.lemma.of(q); } catch (_) { b = null; } }
      if (b && b.morph) res.morph = b.morph;
      if (b && !res.lemma) { res.lemma = b.lemma; res.pos = res.pos || b.pos; res.alts = (b.alts || []).slice(); res.known = !!b.known; }
      if (!res.lemma && !q.phrase) res.lemma = q.word;
      res.base = 'done';
      emit();
      return b;
    })();

    /** The base form on its own, translated: the packs of this device or the free service. */
    async function gloss(lemma) {
      const viaPack = async () => tidyGloss(await OFF.alone(lemma, q.src, q.tgt), lemma, q.tgt);
      const viaWeb = async () => tidyGloss(await mmRaw(lemma, q.src, q.tgt), lemma, q.tgt);
      const order = !packs ? [viaWeb] : (prefer === 'offline' ? [viaPack, viaWeb] : [viaWeb, viaPack]);
      for (const f of order) { try { const g = await f(); if (g) return g; } catch (_) { /* try the other one */ } }
      return '';
    }
    async function fillDict(lemma) {
      const run = ++glossRun;
      res.dictT = { state: 'loading', items: [] };
      emit();
      let items = [];
      if (useAI && res.engine === 'ai') {
        try { const m = await aiMeanings(lemma, q.src, q.tgt); items = m.meanings; if (m.pos && run === glossRun) res.pos = m.pos; } catch (_) { items = []; }
      }
      // a dictionary on this device that explains in the reader's language: its meanings are the dictionary translations
      if (!items.length && LR.dict) {
        try { const hit = await LR.dict.lookup(lemma, q.src, q.tgt); if (hit && LR.dict.code(hit.to) === LR.dict.code(q.tgt)) items = LR.dict.brief(hit, res.pos); } catch (_) { items = []; }
      }
      if (!items.length) { const g = await gloss(lemma); if (g && !sameWord(g, lemma)) items = [g]; }
      if (run !== glossRun || dead) return;
      res.dictT = { state: items.length ? 'done' : 'none', items };
      emit();
    }

    const free = async () => {
      res.engine = 'free';
      const win = LR.seg.clauseWindow(q.sentence, q.wStart, q.wEnd, 230);
      const whole = win.start === 0 && win.end === q.sentence.length;
      try {
        let m = null;
        try {
          m = await mtMarked(q.sentence.slice(win.start, win.end), q.wStart - win.start, q.wEnd - win.start, q.src, q.tgt);
          if (whole && m.plain) { res.sentenceT = m.plain; cachePut('st|' + q.src + '|' + q.tgt + '|' + q.sentence, m.plain); }
        } catch (e) { if (e.code === 'quota' || e.code === 'offline') throw e; m = null; }
        if (m && m.context) res.context = { state: 'done', text: m.context, kind: 'context' };
        else {
          // the word could not be matched inside the sentence: the word as written, on its own
          const lit = q.phrase ? '' : await mmRaw(q.word, q.src, q.tgt).then((t) => tidyGloss(t, q.word, q.tgt)).catch(() => '');
          res.context = lit ? { state: 'done', text: lit, kind: 'literal' } : { state: 'error', text: '', kind: '' };
        }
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
        if (inCtx) res.context = { state: 'done', text: inCtx, kind: 'context' };
        else {
          let lit = '';
          try { lit = tidyGloss(await OFF.alone(q.word, q.src, q.tgt), q.word, q.tgt); } catch (_) { lit = ''; }
          if (!lit) throw fail('service');
          res.context = { state: 'done', text: lit, kind: 'literal' };
        }
        res.error = null;
        emit();
        return true;
      } catch (e) {
        console.warn('offline look-up', e && (e.detail || e.message));
        res.engine = before;
        return false;
      }
    };

    /** Wiktionary: the entry of the base form. A word the device did not recognise is looked up as written. */
    const dict = async () => {
      const run = ++dictRun;
      if (q.phrase || q.src === 'xx') { res.dictState = 'none'; emit(); return; }
      // the dictionary kept on this device comes first: no connection needed
      if (LR.dict) {
        try {
          const sure = res.known && !!res.lemma;
          let hit = await LR.dict.lookup(sure ? res.lemma : q.word, q.src, q.tgt);
          if (!hit && sure && !sameWord(res.lemma, q.word)) hit = await LR.dict.lookup(q.word, q.src, q.tgt);
          if (run !== dictRun) return;
          if (hit) {
            res.dict = { term: hit.word, lemma: '', form: '', entries: hit.entries.slice(0, 4).map((e) => ({ pos: e.pos, defs: e.defs })), offline: true, to: hit.to };
            res.dictState = 'done';
            if (hit.entries[0] && !res.pos) res.pos = hit.entries[0].pos;
            emit();
            return;
          }
        } catch (e) { console.warn('dictionary on the device', e); }
      }
      if (root.navigator && navigator.onLine === false) { res.dictState = 'none'; emit(); return; }
      try {
        const sure = res.known && !!res.lemma;
        let d = await dictionary(sure ? res.lemma : q.word, q.src, sure);
        if (!d && sure && !sameWord(res.lemma, q.word)) d = await dictionary(q.word, q.src);
        if (run !== dictRun) return;
        res.dict = d; res.dictState = d ? 'done' : 'none';
        if (d && d.entries[0] && !res.pos) res.pos = d.entries[0].pos;
        // the device had no base form for this word and the dictionary names one
        if (d && d.lemma && !res.known && !sameWord(d.lemma, res.lemma)) {
          res.lemma = d.lemma; res.known = true;
          if (!(useAI && res.engine === 'ai')) fillDict(d.lemma);
        }
      } catch (_) { if (run === dictRun) res.dictState = 'none'; }
      emit();
    };

    /** The reader chose another base form on the card. */
    function rebase(lemma) {
      lemma = String(lemma || '').trim();
      if (!lemma || q.phrase || sameWord(lemma, res.lemma)) return;
      const old = res.lemma;
      res.alts = [old].concat(res.alts.filter((x) => !sameWord(x, lemma) && !sameWord(x, old))).filter(Boolean);
      res.lemma = lemma; res.known = true; res.pos = ''; res.picked = true;
      res.dict = null; res.dictState = useAI && res.engine === 'ai' ? 'none' : 'loading';
      emit();
      fillDict(lemma);
      if (!(useAI && res.engine === 'ai')) dict();
    }

    (async () => {
      if (q.src === q.tgt) {   // reading in the translation language: only the dictionary can help
        res.context = { state: 'error', text: '', kind: '' }; res.error = 'same';
        res.dictT = { state: 'none', items: [] };
        emit();
        await baseP;
        await dict();
        return;
      }
      if (useAI) {
        res.engine = 'ai';
        emit();
        const b = await baseP;
        try {
          const a = await aiWord(q, b);
          // the readings the device proposes; the word as written is only a choice for the reader and comes last
          const forms = b && b.known ? [b.lemma].concat((b.alts || []).filter((f) => f !== b.written)) : [];
          const others = (lemma) => forms.concat(b && b.written ? [b.written] : []).filter((f) => !sameWord(f, lemma));
          if (q.src === 'tr' && forms.length) {
            // the analyzer knows the word: the AI, which reads the sentence, chooses among its readings
            const hit = forms.find((f) => sameWord(f, a.lemma));
            res.lemma = hit || b.lemma;
            res.alts = others(res.lemma);
          } else if (a.lemma) {
            res.lemma = a.lemma; res.known = true;
            res.alts = others(a.lemma);
          }
          res.pos = a.pos || res.pos; res.note = a.note;
          res.dictT = { state: a.meanings.length ? 'done' : 'none', items: a.meanings };
          res.context = { state: a.context ? 'done' : 'error', text: a.context, kind: 'context' };
          if (a.sentence) { res.sentenceT = a.sentence; cachePut('st|' + q.src + '|' + q.tgt + '|' + q.sentence, a.sentence); }
          res.dictState = 'none';
          emit();
          return;
        } catch (e) {
          res.engine = 'free';
          res.notice = e.code || 'ai-error';
          res.noticeDetail = e.detail || '';
          emit();
        }
      }
      const dT = q.phrase ? Promise.resolve() : baseP.then(() => fillDict(res.lemma || q.word));
      const d = baseP.then(dict);
      if (engine === 'offline' && packs && await offline()) { await d; await dT; return; }
      // no pack for this language yet: the card can offer it
      if (engine === 'offline' && OFF && OFF.supported() && !packs) res.hint = 'no-pack';
      const ok = await free();
      if (!ok && packs && !dead) {
        const err = res.error;
        res.context = { state: 'loading', text: '', kind: '' }; res.error = null;
        emit();
        if (!(await offline())) { res.context = { state: 'error', text: '', kind: '' }; res.error = err || 'service'; emit(); }
      }
      await d; await dT;
    })().catch((e) => console.warn(e)).finally(() => { res.settled = true; emit(); });

    return { cancel() { dead = true; }, result: res, rebase, ready: baseP };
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

  async function clearCache() { memCache.clear(); if (LR.offline && LR.offline.forget) LR.offline.forget(); await LR.db.clear('cache'); }

  LR.lookup = { word: lookupWord, sentence: translateSentence, aiTest, aiReady, aiConfig, AI_PRESETS, clearCache, _mtMarked: mtMarked, _dictionary: dictionary, _aiPrompt: aiPrompt, _tidy: tidyGloss };
})(typeof window !== 'undefined' ? window : globalThis);
