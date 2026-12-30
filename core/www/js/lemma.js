/* Language Reader — base forms (lemmas).
 *
 * A saved word is filed under the form a dictionary lists: gidiyordum → gitmek, andavano → andare,
 * Häuser → Haus. Two sources, both on the device:
 *
 *  - Turkish: a morphological analyzer (trmorph.js) reads the whole sentence and chooses among the
 *    possible analyses of the word. Verbs come out in -mak / -mek.
 *  - 27 other languages: a table "written form → base form" per language (lemma/<code>.bin), built from
 *    the simplemma word lists and stored as a minimal automaton, so that a few hundred kilobytes hold
 *    hundreds of thousands of forms. See lemma/NOTICE.txt for the sources and their licences.
 *
 * Chinese and Vietnamese words do not change; Japanese and Korean have no table here: the word itself
 * is kept (the AI engine, when in use, gives the base form).
 *
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};
  const DIR = 'lemma/';
  const TABLE = { en: 'en', it: 'it', de: 'de', fr: 'fr', es: 'es', pt: 'pt', nl: 'nl', ru: 'ru', pl: 'pl', uk: 'uk', cs: 'cs', sv: 'sv', da: 'da', nb: 'nb', fi: 'fi',
    el: 'el', hu: 'hu', ro: 'ro', bg: 'bg', hr: 'hbs', sr: 'hbs', ca: 'ca', la: 'la', ar: 'ar', he: 'he', fa: 'fa', hi: 'hi', id: 'id' };
  const FIXED = new Set(['zh', 'vi']);   // words keep one form
  const enc = new TextEncoder(), dec = new TextDecoder();

  /* ---------- the automaton ----------
   * Entry: utf8(form), 0, cut, added bytes   (base form = form without its last `cut` bytes + added bytes)
   * File: states in reverse post-order, root first; a state is a list of arcs;
   *       arc = label byte, varint v;  v = (address << 2) | (next << 1) | last
   *       address = distance of the target state from the END of the file (0: the word ends here);
   *       next    = the target is the state right after this state's last arc.                        */
  function find(fsa, form) {
    const N = fsa.length, n = form.length;
    let pos = 0;
    for (let k = 0; k <= n; k++) {
      const b = k < n ? form[k] : 0;
      if (pos >= N) return null;
      let target = -1;
      for (;;) {
        const label = fsa[pos++];
        let v = 0, sh = 0, x;
        do { x = fsa[pos++]; v |= (x & 127) << sh; sh += 7; } while (x & 128);
        if (label === b) {
          if (v & 2) {
            while (!(v & 1)) { pos++; v = 0; sh = 0; do { x = fsa[pos++]; v |= (x & 127) << sh; sh += 7; } while (x & 128); }
            target = pos;
          } else target = N - (v >>> 2);
          break;
        }
        if ((v & 1) || label > b) break;
      }
      if (target < 0) return null;
      pos = target;
    }
    const out = [];
    while (pos < N && out.length < 300) {
      const label = fsa[pos++];
      let v = 0, sh = 0, x;
      do { x = fsa[pos++]; v |= (x & 127) << sh; sh += 7; } while (x & 128);
      out.push(label);
      if (v & 2) { /* the next state follows */ } else pos = N - (v >>> 2);
    }
    return out;
  }
  /** Base form of `word` exactly as written, or null when the table does not list it. */
  function tableGet(fsa, word) {
    const form = enc.encode(word);
    if (!form.length || form.length > 250 || form.indexOf(0) >= 0) return null;
    const rule = find(fsa, form);
    if (!rule || !rule.length) return null;
    const keep = form.length - rule[0];
    if (keep < 0) return null;
    const outB = new Uint8Array(keep + rule.length - 1);
    outB.set(form.subarray(0, keep), 0);
    for (let i = 1; i < rule.length; i++) outB[keep + i - 1] = rule[i];
    try { return dec.decode(outB); } catch (_) { return null; }
  }

  /* ---------- writing conventions the tables expect ---------- */
  const HEBREW_POINTS = /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g;
  const ARABIC_MARKS = /[\u0640\u064B-\u065F\u0670]/g;
  function canon(word, lang) {
    let w = word.normalize('NFC');
    if (lang === 'he') w = w.replace(HEBREW_POINTS, '');
    else if (lang === 'ar' || lang === 'fa') w = w.replace(ARABIC_MARKS, '');
    else if (lang === 'la') w = w.normalize('NFD').replace(/[\u0304\u0306]/g, '').normalize('NFC');           // amāre → amare
    else if (lang === 'ru' || lang === 'uk' || lang === 'bg') w = w.normalize('NFD').replace(/\u0301/g, '').normalize('NFC');   // stress marks of learners' texts
    return w;
  }
  const lowerOf = (w, lang) => { try { return w.toLocaleLowerCase(lang === 'hr' || lang === 'sr' ? 'hr' : lang); } catch (_) { return w.toLowerCase(); } };
  const capital = (w, lang) => { const l = lowerOf(w, lang); const c = Array.from(l)[0] || ''; let u; try { u = c.toLocaleUpperCase(lang); } catch (_) { u = c.toUpperCase(); } return u + l.slice(c.length); };
  const isUpperFirst = (w) => { const c = Array.from(w)[0] || ''; return c !== c.toLowerCase(); };

  /** The table's answer for a word, trying the spellings a text may use. Returns the base form or null. */
  function tableLookup(fsa, word, lang) {
    const w = canon(word, lang);
    const straight = w.replace(/[’ʼ]/g, "'");
    const spellings = straight.indexOf("'") >= 0 ? [w, straight, straight.replace(/'/g, '’')] : [w];
    const tried = new Set();
    const attempt = (s) => { if (!s || tried.has(s)) return null; tried.add(s); return tableGet(fsa, s); };
    for (const s of spellings) {
      let r = attempt(s);
      if (r !== null) return r;
      // the other case: a capital at the start of a sentence, a noun typed small
      r = attempt(isUpperFirst(s) ? lowerOf(s, lang) : capital(s, lang));
      if (r !== null) return r;
      if (s.length > 1 && s === s.toUpperCase() && s !== s.toLowerCase()) { r = attempt(capital(s, lang)); if (r !== null) return r; }   // HEADLINES
    }
    // John's, l'amico: the part that carries the meaning
    const q = straight.indexOf("'");
    if (q > 0 && q < straight.length - 1) {
      const head = straight.slice(0, q), tail = straight.slice(straight.lastIndexOf("'") + 1);
      const part = /^(it|fr|ca|es|pt|ro)$/.test(lang) && tail.length > 1 ? tail : head;
      let r = attempt(part);
      if (r === null) r = attempt(lowerOf(part, lang));
      if (r !== null) return r;
    }
    return null;
  }

  /* ---------- loading ---------- */
  const loads = new Map();
  function bytes(name) {
    return fetch(DIR + name).then((r) => { if (!r.ok) throw new Error(name + ' ' + r.status); return r.arrayBuffer(); }).then((b) => new Uint8Array(b));
  }
  function table(code) {
    if (!loads.has(code)) loads.set(code, bytes(code + '.bin').catch((e) => { console.warn('lemma table', e); loads.delete(code); return null; }));
    return loads.get(code);
  }
  /* other base forms of ambiguous words (4.0): lemma/alt/<code>.bin, see tools/lemma/build-alts.py */
  const altLoads = new Map();
  function altTable(code) {
    if (!altLoads.has(code)) altLoads.set(code, bytes('alt/' + code + '.bin').catch(() => null));   // a language without such a table: nothing to offer
    return altLoads.get(code);
  }
  /** The base forms listed for a written form (lower case), in the order of the table. */
  function altGet(fsa, wordLower) {
    const form = enc.encode(wordLower), out = [];
    if (!form.length || form.length > 240) return out;
    const key = new Uint8Array(form.length + 2);
    key.set(form, 0); key[form.length] = 1;
    for (let i = 0; i < 4; i++) {
      let cap = false, rule;
      key[form.length + 1] = 48 + i; rule = find(fsa, key);
      if (!rule || !rule.length) { key[form.length + 1] = 65 + i; rule = find(fsa, key); cap = true; }
      if (!rule || !rule.length) break;
      const keep = form.length - rule[0];
      if (keep < 0) continue;
      const outB = new Uint8Array(keep + rule.length - 1);
      outB.set(form.subarray(0, keep), 0);
      for (let k = 1; k < rule.length; k++) outB[keep + k - 1] = rule[k];
      let w; try { w = dec.decode(outB); } catch (_) { continue; }
      if (cap) { const c = Array.from(w)[0] || ''; w = c.toUpperCase() + w.slice(c.length); }
      out.push(w);
    }
    return out;
  }
  /**
   * The word as written, as one more choice after the other base forms (a table can be wrong, and "letto" may be the bed).
   * Returns '' when there is nothing to add: the word is the base form already, or it holds an apostrophe.
   * A capital that may only be the start of a sentence is written small; German keeps its capitals, and so does
   * a word whose base form has one (Türkler: Türk).
   */
  function writtenForm(word, lang, lemma) {
    let w = canon(word, lang).replace(/[’ʼ]/g, "'");
    if (lang === 'tr') { const q = w.indexOf("'"); if (q > 0) w = w.slice(0, q); }      // İstanbul'a: the name before the apostrophe
    else if (w.indexOf("'") >= 0) return '';
    if (!w || w === lemma) return '';
    if (isUpperFirst(w) && lang !== 'de' && !(lemma && isUpperFirst(lemma))) w = lowerOf(w, lang);
    return w === lemma ? '' : w;
  }
  /** The other base forms without the chosen one and without doubles, the word as written last. */
  function withWritten(alts, written, lemma) {
    const out = [];
    const push = (a) => { if (a && a !== lemma && out.indexOf(a) < 0) out.push(a); };
    alts.forEach(push);
    push(written);
    return out;
  }

  let trLoad = null;
  function turkish() {
    if (!trLoad) {
      trLoad = (async () => {
        const [graph, lex, model] = await Promise.all([
          fetch(DIR + 'tr-graph.json').then((r) => r.json()),
          fetch(DIR + 'tr-lex.json').then((r) => r.json()),
          bytes('tr-model.bin').catch(() => null)
        ]);
        return LR.trMorph.create(graph, { items: lex.items, stems: new Map(Object.entries(lex.stems)) }, model);
      })().catch((e) => { console.warn('turkish analyzer', e); trLoad = null; return null; });
    }
    return trLoad;
  }

  const has = (lang) => lang === 'tr' || !!TABLE[lang];
  /** Start loading what a language needs (a book in that language was opened). */
  function warm(lang) { if (lang === 'tr') turkish(); else if (TABLE[lang]) { table(TABLE[lang]); altTable(TABLE[lang]); } }

  const POS = { Noun: 'noun', Verb: 'verb', Adjective: 'adjective', Adverb: 'adverb', Pronoun: 'pronoun', Numeral: 'numeral', Conjunction: 'conjunction',
    PostPositive: 'postposition', Interjection: 'interjection', Determiner: 'determiner', Question: 'particle', Duplicator: 'interjection' };

  /**
   * q: {word, sentence?, wStart?, wEnd?, src}
   * Resolves to {lemma, pos, known, alts, written, src}: `known` tells whether the device recognised the word;
   * when it did not, lemma is the word as written. `alts` are other base forms the word could have; the last
   * of them is the word as written (`written`, '' when it is not offered), which is a choice for the reader,
   * not a reading the device proposes.
   */
  async function of(q) {
    const word = String(q.word || '').trim(), lang = q.src;
    const none = { lemma: word, pos: '', known: false, alts: [], written: '', src: '' };
    if (!word || /\s/.test(word)) return none;
    if (FIXED.has(lang)) return { lemma: word, pos: '', known: true, alts: [], written: '', src: 'fixed' };
    if (lang === 'tr') {
      const m = await turkish();
      if (!m) return none;
      let s = q.sentence, a = q.wStart, z = q.wEnd;
      if (typeof s !== 'string' || !(a >= 0) || !(z > a) || s.slice(a, z) !== word) { s = word; a = 0; z = word.length; }
      let r;
      try { r = m.lemmaAt(s, a, z); } catch (e) { console.warn('turkish analyzer', e); return none; }
      if (!r.known) return { lemma: r.lemma, pos: POS[r.pos] || '', known: false, alts: [], written: '', src: 'tr', morph: null };
      const others = (r.alts || []).slice(0, 5), w = writtenForm(word, lang, r.lemma), listed = others.indexOf(w) >= 0;
      return { lemma: r.lemma, pos: POS[r.pos] || '', known: true, alts: withWritten(others, w, r.lemma), written: listed ? '' : w, src: 'tr', morph: r.morph || null };
    }
    const code = TABLE[lang];
    if (!code) return none;
    const fsa = await table(code);
    if (!fsa) return none;
    let lemma = tableLookup(fsa, word, lang);
    // other base forms the word can have ("stato": essere, stare, stato), then the word as written
    let alts = [];
    const alt = await altTable(code);
    if (alt) {
      const w = canon(word, lang).replace(/[’ʼ]/g, "'");
      alts = altGet(alt, lowerOf(w, lang));
      const q = w.indexOf("'");
      if (!alts.length && q > 0 && q < w.length - 1) { const tail = w.slice(w.lastIndexOf("'") + 1), head = w.slice(0, q); alts = altGet(alt, lowerOf(/^(it|fr|ca|es|pt|ro)$/.test(lang) && tail.length > 1 ? tail : head, lang)); }
    }
    // the same letters with the other first letter: "Essen" (meal) and "essen" (to eat), "Porta" at the start of a sentence
    const cw = canon(word, lang);
    if (cw.indexOf("'") < 0 && cw.indexOf('’') < 0) {
      const other = isUpperFirst(cw) ? tableGet(fsa, lowerOf(cw, lang)) : (lang === 'de' ? tableGet(fsa, capital(cw, lang)) : null);
      if (other !== null && other !== lemma && lemma !== null) alts.unshift(other);
    }
    if (lemma === null) {
      if (!alts.length) return none;
      lemma = alts[0];                                  // the main table does not know the word, the other lists do
    }
    // the word as written: where the lists have it as a dictionary word it stands among the others, otherwise it is added last
    const w = writtenForm(word, lang, lemma), listed = alts.indexOf(w) >= 0;
    return { lemma, pos: '', known: true, alts: withWritten(alts.slice(0, listed ? 5 : 4), w, lemma), written: listed ? '' : w, src: 'table' };
  }

  LR.lemma = { of, has, warm, _altGet: altGet, _find: find, _tableGet: tableGet, _tableLookup: tableLookup, _canon: canon };
  if (typeof module !== 'undefined' && module.exports) module.exports = LR.lemma;
})(typeof window !== 'undefined' ? window : globalThis);
