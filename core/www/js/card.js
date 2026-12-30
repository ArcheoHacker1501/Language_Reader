/* Language Reader — the word card: the base form of the word and what a dictionary says about it
 * first, then what the word means in this sentence, the pronunciation, and the sentence translation
 * hidden behind bars until the reader asks for it.
 *
 * A saved word is kept under its base form (gidiyordum → gitmek): one flashcard per dictionary word.
 * A saved word:  {v: 3, lang, tgt, word (base form), form (as it stood in the text), pos,
 *                 meaning (dictionary), ctx (meaning in the sentence), sentence, sentenceT, bookId, …}
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util, $ = U.$, h = U.h, t = (k, v) => LR.t(k, v);

  /* ---------- saved words ---------- */
  let vocab = null, reading = null;
  /** The saved words, read from the storage once. Everyone who asks while they are being read waits for the
   *  same reading: nobody is handed a list that is still empty. */
  function loadVocab() {
    if (vocab) return Promise.resolve(vocab);
    if (!reading) {
      const mine = reading = LR.db.all('vocab').then((rows) => {
        const m = new Map();
        rows.forEach((v) => m.set(vkey(v.lang, v.word), v));
        if (reading === mine) { vocab = m; reading = null; }     // (not forgotten meanwhile: see forget())
        return m;
      }, (e) => { if (reading === mine) reading = null; throw e; });
    }
    return reading;
  }
  /** The list is read again the next time it is asked for (after a backup was restored, or the words were re-filed). */
  function forgetVocab() { vocab = null; reading = null; }
  const vkey = (lang, word) => lang + '|' + String(word).toLocaleLowerCase();
  const sameWord = (a, b) => String(a || '').trim().toLocaleLowerCase() === String(b || '').trim().toLocaleLowerCase();
  /** Where a word stands in a sentence: the occurrence that stands alone, else the first one. */
  function findIn(sentence, word) {
    const lc = String(sentence || '').toLocaleLowerCase(), w = String(word || '').toLocaleLowerCase();
    if (!w || lc.length !== String(sentence || '').length) return String(sentence || '').indexOf(word);
    let i = -1;
    for (let k = lc.indexOf(w); k >= 0; k = lc.indexOf(w, k + 1)) {
      const before = lc[k - 1] || ' ', after = lc[k + w.length] || ' ';
      if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return k;
      if (i < 0) i = k;
    }
    return i;
  }
  let migrating = null;
  /**
   * Words saved before 3.0 were kept as they stood in the text, with the meaning in the sentence only.
   * They are filed under their base form; the form, the meaning in the sentence and the flashcard
   * history stay. A copy of the list as it was is kept (kv: vocab-before-3). Returns how many changed.
   */
  const progress = (v) => (v.fc ? (v.fc.box || 0) * 1000 + (v.fc.seen || 0) : -1);
  /** Two cards of one word become one: the one practised more stays and takes over what only the other one had. */
  async function oneCard(a, b) {
    const keep = progress(a) >= progress(b) ? a : b, drop = keep === a ? b : a;
    if (!keep.bookId && drop.bookId) ['bookId', 'bookTitle', 'b', 'o'].forEach((f) => { if (drop[f] !== undefined) keep[f] = drop[f]; });
    ['meaning', 'ctx', 'form', 'pos', 'sentence', 'sentenceT'].forEach((f) => { if (!keep[f] && drop[f]) keep[f] = drop[f]; });
    keep.ts = Math.min(keep.ts || Date.now(), drop.ts || Date.now());
    await LR.db.put('vocab', keep);
    if (drop.id !== keep.id) await LR.db.del('vocab', drop.id);
    return keep;
  }
  async function migrate() {
    const all = await LR.db.all('vocab');
    // One word stored twice (a backup of another device was restored here, and both had saved it): one card.
    // Only one of the two was ever shown, and deleting it brought the other one back at the next start.
    const byKey = new Map();
    let joined = 0;
    for (const v of all) {
      if (!v || v.v !== 3 || !v.word) continue;
      const k = vkey(v.lang, v.word), ex = byKey.get(k);
      if (ex && ex.id !== v.id) { byKey.set(k, await oneCard(ex, v)); joined++; } else byKey.set(k, v);
    }
    const old = all.filter((v) => v && v.word && v.v !== 3);
    if (!old.length) { if (joined) { forgetVocab(); LR.bus.emit('vocab'); } return 0; }
    try { if ((await LR.db.get('kv', 'vocab-before-3')) === undefined) await LR.db.put('kv', { saved: Date.now(), words: all }, 'vocab-before-3'); } catch (e) { console.warn(e); }
    let n = 0;
    for (const v of old) {
      const form = String(v.word).trim(), phrase = /\s/.test(form);
      let base = '';
      if (!phrase) {
        let r = null;
        try {
          const at = v.sentence ? findIn(v.sentence, form) : -1;
          r = await LR.lemma.of(at >= 0 ? { word: v.sentence.slice(at, at + form.length), sentence: v.sentence, wStart: at, wEnd: at + form.length, src: v.lang } : { word: form, src: v.lang });
        } catch (_) { r = null; }
        const said = typeof v.lemma === 'string' && v.lemma.trim() && !/\s/.test(v.lemma.trim()) ? v.lemma.trim() : '';   // what the AI or Wiktionary said then
        if (v.lang === 'tr') base = r && r.known ? r.lemma : said;
        else base = said || (r && r.known ? r.lemma : '');
      }
      const rec = Object.assign({}, v, { v: 3, word: base || form, form, ctx: phrase ? '' : (v.meaning || ''), meaning: phrase ? (v.meaning || '') : '' });
      delete rec.lemma;
      // what the dictionary says, when a pack on this device can tell
      if (!phrase && rec.tgt && LR.offline && LR.offline.ready(rec.lang, rec.tgt)) {
        try { const g = LR.lookup._tidy(await LR.offline.alone(rec.word, rec.lang, rec.tgt), rec.word, rec.tgt); if (g && !sameWord(g, rec.word)) rec.meaning = g; } catch (_) { /* stays empty */ }
      }
      const k = vkey(rec.lang, rec.word), ex = byKey.get(k);
      // two forms of one word: one card, the one practised more; nothing of the other is lost
      if (ex && ex.id !== rec.id) byKey.set(k, await oneCard(ex, rec));
      else { await LR.db.put('vocab', rec); byKey.set(k, rec); }
      n++;
    }
    forgetVocab();
    LR.bus.emit('vocab');
    return n;
  }
  LR.vocab = {
    load: loadVocab,
    get: (lang, word) => (vocab ? vocab.get(vkey(lang, word)) || null : null),
    async add(rec) { const m = await loadVocab(); rec.id = rec.id || U.uid(); rec.ts = rec.ts || Date.now(); m.set(vkey(rec.lang, rec.word), rec); await LR.db.put('vocab', rec); LR.bus.emit('vocab'); return rec; },
    async update(rec) { const m = await loadVocab(); m.set(vkey(rec.lang, rec.word), rec); await LR.db.put('vocab', rec); LR.bus.emit('vocab'); return rec; },
    async remove(rec) { const m = await loadVocab(); m.delete(vkey(rec.lang, rec.word)); await LR.db.del('vocab', rec.id); LR.bus.emit('vocab'); },
    /** Change a saved word by hand. Returns false when the new base form is taken by another saved word. */
    async edit(rec, fields) {
      const m = await loadVocab();
      const word = String(fields.word === undefined ? rec.word : fields.word).trim();
      if (!word) return false;
      const other = m.get(vkey(rec.lang, word));
      if (other && other.id !== rec.id) return false;
      m.delete(vkey(rec.lang, rec.word));
      rec.word = word;
      ['meaning', 'ctx'].forEach((f) => { if (fields[f] !== undefined) rec[f] = String(fields[f]).trim(); });
      rec.edited = Date.now();
      m.set(vkey(rec.lang, rec.word), rec);
      await LR.db.put('vocab', rec);
      LR.bus.emit('vocab');
      return true;
    },
    all: async () => Array.from((await loadVocab()).values()).sort((a, b) => b.ts - a.ts),
    reset: forgetVocab,
    /** One conversion at a time; safe to call again (after a backup was restored). */
    migrate() { if (!migrating) migrating = migrate().finally(() => { migrating = null; }); return migrating; },
    findIn,
    /** The meaning to ask for in the flashcards: the dictionary one, else the one of the sentence. */
    meaningOf: (v) => String((v && (v.meaning || v.ctx)) || '').trim()
  };

  /* ---------- card ---------- */
  let card = null, ctx = null, job = null, res = null, marks = [], revealed = false, sentState = 'idle', sentText = '', startScroll = 0, savedId = null;
  const hinted = new Set();

  function speechError(e, lang) {
    const name = LR.langs.name(lang);
    if (e && e.code === 'tts-missing') U.toast(t('tts.missing', { lang: name }), { error: true, action: LR.platform.name === 'android' ? { label: t('tts.install'), fn: () => LR.platform.installVoices() } : null });
    else U.toast(t(LR.platform.name === 'electron' ? 'tts.noneDesktop' : 'tts.none', { lang: name }), { error: true, ms: 7000 });
  }
  function speak(text, btn) {
    if (!ctx) return;
    const lang = ctx.book.lang;      // kept: the card may be closed before the voice answers
    if (btn) btn.classList.add('busy');
    LR.tts.speak(text, lang).then((engine) => {
      if (engine === 'espeak' && !LR.settings.get('seenEspeakHint')) { LR.settings.set('seenEspeakHint', true); U.toast(t('tts.basic', { lang: LR.langs.name(lang) }), { ms: 7000 }); }
    }).catch((e) => speechError(e, lang)).finally(() => { if (btn) btn.classList.remove('busy'); });
  }

  function drawMarks() {
    clearMarks();
    if (!ctx || !ctx.rects.length) return;
    const secEl = LR.reader.secEl(LR.reader.secOf(ctx.b));
    if (!secEl) return;
    const range = LR.reader.rangeFor(ctx.b, ctx.word.start, ctx.word.end);
    const rects = range ? Array.from(range.getClientRects()) : ctx.rects;
    const sr = secEl.getBoundingClientRect();
    rects.forEach((r) => {
      if (r.width < 1) return;
      const m = h('i', { class: 'wmark', style: { left: (r.left - sr.left) + 'px', top: (r.top - sr.top) + 'px', width: r.width + 'px', height: r.height + 'px' } });
      secEl.appendChild(m); marks.push(m);
    });
  }
  function clearMarks() { marks.forEach((m) => m.remove()); marks = []; }

  function place() {
    if (!card || !ctx) return;
    const vw = root.innerWidth, vh = root.innerHeight;
    const narrow = vw < 620;
    card.classList.toggle('as-sheet', narrow);
    if (narrow) { card.style.left = card.style.top = ''; return; }
    const range = LR.reader.rangeFor(ctx.b, ctx.word.start, ctx.word.end);
    const rects = range ? Array.from(range.getClientRects()).filter((r) => r.width > 0) : [];
    const list = rects.length ? rects : ctx.rects;
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1];
    card.style.maxHeight = '';
    const cw = card.offsetWidth, ch = card.offsetHeight;
    const x = U.clamp(first.left + first.width / 2 - cw / 2, 12, Math.max(12, vw - cw - 12));
    const roomBelow = vh - (last.bottom + 12) - 10, roomAbove = first.top - 12 - 10;
    // stay on the side chosen when the card opened; never cover the word itself
    let side = card.dataset.side;
    if (!side) side = roomBelow >= Math.min(ch, 300) || roomBelow >= roomAbove ? 'below' : 'above';
    card.dataset.side = side;
    const room = Math.max(180, side === 'below' ? roomBelow : roomAbove);
    if (ch > room) card.style.maxHeight = room + 'px';
    const hgt = Math.min(ch, room);
    card.style.left = Math.round(x) + 'px';
    card.style.top = Math.round(side === 'below' ? last.bottom + 12 : Math.max(8, first.top - 12 - hgt)) + 'px';
  }

  function sentenceNode() {
    const s = ctx.sentence.text, a = ctx.word.start - ctx.sentence.start, z = ctx.word.end - ctx.sentence.start;
    const p = h('p', { class: 'c-sent', lang: ctx.book.lang, dir: 'auto' });
    if (a >= 0 && z <= s.length && z > a) { p.append(s.slice(0, a), h('b', null, s.slice(a, z)), s.slice(z)); }
    else p.textContent = s;
    return p;
  }

  function errorText(code) {
    if (code === 'quota') return t('card.quota');
    if (code === 'offline' || code === 'timeout') return t('card.offline');
    if (code === 'same') return t('card.sameLang');
    return t('card.noMeaning');
  }

  /** The form the word is saved under: its base form; a phrase is kept as selected. */
  function baseForm() {
    if (!ctx) return '';
    return ctx.phrase ? ctx.word.word : ((res && res.lemma) || ctx.word.word);
  }
  function posLabel(p) { const k = 'pos.' + String(p).toLowerCase(), s = t(k); return s === k ? p : s; }
  /** What the dictionary part of the card says, in one line (kept with the saved word). */
  function dictMeaning() {
    if (!res || ctx.phrase) return '';
    if (res.dictT.items.length) return res.dictT.items.slice(0, 4).join('; ');
    if (LR.settings.target() === 'en' && res.dict) {
      const en = res.dict.entries.find((e) => !e.formOf) || res.dict.entries[0];
      if (en) { const x = en.defs.slice(0, 2).join('; '); return x.length > 160 ? x.slice(0, 157) + '…' : x; }
    }
    return '';
  }
  function snapshot() {
    const inCtx = res && res.context.state === 'done' ? res.context.text : '';
    return {
      v: 3, lang: ctx.book.lang, tgt: LR.settings.target(), word: baseForm(), form: ctx.word.word, pos: (res && res.pos) || '',
      meaning: ctx.phrase ? inCtx : dictMeaning(), ctx: ctx.phrase ? '' : inCtx, sentence: ctx.sentence.text,
      sentenceT: (res && res.sentenceT) || (sentState === 'done' ? sentText : ''), bookId: ctx.book.id, bookTitle: ctx.book.title, b: ctx.b, o: ctx.word.start
    };
  }
  /** A word saved while its card was still filling in gets the parts that arrived later. */
  function syncSaved() {
    if (!savedId || !ctx || !res) return;
    const rec = LR.vocab.get(ctx.book.lang, baseForm());
    if (!rec || rec.id !== savedId) return;
    const now = snapshot();
    let changed = false;
    ['meaning', 'ctx', 'sentenceT', 'pos'].forEach((f) => { if (!rec[f] && now[f]) { rec[f] = now[f]; changed = true; } });
    if (changed) LR.vocab.update(rec).catch((e) => console.warn(e));
  }

  function render() {
    if (!card || !ctx) return;
    const keepScroll = card.querySelector('.c-body') ? card.querySelector('.c-body').scrollTop : 0;
    const tgt = LR.settings.target();
    const body = h('div', { class: 'c-body' });

    /* head: the word as written, its base form */
    const lang = ctx.book.lang;
    const base = baseForm();
    const spk = U.iconBtn('speaker', t('card.listen'), () => speak(ctx.word.word, spk), 'ghost');
    const saved = LR.vocab.get(lang, base);
    const star = U.iconBtn(saved ? 'starOn' : 'star', t(saved ? 'card.unsave' : 'card.save'), toggleSave, 'ghost' + (saved ? ' on' : ''));
    const differs = !ctx.phrase && !sameWord(base, ctx.word.word);
    const pos = res && res.pos ? posLabel(res.pos) : '';
    const head = h('div', { class: 'c-head' },
      h('div', { class: 'c-title' },
        h('div', { class: 'c-word', lang, dir: 'auto' }, ctx.word.word),
        (differs || pos) ? h('div', { class: 'c-lemma' }, differs ? h('span', { class: 'c-base', lang, title: t('card.baseForm') }, base) : null, pos ? h('i', null, pos) : null) : null),
      spk, star, U.iconBtn('close', t('common.close'), close, 'ghost'));

    /* the dictionary: the base form and its translations come first */
    const dictBox = h('div', { class: 'c-dict' });
    // how the word is built (Turkish): ev + ler (plural) + imiz (our) + den (from)
    const mp = res && !ctx.phrase && res.morph && (res.morph[base] || null);
    if (mp && mp.length > 1 && LR.settings.get('morph') !== false) {
      const name = (m) => { const k = 'tm.' + m, x = t(k); return x === k ? m : x; };
      dictBox.append(h('div', { class: 'c-morph', role: 'group', 'aria-label': t('card.madeOf') },
        h('span', { class: 'c-alts-label' }, t('card.madeOf')),
        mp.map((p, i) => h('span', { class: 'mpart' + (i ? '' : ' stem') }, p.x ? h('b', { lang }, (i ? '-' : '') + p.x) : null, i ? h('i', null, name(p.m)) : null))));
    }
    if (res && !ctx.phrase) {
      if (res.alts && res.alts.length) {
        dictBox.append(h('div', { class: 'c-alts' }, h('span', { class: 'c-alts-label' }, t('card.otherBase')),
          res.alts.slice(0, 6).map((a) => h('button', { class: 'chip', type: 'button', lang, title: t('card.useBase', { word: a }), onclick: () => { if (job) job.rebase(a); } }, a))));
      }
      const dt = res.dictT, d = res.dict;
      const label = h('div', { class: 'c-label' }, t('card.dictOf'), differs ? h('span', { class: 'c-of', lang }, base) : null);
      if (dt.state === 'loading') dictBox.append(label, h('div', { class: 'skel', 'aria-label': t('common.loading') }));
      else if (dt.items.length) dictBox.append(label, h('ol', { class: 'c-list c-dictlist', lang: tgt, dir: 'auto' }, dt.items.map((m) => h('li', null, m))));
      if (d) {
        if (dt.state !== 'loading' && !dt.items.length) dictBox.append(label);
        if (tgt !== 'en' && !(d.offline && d.to !== 'en')) dictBox.append(h('div', { class: 'c-label sub' }, t('card.dictionaryEn')));
        if (d.form) dictBox.append(h('p', { class: 'c-form' }, d.form));
        else if (d.approx) dictBox.append(h('p', { class: 'c-form' }, t('card.closest', { word: d.term })));
        d.entries.slice(0, 3).forEach((en) => {
          dictBox.append(h('div', { class: 'c-pos' }, d.lemma && !sameWord(d.lemma, base) ? h('span', { lang }, d.lemma + ' ') : null, h('i', null, posLabel(en.pos))));
          dictBox.append(h('ol', { class: 'c-list', lang: d.offline ? d.to : 'en' }, en.defs.slice(0, 5).map((x) => h('li', null, x))));
        });
        dictBox.append(h('p', { class: 'c-src' }, 'Wiktionary, CC BY-SA' + (d.offline ? ' · ' + t('card.onDevice') : '')));
      } else if (res.dictState === 'loading' && res.engine === 'free' && dt.state !== 'loading') dictBox.append(h('div', { class: 'skel short' }));
      else if (dt.state === 'none' && res.dictState !== 'loading' && res.settled) dictBox.append(label, h('div', { class: 'c-none' }, t('card.noDict')));
    }

    /* what it means in this sentence comes last */
    const c = res ? res.context : { state: 'loading' };
    const ctxBox = h('div', { class: 'c-ctx' });
    if (c.state === 'loading') { ctxBox.append(h('div', { class: 'c-label' }, t('card.inSentence')), h('div', { class: 'skel', 'aria-label': t('common.loading') })); }
    else if (c.state === 'done') {
      ctxBox.append(h('div', { class: 'c-label' }, t(c.kind === 'literal' ? 'card.onItsOwn' : (ctx.phrase ? 'card.phraseMeans' : 'card.inSentence'))),
        h('div', { class: 'c-meaning', lang: tgt, dir: 'auto' }, h('mark', null, c.text)));
      if (c.kind === 'literal') ctxBox.append(h('div', { class: 'c-hint' }, t('card.literalHint')));
    } else {
      ctxBox.append(h('div', { class: 'c-label' }, t('card.inSentence')), h('div', { class: 'c-err' }, errorText(res && res.error)));
      if (res && res.error === 'quota') ctxBox.append(h('button', { class: 'lbtn', type: 'button', onclick: () => { close(); LR.ui.openSettings('translation'); } }, t('card.openSettings')));
    }
    if (res && res.note) ctxBox.append(h('p', { class: 'c-note', lang: tgt }, res.note));
    // reading with "On this device" but no pack for this language: offer it (once per language when the online answer came)
    if (res && res.hint === 'no-pack' && (c.state === 'error' || !hinted.has(ctx.book.lang))) {
      if (c.state === 'done') hinted.add(ctx.book.lang);
      ctxBox.append(h('div', { class: 'c-hint' }, t('card.noPack', { lang: LR.langs.name(ctx.book.lang) }) + ' ',
        h('button', { class: 'lbtn', type: 'button', onclick: () => { close(); LR.ui.openSettings('translation'); } }, t('card.getPack'))));
    }
    if (res && res.notice) ctxBox.append(h('div', { class: 'c-hint warn' }, t('ai.err.' + res.notice) + (res.noticeDetail ? ' (' + res.noticeDetail + ')' : '') + ' ' + t('card.usedFree')));

    /* sentence + hidden translation */
    const sent = h('div', { class: 'c-sentbox' });
    const sspk = U.iconBtn('speaker', t('card.listenSentence'), () => speak(ctx.sentence.text, sspk), 'ghost sm');
    sent.append(h('div', { class: 'c-label split' }, t('card.sentence'), sspk), sentenceNode());
    const known = (res && res.sentenceT) || sentText;
    const tr = h('p', { class: 'c-trans' + (revealed ? ' shown' : ''), lang: tgt, dir: 'auto', 'aria-hidden': revealed ? 'false' : 'true' });
    if (revealed && sentState === 'loading') tr.append(h('span', { class: 'skel inline' }));
    else if (revealed && sentState === 'error') { tr.classList.add('err'); tr.textContent = errorText(sentText); }
    else tr.append(h('span', { class: 'bar' }, revealed ? known : (known || ctx.sentence.text)));
    const btn = h('button', { class: 'reveal', type: 'button', 'aria-expanded': String(revealed), onclick: toggleReveal, html: LR.icon(revealed ? 'eyeOff' : 'eye', 18) + '<span>' + U.esc(t(revealed ? 'card.hide' : 'card.show')) + '</span>' });
    sent.append(btn, tr);

    /* highlight controls */
    const foot = h('div', { class: 'c-foot' });
    const cur = ctx.highlight;
    // `mine`: the card these buttons belong to. While a change is being stored the card may be closed or
    // another word opened; the change then belongs to the old card, and the new one is left alone.
    const mine = ctx;
    const again = () => { if (ctx === mine) { render(); drawMarks(); } };
    LR.reader.HL_COLORS.forEach((col) => foot.appendChild(h('button', { class: 'dot hl-' + col + (cur && cur.color === col ? ' on' : ''), type: 'button', title: t('hl.' + col), 'aria-label': t('hl.' + col), onclick: async () => {
      if (cur) { await mine.onRecolor(cur.id, col); cur.color = col; }
      else mine.highlight = await mine.onHighlight(col, false);
      again();
    } })));
    if (cur) foot.appendChild(h('button', { class: 'lbtn', type: 'button', onclick: async () => { await mine.onRemoveHighlight(cur.id); mine.highlight = null; again(); } }, t('card.removeHighlight')));
    else foot.appendChild(h('button', { class: 'lbtn', type: 'button', onclick: async () => { mine.highlight = await mine.onHighlight('yellow', true); again(); } }, t('card.highlightSentence')));
    if (cur) {
      const ta = h('textarea', { class: 'c-noteinput', rows: '2', placeholder: t('card.notePlaceholder'), 'aria-label': t('card.notePlaceholder') });
      ta.value = cur.note || '';
      ta.addEventListener('change', () => { cur.note = ta.value.trim(); mine.onNote(cur.id, cur.note); });
      foot.appendChild(ta);
    }

    if (res && res.engine === 'offline' && c.state === 'done') head.querySelector('.c-title').appendChild(h('span', { class: 'ai-tag', html: LR.icon('device', 13) + '<span>' + U.esc(t('card.byDevice')) + '</span>' }));
    if (res && res.engine === 'ai' && c.state !== 'error') head.querySelector('.c-title').appendChild(h('span', { class: 'ai-tag', html: LR.icon('sparkle', 13) + '<span>' + U.esc(t('card.byAi')) + '</span>' }));
    body.append(dictBox, ctxBox, sent, foot);
    card.replaceChildren(head, body);
    body.scrollTop = keepScroll;
    place();
    syncSaved();
  }

  async function toggleReveal() {
    revealed = !revealed;
    if (revealed && !(res && res.sentenceT) && !sentText && sentState !== 'loading') {
      sentState = 'loading';
      render();
      const mine = ctx;
      try {
        const tr = await LR.lookup.sentence(ctx.sentence.text, ctx.book.lang, LR.settings.target());
        if (ctx !== mine) return;
        sentText = tr; sentState = 'done';
      } catch (e) {
        if (ctx !== mine) return;
        sentState = 'error'; sentText = e.code || 'service';
      }
    }
    render();
  }

  async function toggleSave() {
    const mine = ctx, j = job;
    if (j && j.ready) { try { await j.ready; } catch (_) { /* saved as written */ } }   // the base form is found in a moment
    if (!ctx || ctx !== mine) return;
    const base = baseForm(), written = mine.word.word;
    const ex = LR.vocab.get(mine.book.lang, base);
    if (ex) { await LR.vocab.remove(ex); if (ctx === mine && ex.id === savedId) savedId = null; U.toast(t('card.unsaved')); }
    else {
      const rec = await LR.vocab.add(snapshot());
      if (ctx === mine) savedId = rec.id;       // the card may have been closed while the word was being stored
      U.toast(sameWord(base, written) ? t('card.saved') : t('card.savedAs', { word: base }));
    }
    if (ctx === mine) render();
  }

  function open(c) {
    close();
    ctx = c; res = null; revealed = false; sentState = 'idle'; sentText = ''; savedId = null;
    card = h('aside', { id: 'card', class: 'card', role: 'dialog', 'aria-label': t('card.title') });
    document.body.appendChild(card);
    startScroll = $('#viewport').scrollTop;
    render();
    drawMarks();
    const q = { word: c.word.word, sentence: c.sentence.text, wStart: c.word.start - c.sentence.start, wEnd: c.word.end - c.sentence.start, src: c.book.lang, tgt: LR.settings.target(), phrase: c.phrase };
    job = LR.lookup.word(q, (r) => { if (job && ctx === c) { res = r; render(); } });
    res = job.result;
    render();
    LR.vocab.load().then(() => { if (ctx === c) render(); });
  }
  function close() {
    if (job) { job.cancel(); job = null; }
    clearMarks();
    if (card) { card.remove(); card = null; }
    ctx = null; res = null;
    LR.tts.stop();
  }

  function init() {
    document.addEventListener('pointerdown', (e) => { if (card && !card.contains(e.target) && !(e.target.closest && e.target.closest('#toasts'))) { if (!e.target.closest || !e.target.closest('#flow')) close(); } }, true);
    $('#viewport').addEventListener('scroll', () => { if (card && Math.abs($('#viewport').scrollTop - startScroll) > 60) close(); }, { passive: true });
    root.addEventListener('resize', U.debounce(() => { if (card) { place(); drawMarks(); } }, 120));
    LR.bus.on('lang', () => { if (card) render(); });
  }

  LR.card = { init, open, close, isOpen: () => !!card, speechError, _res: () => res };
})(typeof window !== 'undefined' ? window : globalThis);
