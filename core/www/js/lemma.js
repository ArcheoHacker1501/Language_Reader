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
  function warm(lang) { if (lang === 'tr') turkish(); else if (TABLE[lang]) table(TABLE[lang]); }

  const POS = { Noun: 'noun', Verb: 'verb', Adjective: 'adjective', Adverb: 'adverb', Pronoun: 'pronoun', Numeral: 'numeral', Conjunction: 'conjunction',
    PostPositive: 'postposition', Interjection: 'interjection', Determiner: 'determiner', Question: 'particle', Duplicator: 'interjection' };

  /**
   * q: {word, sentence?, wStart?, wEnd?, src}
   * Resolves to {lemma, pos, known, alts, src}: `known` tells whether the device recognised the word;
   * when it did not, lemma is the word as written. `alts` are other base forms the word could have.
   */
  async function of(q) {
    const word = String(q.word || '').trim(), lang = q.src;
    const none = { lemma: word, pos: '', known: false, alts: [], src: '' };
    if (!word || /\s/.test(word)) return none;
    if (FIXED.has(lang)) return { lemma: word, pos: '', known: true, alts: [], src: 'fixed' };
    if (lang === 'tr') {
      const m = await turkish();
      if (!m) return none;
      let s = q.sentence, a = q.wStart, z = q.wEnd;
      if (typeof s !== 'string' || !(a >= 0) || !(z > a) || s.slice(a, z) !== word) { s = word; a = 0; z = word.length; }
      let r;
      try { r = m.lemmaAt(s, a, z); } catch (e) { console.warn('turkish analyzer', e); return none; }
      return { lemma: r.lemma, pos: POS[r.pos] || '', known: !!r.known, alts: r.alts || [], src: 'tr' };
    }
    const code = TABLE[lang];
    if (!code) return none;
    const fsa = await table(code);
    if (!fsa) return none;
    const lemma = tableLookup(fsa, word, lang);
    if (lemma === null) return none;
    return { lemma, pos: '', known: true, alts: [], src: 'table' };
  }

  LR.lemma = { of, has, warm, _find: find, _tableGet: tableGet, _tableLookup: tableLookup, _canon: canon };
  if (typeof module !== 'undefined' && module.exports) module.exports = LR.lemma;
})(typeof window !== 'undefined' ? window : globalThis);
