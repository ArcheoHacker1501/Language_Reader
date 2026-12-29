/* Language Reader — the word card: meaning in this sentence first, other meanings, pronunciation,
 * and the sentence translation hidden behind bars until the reader asks for it.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util, $ = U.$, h = U.h, t = (k, v) => LR.t(k, v);

  /* ---------- saved words ---------- */
  let vocab = null;
  const vkey = (lang, word) => lang + '|' + String(word).toLocaleLowerCase();
  LR.vocab = {
    async load() { if (!vocab) { vocab = new Map(); (await LR.db.all('vocab')).forEach((v) => vocab.set(vkey(v.lang, v.word), v)); } return vocab; },
    get: (lang, word) => (vocab ? vocab.get(vkey(lang, word)) || null : null),
    async add(rec) { await LR.vocab.load(); rec.id = rec.id || U.uid(); rec.ts = rec.ts || Date.now(); vocab.set(vkey(rec.lang, rec.word), rec); await LR.db.put('vocab', rec); LR.bus.emit('vocab'); return rec; },
    async update(rec) { await LR.vocab.load(); vocab.set(vkey(rec.lang, rec.word), rec); await LR.db.put('vocab', rec); LR.bus.emit('vocab'); return rec; },
    async remove(rec) { await LR.vocab.load(); vocab.delete(vkey(rec.lang, rec.word)); await LR.db.del('vocab', rec.id); LR.bus.emit('vocab'); },
    all: async () => Array.from((await LR.vocab.load()).values()).sort((a, b) => b.ts - a.ts),
    reset() { vocab = null; }
  };

  /* ---------- card ---------- */
  let card = null, ctx = null, job = null, res = null, marks = [], revealed = false, sentState = 'idle', sentText = '', startScroll = 0;
  const hinted = new Set();

  function speechError(e, lang) {
    const name = LR.langs.name(lang);
    if (e && e.code === 'tts-missing') U.toast(t('tts.missing', { lang: name }), { error: true, action: LR.platform.name === 'android' ? { label: t('tts.install'), fn: () => LR.platform.installVoices() } : null });
    else U.toast(t(LR.platform.name === 'electron' ? 'tts.noneDesktop' : 'tts.none', { lang: name }), { error: true, ms: 7000 });
  }
  function speak(text, btn) {
    if (btn) btn.classList.add('busy');
    LR.tts.speak(text, ctx.book.lang).then((engine) => {
      if (engine === 'espeak' && !LR.settings.get('seenEspeakHint')) { LR.settings.set('seenEspeakHint', true); U.toast(t('tts.basic', { lang: LR.langs.name(ctx.book.lang) }), { ms: 7000 }); }
    }).catch((e) => speechError(e, ctx.book.lang)).finally(() => { if (btn) btn.classList.remove('busy'); });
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

  function render() {
    if (!card || !ctx) return;
    const keepScroll = card.querySelector('.c-body') ? card.querySelector('.c-body').scrollTop : 0;
    const tgt = LR.settings.target();
    const body = h('div', { class: 'c-body' });

    /* head */
    const spk = U.iconBtn('speaker', t('card.listen'), () => speak(ctx.word.word, spk), 'ghost');
    const saved = LR.vocab.get(ctx.book.lang, ctx.word.word);
    const star = U.iconBtn(saved ? 'starOn' : 'star', t(saved ? 'card.unsave' : 'card.save'), toggleSave, 'ghost' + (saved ? ' on' : ''));
    const head = h('div', { class: 'c-head' },
      h('div', { class: 'c-title' },
        h('div', { class: 'c-word', lang: ctx.book.lang, dir: 'auto' }, ctx.word.word),
        (res && (res.lemma || res.pos)) ? h('div', { class: 'c-lemma' }, res.lemma && res.lemma.toLocaleLowerCase() !== ctx.word.word.toLocaleLowerCase() ? h('span', { lang: ctx.book.lang }, res.lemma) : null, res.pos ? h('i', null, res.pos) : null) : null),
      spk, star, U.iconBtn('close', t('common.close'), close, 'ghost'));

    /* meaning in this sentence */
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
    // reading with "On this device" but no pack for this language: offer it (once per language when the online answer came)
    if (res && res.hint === 'no-pack' && (c.state === 'error' || !hinted.has(ctx.book.lang))) {
      if (c.state === 'done') hinted.add(ctx.book.lang);
      ctxBox.append(h('div', { class: 'c-hint' }, t('card.noPack', { lang: LR.langs.name(ctx.book.lang) }) + ' ',
        h('button', { class: 'lbtn', type: 'button', onclick: () => { close(); LR.ui.openSettings('translation'); } }, t('card.getPack'))));
    }
    if (res && res.notice) ctxBox.append(h('div', { class: 'c-hint warn' }, t('ai.err.' + res.notice) + (res.noticeDetail ? ' (' + res.noticeDetail + ')' : '') + ' ' + t('card.usedFree')));

    /* other meanings */
    const others = h('div', { class: 'c-others' });
    if (res) {
      const items = [];
      if (res.meanings && res.meanings.length) res.meanings.forEach((m) => items.push(h('li', { lang: tgt }, m)));
      if (res.literal && c.kind !== 'literal') items.push(h('li', { lang: tgt }, res.literal, h('span', { class: 'tag' }, t('card.aloneTag'))));
      if (items.length) others.append(h('div', { class: 'c-label' }, t('card.otherMeanings')), h('ol', { class: 'c-list' }, items));
      if (res.note) others.append(h('p', { class: 'c-note', lang: tgt }, res.note));
      const d = res.dict;
      if (d) {
        others.append(h('div', { class: 'c-label' }, t(tgt === 'en' ? 'card.dictionary' : 'card.dictionaryEn')));
        if (d.form) others.append(h('p', { class: 'c-form' }, d.form));
        else if (d.approx) others.append(h('p', { class: 'c-form' }, t('card.closest', { word: d.term })));
        d.entries.slice(0, 3).forEach((en) => {
          others.append(h('div', { class: 'c-pos' }, d.lemma && d.lemma !== ctx.word.word ? h('span', { lang: ctx.book.lang }, d.lemma + ' ') : null, h('i', null, en.pos)));
          others.append(h('ol', { class: 'c-list', lang: 'en' }, en.defs.slice(0, 5).map((x) => h('li', null, x))));
        });
        others.append(h('p', { class: 'c-src' }, 'Wiktionary, CC BY-SA'));
      } else if (res.dictState === 'loading' && res.engine === 'free' && !ctx.phrase) others.append(h('div', { class: 'skel short' }));
    }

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
    LR.reader.HL_COLORS.forEach((col) => foot.appendChild(h('button', { class: 'dot hl-' + col + (cur && cur.color === col ? ' on' : ''), type: 'button', title: t('hl.' + col), 'aria-label': t('hl.' + col), onclick: async () => {
      if (cur) { await ctx.onRecolor(cur.id, col); cur.color = col; }
      else ctx.highlight = await ctx.onHighlight(col, false);
      render(); drawMarks();
    } })));
    if (cur) foot.appendChild(h('button', { class: 'lbtn', type: 'button', onclick: async () => { await ctx.onRemoveHighlight(cur.id); ctx.highlight = null; render(); drawMarks(); } }, t('card.removeHighlight')));
    else foot.appendChild(h('button', { class: 'lbtn', type: 'button', onclick: async () => { ctx.highlight = await ctx.onHighlight('yellow', true); render(); drawMarks(); } }, t('card.highlightSentence')));
    if (cur) {
      const ta = h('textarea', { class: 'c-noteinput', rows: '2', placeholder: t('card.notePlaceholder'), 'aria-label': t('card.notePlaceholder') });
      ta.value = cur.note || '';
      ta.addEventListener('change', () => { cur.note = ta.value.trim(); ctx.onNote(cur.id, cur.note); });
      foot.appendChild(ta);
    }

    if (res && res.engine === 'offline' && c.state === 'done') head.querySelector('.c-title').appendChild(h('span', { class: 'ai-tag', html: LR.icon('device', 13) + '<span>' + U.esc(t('card.byDevice')) + '</span>' }));
    if (res && res.engine === 'ai' && c.state !== 'error') head.querySelector('.c-title').appendChild(h('span', { class: 'ai-tag', html: LR.icon('sparkle', 13) + '<span>' + U.esc(t('card.byAi')) + '</span>' }));
    body.append(ctxBox, others, sent, foot);
    card.replaceChildren(head, body);
    body.scrollTop = keepScroll;
    place();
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
    const ex = LR.vocab.get(ctx.book.lang, ctx.word.word);
    if (ex) { await LR.vocab.remove(ex); U.toast(t('card.unsaved')); }
    else {
      await LR.vocab.add({
        lang: ctx.book.lang, tgt: LR.settings.target(), word: ctx.word.word, lemma: (res && res.lemma) || '',
        meaning: res && res.context.state === 'done' ? res.context.text : '', sentence: ctx.sentence.text,
        sentenceT: (res && res.sentenceT) || (sentState === 'done' ? sentText : ''), bookId: ctx.book.id, bookTitle: ctx.book.title, b: ctx.b, o: ctx.word.start
      });
      U.toast(t('card.saved'));
    }
    render();
  }

  function open(c) {
    close();
    ctx = c; res = null; revealed = false; sentState = 'idle'; sentText = '';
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
