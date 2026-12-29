/* Language Reader — finding the word and the sentence around a position in a paragraph.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};
  const HAS_SEG = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function';
  const segCache = {};
  function segmenter(lang, granularity) {
    const k = lang + '|' + granularity;
    if (!(k in segCache)) {
      try { segCache[k] = new Intl.Segmenter(lang || undefined, { granularity }); }
      catch (_) { try { segCache[k] = new Intl.Segmenter(undefined, { granularity }); } catch (e) { segCache[k] = null; } }
    }
    return segCache[k];
  }

  const LETTER = /[\p{L}\p{M}]/u;
  const WORDCH = /[\p{L}\p{M}\p{N}]/u;
  const APOS = /['’ʼ]/;
  const ELIDE = new Set(['fr', 'it', 'ca']);            // l’homme, dell’acqua → look up the noun
  const CLITIC_HYPHEN = new Set(['fr', 'pt', 'ca', 'ro']); // dit-il, disse-me: do not glue across hyphens
  const KEEP_WHOLE = new Set(['aujourd’hui', "aujourd'hui", 'quelqu’un', "quelqu'un", 'quelqu’une', "quelqu'une", 'presqu’île', "presqu'île", 'po’', "po'", 'un po’']);

  function wordAt(text, offset, lang) {
    if (!text) return null;
    offset = Math.max(0, Math.min(text.length - 1, offset));
    let a = offset, b = offset + 1, guard = 0;
    while (a > 0 && !/\s/.test(text[a - 1]) && guard++ < 80) a--;
    guard = 0;
    while (b < text.length && !/\s/.test(text[b]) && guard++ < 80) b++;
    const chunk = text.slice(a, b);
    let start = -1, end = -1;
    const sg = HAS_SEG ? segmenter(lang, 'word') : null;
    if (sg) {
      const s = sg.segment(chunk).containing(offset - a);
      if (s && s.isWordLike) { start = a + s.index; end = start + s.segment.length; }
    } else if (WORDCH.test(text[offset])) {
      start = offset; end = offset + 1;
      while (start > a && (WORDCH.test(text[start - 1]) || (APOS.test(text[start - 1]) && start - 2 >= a && WORDCH.test(text[start - 2])))) start--;
      while (end < b && (WORDCH.test(text[end]) || (APOS.test(text[end]) && end + 1 < b && WORDCH.test(text[end + 1])))) end++;
    }
    if (start < 0) return null;
    if (!LETTER.test(text.slice(start, end))) return null;

    // well-known, E-Mail, anne-baba: treat a hyphenated compound as one word
    const cjk = (LR.langs.get(lang) || {}).cjk;
    if (!cjk && !CLITIC_HYPHEN.has(lang)) {
      for (let k = 0; k < 3 && /[-\u2010]/.test(text[end] || '') && LETTER.test(text[end + 1] || ''); k++) { end++; while (end < text.length && (WORDCH.test(text[end]) || APOS.test(text[end]))) end++; }
      for (let k = 0; k < 3 && /[-\u2010]/.test(text[start - 1] || '') && LETTER.test(text[start - 2] || ''); k++) { start--; while (start > 0 && (WORDCH.test(text[start - 1]) || APOS.test(text[start - 1]))) start--; }
    }
    // l’homme → homme
    let word = text.slice(start, end);
    if (ELIDE.has(lang) && !KEEP_WHOLE.has(word.toLowerCase())) {
      const m = word.match(/^([\p{L}]{1,6}['’ʼ])([\p{L}\p{M}].*)$/u);
      if (m) {
        if (offset < start + m[1].length) end = start + m[1].length; else start = start + m[1].length;
        word = text.slice(start, end);
      }
    }
    return { start, end, word };
  }

  const ABBR = new Set(('mr mrs ms dr prof st sr sra srta jr vs sig dott ing avv hr fr nr bzw ca mme mlle no vol fig cf ecc etc bkz vb sn sok cad mah doç av lt col gen rev op cit pp ed eds z b usw u a d h s o v chr').split(' '));

  function sentences(text, lang) {
    const out = [];
    const sg = HAS_SEG ? segmenter(lang, 'sentence') : null;
    if (sg) { for (const s of sg.segment(text)) out.push({ start: s.index, end: s.index + s.segment.length }); }
    else {
      const re = /[^.!?…。！？]+[.!?…。！？]*["”»’')\]]*\s*/gu;
      let m;
      while ((m = re.exec(text))) out.push({ start: m.index, end: m.index + m[0].length });
      if (!out.length) out.push({ start: 0, end: text.length });
    }
    // glue "Dr. | Smith" and "J. | R. | R. Tolkien" back together
    const merged = [];
    for (const s of out) {
      const pv = merged[merged.length - 1];
      if (pv) {
        const tail = text.slice(pv.start, pv.end).trimEnd();
        const m = tail.match(/(?:^|[\s("“«])([\p{L}]{1,5})\.$/u);
        if (m && (ABBR.has(m[1].toLowerCase()) || (m[1].length === 1 && /\p{Lu}/u.test(m[1])))) { pv.end = s.end; continue; }
      }
      merged.push({ start: s.start, end: s.end });
    }
    return merged;
  }

  function sentenceAt(text, offset, lang) {
    const list = sentences(text, lang);
    let s = list.find((x) => offset >= x.start && offset < x.end) || list[list.length - 1] || { start: 0, end: text.length };
    let start = s.start, end = s.end;
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    // a "sentence" without punctuation can be a whole page: keep a readable window around the word
    if (end - start > 700) {
      let a = Math.max(start, offset - 320), b = Math.min(end, offset + 320);
      while (a > start && !/\s/.test(text[a - 1])) a--;
      while (b < end && !/\s/.test(text[b])) b++;
      start = a; end = b;
    }
    return { start, end, text: text.slice(start, end) };
  }

  /** Part of a long sentence (whole clauses) that still contains [wStart, wEnd). Offsets are relative to `sentence`. */
  function clauseWindow(sentence, wStart, wEnd, maxLen) {
    maxLen = maxLen || 230;
    if (sentence.length <= maxLen) return { start: 0, end: sentence.length };
    const cuts = [0];
    const re = /[,;:—–()«»“”"…]\s+|\s[-–—]\s/g;
    let m;
    while ((m = re.exec(sentence))) cuts.push(m.index + m[0].length);
    cuts.push(sentence.length);
    let i = 0;
    while (i + 1 < cuts.length - 1 && cuts[i + 1] <= wStart) i++;
    let j = i + 1;
    while (j < cuts.length - 1 && cuts[j] < wEnd) j++;
    let a = i, b = j;
    for (;;) {
      const canLeft = a > 0 && cuts[b] - cuts[a - 1] <= maxLen;
      const canRight = b < cuts.length - 1 && cuts[b + 1] - cuts[a] <= maxLen;
      if (!canLeft && !canRight) break;
      if (canRight && (!canLeft || (cuts[b + 1] - cuts[b]) <= (cuts[a] - cuts[a - 1]))) b++; else a--;
    }
    let start = cuts[a], end = cuts[b];
    if (end - start > maxLen) {
      start = Math.max(start, wStart - Math.floor(maxLen / 2)); end = Math.min(end, wEnd + Math.floor(maxLen / 2));
      while (start > 0 && !/\s/.test(sentence[start - 1])) start--;
      while (end < sentence.length && !/\s/.test(sentence[end])) end++;
    }
    while (start < wStart && /\s/.test(sentence[start])) start++;
    while (end > wEnd && /[\s,;:—–]/.test(sentence[end - 1])) end--;
    return { start, end };
  }

  const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const bytes = (s) => (enc ? enc.encode(s).length : s.length * 2);

  /** Split a long text into pieces that fit a byte budget, preferring sentence and clause ends. */
  function splitBytes(text, maxBytes) {
    if (bytes(text) <= maxBytes) return [text];
    const parts = text.match(/[^.!?…;:,]+[.!?…;:,]*\s*/g) || [text];
    const out = [];
    let cur = '';
    const push = (p) => {
      if (bytes(p) > maxBytes) { // no punctuation at all: cut at spaces
        let acc = '';
        for (const w of p.split(/(\s+)/)) { if (bytes(acc + w) > maxBytes && acc) { out.push(acc); acc = ''; } acc += w; }
        cur = acc;
      } else cur = p;
    };
    for (const p of parts) {
      if (cur && bytes(cur + p) > maxBytes) { out.push(cur); cur = ''; }
      if (!cur) push(p); else cur += p;
    }
    if (cur) out.push(cur);
    return out.map((s) => s.trim()).filter(Boolean);
  }

  LR.seg = { wordAt, sentences, sentenceAt, clauseWindow, splitBytes, bytes };
})(typeof window !== 'undefined' ? window : globalThis);
