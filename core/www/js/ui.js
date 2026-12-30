/* Language Reader — overlays, reading preferences, settings and the saved-words list.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util, $ = U.$, h = U.h, t = (k, v) => LR.t(k, v);
  const UI = LR.ui = {};
  const open = [];

  UI.anyOverlay = () => open.length > 0;
  UI.closeTop = () => { if (open.length) { open[open.length - 1].close(); return true; } return false; };
  UI.topSheet = () => open[open.length - 1] || null;

  /** A panel over the page. opts: {title, content, side: 'right'|'center', cls, onClose} */
  UI.sheet = function (opts) {
    const host = $('#overlays');
    const body = h('div', { class: 'ov-body' });
    U.append(body, opts.content);
    const api = { close, body, el: null };
    const head = h('header', { class: 'ov-head' }, h('h2', null, opts.title || ''), U.iconBtn('close', t('common.close'), () => close(), 'ghost'));
    const panel = h('div', { class: 'ov-panel side-' + (opts.side || 'center') + ' ' + (opts.cls || ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title || '' }, head, body);
    const el = h('div', { class: 'ov' }, h('div', { class: 'ov-back', onclick: () => close() }), panel);
    api.el = el;
    const prevFocus = document.activeElement;
    host.appendChild(el);
    open.push(api);
    requestAnimationFrame(() => el.classList.add('in'));
    const focusable = panel.querySelector('input, select, textarea, button:not(.ghost)');
    if (focusable && opts.focus !== false) setTimeout(() => focusable.focus({ preventScroll: true }), 30);
    function close() {
      const i = open.indexOf(api);
      if (i < 0) return;
      open.splice(i, 1);
      el.classList.remove('in');
      // while it fades out the panel takes no more taps or keys (a second tap on a button would act on a closed panel)
      el.style.pointerEvents = 'none';
      try { el.inert = true; } catch (_) { /* older browsers */ }
      setTimeout(() => el.remove(), 180);
      if (opts.onClose) opts.onClose();
      if (prevFocus && prevFocus.focus) try { prevFocus.focus({ preventScroll: true }); } catch (_) { /* gone */ }
    }
    return api;
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open.length) { e.preventDefault(); e.stopPropagation(); UI.closeTop(); } }, true);

  UI.confirm = function (message, okLabel, danger) {
    return new Promise((resolve) => {
      let answered = false;
      const done = (v) => { if (!answered) { answered = true; resolve(v); ov.close(); } };
      const ov = UI.sheet({
        title: '', cls: 'confirm', focus: false, onClose: () => { if (!answered) { answered = true; resolve(false); } },
        content: [h('p', { class: 'confirm-msg' }, message), h('div', { class: 'btn-row' },
          h('button', { class: 'sbtn', type: 'button', onclick: () => done(false) }, t('common.cancel')),
          h('button', { class: 'pbtn' + (danger ? ' danger' : ''), type: 'button', onclick: () => done(true) }, okLabel || t('common.ok')))]
      });
    });
  };

  /* ---------- theme ---------- */
  const mq = root.matchMedia ? root.matchMedia('(prefers-color-scheme: dark)') : null;
  UI.applyTheme = function () {
    const pref = LR.settings.get('theme') || 'auto';
    const theme = pref === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : pref;
    document.documentElement.dataset.theme = theme;
    const meta = $('meta[name="theme-color"]');
    const desk = { light: '#dfe5e8', sepia: '#e6dabd', dark: '#0e1317' }[theme] || '#dfe5e8';
    if (meta) meta.setAttribute('content', desk);
    LR.platform.setChrome(desk, theme === 'dark');
  };
  if (mq && mq.addEventListener) mq.addEventListener('change', () => UI.applyTheme());

  /* ---------- form helpers ---------- */
  function seg(options, value, onpick, cls) {
    const box = h('div', { class: 'seg ' + (cls || ''), role: 'radiogroup' });
    options.forEach((o) => box.appendChild(h('button', { type: 'button', role: 'radio', 'aria-checked': String(o.value === value), class: o.value === value ? 'on' : '', title: o.title || '', onclick: () => { U.$$('button', box).forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-checked', 'false'); }); onpick(o.value); const me = box.children[options.indexOf(o)]; me.classList.add('on'); me.setAttribute('aria-checked', 'true'); } }, o.node || o.label)));
    return box;
  }
  function field(label, control, help) {
    const id = 'f' + U.uid();
    if (control.tagName && /^(INPUT|SELECT|TEXTAREA)$/.test(control.tagName)) control.id = id;
    return h('div', { class: 'field' }, h('label', { for: id }, label), control, help ? h('p', { class: 'help' }, help) : null);
  }
  function select(options, value, onchange) {
    const s = h('select', { onchange: () => onchange(s.value) });
    options.forEach((o) => { const op = h('option', { value: o.value }, o.label); if (o.value === value) op.selected = true; s.appendChild(op); });
    return s;
  }
  function check(label, value, onchange, help) {
    const c = h('input', { type: 'checkbox' });
    c.checked = !!value;
    c.addEventListener('change', () => onchange(c.checked));
    return h('div', { class: 'field check' }, h('label', null, c, h('span', null, label)), help ? h('p', { class: 'help' }, help) : null);
  }
  const langOptions = () => LR.langs.list.map((l) => ({ value: l.code, label: l.name + (l.name !== l.en ? ' (' + l.en + ')' : '') }));
  UI.langOptions = langOptions;
  UI.select = select; UI.field = field;

  /* ---------- reading preferences (the "Aa" panel) ---------- */
  UI.readerPrefs = function () {
    const s = LR.settings;
    const sizeOut = h('output', null, String(s.get('fontSize')));
    const bump = (d) => { const v = U.clamp((Number(s.get('fontSize')) || 19) + d, 13, 36); s.set('fontSize', v); sizeOut.textContent = String(v); };
    const sw = (name) => ({ value: name, node: h('span', { class: 'swatch sw-' + name }, t('theme.' + name)) });
    const content = [
      field(t('prefs.view'), seg([{ value: 'scroll', label: t('prefs.scroll') }, { value: 'paged', label: t('prefs.pages') }], s.get('mode'), (v) => s.set('mode', v))),
      field(t('prefs.theme'), seg(['auto', 'light', 'sepia', 'dark'].map(sw), s.get('theme'), (v) => { s.set('theme', v); UI.applyTheme(); }, 'themes')),
      field(t('prefs.size'), h('div', { class: 'stepper' }, h('button', { type: 'button', class: 'sbtn', 'aria-label': t('prefs.smaller'), onclick: () => bump(-1) }, 'A−'), sizeOut, h('button', { type: 'button', class: 'sbtn big', 'aria-label': t('prefs.larger'), onclick: () => bump(1) }, 'A+'))),
      field(t('prefs.font'), seg([{ value: 'literata', label: 'Literata' }, { value: 'serif', label: t('prefs.serif') }, { value: 'sans', label: t('prefs.sans') }], s.get('font'), (v) => s.set('font', v))),
      field(t('prefs.spacing'), seg([{ value: 1.42, label: t('prefs.tight') }, { value: 1.62, label: t('prefs.normal') }, { value: 1.85, label: t('prefs.loose') }], Number(s.get('lineHeight')), (v) => s.set('lineHeight', v))),
      field(t('prefs.width'), seg([{ value: 28, label: t('prefs.narrow') }, { value: 34, label: t('prefs.normal') }, { value: 42, label: t('prefs.wide') }], Number(s.get('measure')), (v) => s.set('measure', v))),
      check(t('prefs.justify'), s.get('justify'), (v) => s.set('justify', v)),
      LR.marks && LR.marks.supported ? check(t('prefs.markSaved'), s.get('markSaved') !== false, (v) => s.set('markSaved', v), t('prefs.markSavedHelp')) : null,
      LR.reader.book() && LR.reader.book().lang === 'tr' ? check(t('set.morph'), s.get('morph') !== false, (v) => s.set('morph', v)) : null
    ];
    return UI.sheet({ title: t('prefs.title'), side: 'right', cls: 'prefs', content, focus: false });
  };

  /* ---------- settings ---------- */
  UI.openSettings = function (jump) {
    const s = LR.settings;
    const body = h('div', { class: 'settings' });
    const section = (id, title) => { const el = h('section', { class: 'set-sec', id: 'set-' + id }, h('h3', null, title)); body.appendChild(el); return el; };

    /* languages */
    const lang = section('languages', t('set.languages'));
    lang.append(
      field(t('set.uiLang'), select(LR.i18n.available.map((l) => ({ value: l.code, label: l.name })), s.get('ui'), (v) => { s.set('ui', v); LR.i18n.setLang(v); ov.close(); UI.openSettings('languages'); })),
      field(t('set.targetLang'), select([{ value: '', label: t('set.sameAsUi') }].concat(langOptions()), s.get('target'), (v) => s.set('target', v)), t('set.targetHelp')));

    /* translation engines */
    const tr = section('translation', t('set.translation'));
    const freeBox = h('div', { class: 'sub' }), aiBox = h('div', { class: 'sub' }), offBox = h('div', { class: 'sub' }), dictBox = h('div', { class: 'sub' });
    const packs = UI.offlineBox();
    offBox.appendChild(packs);
    // the dictionary entry is fetched for both engines that do not write one themselves
    const showEngine = (v) => { offBox.hidden = v !== 'offline'; freeBox.hidden = v !== 'free'; aiBox.hidden = v !== 'ai'; dictBox.hidden = v === 'ai'; };
    tr.append(field(t('set.engine'), seg([{ value: 'offline', label: t('set.engineOffline') }, { value: 'free', label: t('set.engineFree') }, { value: 'ai', label: t('set.engineAi') }], s.get('engine'), (v) => { s.set('engine', v); showEngine(v); }, 'wrap'), t('set.engineHelp')));
    const email = h('input', { type: 'email', inputmode: 'email', autocomplete: 'email', placeholder: 'name@example.com', value: s.get('mmEmail') || '' });
    email.addEventListener('change', () => s.set('mmEmail', email.value.trim()));
    freeBox.append(field(t('set.mmEmail'), email, t('set.mmEmailHelp')));
    dictBox.append(check(t('set.wiktionary'), s.get('wiktionary'), (v) => s.set('wiktionary', v), t('set.wiktionaryHelp')));
    const dicts = UI.dictionariesBox ? UI.dictionariesBox() : null;
    if (dicts) dictBox.append(dicts);

    const presets = LR.lookup.AI_PRESETS;
    const key = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', value: s.get('aiKey') || '' });
    const model = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', value: s.get('aiModel') || '' });
    const base = h('input', { type: 'url', autocomplete: 'off', spellcheck: 'false', value: s.get('aiBase') || '' });
    const testOut = h('span', { class: 'test-out', role: 'status' });
    const fillPreset = () => { const p = presets[s.get('aiPreset')] || presets.anthropic; key.placeholder = p.keyHint || ''; model.placeholder = p.model || ''; base.placeholder = p.base || 'https://…/v1'; };
    key.addEventListener('change', () => s.set('aiKey', key.value.trim()));
    model.addEventListener('change', () => s.set('aiModel', model.value.trim()));
    base.addEventListener('change', () => s.set('aiBase', base.value.trim()));
    const testBtn = h('button', { class: 'sbtn', type: 'button', onclick: async () => {
      s.set('aiKey', key.value.trim()); s.set('aiModel', model.value.trim()); s.set('aiBase', base.value.trim());
      testOut.className = 'test-out'; testOut.textContent = t('common.loading');
      try { await LR.lookup.aiTest(); testOut.classList.add('ok'); testOut.textContent = t('set.aiOk'); }
      catch (e) { testOut.classList.add('bad'); testOut.textContent = t('ai.err.' + (e.code || 'ai-error')) + (e.detail ? ' (' + e.detail + ')' : ''); }
    } }, t('set.aiTest'));
    aiBox.append(
      field(t('set.aiProvider'), select(Object.keys(presets).map((k) => ({ value: k, label: presets[k].label })), s.get('aiPreset'), (v) => { s.set('aiPreset', v); s.set('aiModel', ''); s.set('aiBase', ''); model.value = ''; base.value = ''; fillPreset(); })),
      field(t('set.aiKey'), key, t('set.aiKeyHelp')),
      field(t('set.aiModel'), model, t('set.aiModelHelp')),
      field(t('set.aiBase'), base, t('set.aiBaseHelp')),
      h('div', { class: 'btn-row left' }, testBtn, testOut),
      h('p', { class: 'help' }, t('set.aiPrivacy')));
    fillPreset();
    tr.append(offBox, freeBox, aiBox, dictBox);
    showEngine(s.get('engine'));

    /* speech */
    const sp = section('speech', t('set.speech'));
    const rate = h('input', { type: 'range', min: '0.5', max: '1.3', step: '0.05', value: String(s.get('ttsRate') || 0.9) });
    const rateOut = h('output', null, Math.round((s.get('ttsRate') || 0.9) * 100) + '%');
    rate.addEventListener('input', () => { rateOut.textContent = Math.round(rate.value * 100) + '%'; });
    rate.addEventListener('change', () => s.set('ttsRate', Number(rate.value)));
    const rb = LR.reader.book();
    let vLang = (rb && rb.lang) || 'en';
    const voiceSel = h('select');
    const fillVoices = async () => {
      const list = await LR.tts.voicesFor(vLang);
      const chosen = (s.get('ttsVoices') || {})[vLang] || '';
      voiceSel.innerHTML = '';
      voiceSel.appendChild(h('option', { value: '' }, list.length ? t('set.voiceAuto') : (LR.platform.hasNativeSpeech ? t('set.voiceSystem') : t('set.voiceNone'))));
      list.forEach((v) => { const o = h('option', { value: v.voiceURI }, v.name + ' — ' + v.lang); if (v.voiceURI === chosen) o.selected = true; voiceSel.appendChild(o); });
      voiceSel.disabled = !list.length;
    };
    voiceSel.addEventListener('change', () => { const m = Object.assign({}, s.get('ttsVoices') || {}); if (voiceSel.value) m[vLang] = voiceSel.value; else delete m[vLang]; s.set('ttsVoices', m); });
    const sample = { en: 'This is how the voice sounds.', it: 'Questa è la voce che sentirai.', de: 'So klingt diese Stimme.', fr: 'Voici la voix que vous entendrez.', es: 'Así suena esta voz.', pt: 'É assim que esta voz soa.', tr: 'Bu ses böyle duyuluyor.', nl: 'Zo klinkt deze stem.' };
    sp.append(
      field(t('set.ttsRate'), h('div', { class: 'range-row' }, rate, rateOut)),
      field(t('set.voiceFor'), h('div', { class: 'two' }, select(langOptions(), vLang, (v) => { vLang = v; fillVoices(); }), voiceSel)),
      h('div', { class: 'btn-row left' },
        h('button', { class: 'sbtn', type: 'button', onclick: () => LR.tts.speak(sample[vLang] || LR.langs.name(vLang), vLang).catch((e) => LR.card.speechError(e, vLang)) }, t('set.voiceTest')),
        LR.platform.name === 'android' ? h('button', { class: 'sbtn', type: 'button', onclick: () => LR.platform.installVoices() }, t('tts.install')) : null),
      h('p', { class: 'help' }, t('set.voiceHelp.' + (LR.platform.name === 'android' ? 'android' : (LR.platform.name === 'ios' ? 'ios' : 'desktop')))));
    fillVoices();

    /* handwriting */
    const pen = section('pen', t('set.pen'));
    pen.append(check(t('set.fingerDraw'), s.get('fingerDraw'), (v) => s.set('fingerDraw', v), t('set.fingerDrawHelp')));

    /* data */
    const data = section('data', t('set.data'));
    const importInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    importInput.addEventListener('change', async () => { const f = importInput.files[0]; importInput.value = ''; if (f) { try { const n = await importBackup(JSON.parse(await f.text())); U.toast(t('set.restored', n)); } catch (e) { console.warn(e); U.toast(t('set.restoreFailed'), { error: true }); } } });
    data.append(
      h('p', { class: 'help' }, t(LR.db.isPersistent() ? 'set.dataHelp' : 'set.dataVolatile')),
      h('div', { class: 'btn-row left wrap' },
        h('button', { class: 'sbtn', type: 'button', onclick: exportBackup }, t('set.backup')),
        h('button', { class: 'sbtn', type: 'button', onclick: () => importInput.click() }, t('set.restore')),
        h('button', { class: 'sbtn', type: 'button', onclick: async () => { await LR.lookup.clearCache(); U.toast(t('set.cacheCleared')); } }, t('set.clearCache'))),
      importInput);

    /* about */
    const about = section('about', t('set.about'));
    const src = (LR.config && LR.config.source) || '';
    about.append(
      h('p', null, 'Language Reader ' + LR.version),
      LR.update.kind() === 'self' ? h('p', { class: 'help' }, t('upd.self')) : h('div', { class: 'upd-box' },
        h('div', { class: 'btn-row left' }, h('button', { class: 'sbtn upd-check', type: 'button', onclick: () => LR.update.check(true) }, t('upd.check'))),
        check(t('upd.auto'), s.get('autoUpdate') !== false, (v) => s.set('autoUpdate', v), t('upd.autoHelp'))),
      h('p', { class: 'help' }, t('set.license')),
      src ? h('p', null, h('a', { href: src, onclick: (e) => { e.preventDefault(); LR.platform.openExternal(src); } }, src)) : '',
      h('p', { class: 'help' }, t('set.credits')),
      h('p', { class: 'help' }, t('set.credits3')),
      h('p', { class: 'help' }, t('set.credits4')));

    const ov = UI.sheet({ title: t('set.title'), side: 'right', cls: 'settings-panel', content: body, focus: false, onClose: () => { packs._dispose(); if (dicts && dicts._dispose) dicts._dispose(); } });
    if (jump) setTimeout(() => { const el = body.querySelector('#set-' + jump); if (el) el.scrollIntoView({ block: 'start' }); }, 60);
    return ov;
  };

  /* ---------- backup ---------- */
  async function exportBackup() {
    const settings = LR.settings.all();
    delete settings.aiKey;
    const books = (await LR.db.all('books')).map((b) => ({ id: b.id, fp: b.fp || '', title: b.title, author: b.author, lang: b.lang, pos: b.pos }));
    const out = { app: 'language-reader', version: LR.version, exported: new Date().toISOString(), settings, books, ann: await LR.db.all('ann'), vocab: await LR.db.all('vocab'), studyDays: (await LR.db.get('kv', 'study-days').catch(() => null)) || {} };
    U.download('language-reader-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(out), 'application/json');
  }
  async function importBackup(data) {
    if (!data || data.app !== 'language-reader') throw new Error('not a backup');
    const local = await LR.db.all('books');
    const map = new Map();
    for (const b of data.books || []) {
      const hit = local.find((x) => (b.fp && x.fp === b.fp) || x.id === b.id);
      if (hit) { map.set(b.id, hit.id); if (b.pos && (!hit.pos || (b.pos.ts || 0) > (hit.pos.ts || 0))) { hit.pos = b.pos; await LR.db.put('books', hit); } }
    }
    let notes = 0, words = 0;
    for (const a of data.ann || []) { const id = map.get(a.bookId); if (!id) continue; a.bookId = id; await LR.db.put('ann', a); notes++; }
    for (const v of data.vocab || []) { if (v.bookId && map.has(v.bookId)) v.bookId = map.get(v.bookId); await LR.db.put('vocab', v); words++; }
    if (data.settings) { const keep = LR.settings.get('aiKey'); await LR.settings.replaceAll(Object.assign({}, data.settings, { aiKey: keep })); LR.i18n.setLang(LR.settings.get('ui')); UI.applyTheme(); }
    // the study diary (4.0): the days of both are joined, the larger count of a day wins
    if (data.studyDays && typeof data.studyDays === 'object') {
      const mine = (await LR.db.get('kv', 'study-days').catch(() => null)) || {};
      for (const k of Object.keys(data.studyDays)) { const d = data.studyDays[k]; if (/^\d{4}-\d\d-\d\d$/.test(k) && d && Number(d.n) > 0 && !(mine[k] && mine[k].n >= d.n)) mine[k] = { n: Number(d.n) || 0, ok: Number(d.ok) || 0 }; }
      await LR.db.put('kv', mine, 'study-days'); if (LR.study._forget) LR.study._forget();
    }
    LR.vocab.reset();
    // a backup made before 3.0 holds the words as they stood in the text
    try { await LR.vocab.migrate(); } catch (e) { console.warn(e); }
    LR.bus.emit('books-changed');
    return { notes, words };
  }
  UI._backup = { exportBackup, importBackup };

  /* ---------- saved words, book by book ---------- */
  UI.openVocab = async function (opts) {
    opts = opts || {};
    let all = await LR.vocab.all();
    const books = await LR.db.all('books');
    const listEl = h('div', { class: 'vocab-list' });
    const tools = h('div', { class: 'vocab-tools' });
    const titleOf = (id) => { const b = books.find((x) => x.id === id); if (b) return b.title; const v = all.find((x) => x.bookId === id); return (v && v.bookTitle) || t('vocab.otherBook'); };
    let book = opts.bookId || '*';          // '*' every book, '' words that belong to no book
    const rows = () => all.filter((v) => book === '*' || (v.bookId || '') === book);
    // base form, dictionary meaning; with sentences: sentence, its translation, then the form met in the book and its meaning there
    const tsv = (list, withSentence) => list.map((v) => [v.word, LR.vocab.meaningOf(v)].concat(withSentence ? [v.sentence || '', v.sentenceT || '', v.form || v.word, v.ctx || ''] : [])
      .map((x) => String(x).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
    const fileBase = () => (book && book !== '*' ? titleOf(book).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) + ' - ' : 'language-reader-');
    const study = () => { const r = rows(); if (r.length) LR.study.open({ words: r, title: book && book !== '*' ? titleOf(book) : '' }); };
    const posLabel = (p) => { const k = 'pos.' + String(p).toLowerCase(), x = t(k); return x === k ? p : x; };
    const differ = (a, b) => String(a || '').trim().toLocaleLowerCase() !== String(b || '').trim().toLocaleLowerCase();
    /** Last line of a row: the form met in the book and what it meant in that sentence. */
    const inBook = (v) => {
      const form = v.form && differ(v.form, v.word) ? v.form : '', there = v.meaning && v.ctx && differ(v.meaning, v.ctx) ? v.ctx : '';
      if (!form && !there) return null;
      return h('div', { class: 'vctx', dir: 'auto' }, h('span', { class: 'lab' }, t('card.inSentence')), form ? h('span', { lang: v.lang }, form) : null, form && there ? ' — ' : null, there ? h('span', { lang: v.tgt || '' }, there) : null);
    };

    /** Correct a saved word by hand: its base form and its meanings. */
    const editWord = (v) => {
      const inp = (val, lang) => h('input', { type: 'text', class: 'tin', value: val || '', lang: lang || '', dir: 'auto', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
      const fw = inp(v.word, v.lang), fm = inp(v.meaning, v.tgt), fc = inp(v.ctx, v.tgt);
      const err = h('p', { class: 'c-err', role: 'alert', hidden: true });
      const save = async () => {
        if (!fw.value.trim()) { fw.focus(); return; }
        const done = await LR.vocab.edit(v, { word: fw.value, meaning: fm.value, ctx: fc.value });
        if (!done) { err.hidden = false; err.textContent = t('vocab.exists', { word: fw.value.trim() }); fw.focus(); return; }
        dlg.close();
      };
      const form = h('form', { class: 'edit-word', onsubmit: (e) => { e.preventDefault(); save(); } },
        field(t('vocab.fBase'), fw, v.form && differ(v.form, v.word) ? t('vocab.fBaseHelp', { form: v.form }) : null),
        field(t('vocab.fMeaning'), fm), /\s/.test(v.word.trim()) ? null : field(t('vocab.fCtx'), fc), err,
        h('div', { class: 'btn-row' }, h('button', { class: 'sbtn', type: 'button', onclick: () => dlg.close() }, t('common.cancel')), h('button', { class: 'pbtn', type: 'submit' }, t('common.save'))));
      const dlg = UI.sheet({ title: t('vocab.editTitle'), cls: 'confirm', content: form });
    };
    /** Statistics: how many words, how many learned, the days of study. */
    const openStats = async () => {
      const st = await LR.study.stats(all);
      const tile = (n, label) => h('div', { class: 'stat' }, h('b', null, String(n)), h('span', null, label));
      const max = Math.max(1, ...st.days.map((d) => d.n));
      const chart = h('div', { class: 'stat-days', role: 'img', 'aria-label': t('stats.last14') + ': ' + st.days.map((d) => d.n).join(', ') },
        st.days.map((d) => h('div', { class: 'stat-day', title: d.day + ': ' + d.n }, h('i', { style: { height: Math.round(d.n / max * 100) + '%' } }), h('span', null, d.day.slice(8)))));
      const rowsB = st.books.sort((a, b) => b.total - a.total).map((b) => h('tr', null, h('td', null, b.id ? titleOf(b.id) : t('vocab.noBook')), h('td', null, String(b.total)), h('td', null, String(b.learned)), h('td', null, String(b.due))));
      UI.sheet({ title: t('stats.title'), cls: 'stats', focus: false, content: [
        h('div', { class: 'stat-grid' }, tile(st.total, t('stats.words')), tile(st.learned, t('stats.learned')), tile(st.learning, t('stats.learning')), tile(st.fresh, t('stats.fresh')), tile(st.due, t('stats.due'))),
        h('p', { class: 'help' }, t('stats.learnedHelp')),
        h('h3', null, t('stats.study')),
        h('div', { class: 'stat-grid' }, tile(st.streak, t('stats.streak')), tile(st.best, t('stats.best')), tile(st.today.n, t('stats.today')), tile(st.answers.n ? Math.round(st.answers.ok / st.answers.n * 100) + '%' : '—', t('stats.accuracy'))),
        h('div', { class: 'c-label' }, t('stats.last14')), chart,
        st.books.length ? h('h3', null, t('stats.byBook')) : '',
        st.books.length ? h('table', { class: 'stat-table' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', null, t('stats.words')), h('th', null, t('stats.learned')), h('th', null, t('stats.due')))), h('tbody', null, rowsB)) : '' ] });
    };

    /** A ready Anki deck (.apkg) of the words shown. */
    const openAnki = () => {
      let reverse = LR.settings.get('ankiReverse') === true, busy = false;
      const msg = h('p', { class: 'help', role: 'status' }, t('anki.help'));
      const go = h('button', { class: 'pbtn', type: 'button', onclick: async () => {
        if (busy) return;
        busy = true; go.disabled = true; msg.textContent = t('common.loading');
        try {
          const r = await LR.anki.build(rows(), { reverse, titleOf: (id) => (id ? titleOf(id) : '') });
          U.download(fileBase() + 'anki.apkg', r.blob, 'application/octet-stream');
          msg.textContent = t('anki.done', { n: r.notes, cards: r.cards });
        } catch (e) { console.warn(e); msg.textContent = t('anki.fail'); }
        busy = false; go.disabled = false;
      } }, t('anki.make'));
      UI.sheet({ title: t('anki.title'), cls: 'confirm anki', focus: false, content: [
        h('p', { class: 'confirm-msg' }, t('anki.text', { n: rows().length })),
        check(t('anki.reverse'), reverse, (v) => { reverse = v; LR.settings.set('ankiReverse', v); }), msg,
        h('div', { class: 'btn-row' }, go)] });
    };

    const drawTools = () => {
      tools.replaceChildren();
      if (!all.length) return;
      const ids = Array.from(new Set(all.map((v) => v.bookId || '')));
      if (book !== '*' && !ids.includes(book)) ids.push(book);
      const options = [{ value: '*', label: t('vocab.allBooks') + ' (' + all.length + ')' }].concat(ids.map((id) => ({ value: id, label: (id ? titleOf(id) : t('vocab.noBook')) + ' (' + all.filter((v) => (v.bookId || '') === id).length + ')' })));
      const r = rows(), due = r.filter((v) => LR.study.isDue(v, Date.now())).length;
      // with one book there is no chooser (a missing piece must not be handed to append: it would be written out as "null")
      if (ids.length > 1 || book !== '*') tools.append(select(options, book, (v) => { book = v; draw(); }));
      tools.append(
        h('button', { class: 'pbtn study-go', type: 'button', disabled: r.length ? null : true, html: LR.icon('cards', 18) + '<span>' + U.esc(t('study.study')) + '</span>' + (due ? '<span class="due">' + U.esc(t('study.dueN', { n: due })) + '</span>' : ''), onclick: study }),
        h('button', { class: 'sbtn stats-go', type: 'button', onclick: openStats }, t('stats.open')),
        h('button', { class: 'sbtn anki-go', type: 'button', disabled: r.length ? null : true, html: LR.icon('download', 18) + '<span>' + U.esc(t('vocab.anki')) + '</span>', onclick: openAnki }),
        h('button', { class: 'sbtn', type: 'button', html: LR.icon('download', 18) + '<span>' + U.esc(t('vocab.exportWords')) + '</span>', onclick: () => { if (rows().length) U.download(fileBase() + 'words.tsv', tsv(rows(), false), 'text/tab-separated-values'); } }),
        h('button', { class: 'sbtn', type: 'button', html: LR.icon('download', 18) + '<span>' + U.esc(t('vocab.exportFull')) + '</span>', onclick: () => { if (rows().length) U.download(fileBase() + 'words-sentences.tsv', tsv(rows(), true), 'text/tab-separated-values'); } }));
    };
    const draw = () => {
      drawTools();
      listEl.innerHTML = '';
      const r = rows();
      if (!r.length) { listEl.appendChild(h('p', { class: 'muted pad' }, t(book !== '*' && all.length ? 'study.empty' : 'vocab.empty'))); return; }
      r.forEach((v) => listEl.appendChild(h('div', { class: 'vrow' },
        h('div', { class: 'vmain' },
          h('div', { class: 'vword' }, h('span', { lang: v.lang, dir: 'auto' }, v.word), v.pos ? h('i', null, posLabel(v.pos)) : null),
          h('div', { class: 'vmean', lang: v.tgt || '', dir: 'auto' }, LR.vocab.meaningOf(v) || '—'),
          inBook(v),
          v.sentence ? h('div', { class: 'vsent', lang: v.lang, dir: 'auto' }, v.sentence) : null),
        v.bookId && books.some((b) => b.id === v.bookId) ? U.iconBtn('book', t('vocab.goTo'), () => { ov.close(); LR.study.goToWord(v); }, 'ghost') : null,
        U.iconBtn('speaker', t('card.listen'), () => LR.tts.speak(v.word, v.lang).catch((e) => LR.card.speechError(e, v.lang)), 'ghost'),
        U.iconBtn('pen', t('vocab.edit'), () => editWord(v), 'ghost'),
        U.iconBtn('trash', t('common.delete'), async () => { await LR.vocab.remove(v); }, 'ghost'))));
    };
    // answers given in the flashcards and deletions change the counts
    const off = LR.bus.on('vocab', async () => { all = await LR.vocab.all(); draw(); });
    draw();
    const ov = UI.sheet({ title: t('vocab.title'), side: 'right', cls: 'vocab', content: [tools, all.length ? h('p', { class: 'help pad' }, t('vocab.exportHelp')) : null, listEl], focus: false, onClose: off });
    return ov;
  };
})(typeof window !== 'undefined' ? window : globalThis);
