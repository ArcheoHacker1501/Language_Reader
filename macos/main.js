/*
 * Language Reader — desktop shell (Electron). The same file is used in windows/ and macos/.
 *
 * It opens one window on the shared web reader (core/www) and adds what a page cannot do alone:
 * a fixed, private address for the app's files (so the library is kept between launches),
 * "Open with…" for PDF and EPUB files, and links that open in the real browser.
 *
 * Copyright (C) 2026 the Language Reader contributors.
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of
 * the License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 */
'use strict';

const { app, BrowserWindow, Menu, ipcMain, net, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const updater = require('./updater');

const ORIGIN = 'app://reader';
// Packaged: the web app is copied next to the program (resources/www). From source: core/www.
const WWW = app.isPackaged ? path.join(process.resourcesPath, 'www') : path.join(__dirname, '..', 'core', 'www');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm'
};

let win = null;
const incoming = new Map();   // id -> file path, for files opened with the app
let incomingNew = [];
let incomingSeq = 0;

// "app://reader/…" behaves like an https site: IndexedDB, fetch and workers all work.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }
]);
// The eSpeak fallback voice is played some moments after the click that asked for it.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function isBook(file) {
  return typeof file === 'string' && /\.(pdf|epub)$/i.test(file);
}

/** Remembers book files given on the command line or by the system, for the page to collect. */
function addIncoming(files) {
  let any = false;
  for (const f of files || []) {
    try {
      if (!isBook(f)) continue;
      const full = path.resolve(f);
      if (!fs.statSync(full).isFile()) continue;
      const id = 'f' + (++incomingSeq);
      incoming.set(id, full);
      incomingNew.push({ name: path.basename(full), url: ORIGIN + '/incoming/' + id });
      any = true;
    } catch (_) { /* not a readable file: ignore */ }
  }
  if (any && win && !win.isDestroyed()) win.webContents.send('lr:incoming');
  return any;
}

function respond(status, body, type) {
  return new Response(body, { status, headers: { 'content-type': type || 'text/plain; charset=utf-8', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' } });
}

async function serve(request) {
  let url;
  try { url = new URL(request.url); } catch (_) { return respond(400, ''); }
  if (url.host !== 'reader') return respond(404, '');
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch (_) { return respond(400, ''); }
  try {
    if (rel.startsWith('/incoming/')) {
      const file = incoming.get(rel.slice('/incoming/'.length));
      if (!file) return respond(404, '');
      return respond(200, await fs.promises.readFile(file), 'application/octet-stream');
    }
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = path.normalize(path.join(WWW, rel));
    if (file !== WWW && !file.startsWith(WWW + path.sep)) return respond(403, '');
    return respond(200, await fs.promises.readFile(file), MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  } catch (_) {
    return respond(404, '');
  }
}

/**
 * Language packs for offline translation are downloaded by the page from the project's releases
 * on GitHub. Those servers send no cross-origin permission, so a page could not read the answer;
 * the permission is added here, for these addresses only.
 */
const PACK_HOSTS = ['https://github.com/*/*/releases/download/*', 'https://release-assets.githubusercontent.com/*', 'https://objects.githubusercontent.com/*'];
function allowPackDownloads(ses) {
  ses.webRequest.onHeadersReceived({ urls: PACK_HOSTS }, (details, done) => {
    const headers = details.responseHeaders || {};
    for (const name of Object.keys(headers)) if (name.toLowerCase() === 'access-control-allow-origin') delete headers[name];
    headers['Access-Control-Allow-Origin'] = ['*'];
    done({ responseHeaders: headers });
  });
}

function fromApp(event) {
  try { return !!event.senderFrame && String(event.senderFrame.url).startsWith(ORIGIN + '/'); } catch (_) { return false; }
}
function openOutside(url) {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 860, minWidth: 380, minHeight: 480,
    title: 'Language Reader',
    backgroundColor: '#dfe5e8',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });

  const wc = win.webContents;
  // The window only ever shows the app itself; anything else goes to the browser.
  wc.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  wc.on('will-navigate', (event, url) => {
    if (!String(url).startsWith(ORIGIN + '/')) { event.preventDefault(); openOutside(url); }
  });
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); event.preventDefault(); }
    else if (input.key === 'F12') { wc.toggleDevTools(); event.preventDefault(); }
  });
  win.loadURL(ORIGIN + '/index.html');
}

function buildMenu() {
  if (process.platform !== 'darwin') { Menu.setApplicationMenu(null); return; }
  // macOS needs an Edit menu for the copy and paste shortcuts to work.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
    { role: 'windowMenu' }
  ]));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    addIncoming(argv.slice(1));
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  // macOS hands over files this way, possibly before the app is ready.
  app.on('open-file', (event, file) => { event.preventDefault(); addIncoming([file]); });

  app.whenReady().then(() => {
    protocol.handle('app', serve);
    allowPackDownloads(session.defaultSession);
    // The app asks for nothing but the clipboard (the Copy button).
    session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(permission === 'clipboard-sanitized-write'));

    ipcMain.on('lr:open-external', (event, url) => { if (fromApp(event)) openOutside(url); });
    ipcMain.on('lr:chrome', (event, color) => {
      if (fromApp(event) && win && /^#[0-9a-f]{6}$/i.test(String(color))) win.setBackgroundColor(String(color));
    });
    ipcMain.handle('lr:take-incoming', (event) => {
      if (!fromApp(event)) return [];
      const list = incomingNew;
      incomingNew = [];
      return list;
    });

    // Updating from inside the app (Windows): see updater.js. The page sends no address: all of it is decided here.
    let updating = false;
    ipcMain.handle('lr:update-install', async (event) => {
      if (!fromApp(event)) return { error: 'refused' };
      if (process.platform !== 'win32' || !app.isPackaged) return { error: 'unsupported' };
      if (updating) return { error: 'busy' };
      updating = true;
      try {
        const done = await updater.run({
          apiUrl: updater.apiFromConfig(path.join(WWW, 'js', 'config.js')),
          current: app.getVersion(),
          dir: path.join(app.getPath('temp'), 'Language-Reader-Update'),
          fetchFn: (url, init) => net.fetch(url, init),          // the network of the program itself: follows the system's proxy settings
          onProgress: (pct) => { try { if (!event.sender.isDestroyed()) event.sender.send('lr:update-progress', pct); } catch (_) { /* window closed */ } },
          // The installer runs on its own, apart from this program; a file that cannot be started is reported, not
          // thrown. "--updated" tells it that this is an update: it waits for the program to close instead of asking
          // to close it, leaves the shortcuts as they are, and starts the new version when it is done.
          start: (file) => new Promise((resolve, reject) => {
            const child = spawn(file, ['--updated'], { detached: true, stdio: 'ignore' });
            child.once('error', reject);
            child.once('spawn', () => { child.unref(); resolve(); });
          })
        });
        setTimeout(() => app.quit(), 800);          // the installer waits for the app to close, then puts the new version in place
        return { ok: true, version: done.version };
      } catch (e) {
        updating = false;
        return { error: (e && e.code) || 'failed' };
      }
    });

    addIncoming(process.argv.slice(1));
    buildMenu();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
