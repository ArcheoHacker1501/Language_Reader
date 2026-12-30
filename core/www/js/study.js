/* Language Reader — flashcards from the saved words of a book.
 *
 * Every saved word carries its own little history (fc: box, due, seen, ok, last). A word answered
 * right moves one box up and comes back after a longer pause; a word missed goes back to the first
 * box and returns in the same session. Three ways to practise: turn the card, choose among four
 * meanings, or write the word.
 *
 * Since 3.0 a card shows the base form of the word (gitmek); the answer gives the dictionary meaning
 * first and, last, the form met in the book with what it meant in that sentence.
 *
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util, h = U.h, t = (k, v) => LR.t(k, v);
  const DAY = 86400000;
  const PAUSE = [0, 1, 3, 7, 16, 35];          // days until a word of each box is asked again
  const SESSION = 30;                           // cards in one sitting

  const isDue = (v, now) => !v.fc || !v.fc.due || v.fc.due <= now;
  const ofBook = (all, bookId) => all.filter((v) => (bookId ? v.bookId === bookId : true));
  function counts(all, bookId, now) {
    const list = ofBook(all, bookId);
    return { total: list.length, due: list.filter((v) => isDue(v, now || Date.now())).length };
  }

  /** Record an answer. `counted` is false when the word was practised before it was due. */
  function grade(v, knew, counted, now) {
    const fc = Object.assign({ box: 0, due: 0, seen: 0, ok: 0, last: 0 }, v.fc || {});
    fc.seen++; if (knew) fc.ok++;
    fc.last = now;
    if (!knew) { fc.box = 0; fc.due = now; }
    else if (counted) { fc.box = Math.min(PAUSE.length - 1, fc.box + 1); fc.due = now + PAUSE[fc.box] * DAY - 3 * 3600000; }
    v.fc = fc;
    return v;
  }

  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/ß/g, 'ss').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const same = (a, b) => String(a || '').trim().toLocaleLowerCase() === String(b || '').trim().toLocaleLowerCase();
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; } return a; }

  /** Three wrong meanings for a multiple-choice question, taken from the reader's other words. */
  const meaningOf = (v) => String((v && (v.meaning || v.ctx)) || '').trim();   // the dictionary meaning, else the one of the sentence
  function decoys(v, pool) {
    const seen = new Set([fold(meaningOf(v))]);
    const out = [];
    for (const o of shuffle(pool.slice())) {
      const m = meaningOf(o);
      if (!m || o.lang !== v.lang || seen.has(fold(m))) continue;
      seen.add(fold(m)); out.push(m);
      if (out.length === 3) break;
    }
    return out;
  }

  /** Three other words of the same language, for the question asked the other way round. */
  function decoyWords(v, pool) {
    const seen = new Set([fold(v.word)]), mine = fold(meaningOf(v));
    const out = [];
    for (const o of shuffle(pool.slice())) {
      if (!o.word || o.lang !== v.lang || seen.has(fold(o.word)) || fold(meaningOf(o)) === mine) continue;
      seen.add(fold(o.word)); out.push(o.word);
      if (out.length === 3) break;
    }
    return out;
  }

  /* ---------- the study diary: answers per day, for the statistics ---------- */
  const dayKey = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  /** The day `back` days before the day of `ms`, at noon (calendar days: a day with a clock change is not 24 hours long). */
  const dayBefore = (ms, back) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12).getTime(); };
  let diaryP = null;
  /** The diary {"2026-12-30": {n: answers, ok: right ones}}; read once, the same object for every caller. */
  function loadDiary() {
    if (!diaryP) diaryP = LR.db.get('kv', 'study-days').then((d) => (d && typeof d === 'object' ? d : {}), () => ({}));
    return diaryP;
  }
  async function note(knew, now) {
    const d = await loadDiary(), k = dayKey(now), e = d[k] || { n: 0, ok: 0 };
    e.n++; if (knew) e.ok++;
    d[k] = e;
    try { await LR.db.put('kv', d, 'study-days'); } catch (e2) { console.warn(e2); }
  }
  /** Numbers for the statistics panel. `learned`: asked again after 16 days or more. */
  async function stats(list, now) {
    now = now || Date.now();
    const d = Object.assign({}, await loadDiary());
    const box = (v) => (v.fc ? v.fc.box || 0 : -1);
    const count = (l) => ({ total: l.length, fresh: l.filter((v) => !v.fc).length, learned: l.filter((v) => box(v) >= 4).length, learning: l.filter((v) => v.fc && box(v) < 4).length, due: l.filter((v) => isDue(v, now)).length });
    let streak = 0, best = 0, run = 0;
    const has = (ms) => !!(d[dayKey(ms)] && d[dayKey(ms)].n);
    for (let back = has(now) ? 0 : 1; has(dayBefore(now, back)); back++) streak++;
    const keys = Object.keys(d).filter((k) => d[k].n).sort();
    let prev = null;
    keys.forEach((k) => { const ms = new Date(k + 'T12:00:00').getTime(); run = prev !== null && Math.round((ms - prev) / DAY) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = ms; });
    const days = [];
    for (let i = 13; i >= 0; i--) { const k = dayKey(dayBefore(now, i)); days.push({ day: k, n: (d[k] && d[k].n) || 0, ok: (d[k] && d[k].ok) || 0 }); }
    const today = d[dayKey(now)] || { n: 0, ok: 0 };
    const all = keys.reduce((a, k) => ({ n: a.n + d[k].n, ok: a.ok + d[k].ok }), { n: 0, ok: 0 });
    const books = new Map();
    list.forEach((v) => { const id = v.bookId || ''; if (!books.has(id)) books.set(id, []); books.get(id).push(v); });
    return Object.assign(count(list), { streak, best, today, answers: all, days, books: Array.from(books.entries()).map(([id, l]) => Object.assign({ id, title: (l.find((v) => v.bookTitle) || {}).bookTitle || '' }, count(l))) });
  }

  function sentenceNode(v, blank) {
    const s = v.sentence || '';
    const p = h('p', { class: 'fc-sent', lang: v.lang, dir: 'auto' });
    if (!s) return p;
    // the sentence holds the word as it stood in the book (form), the card is filed under its base form (word)
    const w = v.form || v.word;
    const i = LR.vocab.findIn(s, w);
    if (i < 0) { if (!blank) p.textContent = s; return p; }   // the word cannot be found in the sentence: when it is asked for, the sentence stays away
    p.append(s.slice(0, i), blank ? h('span', { class: 'fc-gap', 'aria-label': '…' }, '\u2007'.repeat(Math.max(4, Math.min(12, w.length)))) : h('b', null, s.slice(i, i + w.length)), s.slice(i + w.length));
    return p;
  }

  /**
   * opts: {bookId?, words?, title?}. Opens the study screen for the words of one book, for the
   * given words, or for every saved word.
   */
  async function open(opts) {
    opts = opts || {};
    const all = await LR.vocab.all();
    const mine = (opts.words || ofBook(all, opts.bookId)).filter((v) => v.word);
    let mode = LR.settings.get('studyMode') || 'flip';
    let rev = LR.settings.get('studyDir') === 'rev';   // asked the other way round: from the meaning to the word
    let queue = [], total = 0, pos = 0, okN = 0, againN = 0, missed = [], counted = true, cur = null, flipped = false, answered = null, typed = '';
    const body = h('div', { class: 'study' });
    const ov = LR.ui.sheet({ title: opts.title ? t('study.titleOf', { title: opts.title }) : t('study.title'), cls: 'study-panel', content: body, focus: false, onClose: () => { document.removeEventListener('keydown', onKey, true); LR.tts.stop(); } });

    const usable = (v) => (mode === 'flip' && !rev) || !!meaningOf(v);
    function begin(list, isCounted) {
      counted = isCounted;
      queue = list.filter(usable).slice(0, SESSION);
      total = queue.length; pos = 0; okN = 0; againN = 0; missed = [];
      next();
    }
    function start() {
      const now = Date.now();
      const due = mine.filter((v) => isDue(v, now)).sort((a, b) => ((a.fc && a.fc.box) || 0) - ((b.fc && b.fc.box) || 0) || ((a.fc && a.fc.due) || 0) - ((b.fc && b.fc.due) || 0) || a.ts - b.ts);
      if (due.filter(usable).length) begin(due, true); else idle();
    }
    function next() {
      cur = queue.shift() || null;
      flipped = false; answered = null; typed = '';
      if (!cur) { finish(); return; }
      pos++;
      draw();
    }
    let answering = false;
    async function answer(knew) {
      // one answer per card: a second key press while the first is being stored is not a second answer
      if (!cur || answering) return;
      answering = true;
      const v = cur;
      delete v._opts;
      grade(v, knew, counted, Date.now());
      note(knew, Date.now());
      try { await LR.vocab.update(v); } catch (e) { console.warn(e); }
      if (knew) okN++;
      else { againN++; if (!missed.includes(v)) missed.push(v); }
      answering = false;
      next();
    }

    /* ---------- screens ---------- */
    function modeBar() {
      const can = mine.filter((v) => meaningOf(v)).length;
      const pool = new Set(all.filter((v) => meaningOf(v)).map((v) => v.lang + '|' + fold(meaningOf(v)))).size;
      const modes = [{ value: 'flip', label: t('study.modeFlip') }, { value: 'choose', label: t('study.modeChoose'), off: pool < 4 || !can }, { value: 'write', label: t('study.modeWrite'), off: !can }];
      if (modes.find((m) => m.value === mode && m.off)) mode = 'flip';
      if (!can) rev = false;
      const bar = h('div', { class: 'seg study-modes', role: 'radiogroup', 'aria-label': t('study.mode') });
      modes.forEach((m) => bar.appendChild(h('button', { type: 'button', role: 'radio', 'aria-checked': String(m.value === mode), class: m.value === mode ? 'on' : '', disabled: m.off ? true : null, title: m.off ? t('study.needFour') : '', onclick: () => {
        if (mode === m.value) return;
        mode = m.value; LR.settings.set('studyMode', mode);
        // the card in hand is asked again in the new way
        if (cur) { if (usable(cur)) { flipped = false; answered = null; typed = ''; draw(); } else { queue = queue.filter(usable); total = pos - 1 + queue.length; pos--; next(); } }
        else start();
      } }, m.label)));
      // which side is asked: writing always goes from the meaning to the word
      const dir = h('div', { class: 'seg study-dir', role: 'radiogroup', 'aria-label': t('study.dir') });
      [{ value: false, label: t('study.dirFwd') }, { value: true, label: t('study.dirRev') }].forEach((o) => dir.appendChild(h('button', { type: 'button', role: 'radio', 'aria-checked': String(o.value === (mode === 'write' ? true : rev)),
        class: o.value === (mode === 'write' ? true : rev) ? 'on' : '', disabled: mode === 'write' || !can ? true : null, onclick: () => {
          if (rev === o.value) return;
          rev = o.value; LR.settings.set('studyDir', rev ? 'rev' : 'fwd');
          if (cur) { delete cur._opts; if (usable(cur)) { flipped = false; answered = null; draw(); } else { queue = queue.filter(usable); total = pos - 1 + queue.length; pos--; next(); } }
          else start();
        } }, o.label)));
      return h('div', { class: 'study-bars' }, bar, dir);
    }

    function idle() {
      cur = null;
      body.replaceChildren(modeBar());
      if (!mine.length) { body.appendChild(h('p', { class: 'fc-note' }, t('study.empty'))); return; }
      const usableAll = mine.filter(usable);
      body.appendChild(h('div', { class: 'fc-end' },
        h('p', { class: 'fc-big' }, t('study.nothingDue')),
        h('p', { class: 'fc-note' }, t('study.nothingDueText')),
        usableAll.length ? h('button', { class: 'sbtn', type: 'button', onclick: () => begin(shuffle(usableAll.slice()), false) }, t('study.practiseAll', { n: Math.min(SESSION, usableAll.length) })) : null));
    }

    function finish() {
      cur = null;
      const repeat = missed.slice();
      body.replaceChildren(modeBar(), h('div', { class: 'fc-end' },
        h('p', { class: 'fc-big' }, t('study.doneTitle')),
        h('p', { class: 'fc-note' }, t('study.doneText', { ok: okN, again: againN })),
        h('div', { class: 'btn-row wrap center' },
          repeat.length ? h('button', { class: 'pbtn', type: 'button', onclick: () => begin(repeat, true) }, t('study.again')) : null,
          h('button', { class: repeat.length ? 'sbtn' : 'pbtn', type: 'button', onclick: () => ov.close() }, t('common.close')))));
      const b = body.querySelector('.pbtn'); if (b) b.focus({ preventScroll: true });
    }

    function speakBtn(text, lang) {
      const b = U.iconBtn('speaker', t('card.listen'), () => { b.classList.add('busy'); LR.tts.speak(text, lang).catch((e) => LR.card.speechError(e, lang)).finally(() => b.classList.remove('busy')); }, 'ghost');
      return b;
    }
    /** The answer: the dictionary meaning first; last, the form met in the book and what it meant there. */
    function inBook(v) {
      const m = String(v.meaning || '').trim(), c = String(v.ctx || '').trim();
      const form = v.form && !same(v.form, v.word) ? v.form : '';
      const there = m && c && !same(m, c) ? c : '';
      if (!form && !there) return null;
      return h('div', { class: 'fc-ctx', dir: 'auto' }, h('span', { class: 'lab' }, t('card.inSentence')), form ? h('b', { lang: v.lang }, form) : null, form && there ? ' — ' : null, there ? h('span', { lang: v.tgt || '' }, there) : null);
    }
    function backSide(v) {
      const m = meaningOf(v);
      return h('div', { class: 'fc-back' },
        h('div', { class: 'fc-meaning', lang: v.tgt || '', dir: 'auto' }, m ? h('mark', null, m) : h('span', { class: 'muted' }, t('study.noMeaning'))),
        inBook(v),
        v.sentenceT ? h('p', { class: 'fc-trans', lang: v.tgt || '', dir: 'auto' }, v.sentenceT) : null);
    }

    function draw() {
      const v = cur;
      const head = h('div', { class: 'fc-progress' }, h('div', { class: 'bar' }, h('i', { style: { width: Math.round((pos - 1) / Math.max(1, total) * 100) + '%' } })), h('span', null, t('study.progress', { n: Math.min(pos, total), total })));
      const card = h('div', { class: 'fc-card', 'data-mode': mode });
      const actions = h('div', { class: 'fc-actions' });

      if (mode === 'flip') {
        if (rev) { card.append(h('div', { class: 'fc-meaning ask', lang: v.tgt || '', dir: 'auto' }, h('mark', null, meaningOf(v)))); if (!flipped) card.append(sentenceNode(v, true)); }
        else card.append(h('div', { class: 'fc-word', lang: v.lang, dir: 'auto' }, v.word, speakBtn(v.word, v.lang)), sentenceNode(v, false));
        if (flipped) {
          if (rev) card.append(h('div', { class: 'fc-back' }, h('div', { class: 'fc-word', lang: v.lang, dir: 'auto' }, v.word, speakBtn(v.word, v.lang)), sentenceNode(v, false), inBook(v),
            v.sentenceT ? h('p', { class: 'fc-trans', lang: v.tgt || '', dir: 'auto' }, v.sentenceT) : null));
          else card.appendChild(backSide(v));
          actions.append(
            h('button', { class: 'sbtn fc-no', type: 'button', onclick: () => answer(false) }, t('study.notYet')),
            h('button', { class: 'pbtn fc-yes', type: 'button', onclick: () => answer(true) }, t('study.knew')));
        } else {
          card.classList.add('tap');
          card.addEventListener('click', (e) => { if (!(e.target.closest && e.target.closest('button'))) { flipped = true; draw(); } });
          actions.appendChild(h('button', { class: 'pbtn fc-show', type: 'button', onclick: () => { flipped = true; draw(); } }, t('study.showAnswer')));
        }
      } else if (mode === 'choose') {
        const goal = rev ? v.word : meaningOf(v);
        if (rev) card.append(h('div', { class: 'fc-meaning ask', lang: v.tgt || '', dir: 'auto' }, h('mark', null, meaningOf(v))), sentenceNode(v, answered === null));
        else card.append(h('div', { class: 'fc-word', lang: v.lang, dir: 'auto' }, v.word, speakBtn(v.word, v.lang)), sentenceNode(v, false));
        if (!v._opts) v._opts = shuffle([goal].concat(rev ? decoyWords(v, all) : decoys(v, all)));
        const list = h('div', { class: 'fc-options', role: 'group' });
        v._opts.forEach((m, i) => {
          const right = same(m, goal);
          const b = h('button', { class: 'fc-opt' + (answered !== null ? (right ? ' right' : (answered === i ? ' wrong' : '')) : ''), type: 'button', lang: rev ? v.lang : (v.tgt || ''), disabled: answered !== null ? true : null,
            onclick: () => { answered = i; draw(); } }, h('span', { class: 'fc-key', 'aria-hidden': 'true' }, String(i + 1)), h('span', null, m));
          list.appendChild(b);
        });
        card.appendChild(list);
        if (answered !== null) {
          const knew = same(v._opts[answered], goal);
          const more = inBook(v); if (more) card.appendChild(more);
          if (v.sentenceT) card.appendChild(h('p', { class: 'fc-trans', lang: v.tgt || '', dir: 'auto' }, v.sentenceT));
          actions.appendChild(h('button', { class: 'pbtn fc-next', type: 'button', onclick: () => { delete v._opts; answer(knew); } }, t('study.next')));
        }
      } else {
        card.append(h('div', { class: 'fc-meaning ask', lang: v.tgt || '', dir: 'auto' }, h('mark', null, meaningOf(v))), sentenceNode(v, answered === null));
        const input = h('input', { type: 'text', class: 'fc-input', lang: v.lang, autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: t('study.typeWord'), 'aria-label': t('study.typeWord'), value: typed });
        if (answered !== null) input.readOnly = true;
        const check = () => {
          typed = input.value;
          if (!typed.trim()) { input.focus(); return; }
          // the base form is asked for; the form that stood in the sentence is right as well
          answered = same(typed, v.word) || (v.form && same(typed, v.form)) || (v.lemma && same(typed, v.lemma)) ? 'right' : (fold(typed) === fold(v.word) || (v.form && fold(typed) === fold(v.form)) ? 'almost' : 'wrong');
          draw();
        };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (answered === null) check(); else answer(answered !== 'wrong'); } });
        card.appendChild(input);
        if (answered === null) actions.appendChild(h('button', { class: 'pbtn fc-check', type: 'button', onclick: check }, t('study.check')));
        else {
          card.appendChild(h('p', { class: 'fc-verdict ' + answered, role: 'status' }, answered === 'right' ? t('study.right') : t(answered === 'almost' ? 'study.almost' : 'study.wrong', { word: v.word }), speakBtn(v.word, v.lang)));
          const more = inBook(v); if (more) card.appendChild(more);
          if (v.sentenceT) card.appendChild(h('p', { class: 'fc-trans', lang: v.tgt || '', dir: 'auto' }, v.sentenceT));
          actions.appendChild(h('button', { class: 'pbtn fc-next', type: 'button', onclick: () => answer(answered !== 'wrong') }, t('study.next')));
        }
        setTimeout(() => { if (answered === null) input.focus({ preventScroll: true }); else { const n = actions.querySelector('.fc-next'); if (n) n.focus({ preventScroll: true }); } }, 30);
      }
      const place = v.bookId && v.b !== undefined && v.b !== null ? h('button', { class: 'lbtn fc-place', type: 'button', onclick: () => { ov.close(); goToWord(v); } }, t('vocab.goTo')) : null;
      body.replaceChildren(modeBar(), head, card, actions, h('div', { class: 'fc-foot' }, place, mode === 'flip' ? h('span', { class: 'fc-keys' }, t('study.keys')) : null));
      swipe(card);
    }

    /* swipe a turned card: right = knew it, left = not yet */
    function swipe(card) {
      if (mode !== 'flip') return;
      let x0 = null, y0 = 0;
      card.addEventListener('pointerdown', (e) => { if (flipped && e.pointerType !== 'mouse') { x0 = e.clientX; y0 = e.clientY; } });
      card.addEventListener('pointermove', (e) => { if (x0 !== null) { const dx = e.clientX - x0; if (Math.abs(dx) > 12) card.style.transform = 'translateX(' + dx + 'px) rotate(' + (dx / 40) + 'deg)'; } });
      const end = (e) => {
        if (x0 === null) return;
        const dx = e.clientX - x0, dy = e.clientY - y0;
        x0 = null; card.style.transform = '';
        if (Math.abs(dx) > 90 && Math.abs(dx) > Math.abs(dy) * 1.5) answer(dx > 0);
      };
      card.addEventListener('pointerup', end);
      card.addEventListener('pointercancel', () => { x0 = null; card.style.transform = ''; });
    }

    function onKey(e) {
      if (!cur || e.altKey || e.ctrlKey || e.metaKey) return;
      if (LR.ui.topSheet && LR.ui.topSheet() !== ov) return;
      const inField = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (mode === 'flip' && !inField) {
        if (!flipped && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); flipped = true; draw(); }
        else if (flipped && (e.key === 'ArrowRight' || e.key === '2')) { e.preventDefault(); answer(true); }
        else if (flipped && (e.key === 'ArrowLeft' || e.key === '1')) { e.preventDefault(); answer(false); }
      } else if (mode === 'choose' && !inField) {
        if (answered === null && /^[1-4]$/.test(e.key) && cur._opts && cur._opts[Number(e.key) - 1] !== undefined) { e.preventDefault(); answered = Number(e.key) - 1; draw(); }
        else if (answered !== null && !answering && cur._opts && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight')) { e.preventDefault(); const v = cur, knew = same(v._opts[answered], rev ? v.word : meaningOf(v)); answer(knew); }
      } else if (mode === 'write' && !inField && answered !== null && (e.key === 'Enter' || e.key === 'ArrowRight')) {
        // the answer was checked and the keyboard is not in the field any more: Enter still goes on
        e.preventDefault(); answer(answered !== 'wrong');
      }
    }
    document.addEventListener('keydown', onKey, true);
    start();
    return ov;
  }

  /** Open the book at the place the word was saved from. */
  async function goToWord(v) {
    if (!v || !v.bookId) return;
    try {
      const cur = LR.reader.book();
      if (!cur || cur.id !== v.bookId) { if (!(await LR.db.get('books', v.bookId))) { U.toast(t('vocab.bookGone'), { error: true }); return; } await LR.app.openBook(v.bookId); }
      LR.reader.goTo({ b: v.b, o: v.o || 0 }, { flash: true });
    } catch (e) { console.warn(e); }
  }

  LR.study = { open, counts, isDue, grade, goToWord, stats, _note: note, _forget: () => { diaryP = null; }, _decoys: decoys, _fold: fold, PAUSE };
})(typeof window !== 'undefined' ? window : globalThis);
