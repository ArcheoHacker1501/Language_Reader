/* Language Reader — looking for a new version and installing it from inside the app (4.0).
 *
 *   Windows   the program downloads the new installer, checks it and starts it (windows/updater.js)
 *   Android   the app downloads the new APK, checks it and hands it to the system installer (MainActivity)
 *   macOS, iPhone/iPad   a notice with the download page (these builds are not signed by Apple, so they
 *             cannot replace themselves)
 *   web app   updates by itself; nothing to do here
 *
 * The newest version is read from the project's releases on GitHub (LR.config.updates.api). In both cases
 * the old version is not removed first: books, notes and saved words stay.
 * Licensed under GPL-3.0-or-later.
 */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util, h = U.h, t = (k, v) => LR.t(k, v);
  const A = root.LRAndroid || null, D = root.lrDesktop || null;
  const DAY = 86400000;
  const cfg = () => (LR.config && LR.config.updates) || {};
  const versionOf = (text) => { const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(text || '')); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null; };
  const newer = (a, b) => { for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; } return false; };

  /** How this copy of the app can be updated: 'windows', 'android' (by itself), 'page' (a link), 'self' (the web app). */
  function kind() {
    if (LR.platform.name === 'web') return 'self';
    if (A && A.installUpdate) return 'android';
    if (D && D.updateInstall && D.platform === 'win32') return 'windows';
    return 'page';
  }

  /** Resolves to {version, newer, notes, page, apk: {url, sha256, size} | null}. Throws when the releases cannot be read. */
  async function latest() {
    const api = cfg().api;
    if (!api) throw new Error('no-address');
    const j = await U.fetchJson(api, { cache: 'no-store', headers: { accept: 'application/vnd.github+json' } }, 20000);
    const v = versionOf(j && j.tag_name);
    if (!v) throw new Error('no-release');
    const mine = versionOf(LR.version) || [0, 0, 0];
    const assets = Array.isArray(j.assets) ? j.assets : [];
    const apkA = assets.find((x) => x && /\.apk$/i.test(String(x.name)));
    const sha = apkA && /^sha256:([0-9a-f]{64})$/i.exec(String(apkA.digest || ''));
    return { version: v.join('.'), newer: newer(v, mine), notes: String(j.body || '').trim(), page: String(j.html_url || cfg().page || ''),
      apk: apkA && sha ? { url: String(apkA.browser_download_url), sha256: sha[1].toLowerCase(), size: Number(apkA.size) || 0 } : null };
  }

  let sheet = null, state = null;      // state of a running installation: {pct, msg}
  function plain(notes) { return notes.replace(/\r/g, '').replace(/^#+\s*/gm, '').replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 14).join('\n').slice(0, 1200); }

  /** The panel that offers the new version. */
  function offer(rel) {
    if (sheet) sheet.close();
    const k0 = kind(), k = k0 === 'windows' || k0 === 'android' ? k0 : 'page';     // everywhere else the panel can only point to the page
    const status = h('p', { class: 'help upd-status', role: 'status' });
    const bar = h('div', { class: 'bar big', hidden: true }, h('i', { style: { width: '0%' } }));
    const page = () => LR.platform.openExternal(rel.page || cfg().page);
    const go = h('button', { class: 'pbtn', type: 'button' }, t(k === 'page' || (k === 'android' && !rel.apk) ? 'upd.openPage' : 'upd.install'));
    const failed = (code) => {
      bar.hidden = true; go.disabled = false; state = null;
      status.textContent = t(code === 'damaged' ? 'upd.err.damaged' : (code === 'cancelled' ? 'upd.err.cancelled' : (code === 'offline' || code === 'download' ? 'upd.err.download' : 'upd.err.install')));
      go.textContent = t('upd.openPage'); go.onclick = page;
    };
    const progress = (pct) => { bar.hidden = false; bar.firstChild.style.width = pct + '%'; status.textContent = pct < 100 ? t('off.downloading', { pct }) : t('upd.starting'); };
    go.onclick = async () => {
      if (k === 'page' || (k === 'android' && !rel.apk)) { page(); return; }
      go.disabled = true; state = { failed, progress };
      progress(0);
      if (k === 'android') { try { A.installUpdate(rel.apk.url, rel.apk.sha256); } catch (e) { console.warn(e); failed('install'); } return; }
      try {
        const r = await D.updateInstall();
        if (r && r.ok) { progress(100); status.textContent = t('upd.closing'); }
        else failed(r && r.error === 'damaged' ? 'damaged' : (r && /offline|download|no-release/.test(r.error) ? 'download' : 'install'));
      } catch (e) { console.warn(e); failed('install'); }
    };
    const notes = plain(rel.notes);
    // (`me`, not `sheet`: a second tap on "Later" arrives while the panel is fading out and `sheet` is empty again)
    const me = sheet = LR.ui.sheet({ title: t('upd.title'), cls: 'confirm update', focus: false, onClose: () => { if (sheet === me) sheet = null; }, content: [
      h('p', { class: 'confirm-msg' }, t('upd.available', { version: rel.version, current: LR.version })),
      notes ? h('pre', { class: 'upd-notes', dir: 'auto' }, notes) : null,
      h('p', { class: 'help' }, t(k === 'windows' ? 'upd.howWindows' : (k === 'android' && rel.apk ? 'upd.howAndroid' : 'upd.howPage'))),
      bar, status,
      h('div', { class: 'btn-row' }, h('button', { class: 'sbtn', type: 'button', onclick: () => { LR.db.put('kv', rel.version, 'update-skip').catch(() => {}); me.close(); } }, t('upd.later')), go)] });
  }
  // what the shells report while they work
  if (D && D.onUpdateProgress) D.onUpdateProgress((pct) => { if (state) state.progress(pct); });
  if (root.LRNative) root.LRNative.update = (what, detail) => {
    if (!state) return;
    if (what === 'progress') state.progress(Number(detail) || 0);
    else if (what === 'confirm') { state.progress(100); const s = document.querySelector('.upd-status'); if (s) s.textContent = t('upd.confirm'); }
    else if (what === 'failed') state.failed(detail);
  };

  /**
   * manual: the reader pressed "Check for updates" (always answers); otherwise the quiet check at start:
   * once a day at most, and a version put off with "Later" is not offered again.
   */
  async function check(manual) {
    if (kind() === 'self') { if (manual) U.toast(t('upd.self')); return null; }
    if (!manual) {
      if (LR.settings.get('autoUpdate') === false || (root.navigator && navigator.onLine === false)) return null;
      const last = await LR.db.get('kv', 'update-check').catch(() => 0);
      if (last && Date.now() - last < DAY) return null;
    }
    let rel;
    try { rel = await latest(); } catch (e) { if (manual) U.toast(t('upd.err.check'), { error: true }); return null; }
    LR.db.put('kv', Date.now(), 'update-check').catch(() => {});
    if (!rel.newer) { if (manual) U.toast(t('upd.none', { version: LR.version })); return rel; }
    if (!manual) {
      const skipped = await LR.db.get('kv', 'update-skip').catch(() => '');
      if (skipped === rel.version) return rel;
      U.toast(t('upd.toast', { version: rel.version }), { ms: 12000, action: { label: t('upd.see'), fn: () => offer(rel) } });
      return rel;
    }
    offer(rel);
    return rel;
  }

  LR.update = { check, latest, kind, _offer: offer, _versionOf: versionOf, _newer: newer };
})(typeof window !== 'undefined' ? window : globalThis);
