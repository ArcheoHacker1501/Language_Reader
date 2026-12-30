/*
 * Language Reader — the few desktop functions the page may call (window.lrDesktop).
 * The same file is used in windows/ and macos/. Licensed under GPL-3.0-or-later.
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lrDesktop', {
  /** Opens an http(s) link in the default browser. */
  openExternal: (url) => ipcRenderer.send('lr:open-external', String(url)),
  /** Files opened with the app since the last call: [{ name, url }]. */
  takeIncoming: () => ipcRenderer.invoke('lr:take-incoming'),
  /** Calls back when another file arrives while the app is running. */
  onIncoming: (callback) => { ipcRenderer.on('lr:incoming', () => callback()); },
  /** Tells the window which background colour the page is showing. */
  setChrome: (color, dark) => ipcRenderer.send('lr:chrome', String(color), !!dark),
  /** 'win32', 'darwin' or 'linux'. */
  platform: process.platform,
  /** Windows: downloads the newest version, checks it and starts its installer. Resolves to { ok, version } or { error }. */
  updateInstall: () => ipcRenderer.invoke('lr:update-install'),
  /** Calls back with the percent downloaded. */
  onUpdateProgress: (callback) => { ipcRenderer.on('lr:update-progress', (_event, pct) => callback(Number(pct) || 0)); }
});
