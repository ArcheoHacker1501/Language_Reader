/* Language Reader — small shared helpers.
 * Copyright (C) 2026 Language Reader contributors. Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};
  LR.version = '4.0.0';

  const U = LR.util = {};

  U.$ = (sel, el) => (el || document).querySelector(sel);
  U.$$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  U.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);

  /** Tiny element builder: h('div', {class:'x', onclick: fn}, child, 'text') */
  U.h = function (tag, attrs) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    for (let i = 2; i < arguments.length; i++) U.append(el, arguments[i]);
    return el;
  };
  U.append = function (el, child) {
    if (child == null || child === false) return;
    if (Array.isArray(child)) { child.forEach((c) => U.append(el, c)); return; }
    el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  };

  U.uid = function () {
    const a = new Uint8Array(12);
    (root.crypto || {}).getRandomValues ? root.crypto.getRandomValues(a) : a.forEach((_, i) => { a[i] = Math.random() * 256; });
    return Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
  };

  /** FNV-1a hash → short string, used for cache keys. */
  U.hash = function (str) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ c, 0x811c9dc5) ^ (h2 >>> 13);
    }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  };

  U.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  U.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  U.raf = () => new Promise((r) => requestAnimationFrame(() => r()));

  U.debounce = function (fn, ms) {
    let t = 0;
    const d = function () { const a = arguments, self = this; clearTimeout(t); t = setTimeout(() => fn.apply(self, a), ms); };
    d.flush = function () { clearTimeout(t); fn(); };
    d.cancel = function () { clearTimeout(t); };
    return d;
  };
  U.throttle = function (fn, ms) {
    let last = 0, t = 0, args = null;
    return function () {
      args = arguments;
      const now = Date.now(), wait = ms - (now - last);
      if (wait <= 0) { last = now; fn.apply(null, args); }
      else if (!t) t = setTimeout(() => { t = 0; last = Date.now(); fn.apply(null, args); }, wait);
    };
  };

  /** fetch() with a timeout and friendlier errors. */
  U.fetchJson = async function (url, opts, timeoutMs) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs || 15000);
    let res;
    try {
      res = await fetch(url, Object.assign({ signal: ctl.signal }, opts || {}));
    } catch (e) {
      const err = new Error(e && e.name === 'AbortError' ? 'timeout' : 'network');
      err.code = err.message; err.cause = e;
      throw err;
    } finally { clearTimeout(timer); }
    let body = null;
    const text = await res.text();
    try { body = text ? JSON.parse(text) : null; } catch (_) { body = text; }
    if (!res.ok) {
      const err = new Error('http ' + res.status);
      err.code = 'http'; err.status = res.status; err.body = body;
      throw err;
    }
    return body;
  };

  U.loadScript = function (src) {
    U._scripts = U._scripts || {};
    if (!U._scripts[src]) {
      U._scripts[src] = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src; s.onload = () => resolve(); s.onerror = () => { delete U._scripts[src]; reject(new Error('Cannot load ' + src)); };
        document.head.appendChild(s);
      });
    }
    return U._scripts[src];
  };

  U.download = function (filename, data, mime) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' });
    if (LR.platform && LR.platform.saveFile && LR.platform.saveFile(filename, blob)) return;
    const url = URL.createObjectURL(blob);
    const a = U.h('a', { href: url, download: filename, style: { display: 'none' } });
    document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 2000);
  };

  U.readFile = function (file) {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result); fr.onerror = () => reject(fr.error);
      fr.readAsArrayBuffer(file);
    });
  };

  /* ---------- event bus ---------- */
  const listeners = {};
  LR.bus = {
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return () => LR.bus.off(ev, fn); },
    off(ev, fn) { const l = listeners[ev]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } },
    emit(ev, data) { (listeners[ev] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } }); }
  };

  /* ---------- toast ---------- */
  U.toast = function (msg, opts) {
    opts = opts || {};
    let host = U.$('#toasts');
    if (!host) { host = U.h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.appendChild(host); }
    const el = U.h('div', { class: 'toast' + (opts.error ? ' error' : '') }, msg);
    if (opts.action) {
      el.appendChild(U.h('button', { class: 'toast-act', onclick: () => { opts.action.fn(); el.remove(); } }, opts.action.label));
    }
    host.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, opts.ms || (opts.error ? 6000 : 3200));
    return el;
  };

  /* ---------- icons (24px stroke set drawn for this app) ---------- */
  const P = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1" fill="currentColor" stroke="none"/>',
    bookmark: '<path d="M7 4h10v16l-5-4-5 4z"/>',
    bookmarkOn: '<path d="M7 4h10v16l-5-4-5 4z" fill="currentColor"/>',
    pen: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
    marker: '<path d="M5 19h5l9-9-4-4-9 9z"/><path d="M4 22h16" />',
    eraser: '<path d="M4 16l9-9 7 7-6 6H8z"/><path d="M10 10l7 7M3 20h18"/>',
    undo: '<path d="M8 9H5V6"/><path d="M5 9c2-3 5-4 8-4a7 7 0 010 14H9"/>',
    type: '<path d="M4 18L9 6l5 12M6 14h6"/><path d="M15 18l3-7 3 7M16 16h4"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
    speaker: '<path d="M4 10v4h3l5 4V6L7 10z"/><path d="M16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11"/>',
    star: '<path d="M12 4l2.5 5.2 5.5.8-4 4 1 5.6L12 17l-5 2.6 1-5.6-4-4 5.5-.8z"/>',
    starOn: '<path d="M12 4l2.5 5.2 5.5.8-4 4 1 5.6L12 17l-5 2.6 1-5.6-4-4 5.5-.8z" fill="currentColor"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.2A9.6 9.6 0 0112 5c6 0 10 7 10 7a17 17 0 01-3.3 4M6.2 6.6A17 17 0 002 12s4 7 10 7a9.6 9.6 0 004-.9"/><path d="M9.9 9.9a3 3 0 004.2 4.2"/>',
    trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>',
    more: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
    book: '<path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3z"/><path d="M5 17a3 3 0 013-3h11"/>',
    translate: '<path d="M4 6h9M8.5 4v2M11 6c-.6 3.5-3 6.5-6.5 8M6 9.5c1 2 3 3.8 5.5 4.5"/><path d="M13 20l4-9 4 9M14.4 17h5.2"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    scroll: '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M12 7v10M9.5 9.5L12 7l2.5 2.5M9.5 14.5L12 17l2.5-2.5"/>',
    pages: '<rect x="3" y="5" width="8" height="14" rx="1.5"/><rect x="13" y="5" width="8" height="14" rx="1.5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    note: '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/>',
    upload: '<path d="M12 16V5M8 9l4-4 4 4M5 19h14"/>',
    download: '<path d="M12 5v11M8 12l4 4 4-4M5 19h14"/>',
    finger: '<path d="M9 11V5.5a1.5 1.5 0 013 0V11"/><path d="M12 11V9.5a1.5 1.5 0 013 0V12"/><path d="M15 12v-1a1.5 1.5 0 013 0v4a6 6 0 01-6 6h-1a6 6 0 01-5-2.7L4 14.5a1.4 1.4 0 012.3-1.6L9 15"/>',
    device: '<rect x="6" y="3" width="12" height="18" rx="2.5"/><path d="M10.5 17.5h3"/>',
    cards: '<rect x="3" y="7" width="13" height="12" rx="2"/><path d="M8 7V5a1 1 0 011-1h10a2 2 0 012 2v9a1 1 0 01-1 1h-1"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.8" r="1" fill="currentColor" stroke="none"/>',
    sparkle: '<path d="M12 4l1.8 4.7L18.5 10l-4.7 1.3L12 16l-1.8-4.7L5.5 10l4.7-1.3z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>'
  };
  LR.icon = function (name, size) {
    const s = size || 22;
    return '<svg class="ic" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || '') + '</svg>';
  };
  U.iconBtn = function (icon, label, onclick, cls) {
    return U.h('button', { class: 'ibtn ' + (cls || ''), type: 'button', title: label, 'aria-label': label, html: LR.icon(icon), onclick });
  };
})(typeof window !== 'undefined' ? window : globalThis);
