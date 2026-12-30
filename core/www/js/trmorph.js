/* Language Reader — Turkish morphological analysis.
 *
 * A JavaScript port of the analysis core of Zemberek-NLP (Ahmet A. Akın, Mehmet D. Akın; Apache-2.0),
 * following its Python port zemberek-python: the rule-based analyzer (search over the morphotactics
 * graph), the surface generation of suffix templates, the conditions of the graph and the averaged
 * perceptron that chooses among the analyses of a word by looking at the words around it.
 * The graph, the root lexicon with its stem forms and the weights are data files exported from
 * Zemberek (lemma/tr-graph.json, tr-lex.json, tr-model.bin); see lemma/NOTICE.txt.
 * On the same word lists and sentences this port gives the analyses and the choices of zemberek-python
 * (tools/lemma/README.md tells how that was checked).
 *
 * On top of that, lemmaAt() turns the chosen analysis into the base form a learner looks up:
 * a few rules for cases where the old model is known to stumble (yedi after an object is "yemek",
 * "hasta" is not has + ta), dictionary words built with endings (yaşlı, balıkçı, güzelleşmek) and the
 * spelling of the text itself.
 *
 * Licensed under GPL-3.0-or-later (this file); the ported algorithms and the data are Apache-2.0. */
(function (root) {
  'use strict';

  const VOWELS = 'aeıioöuüâîû', FRONTAL = 'eiöüîû', ROUNDED = 'oöuüû', VOICELESS = 'çfhkpsşt', STOPS = 'çkpt';
  const LETTERS = 'abcçdefgğhıijklmnoöprsştuüvyzxwqâîû';
  const isVowel = (c) => VOWELS.indexOf(c) >= 0;
  const DEVOICE = { b: 'p', c: 'ç', d: 't', g: 'k', 'ğ': 'k' };
  const CIRC = { 'â': 'a', 'î': 'i', 'û': 'u' };

  /** Lower case the Turkish way (I → ı, İ → i). */
  function trLower(s) { return s.replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase(); }
  function normalize(word) {
    let s = trLower(word).replace(/[âîû]/g, (c) => CIRC[c]);
    const noDot = s.replace(/\./g, '');
    s = noDot.length ? noDot : s;
    return s.replace(/[′´`’‘]/g, "'");
  }

  function create(graph, lex, weights) {
    const PA = {};
    graph.pattr.forEach((n, i) => { PA[n] = 1 << i; });
    const RA = {};
    graph.rattr.forEach((n, i) => { RA[n] = i; });
    const { LastLetterVowel: LLV, LastLetterConsonant: LLC, LastVowelFrontal: LVF, LastVowelBack: LVB, LastVowelRounded: LVR,
      LastVowelUnrounded: LVU, LastLetterVoiceless: LLVL, LastLetterVoiced: LLVO, LastLetterVoicelessStop: LLVS,
      FirstLetterVowel: FLV, FirstLetterConsonant: FLC, HasNoVowel: NOV, ExpectsVowel: EV, ExpectsConsonant: EC, CannotTerminate: CNT } = PA;
    const states = graph.states, trans = graph.trans, morphemes = graph.morphemes;
    const NOM = graph.special.nom, PNON = graph.special.pnon, P3SG = graph.special.p3sg;
    const items = lex.items, stems = lex.stems;
    const DUMMY = RA.Dummy;

    /* ---- suffix templates ---- */
    const T_LETTER = 0, T_A = 1, T_I = 2, T_APPEND = 3, T_DEVOICE = 4, T_LAST_VOICED = 5, T_LAST_NOT_VOICED = 6;
    function tokenize(tpl) {
      const out = [];
      for (let p = 0; p < tpl.length;) {
        const c = tpl[p++], n = p < tpl.length ? tpl[p] : '\u0000';
        if (c === '!') { p++; out.push([T_LAST_NOT_VOICED, n]); }
        else if (c === '+') { p++; out.push(n === 'I' ? [T_I, ''] : n === 'A' ? [T_A, ''] : [T_APPEND, n]); }
        else if (c === '>') { p++; out.push([T_DEVOICE, n]); }
        else if (c === 'A') out.push([T_A, '']);
        else if (c === 'I') out.push([T_I, '']);
        else if (c === '~') { p++; out.push([T_LAST_VOICED, n]); }
        else out.push([T_LETTER, c]);
      }
      return out;
    }
    trans.forEach((t) => { t.tok = tokenize(t.tpl || ''); t.cache = new Map(); });

    function attrsOf(seq, pred) {
      if (!seq) return pred;
      let a = 0, hasVowel = false, lastVowel = '';
      for (let i = seq.length - 1; i >= 0; i--) if (isVowel(seq[i])) { hasVowel = true; lastVowel = seq[i]; break; }
      const last = seq[seq.length - 1];
      if (hasVowel) {
        a |= isVowel(last) ? LLV : LLC;
        a |= FRONTAL.indexOf(lastVowel) >= 0 ? LVF : LVB;
        a |= ROUNDED.indexOf(lastVowel) >= 0 ? LVR : LVU;
        a |= isVowel(seq[0]) ? FLV : FLC;
      } else {
        a = (pred | LLC | FLC | NOV) & ~LLV & ~EC;
      }
      if (VOICELESS.indexOf(last) >= 0) { a |= LLVL; if (STOPS.indexOf(last) >= 0) a |= LLVS; }
      else a |= LLVO;
      return a;
    }

    /** The letters a suffix takes after a stem with these attributes; null when it cannot be formed. */
    function surfaceOf(t, pa) {
      const hit = t.cache.get(pa);
      if (hit !== undefined) return hit;
      let sb = '', ok = true;
      const tok = t.tok;
      for (let i = 0; i < tok.length && ok; i++) {
        const a = attrsOf(sb, pa), ty = tok[i][0];
        if (ty === T_LETTER) sb += tok[i][1];
        else if (ty === T_A) {
          if (i !== 0 || !(pa & LLV)) { if (a & LVB) sb += 'a'; else if (a & LVF) sb += 'e'; else ok = false; }
        } else if (ty === T_I) {
          if (i !== 0 || !(pa & LLV)) {
            if ((a & LVF) && (a & LVU)) sb += 'i';
            else if ((a & LVB) && (a & LVU)) sb += 'ı';
            else if ((a & LVB) && (a & LVR)) sb += 'u';
            else if ((a & LVF) && (a & LVR)) sb += 'ü';
            else ok = false;
          }
        } else if (ty === T_APPEND) { if (a & LLV) sb += tok[i][1]; }
        else if (ty === T_DEVOICE) { let ld = tok[i][1]; if (a & LLVL) ld = DEVOICE[ld] || ld; sb += ld; }
        else sb += tok[i][1];
      }
      const res = ok ? sb : null;
      t.cache.set(pa, res);
      return res;
    }

    /* ---- conditions ---- */
    const has = (arr, v) => arr.indexOf(v) >= 0;
    /* states are compared by their id (states[s].e): a few different states share one */
    function prevState(p) { return p.tr.length < 2 ? -1 : states[p.tr[p.tr.length - 2].s].e; }
    function accept(c, p) {
      switch (c.t) {
        case 'and': for (let i = 0; i < c.c.length; i++) if (!accept(c.c[i], p)) return false; return true;
        case 'or': for (let i = 0; i < c.c.length; i++) if (accept(c.c[i], p)) return true; return c.c.length === 0;
        case 'not': return !accept(c.c, p);
        case 'pa': return !!(p.pa & (1 << c.a));
        case 'ra': return has(p.item.a, c.a);
        case 'cgca': for (let i = p.tr.length - 1; i >= 1; i--) { const s = p.tr[i].s; if (has(c.s, states[s].e)) return true; if (states[s].d) return false; } return false;
        case 'dia': return has(c.i, p.itemIdx);
        case 'din': return !has(c.i, p.itemIdx);
        case 'di': return c.i >= 0 && p.itemIdx === c.i;
        case 'ldi': for (let i = p.tr.length - 1; i >= 1; i--) { const s = p.tr[i].s; if (states[s].d) return states[s].e === c.s; } return false;
        case 'ldia': for (let i = p.tr.length - 1; i >= 1; i--) { const s = p.tr[i].s; if (states[s].d) return has(c.s, states[s].e); } return false;
        case 'hass': return p.surf;
        case 'pmi': { const s = p.tr.length < 2 ? -1 : p.tr[p.tr.length - 2].s; return s >= 0 && states[s].m === c.m; }
        case 'pmia': { const s = p.tr.length < 2 ? -1 : p.tr[p.tr.length - 2].s; return s >= 0 && has(c.m, states[s].m); }
        case 'tail': return p.tail.length !== 0;
        case 'cm': for (let i = 0; i < p.tr.length; i++) if (has(c.m, states[p.tr[i].s].m)) return true; return false;
        case 'psi': return prevState(p) === c.s;
        case 'psin': return prevState(p) !== c.s;
        case 'psia': { const s = prevState(p); return s >= 0 && has(c.s, s); }
        case 'rsi': return p.tr[0].x === c.x;
        case 'rsia': return has(c.x, p.tr[0].x);
        case 'pgc': case 'pgcm': {
          let li = p.tr.length - 1;
          while (!states[p.tr[li].s].d) { if (li === 0) return false; li--; }
          for (let i = li - 1; i > 0; i--) {
            const s = p.tr[i].s;
            if (c.t === 'pgc' ? has(c.s, states[s].e) : has(c.m, states[s].m)) return true;
            if (states[s].d) return false;
          }
          return false;
        }
        case 'hts': {
          const f = p.tr, m = c.m;
          if (f.length < m.length) return false;
          let i = 0, j = f.length - m.length;
          if (i >= m.length) return true;
          while (j < f.length && m[i] === states[f[j].s].m) { i++; j++; if (i >= m.length) return true; }
          return false;
        }
        case 'cms': {
          const f = p.tr, m = c.m;
          if (f.length < m.length) return false;
          let k = 0;
          for (let i = 0; i < f.length; i++) { if (states[f[i].s].m === m[k]) { k++; if (k === m.length) return true; } else k = 0; }
          return false;
        }
        case 'nsad': for (let i = p.tr.length - 1; i >= 1; i--) { if (states[p.tr[i].s].d) return true; if (p.tr[i].x.length) return false; } return true;
        case 'spi': return p.item.spos === c.p;
        default: throw new Error('unknown condition ' + c.t);
      }
    }

    /* ---- search ---- */
    function step(p, t, x, pa) {
      const s = t.to;
      return { tail: p.tail.slice(x.length), state: s, tr: p.tr.concat([{ x, s }]), pa, item: p.item, itemIdx: p.itemIdx,
        surf: p.surf || x.length !== 0, deriv: p.deriv || !!states[s].d };
    }
    function advance(p, out) {
      const o = states[p.state].o;
      for (let k = 0; k < o.length; k++) {
        const t = trans[o[k]], hasSurface = t.tok.length > 0;
        if (!p.tail.length && hasSurface) continue;
        const x = surfaceOf(t, p.pa);
        if (x === null || !p.tail.startsWith(x)) continue;
        if (t.c && !accept(t.c, p)) continue;
        if (!hasSurface) { out.push(step(p, t, '', p.pa)); continue; }
        let a = p.tail === x ? p.pa : attrsOf(x, p.pa);
        a &= ~CNT;
        const last = t.tok[t.tok.length - 1][0];
        if (last === T_LAST_VOICED) a |= EC;
        else if (last === T_LAST_NOT_VOICED) a |= EV | CNT;
        out.push(step(p, t, x, a));
      }
    }

    function toAnalysis(p) {
      const ms = [];
      for (let i = 0; i < p.tr.length; i++) {
        const m = states[p.tr[i].s].m;
        if (m !== NOM && m !== PNON) ms.push({ m, x: p.tr[i].x });
      }
      const bounds = [0];
      for (let i = 0; i < ms.length; i++) if (morphemes[ms[i].m].d) bounds.push(i);
      let it = p.item, idx = p.itemIdx;
      if (has(it.a, DUMMY) && it.ref >= 0) { idx = it.ref; it = items[idx]; }
      const a = { item: it, itemIdx: idx, ms, bounds, stem: ms.length ? ms[0].x : p.tr[0].x };
      a.key = it.id + ' ' + ms.map((d) => d.x + ':' + morphemes[d.m].id).join(' ');
      return a;
    }

    /** Every analysis of an already normalized word. opts.item(itemObject) may exclude dictionary items. */
    function analyzeRaw(inp, opts) {
      let paths = [];
      const keep = opts && opts.item;
      for (let i = 1; i <= inp.length; i++) {
        const list = stems.get(inp.slice(0, i));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const idx = list[k][0], it = items[idx];
          if (keep && !keep(it)) continue;
          const x = inp.slice(0, i);
          paths.push({ tail: inp.slice(i), state: list[k][2], tr: [{ x, s: list[k][2] }], pa: list[k][1], item: it, itemIdx: idx, surf: false, deriv: false });
        }
      }
      const result = [];
      let guard = 0;
      while (paths.length && guard++ < 200) {
        const next = [];
        for (let i = 0; i < paths.length; i++) {
          const p = paths[i];
          if (!p.tail.length && states[p.state].t && !(p.pa & CNT)) { result.push(p); continue; }
          advance(p, next);
        }
        paths = next;
      }
      return result.map(toAnalysis);
    }

    function analyze(word, opts) {
      let s = normalize(word);
      if (!s.length) return [];
      const q = s.indexOf("'");
      if (q >= 0) {
        if (!(q > 0 && q !== s.length - 1)) return [];
        const stem = s.slice(0, q).replace(/[^abcçdefgğhıijklmnoöprsştuüvyzxwqâîû.\-]/g, '?');
        return analyzeRaw(s.replace(/'/g, ''), opts).filter((a) => a.item.pos === 'Noun' && (a.ms.some((d) => d.m === P3SG) || a.stem === stem));
      }
      return analyzeRaw(s, opts);
    }

    /* ---- choosing among analyses (averaged perceptron over word trigrams) ---- */
    let model = null;
    if (weights) {
      const dv = new DataView(weights.buffer || weights, weights.byteOffset || 0, weights.byteLength);
      let o = 0;
      const i32 = () => { const v = dv.getInt32(o, false); o += 4; return v; };
      if (i32() !== -889274641) throw new Error('bad weights file');
      const n = i32(), data = new Int32Array(n);
      for (let i = 0; i < n; i++) data[i] = i32();
      const levels = [], lc = i32();
      for (let l = 0; l < lc; l++) {
        const keyAmount = i32(), bucketAmount = i32();
        const seeds = new Uint8Array(dv.buffer, dv.byteOffset + o, bucketAmount); o += bucketAmount;
        const fc = i32(), failed = new Int32Array(fc);
        for (let j = 0; j < fc; j++) failed[j] = i32();
        levels.push({ keyAmount, bucketAmount, seeds, failed });
      }
      const f32 = new Float32Array(1), b32 = new Int32Array(f32.buffer);
      const hashStr = (s, seed) => { let d = seed > 0 ? seed : -2128831035; for (let i = 0; i < s.length; i++) d = Math.imul(d ^ s.charCodeAt(i), 16777619); return d & 0x7fffffff; };
      const index = (s) => {
        const h0 = hashStr(s, -1);
        for (let i = 0; i < levels.length; i++) {
          const seed = levels[i].seeds[h0 % levels[i].bucketAmount];
          if (seed !== 0) return i === 0 ? hashStr(s, seed) % levels[0].keyAmount : levels[i - 1].failed[hashStr(s, seed) % levels[i].keyAmount];
        }
        return -1;
      };
      model = (s) => {
        const ix = index(s);
        if (ix < 0) return 0;
        let h = 0;
        for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
        if ((h & 0x7ffffff) !== data[ix * 2]) return 0;
        b32[0] = data[ix * 2 + 1];
        return f32[0];
      };
    }

    const UNKNOWN_ITEM = { id: 'UNK_Unk_Unk', lemma: 'UNK', pos: 'Unknown', spos: 'UnknownSec', a: [], ref: -1 };
    function unknown(inp) { return { item: UNKNOWN_ITEM, itemIdx: -1, ms: [{ m: -1, x: inp }], bounds: [0], stem: inp, key: 'UNK_Unk_Unk ' + inp + ':Unknown', unknown: true }; }
    const mid = (m) => (m < 0 ? 'Unknown' : morphemes[m].id);
    /** Lemma and the lexical form of each derivation group, as the perceptron sees a word. */
    function wordData(a, pyCompat) {
      if (a.wd && a.wdPy === !!pyCompat) return a.wd;
      const sp = a.item.spos === 'None_' ? '' : a.item.spos;
      const igs = [];
      for (let g = 0; g < a.bounds.length; g++) {
        const gi = pyCompat ? 0 : g;
        const end = gi === a.bounds.length - 1 ? a.ms.length : a.bounds[gi + 1];
        let s = '';
        for (let i = a.bounds[gi]; i < end; i++) s += mid(a.ms[i].m);
        igs.push(g === 0 ? sp + s : s);
      }
      a.wd = { lemma: a.item.lemma, igs, last: igs[igs.length - 1], joined: igs.join('+') };
      a.wdPy = !!pyCompat;
      return a.wd;
    }
    const fr = Math.fround;
    function trigramScore(a1, a2, a3, py) {
      const w1 = wordData(a1, py), w2 = wordData(a2, py), w3 = wordData(a3, py);
      const r1 = w1.lemma, r2 = w2.lemma, r3 = w3.lemma, ig2 = w2.joined, ig3 = w3.joined;
      const r2Ig2 = r2 + '+' + ig2, r3Ig3 = r3 + '+' + ig3;
      const feats = new Map();
      const add = (k) => feats.set(k, (feats.get(k) || 0) + 1);
      add('2:' + r1 + ig2 + r3Ig3); add('3:' + r2Ig2 + '-' + r3Ig3); add('4:' + r3Ig3);
      add('9:' + r2 + '-' + r3); add('10:' + r3); add('10b:' + r2); add('10c:' + r1);
      for (const ig of w3.igs) { add('15:' + w1.last + '-' + w2.last + '-' + ig); add('17:' + w2.last + ig); }
      w3.igs.forEach((ig, k) => add('20:' + k + '-' + ig));
      add('22:' + a3.bounds.length);
      let score = 0;
      feats.forEach((n, k) => { score = fr(score + fr(model(k) * n)); });
      return score;
    }
    const BEGIN = unknown('<s>'), END = unknown('</s>');
    /** lists: for each word of a sentence, its analyses (may be empty). Returns the chosen analysis for each word. */
    function disambiguate(lists, words, py) {
      if (!model || !lists.length) return lists.map((l) => l[0] || null);
      let cur = [{ prev: BEGIN, current: BEGIN, previous: null, score: 0 }];
      lists.forEach((list, wi) => {
        const analyses = list.length ? list : [unknown(words ? words[wi] : '?')];
        const next = [], seen = new Map();
        for (const an of analyses) {
          for (const h of cur) {
            const sc = fr(h.score + trigramScore(h.prev, h.current, an, py));
            const k = h.current.key + '\u0001' + an.key;
            const at = seen.get(k);
            if (at === undefined) { seen.set(k, next.length); next.push({ prev: h.current, current: an, previous: h, score: sc }); }
            else if (sc > next[at].score) next[at] = { prev: h.current, current: an, previous: h, score: sc };
          }
        }
        cur = next;
      });
      let best = null;
      for (const h of cur) { h.score = fr(h.score + trigramScore(h.prev, h.current, END, py)); if (!best || h.score > best.score) best = h; }
      const out = [];
      while (best.previous) { out.push(best.current); best = best.previous; }
      return out.reverse();
    }

    /* ---- from a sentence to the base form of one of its words ---- */
    const TOKEN = /[0-9]+(?:[.,:][0-9]+)*(?:['’][\p{L}]+)?|[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)?|\.{2,}|\S/gu;
    function tokens(sentence) {
      const out = []; let m; TOKEN.lastIndex = 0;
      while ((m = TOKEN.exec(sentence))) out.push({ t: m[0], s: m.index, e: m.index + m[0].length });
      return out;
    }
    const isUpper = (c) => !!c && (c === 'İ' || (c !== c.toLowerCase() && c !== 'ı'));
    const cache = new Map();
    /**
     * The analyses worth considering for a word as written.
     *  - a word written in lower case is not a proper name or an abbreviation;
     *  - a proper name takes its endings after an apostrophe, so without one a reading "name + ending" gives way to ordinary words.
     */
    function candidates(tok) {
      let list = cache.get(tok);
      if (list) return list;
      const all = analyze(tok);
      list = all;
      if (all.length > 1) {
        const up = isUpper(tok.charAt(0)), allUp = up && tok === tok.toUpperCase() && tok.length > 1, apo = /['’]/.test(tok);
        const len = normalize(tok).length;
        const keep = all.filter((a) => {
          const sp = a.item.spos;
          if (sp === 'Abbreviation') return allUp;
          if (sp === 'ProperNoun') return up && (apo || a.stem.length === len);
          return true;
        });
        if (keep.length) list = keep;
      }
      if (cache.size > 4000) cache.clear();
      cache.set(tok, list);
      return list;
    }
    // endings that make a new dictionary word (voice, -lI, -sIz, -lIk, -CI ...); participles, verbal nouns and converbs do not
    const LEXICAL = new Set(['Pass', 'Caus', 'Recip', 'Reflex', 'Become', 'Acquire', 'With', 'Without', 'Ness', 'Agt', 'Dim', 'Ly', 'Related', 'Rel', 'JustLike', 'Zero']);
    /** If the chosen reading builds a word that the dictionary lists by itself (hız+lı = hızlı, yuvarla+n = yuvarlanmak), prefer that entry. */
    function lexicalized(best, list) {
      let pick = best;
      for (const a of list) {
        if (a === best || a.stem.length <= pick.stem.length || stripCirc(trLower(a.item.root || '')) !== a.stem) continue;
        let surf = '', j = 0;
        while (j < best.ms.length && surf.length < a.stem.length) surf += best.ms[j++].x;
        while (j < best.ms.length && best.ms[j].x === '' && best.ms[j - 1].m !== a.ms[0].m) j++;
        if (surf !== a.stem || j < 2 || best.ms[j - 1].m !== a.ms[0].m) continue;
        let wordBuilding = true;
        for (let k = 1; k < j && wordBuilding; k++) wordBuilding = !morphemes[best.ms[k].m].d || LEXICAL.has(morphemes[best.ms[k].m].id);
        if (!wordBuilding) continue;
        if (best.ms.length - j !== a.ms.length - 1) continue;
        let same = true;
        for (let k = 1; k < a.ms.length && same; k++) same = a.ms[k].m === best.ms[j + k - 1].m && a.ms[k].x === best.ms[j + k - 1].x;
        if (same) pick = a;
      }
      return pick;
    }
    const mname = (d) => morphemes[d.m].id;
    const POSM = new Set(['Noun', 'Adj', 'Verb', 'Adv', 'Postp', 'Pron', 'Interj', 'Punc', 'Num', 'Conj', 'Det', 'Ques', 'Dup']);
    const NOMINAL = new Set(['A3pl', 'P1sg', 'P2sg', 'P3sg', 'P1pl', 'P2pl', 'P3pl', 'Dat', 'Loc', 'Abl', 'Acc', 'Gen', 'Ins', 'Equ']);
    const CASES = new Set(['Dat', 'Loc', 'Abl', 'Acc', 'Gen', 'Ins', 'Equ']);
    const TENSE = new Set(['Past', 'Narr', 'Aor', 'Prog1', 'Prog2', 'Fut']);
    // endings after which the result is a dictionary word of its own: yaş-lı, ses-siz, güzel-lik, balık-çı, güzel-leş-mek, sessiz-ce
    const DERIVED = new Set(['With', 'Without', 'Ness', 'Agt', 'Become', 'Acquire', 'Related', 'JustLike', 'Ly']);
    const BEFORE_NOUN = new Set(['bir', 'bu', 'şu', 'o', 'her', 'hiçbir', 'birkaç', 'bazı', 'birçok', 'tüm', 'bütün', 'hangi', 'kaç', 'iki', 'üç', 'dört', 'beş',
      'altı', 'yedi', 'sekiz', 'dokuz', 'on', 'yüz', 'bin', 'çok', 'az', 'en', 'daha', 'ne', 'öyle', 'böyle', 'şöyle']);
    const bare = (a, len) => a.stem.length === len && a.ms.every((d, i) => i === 0 || d.x === '');
    function finiteVerb(a) {
      if (a.item.pos !== 'Verb') return false;
      let tense = false, pos = 'Verb';
      for (let i = 1; i < a.ms.length; i++) {
        const id = mname(a.ms[i]);
        if (POSM.has(id)) pos = id; else if (TENSE.has(id) && a.ms[i].x !== '') tense = true;
      }
      return tense && pos === 'Verb';
    }
    const longest = (list) => list.reduce((p, c) => (c.stem.length > p.stem.length ? c : p));
    const stripCirc = (s) => s.replace(/[âîû]/g, (c) => CIRC[c]);
    /**
     * The pieces a word is made of: [{x: letters, m: name}] - the stem first (m: 'Stem'), then every ending that is written.
     * The plural of a verb is named 'A3plV' (they), an imperative without ending is kept (x: '').
     */
    function parts(a) {
      const out = [{ x: a.ms[0].x, m: 'Stem' }];
      let verb = a.item.pos === 'Verb';
      for (let i = 1; i < a.ms.length; i++) {
        const d = a.ms[i], n = mname(d);
        if (POSM.has(n)) { verb = n === 'Verb'; continue; }
        if (n === 'Zero' || n === 'Dup') continue;
        if (d.x === '') { if (n === 'Imp') out.push({ x: '', m: n }); continue; }
        out.push({ x: d.x, m: n === 'A3pl' && verb ? 'A3plV' : n });
      }
      return out;
    }
    /** The dictionary form that an analysis stands for, written as the text writes it. */
    function baseOf(a, tok) {
      const head = tok.replace(/['’].*$/, ''), low = trLower(head), proper = a.item.spos === 'ProperNoun';
      let surf = a.stem.length, len = 0, pos = a.item.pos, ness = false;
      for (let i = 1; i < a.ms.length; i++) {
        const d = a.ms[i], mm = morphemes[d.m];
        if (mm.d) {
          if (DERIVED.has(mm.id)) {
            surf += d.x.length; len = surf; ness = mm.id === 'Ness';
            const nx = a.ms[i + 1];
            if (nx && POSM.has(mname(nx))) pos = mname(nx);
            continue;
          }
          if (d.x === '') continue;
          break;
        }
        if (POSM.has(mm.id)) continue;
        if (d.x !== '') break;
      }
      if (len && len <= low.length && normalize(head).length === low.length) {
        let w = (proper ? head : low).slice(0, len);
        if (ness && /ğ$/.test(w)) w = w.slice(0, -1) + 'k';
        if (pos === 'Verb') { const v = (w.match(/[aeıioöuüâîû](?=[^aeıioöuüâîû]*$)/) || ['e'])[0]; w += FRONTAL.indexOf(v) >= 0 ? 'mek' : 'mak'; }
        return { lemma: w, pos };
      }
      let lemma = a.item.lemma;
      if (!proper && a.item.pos !== 'Verb' && normalize(head).length === low.length) {
        const sub = low.slice(0, a.stem.length);
        if (sub !== lemma && stripCirc(sub) === stripCirc(trLower(lemma))) lemma = sub;
      }
      return { lemma, pos: a.item.pos };
    }
    /**
     * Base form of the word at [start, end) of a sentence.
     * Returns { lemma, pos, known, alts } - lemma is the dictionary entry (verbs in -mak/-mek), alts the other possible ones;
     * for a word the dictionary does not know: the part before an apostrophe, or the word as written.
     */
    function lemmaAt(sentence, start, end, plain) {
      const word = sentence.slice(start, end);
      let toks = tokens(sentence), at = toks.findIndex((t) => t.s <= start && t.e >= end);
      if (at < 0) { toks = tokens(word); at = toks.findIndex((t) => /\p{L}/u.test(t.t)); if (at < 0) return { lemma: word, pos: '', known: false, alts: [] }; }
      if (toks.length > 80) { const from = Math.max(0, at - 40); toks = toks.slice(from, from + 80); at -= from; }
      const isWord = (t) => /[\p{L}\p{N}]/u.test(t.t);
      const lists = toks.map((t, i) => {
        const c = candidates(t.t);
        // the first word of a sentence has a capital whatever it is
        if (c.length > 1 && isUpper(t.t.charAt(0)) && !/['’]/.test(t.t) && (i === 0 || /^[.!?…:"“”«»„(\-–—]$/.test(toks[i - 1].t))) {
          const common = c.filter((a) => a.item.spos !== 'ProperNoun');
          if (common.length) return common;
        }
        return c;
      });
      const tok = toks[at].t, list = lists[at];
      let best = disambiguate(lists, toks.map((t) => t.t), true)[at];
      if (!best || best.unknown) {
        const q = tok.search(/['’]/);
        return { lemma: q > 0 ? tok.slice(0, q) : tok, pos: '', known: false, alts: [] };
      }
      const model = best;
      if (!plain && list.length > 1) {
        const len = normalize(tok).length, prev = at > 0 && isWord(toks[at - 1]) ? at - 1 : -1, next = toks[at + 1];
        // "hasta" is the word hasta, not has + ta: a whole word that dictionaries list wins over a very short word with a case ending
        const overt = best.ms.filter((d, i) => i > 0 && d.x !== '');
        if (best.item.pos !== 'Verb' && best.item.pos !== 'Pronoun' && best.stem.length <= 3 && overt.length === 1 && CASES.has(mname(overt[0])) && normalize(tok) !== 'ata') {
          const whole = list.find((a) => bare(a, len) && a.item.hw && a.item.pos !== 'Verb');
          if (whole) best = whole;
        }
        const object = prev >= 0 && lists[prev].some((a) => a.ms.length > 1 && mname(a.ms[a.ms.length - 1]) === 'Acc' && a.ms[a.ms.length - 1].x !== '');
        const verbs = list.filter(finiteVerb);
        if (verbs.length && bare(best, len) && best.item.pos !== 'Verb') {
          const last = !next || /^[.!?…;:"”»)\]]/.test(next.t);
          // after an object ("ekmeği yedi") or at the end of a sentence ("her gün mektup yazar.") a form that can be a verb is the verb
          if (object || (last && !(prev >= 0 && BEFORE_NOUN.has(trLower(toks[prev].t))))) {
            best = verbs.length === 1 ? verbs[0] : disambiguate(lists.map((l, i) => (i === at ? verbs : l)), toks.map((t) => t.t), true)[at];
          }
        }
        // "tencereyi çıkardı": with an object, çıkar-dı (took out) rather than çık-ar-dı (used to go out)
        if (object && best.item.pos === 'Verb' && best.ms.length > 2 && mname(best.ms[1]) === 'Aor') {
          const stem = best.stem + best.ms[1].x;
          const longer = list.find((a) => a.item.pos === 'Verb' && a.stem === stem && a.ms.length === best.ms.length - 1 && a.ms.every((d, i) => i === 0 || (d.m === best.ms[i + 1].m && d.x === best.ms[i + 1].x)));
          if (longer) best = longer;
        }
        best = lexicalized(best, list);
      }
      const b = baseOf(best, tok), alts = [];
      // the pieces of the word, for the chosen reading and for the other base forms
      const morph = Object.create(null);
      morph[b.lemma] = parts(best);
      for (const a of list) { const x = baseOf(a, tok).lemma; if (!morph[x]) morph[x] = parts(a); }
      for (const a of list) { const x = baseOf(a, tok).lemma; if (x !== b.lemma && alts.indexOf(x) < 0) alts.push(x); }
      for (const a of candidates(tok)) { const x = a.item.lemma; if (a.item.spos !== 'ProperNoun' && x !== b.lemma && alts.indexOf(x) < 0) alts.push(x); }
      const POS_NAME = { Adj: 'Adjective', Adv: 'Adverb', Num: 'Numeral', Pron: 'Pronoun', Postp: 'PostPositive', Conj: 'Conjunction', Det: 'Determiner', Interj: 'Interjection' };
      b.pos = POS_NAME[b.pos] || b.pos;
      return { lemma: b.lemma, pos: b.pos, proper: best.item.spos === 'ProperNoun', known: true, alts: alts.slice(0, 5), analysis: best, model, morph };
    }

    return { analyze, analyzeRaw, disambiguate, normalize, trLower, unknown, tokens, candidates, lexicalized, baseOf, parts, lemmaAt, items, states, morphemes, hasModel: !!model, _model: model };
  }

  const api = { create, normalize, trLower };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.LR = root.LR || {}).trMorph = api;
})(typeof window !== 'undefined' ? window : globalThis);
