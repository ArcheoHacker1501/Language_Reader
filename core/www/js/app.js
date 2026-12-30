/* Language Reader — start-up and navigation between the bookshelf and the book.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util, $ = U.$, t = (k, v) => LR.t(k, v);

  // Going to the shelf and opening a book wait for each other. Two quick taps (a cover tapped twice, "back" while a
  // book is still being laid out, another book chosen at once) are carried out one after the other, so that the
  // text, notes and bookmarks of two openings can never mix.
  let nav = Promise.resolve();
  const inTurn = (fn) => { const run = nav.then(fn, fn); nav = run.then(() => {}, () => {}); return run; };
  const showLibrary = () => inTurn(showLibraryNow);
  const openBook = (id) => inTurn(() => openBookNow(id));

  async function showLibraryNow() {
    await LR.reader.close();
    $('#reader').hidden = true;
    $('#library').hidden = false;
    document.body.dataset.view = 'library';
    await LR.library.render();
  }

  async function openBookNow(id) {
    try {
      // the book is open already (the second of two taps on its cover): nothing to do
      const open = LR.reader.book();
      if (open && open.id === id && !$('#reader').hidden) return;
      $('#library').hidden = true;
      $('#reader').hidden = false;
      document.body.dataset.view = 'reader';
      await LR.reader.open(id);
    } catch (e) {
      console.error(e);
      U.toast(t('reader.openFailed'), { error: true });
      await showLibraryNow();
    }
  }

  /** Hardware back (Android) or Escape: returns true when something was closed. */
  function back() {
    if (LR.ui.closeTop()) return true;
    if (LR.card.isOpen()) { LR.card.close(); return true; }
    if (!$('#reader').hidden) { showLibrary(); return true; }
    return false;
  }

  /** Files handed over by the system ("Open with Language Reader"). */
  async function checkIncoming() {
    const list = await LR.platform.takeIncoming();
    if (!list.length) return;
    const files = [];
    for (const it of list) {
      try {
        const res = await fetch(it.url);
        const blob = await res.blob();
        files.push(new File([blob], it.name || 'book', { type: blob.type }));
      } catch (e) { console.warn('incoming file', e); }
    }
    if (files.length) { if (!$('#reader').hidden) await showLibrary(); LR.library.importFiles(files); }
  }

  async function start() {
    await LR.db.open();
    await LR.settings.load();
    LR.i18n.setLang(LR.settings.get('ui') || 'en', true);
    try { await LR.offline.init(); } catch (e) { console.warn(e); }
    try { await LR.dict.init(); } catch (e) { console.warn(e); }
    LR.ui.applyTheme();
    LR.reader.init(); LR.ink.init(); LR.card.init(); LR.library.init();
    document.body.dataset.platform = LR.platform.name;
    const last = LR.settings.get('lastBook');
    if (last && await LR.db.get('books', last)) await openBook(last); else await showLibrary();
    document.body.classList.add('ready');
    checkIncoming();
    // words saved before 3.0 are filed under their base form, once
    LR.vocab.migrate().then((n) => { if (n) U.toast(t('vocab.migrated', { n }), { ms: 7000 }); }).catch((e) => console.warn('saved words', e));
    // a new version of the app? (asked once a day at most; can be switched off in the settings)
    setTimeout(() => { LR.update.check(false).catch((e) => console.warn('update check', e)); }, 5000);
    // installed web app opened through "Open with" (File Handling API)
    if ('launchQueue' in root && root.launchQueue.setConsumer) {
      root.launchQueue.setConsumer(async (params) => {
        const files = [];
        for (const fh of (params && params.files) || []) { try { files.push(await fh.getFile()); } catch (_) { /* skip */ } }
        if (files.length) { if (!$('#reader').hidden) await showLibrary(); LR.library.importFiles(files); }
      });
    }
    if (LR.platform.name === 'web' && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  LR.app = { start, showLibrary, openBook, back, checkIncoming };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => start().catch(fatal));
  else start().catch(fatal);
  function fatal(e) {
    console.error(e);
    document.body.classList.add('ready');
    const el = document.createElement('p');
    el.className = 'fatal';
    el.textContent = 'Language Reader could not start: ' + (e && e.message ? e.message : e);
    document.body.appendChild(el);
  }
})(typeof window !== 'undefined' ? window : globalThis);
