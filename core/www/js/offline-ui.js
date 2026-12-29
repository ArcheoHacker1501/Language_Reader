/* Language Reader — the language-pack manager shown in Settings under "On this device".
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util, h = U.h, t = (k, v) => LR.t(k, v);
  const OFF = LR.offline;
  const mb = (n) => (n >= 10485760 ? Math.round(n / 1048576) : Math.round(n / 104857.6) / 10) + ' MB';
  const name = (code) => OFF.langName(code, LR.settings.get('ui'));
  const pairName = (from, to) => t('off.pair', { from: name(from), to: name(to) });

  let active = null;   // the download in progress: {key, ctl, pct, label}

  function errorText(e) {
    const code = e && e.code;
    if (code === 'cancelled') return '';
    const known = ['pack-invalid', 'pack-damaged', 'pack-newer', 'pack-mixed', 'download', 'offline', 'catalog-missing', 'unsupported'];
    if (code === 'download' && LR.platform.name === 'web' && !e.status) return t('off.err.web');
    return t('off.err.' + (known.includes(code) ? code : 'download'));
  }

  /** Builds the panel. It redraws itself when packs are added or removed. */
  LR.ui.offlineBox = function () {
    const box = h('div', { class: 'packs' });
    let cat = null, catError = null, alive = true, books = [];
    const fileInput = h('input', { type: 'file', multiple: true, hidden: true, accept: '.lrpack,.gz,.bin,.spm,application/zip,application/octet-stream' });
    fileInput.addEventListener('change', async () => {
      const files = Array.from(fileInput.files || []);
      fileInput.value = '';
      if (!files.length) return;
      status.textContent = t('off.installing');
      try {
        const recs = await OFF.importFiles(files);
        status.textContent = '';
        U.toast(t('off.done', { lang: recs.map((r) => pairName(r.from, r.to)).join(', ') }));
      } catch (e) { console.warn(e); status.textContent = ''; U.toast(errorText(e) || t('off.err.pack-invalid'), { error: true }); }
      draw();
    });
    const status = h('p', { class: 'help', role: 'status' });

    async function load() {
      try { books = await LR.db.all('books'); } catch (_) { books = []; }
      await OFF.init();
      draw();
      try { cat = await OFF.catalog(); catError = null; }
      catch (e) { cat = null; catError = e; }
      if (alive) draw();
    }

    /** Downloads every pack of a route that is still missing. */
    async function get(key, legs, label) {
      if (active) return;
      const ctl = new AbortController();
      active = { key, ctl, pct: 0, label };
      draw();
      try {
        const todo = legs.filter((l) => !OFF.find(l.from, l.to)).map((l) => OFF.inCatalog(cat, l.from, l.to));
        if (todo.some((x) => !x)) throw Object.assign(new Error('download'), { code: 'download' });
        const total = todo.reduce((n, e) => n + (e.size || 1), 0);
        let before = 0;
        for (const entry of todo) {
          await OFF.install(entry, (f) => { active.pct = Math.round((before + f * (entry.size || 1)) / total * 100); LR.bus.emit('pack-progress'); }, ctl.signal);
          before += entry.size || 1;
        }
        U.toast(t('off.done', { lang: label }));
      } catch (e) {
        console.warn('pack download', e);
        const msg = errorText(e);
        if (msg) U.toast(msg, { error: true, ms: 9000, action: host().page ? { label: t('off.page'), fn: () => LR.platform.openExternal(host().page) } : null });
      }
      active = null;
      LR.bus.emit('packs');
    }
    const host = () => (LR.config && LR.config.packs) || {};
    function paint() {
      const el = box.querySelector('[data-progress]');
      if (el && active) { el.querySelector('i').style.width = active.pct + '%'; el.nextSibling.textContent = active.pct < 100 ? t('off.downloading', { pct: active.pct }) : t('off.installing'); }
    }

    function routeRow(src, tgt) {
      const legs = OFF.route(src, tgt);
      const label = pairName(src, tgt);
      const key = src + '>' + tgt;
      const row = h('div', { class: 'pack-row' });
      const main = h('div', { class: 'pack-main' }, h('div', { class: 'pack-name' }, label));
      row.appendChild(main);
      if (legs.every((l) => l.pack)) {
        row.appendChild(h('span', { class: 'pack-ok', html: LR.icon('check', 17) + '<span>' + U.esc(t('off.ready')) + '</span>' }));
        return row;
      }
      if (legs.length > 1) main.appendChild(h('div', { class: 'pack-sub' }, t('off.via')));
      if (active && active.key === key) {
        main.appendChild(h('div', { class: 'bar big', 'data-progress': '' }, h('i', { style: { width: active.pct + '%' } })));
        main.appendChild(h('div', { class: 'pack-sub' }, active.pct < 100 ? t('off.downloading', { pct: active.pct }) : t('off.installing')));
        row.appendChild(h('button', { class: 'sbtn', type: 'button', onclick: () => active && active.ctl.abort() }, t('common.cancel')));
        return row;
      }
      if (!cat) { main.appendChild(h('div', { class: 'pack-sub' }, catError ? t('off.needList') : t('common.loading'))); return row; }
      const entries = legs.filter((l) => !l.pack).map((l) => OFF.inCatalog(cat, l.from, l.to));
      if (entries.some((e) => !e)) { main.appendChild(h('div', { class: 'pack-sub' }, t('off.notAvailable'))); return row; }
      const size = entries.reduce((n, e) => n + (e.size || 0), 0);
      row.appendChild(h('button', { class: 'sbtn', type: 'button', disabled: active ? true : null, html: LR.icon('download', 17) + '<span>' + U.esc(t('off.get', { size: mb(size) })) + '</span>', onclick: () => get(key, legs, label) }));
      return row;
    }

    function draw() {
      if (!alive) return;
      const tgt = LR.settings.target();
      box.replaceChildren();
      if (!OFF.supported()) { box.appendChild(h('p', { class: 'help warn' }, t('off.unsupported'))); return; }
      box.appendChild(h('p', { class: 'help' }, t('off.help')));

      /* the languages of the books on the shelf */
      const langs = Array.from(new Set(books.map((b) => b.lang).filter((l) => l && l !== tgt && l !== 'xx')));
      box.appendChild(h('div', { class: 'pack-head' }, t('off.books', { lang: name(tgt) })));
      if (!langs.length) box.appendChild(h('p', { class: 'help' }, books.some((b) => b.lang === tgt) ? t('off.allSame', { lang: name(tgt) }) : t('off.noBooks')));
      langs.forEach((l) => box.appendChild(routeRow(l, tgt)));

      /* any other language of the catalog */
      if (cat) {
        // every language that has a pack into English (and, for another target, one from English on)
        const onward = tgt === OFF.HUB || !!(OFF.inCatalog(cat, OFF.HUB, tgt) || OFF.find(OFF.HUB, tgt));
        const set = new Set(onward ? cat.packs.filter((p) => p.to === OFF.HUB).map((p) => p.from) : []);
        if (onward && tgt !== OFF.HUB) set.add(OFF.HUB);
        const others = Array.from(set).filter((c) => OFF.codes(tgt).indexOf(c) < 0 && !langs.some((l) => OFF.codes(l).indexOf(c) >= 0)).map((c) => ({ value: c, label: name(c) })).sort((x, y) => x.label.localeCompare(y.label));
        if (others.length) {
          const slot = h('div');
          const sel = LR.ui.select([{ value: '', label: t('off.choose') }].concat(others), box.dataset.other || '', (v) => { box.dataset.other = v; slot.replaceChildren(v ? routeRow(v, tgt) : ''); });
          if (box.dataset.other && others.some((o) => o.value === box.dataset.other)) slot.appendChild(routeRow(box.dataset.other, tgt));
          box.appendChild(LR.ui.field(t('off.other'), sel));
          box.appendChild(slot);
        }
      } else if (catError) {
        // a page in a plain browser is not allowed to read the pack host: that is not a missing connection
        const inBrowser = LR.platform.name === 'web' && !(root.navigator && navigator.onLine === false);
        box.appendChild(h('p', { class: 'help warn' }, t(catError.code === 'catalog-missing' ? 'off.err.catalog-missing' : (inBrowser ? 'off.err.web' : 'off.err.offline'))));
      }

      /* what is on the device */
      const installed = OFF.list();
      box.appendChild(h('div', { class: 'pack-head' }, t('off.installed')));
      if (!installed.length) box.appendChild(h('p', { class: 'help' }, t('off.none')));
      installed.forEach((p) => box.appendChild(h('div', { class: 'pack-row' },
        h('div', { class: 'pack-main' }, h('div', { class: 'pack-name' }, pairName(p.from, p.to)), h('div', { class: 'pack-sub' }, mb(p.bytes))),
        h('button', { class: 'lbtn', type: 'button', onclick: async () => { await OFF.remove(p.id); U.toast(t('off.removed')); } }, t('off.remove')))));

      box.appendChild(h('div', { class: 'btn-row left wrap' },
        h('button', { class: 'sbtn', type: 'button', html: LR.icon('upload', 17) + '<span>' + U.esc(t('off.addFile')) + '</span>', onclick: () => fileInput.click() }),
        host().page ? h('button', { class: 'lbtn', type: 'button', onclick: () => LR.platform.openExternal(host().page) }, t('off.page')) : null));
      box.appendChild(h('p', { class: 'help' }, t('off.fileHelp')));
      box.append(status, fileInput);
    }

    const offPacks = LR.bus.on('packs', () => draw());
    const offProg = LR.bus.on('pack-progress', paint);
    const offBooks = LR.bus.on('books-changed', () => load());
    const offSet = LR.bus.on('setting', (e) => { if (e && (e.key === 'target' || e.key === 'ui')) draw(); });
    box._dispose = () => { alive = false; offPacks(); offProg(); offBooks(); offSet(); };
    load();
    return box;
  };
})(typeof window !== 'undefined' ? window : globalThis);
