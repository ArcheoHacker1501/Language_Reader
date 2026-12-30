/* Language Reader — the bookshelf and the "add a book" flow.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util, $ = U.$, h = U.h, t = (k, v) => LR.t(k, v);
  let coverUrls = [];
  const CLOTH = ['#22406e', '#1f5a4a', '#7a2a35', '#8a6a1c', '#3f4752', '#4a3470'];

  let drawing = 0;
  async function render() {
    // Several things ask for the shelf at once (a book was added, the saved words changed, the language changed).
    // Everything is read first and the shelf is then drawn in one go by the latest request only: drawn by two
    // at the same time, every book would stand there twice.
    const my = ++drawing;
    const shelf = $('#shelf');
    const books = (await LR.db.all('books')).sort((a, b) => (b.opened || b.added) - (a.opened || a.added));
    const words = await LR.vocab.all(), now = Date.now();
    if (my !== drawing) return;
    coverUrls.forEach((u) => URL.revokeObjectURL(u)); coverUrls = [];
    shelf.innerHTML = '';
    $('#lib-empty').hidden = books.length > 0;
    shelf.hidden = books.length === 0;
    for (const b of books) {
      const pct = b.pos ? Math.round((b.pos.pct || 0) * 100) : 0;
      const cover = h('button', { class: 'cover', type: 'button', 'aria-label': t('lib.open', { title: b.title }), onclick: () => LR.app.openBook(b.id) });
      if (b.hasCover) {
        const img = h('img', { alt: '', draggable: 'false' });
        cover.appendChild(img);
        LR.db.get('assets', [b.id, '\u0000cover']).then((row) => {
          if (!cover.isConnected) return;      // the shelf was drawn again meanwhile
          if (row && row.blob) { const u = URL.createObjectURL(row.blob); coverUrls.push(u); img.src = u; } else genCover(cover, b);
        }).catch(() => genCover(cover, b));
      } else genCover(cover, b);
      const wc = LR.study.counts(words, b.id, now);
      const more = U.iconBtn('more', t('lib.more'), (e) => { e.stopPropagation(); bookMenu(b, wc); }, 'ghost sm');
      const chip = wc.total ? h('button', { class: 'book-words', type: 'button', title: t('lib.words'), 'aria-label': t('lib.words') + ': ' + wc.total, onclick: () => LR.ui.openVocab({ bookId: b.id }),
        html: LR.icon('star', 14) + '<span>' + wc.total + '</span>' + (wc.due ? '<span class="due">' + U.esc(t('study.dueN', { n: wc.due })) + '</span>' : '') }) : null;
      shelf.appendChild(h('article', { class: 'book', 'data-id': b.id },
        h('div', { class: 'cover-box' }, cover),
        h('div', { class: 'book-info' },
          h('div', { class: 'book-title', lang: b.lang, dir: 'auto', title: b.title }, b.title),
          h('div', { class: 'book-author', dir: 'auto' }, b.author || ''),
          h('div', { class: 'book-meta' }, h('span', null, LR.langs.name(b.lang)), h('span', { class: 'pct' }, b.pos ? pct + '%' : t('lib.new')), more),
          h('div', { class: 'bar', role: 'presentation' }, h('i', { style: { width: pct + '%' } })),
          chip)));
    }
  }
  function genCover(cover, b) {
    cover.classList.add('gen');
    cover.style.setProperty('--cloth', CLOTH[parseInt(U.hash(b.title).slice(0, 4), 36) % CLOTH.length]);
    // (a missing author must not be handed to replaceChildren: it would be written out as "null")
    cover.replaceChildren(h('span', { class: 'gc-title', lang: b.lang, dir: 'auto' }, b.title));
    if (b.author) cover.appendChild(h('span', { class: 'gc-author', dir: 'auto' }, b.author));
  }

  function bookMenu(b, wc) {
    const ov = LR.ui.sheet({
      title: b.title, cls: 'menu', focus: false,
      content: [
        h('button', { class: 'row', type: 'button', onclick: () => { ov.close(); LR.app.openBook(b.id); } }, t('lib.read')),
        wc && wc.total ? h('button', { class: 'row', type: 'button', onclick: () => { ov.close(); LR.study.open({ bookId: b.id, title: b.title }); } }, h('span', { class: 'row-main' }, t('lib.study')), wc.due ? h('span', { class: 'row-meta' }, t('study.dueN', { n: wc.due })) : null) : null,
        wc && wc.total ? h('button', { class: 'row', type: 'button', onclick: () => { ov.close(); LR.ui.openVocab({ bookId: b.id }); } }, h('span', { class: 'row-main' }, t('lib.words')), h('span', { class: 'row-meta' }, String(wc.total))) : null,
        h('button', { class: 'row', type: 'button', onclick: () => { ov.close(); editBook(b); } }, t('lib.edit')),
        h('button', { class: 'row danger', type: 'button', onclick: async () => { ov.close(); if (await LR.ui.confirm(t('lib.deleteAsk', { title: b.title }), t('common.delete'), true)) { await LR.importer.remove(b.id); render(); } } }, t('lib.delete'))
      ]
    });
  }
  function detailsForm(v) {
    const title = h('input', { type: 'text', value: v.title || '' });
    const author = h('input', { type: 'text', value: v.author || '' });
    const lang = LR.ui.select([{ value: '', label: t('imp.chooseLang') }].concat(LR.ui.langOptions()), v.lang || '', () => {});
    return { title, author, lang, nodes: [LR.ui.field(t('imp.title'), title), LR.ui.field(t('imp.author'), author), LR.ui.field(t('imp.lang'), lang, v.langHelp || t('imp.langHelp'))] };
  }
  function editBook(b) {
    const f = detailsForm(b);
    const ov = LR.ui.sheet({
      title: t('lib.edit'), cls: 'form',
      content: [f.nodes, h('div', { class: 'btn-row' },
        h('button', { class: 'sbtn', type: 'button', onclick: () => ov.close() }, t('common.cancel')),
        h('button', { class: 'pbtn', type: 'button', onclick: async () => { b.title = f.title.value.trim() || b.title; b.author = f.author.value.trim(); if (f.lang.value) b.lang = f.lang.value; await LR.db.put('books', b); ov.close(); render(); } }, t('common.save')))]
    });
  }

  function errorMessage(e) {
    const code = e && e.code;
    const known = ['pdf-no-text', 'pdf-password', 'pdf-invalid', 'epub-drm', 'epub-invalid', 'epub-empty', 'unsupported'];
    if (e && e.name === 'QuotaExceededError') return t('imp.err.storage');     // no room left on the device
    return t('imp.err.' + (known.includes(code) ? code : 'other'));
  }

  /** Process one file with a visible progress dialog. Resolves to the stored book, or null. */
  function importOne(file, askDetails) {
    return new Promise((resolve) => {
      let settled = false, draft = null, cancelled = false;
      const bar = h('i');
      const status = h('p', { class: 'imp-status', role: 'status' }, t('imp.reading'));
      const stage = h('div', { class: 'imp-stage' }, h('div', { class: 'bar big' }, bar), status);
      const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
      const ov = LR.ui.sheet({ title: t('imp.heading'), cls: 'form import', focus: false, onClose: () => { cancelled = true; finish(null); }, content: [h('p', { class: 'imp-file' }, file.name || ''), stage] });
      LR.importer.prepare(file, (f, info) => {
        bar.style.width = Math.round(f * 100) + '%';
        if (info && info.pages) status.textContent = t('imp.progress', { n: info.page, total: info.pages });
        else if (f >= 0.9) status.textContent = t('imp.building');
      }).then(async (d) => {
        if (cancelled) return;
        draft = d;
        if (!askDetails && draft.lang) { const book = await LR.importer.save(draft, {}); settled = true; ov.close(); resolve(book); return; }
        const f = detailsForm({ title: draft.title, author: draft.author, lang: draft.lang, langHelp: draft.detected ? t('imp.langDetected', { lang: LR.langs.name(draft.detected) }) : t('imp.langHelp') });
        const stats = t('imp.stats', { words: Math.round(draft.chars / 6).toLocaleString(), chapters: draft.sections.filter((x) => !x.cont).length });
        let storing = false;
        const go = async (openNow) => {
          if (storing) return;                 // a second tap while the book is being stored must not store it again
          if (!f.lang.value) { f.lang.focus(); f.lang.classList.add('invalid'); return; }
          storing = true;
          U.$$('.btn-row button', stage).forEach((b) => { b.disabled = true; });
          let book;
          try { book = await LR.importer.save(draft, { title: f.title.value, author: f.author.value, lang: f.lang.value }); }
          catch (e) { failed(e); return; }
          settled = true; ov.close(); resolve(openNow ? Object.assign(book, { _open: true }) : book);
        };
        stage.replaceChildren(h('p', { class: 'imp-done', html: LR.icon('check', 18) + '<span>' + U.esc(stats) + '</span>' }), f.nodes[0], f.nodes[1], f.nodes[2],
          h('div', { class: 'btn-row' },
            h('button', { class: 'sbtn', type: 'button', onclick: () => go(false) }, t('imp.addOnly')),
            h('button', { class: 'pbtn', type: 'button', onclick: () => go(true) }, t('imp.addOpen'))));
        setTimeout(() => { const b = stage.querySelector('.pbtn'); if (b) b.focus(); }, 30);
      }).catch((e) => { if (!cancelled) failed(e); });
      function failed(e) {
        console.warn('import failed', e);
        stage.replaceChildren(h('p', { class: 'imp-error' }, errorMessage(e)), h('div', { class: 'btn-row' }, h('button', { class: 'pbtn', type: 'button', onclick: () => ov.close() }, t('common.close'))));
      }
    });
  }

  async function importFiles(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    let last = null, n = 0;
    for (const f of files) {
      const book = await importOne(f, files.length === 1);
      if (book) { last = book; n++; }
    }
    await render();
    if (files.length > 1 && n) U.toast(t('imp.added', { n }));
    if (last && last._open) LR.app.openBook(last.id);
  }

  function init() {
    const input = $('#file-input');
    const pick = () => { input.value = ''; input.click(); };
    $('#btn-add').addEventListener('click', pick);
    $('#btn-add-empty').addEventListener('click', pick);
    input.addEventListener('change', () => importFiles(input.files));
    $('#btn-settings').addEventListener('click', () => LR.ui.openSettings());
    $('#btn-vocab').addEventListener('click', () => LR.ui.openVocab());

    // drag files onto the window (desktop)
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    root.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; document.body.classList.add('dropping'); e.preventDefault(); } });
    root.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    root.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dropping'); });
    root.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth = 0; document.body.classList.remove('dropping');
      if (!$('#reader').hidden) LR.app.showLibrary();
      importFiles(e.dataTransfer.files);
    });
    LR.bus.on('books-changed', () => { if (!$('#library').hidden) render(); });
    LR.bus.on('vocab', U.debounce(() => { if (!$('#library').hidden) render(); }, 250));
    LR.bus.on('lang', () => render());
  }

  LR.library = { init, render, importFiles };
})(typeof window !== 'undefined' ? window : globalThis);
