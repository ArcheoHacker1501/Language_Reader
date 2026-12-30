/* Language Reader — the list of dictionaries kept on this device, shown in Settings (4.0).
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util, h = U.h, t = (k, v) => LR.t(k, v);
  const D = LR.dict;
  const mb = (n) => (n >= 10485760 ? Math.round(n / 1048576) : Math.max(0.1, Math.round(n / 104857.6) / 10)) + ' MB';
  const name = (code) => LR.offline.langName(code, LR.settings.get('ui'));     // "sh" (Croatian, Serbian) has no entry of its own in the app: its name comes from the system
  let active = null;   // the download in progress: {id, ctl, pct}

  function errorText(e) {
    const code = e && e.code;
    if (code === 'cancelled') return '';
    if (code === 'download' && LR.platform.name === 'web' && !e.status) return t('off.err.web');
    return t({ 'dict-invalid': 'dic.err.invalid', 'dict-damaged': 'dic.err.damaged', 'dict-newer': 'dic.err.newer', 'dict-storage': 'dic.err.storage', offline: 'off.err.offline' }[code] || 'off.err.download');
  }

  LR.ui.dictionariesBox = function () {
    const box = h('div', { class: 'packs dicts' });
    let cat = null, catError = null, alive = true, books = [];
    const status = h('p', { class: 'help', role: 'status' });
    const fileInput = h('input', { type: 'file', multiple: true, hidden: true, accept: '.lrdict,application/zip,application/octet-stream' });
    fileInput.addEventListener('change', async () => {
      const files = Array.from(fileInput.files || []);
      fileInput.value = '';
      if (!files.length) return;
      status.textContent = t('off.installing');
      try { const recs = await D.importFiles(files); status.textContent = ''; U.toast(t('dic.done', { lang: recs.map((r) => name(r.from)).join(', ') })); }
      catch (e) { console.warn(e); status.textContent = ''; U.toast(errorText(e) || t('dic.err.invalid'), { error: true }); }
      draw();
    });

    async function load() {
      try { books = await LR.db.all('books'); } catch (_) { books = []; }
      await D.init();
      draw();
      try { cat = await D.catalog(); catError = null; } catch (e) { cat = null; catError = e; }
      if (alive) draw();
    }
    async function get(entry) {
      if (active) return;
      const ctl = new AbortController();
      active = { id: entry.id, ctl, pct: 0 };
      draw();
      try {
        await D.install(entry, (f) => { active.pct = Math.round(f * 100); LR.bus.emit('dict-progress'); }, ctl.signal);
        U.toast(t('dic.done', { lang: name(entry.from) }));
      } catch (e) {
        console.warn('dictionary download', e);
        const msg = errorText(e);
        if (msg) U.toast(msg, { error: true, ms: 9000, action: D.host().page ? { label: t('off.page'), fn: () => LR.platform.openExternal(D.host().page) } : null });
      }
      active = null;
      LR.bus.emit('dicts');
    }
    function paint() {
      const el = box.querySelector('[data-progress]');
      if (el && active) { el.querySelector('i').style.width = active.pct + '%'; el.nextSibling.textContent = active.pct < 100 ? t('off.downloading', { pct: active.pct }) : t('off.installing'); }
    }
    /** The English dictionary of a language, when the list also has one in the reader's own language: it knows
     *  more words, and the app looks into it for what the other one does not have. Null when there is nothing to offer. */
    function english(src, tgt) {
      if (!cat || D.code(tgt) === 'en') return null;
      const first = D.inCatalog(cat, src, tgt), en = cat.dicts.find((d) => d.from === D.code(src) && D.code(d.to) === 'en') || null;
      if (!en || !first || first.id === en.id) return null;                 // the row above is the English one already
      const have = D.find(src, 'en');
      if (have && !(String(en.ver || '') > String(have.ver || ''))) return null;      // on the device and up to date: listed below
      return row(src, tgt, en);
    }
    /** One language of the shelf (or one chosen from the list): ready, to download, or not made yet.
     *  `only`: show this entry of the list (the English dictionary beside the one in the reader's language). */
    function row(src, tgt, only) {
      const r = h('div', { class: 'pack-row' });
      const have = only ? D.find(src, only.to) : D.best(src, tgt), entry = only || (cat ? D.inCatalog(cat, src, tgt) : null);
      const explains = (to) => (D.code(to) === D.code(tgt) ? '' : t('dic.in', { lang: name(to) }));
      const main = h('div', { class: 'pack-main' }, h('div', { class: 'pack-name' }, name(src)));
      r.appendChild(main);
      // a dictionary in the reader's own language is better than the English one already here
      const better = have && entry && D.code(entry.to) === D.code(tgt) && D.code(have.to) !== D.code(tgt);
      // the same dictionary was made anew since it was put on this device
      const newer = have && entry && entry.id === have.id && String(entry.ver || '') > String(have.ver || '');
      if (have && !better && !newer) {
        if (explains(have.to)) main.appendChild(h('div', { class: 'pack-sub' }, explains(have.to)));
        r.appendChild(h('span', { class: 'pack-ok', html: LR.icon('check', 17) + '<span>' + U.esc(t('off.ready')) + '</span>' }));
        return r;
      }
      if (active && entry && active.id === entry.id) {
        main.appendChild(h('div', { class: 'bar big', 'data-progress': '' }, h('i', { style: { width: active.pct + '%' } })));
        main.appendChild(h('div', { class: 'pack-sub' }, active.pct < 100 ? t('off.downloading', { pct: active.pct }) : t('off.installing')));
        r.appendChild(h('button', { class: 'sbtn', type: 'button', onclick: () => active && active.ctl.abort() }, t('common.cancel')));
        return r;
      }
      if (!cat) { main.appendChild(h('div', { class: 'pack-sub' }, catError ? t('dic.needList') : t('common.loading'))); return r; }
      if (!entry) { main.appendChild(h('div', { class: 'pack-sub' }, t('dic.notAvailable'))); return r; }
      main.appendChild(h('div', { class: 'pack-sub' }, [t('dic.words', { n: entry.entries || 0 }), explains(entry.to)].filter(Boolean).join(' · ')));
      r.appendChild(h('button', { class: 'sbtn', type: 'button', disabled: active ? true : null, html: LR.icon('download', 17) + '<span>' + U.esc(t(newer ? 'dic.update' : 'off.get', { size: mb(entry.size || 0) })) + '</span>', onclick: () => get(entry) }));
      return r;
    }

    function draw() {
      if (!alive) return;
      const tgt = LR.settings.target();
      box.replaceChildren();
      box.appendChild(h('div', { class: 'pack-head' }, t('dic.head')));
      box.appendChild(h('p', { class: 'help' }, t('dic.help')));
      const langs = Array.from(new Set(books.map((b) => b.lang).filter((l) => l && l !== 'xx')));
      langs.forEach((l) => { box.appendChild(row(l, tgt)); const more = english(l, tgt); if (more) box.appendChild(more); });
      if (cat) {
        const others = Array.from(new Set(cat.dicts.map((d) => d.from))).filter((c) => !langs.some((l) => D.code(l) === c)).map((c) => ({ value: c, label: name(c) })).sort((x, y) => x.label.localeCompare(y.label));
        if (others.length) {
          const slot = h('div');
          const both = (v) => { const list = [row(v, tgt)], more = english(v, tgt); if (more) list.push(more); return list; };
          const sel = LR.ui.select([{ value: '', label: t('off.choose') }].concat(others), box.dataset.other || '', (v) => { box.dataset.other = v; slot.replaceChildren(); if (v) both(v).forEach((n) => slot.appendChild(n)); });
          if (box.dataset.other && others.some((o) => o.value === box.dataset.other)) both(box.dataset.other).forEach((n) => slot.appendChild(n));
          box.appendChild(LR.ui.field(t('dic.other'), sel));
          box.appendChild(slot);
        }
      } else if (catError) {
        const inBrowser = LR.platform.name === 'web' && !(root.navigator && navigator.onLine === false);
        box.appendChild(h('p', { class: 'help warn' }, t(catError.code === 'catalog-missing' ? 'dic.err.catalog' : (inBrowser ? 'off.err.web' : 'off.err.offline'))));
      }
      const installed = D.list();
      if (installed.length) {
        box.appendChild(h('div', { class: 'pack-head' }, t('dic.installed')));
        installed.forEach((d) => box.appendChild(h('div', { class: 'pack-row' },
          h('div', { class: 'pack-main' }, h('div', { class: 'pack-name' }, name(d.from)), h('div', { class: 'pack-sub' }, [t('dic.in', { lang: name(d.to) }), t('dic.words', { n: d.entries }), mb(d.bytes), d.ver].filter(Boolean).join(' · '))),
          h('button', { class: 'lbtn', type: 'button', onclick: async () => { await D.remove(d.id); U.toast(t('off.removed')); } }, t('off.remove')))));
      }
      box.appendChild(h('div', { class: 'btn-row left wrap' },
        h('button', { class: 'sbtn', type: 'button', html: LR.icon('upload', 17) + '<span>' + U.esc(t('dic.addFile')) + '</span>', onclick: () => fileInput.click() }),
        D.host().page ? h('button', { class: 'lbtn', type: 'button', onclick: () => LR.platform.openExternal(D.host().page) }, t('off.page')) : null));
      box.append(status, fileInput);
    }

    const offs = [LR.bus.on('dicts', () => draw()), LR.bus.on('dict-progress', paint), LR.bus.on('books-changed', () => load()), LR.bus.on('setting', (e) => { if (e && (e.key === 'target' || e.key === 'ui')) draw(); })];
    box._dispose = () => { alive = false; offs.forEach((f) => f()); };
    load();
    return box;
  };
})(typeof window !== 'undefined' ? window : globalThis);
