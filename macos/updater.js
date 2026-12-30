/*
 * Language Reader — updating the Windows app from inside (4.0).
 *
 * The page only asks for the update; everything is decided here, in the main process:
 *   1. the newest release is read from the address named in www/js/config.js (GitHub's API),
 *   2. its installer (.exe) must be a file of that same repository's releases and newer than this program,
 *   3. it is downloaded to the temporary folder and must have the SHA-256 that GitHub publishes for the file,
 *   4. the installer is started and the app closes; the installer puts the new version over the old one
 *      (books, notes and saved words are kept in the user's profile and are not touched).
 * The same file is used in windows/ and macos/ (on a Mac the app only points to the download page:
 * updating a program that is not signed with an Apple developer certificate is not possible).
 * Licensed under GPL-3.0-or-later.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const API = /^https:\/\/api\.github\.com\/repos\/([\w.-]+)\/([\w.-]+)\/releases\/latest$/;
function fail(code, message) { const e = new Error(message || code); e.code = code; return e; }

/** [major, minor, patch] of the first "1.2.3" in a text (a tag such as Language_Reader_4.0.0), or null. */
function versionOf(text) { const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(text || '')); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null; }
function newer(a, b) { for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; } return false; }

/** The address of the releases, as written in the app's config.js. */
function apiFromConfig(file) {
  const m = /api:\s*'([^']+)'/.exec(fs.readFileSync(file, 'utf8'));
  return m && API.test(m[1]) ? m[1] : '';
}

/** The newest release: {version, tag, installer: {name, url, size, sha256}} — installer is null when the release has none that can be checked. */
async function latest(apiUrl, fetchFn) {
  const m = API.exec(String(apiUrl || ''));
  if (!m) throw fail('no-address');
  let res;
  try { res = await fetchFn(apiUrl, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Language-Reader' } }); } catch (_) { throw fail('offline'); }
  if (!res.ok) throw fail('no-release', 'HTTP ' + res.status);
  const j = await res.json();
  const version = versionOf(j && j.tag_name);
  if (!version) throw fail('no-release');
  const prefix = 'https://github.com/' + m[1] + '/' + m[2] + '/releases/download/';
  const a = (Array.isArray(j.assets) ? j.assets : []).find((x) => x && /\.exe$/i.test(String(x.name)) && String(x.browser_download_url).startsWith(prefix));
  const sha = a && /^sha256:([0-9a-f]{64})$/i.exec(String(a.digest || ''));
  return { version, tag: String(j.tag_name), installer: a && sha ? { name: path.basename(String(a.name)), url: String(a.browser_download_url), size: Number(a.size) || 0, sha256: sha[1].toLowerCase() } : null };
}

/** Downloads the installer into `dir` and checks it. Resolves to the path of the file. */
async function download(installer, dir, fetchFn, onProgress) {
  fs.mkdirSync(dir, { recursive: true });
  for (const old of fs.readdirSync(dir)) { try { fs.unlinkSync(path.join(dir, old)); } catch (_) { /* in use */ } }
  const file = path.join(dir, installer.name.replace(/[^\w.-]+/g, '-'));
  let res;
  try { res = await fetchFn(installer.url, { redirect: 'follow' }); } catch (_) { throw fail('download'); }
  if (!res.ok || !res.body) throw fail('download', 'HTTP ' + res.status);
  const total = Number(res.headers.get('content-length')) || installer.size || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(file);
  let got = 0, last = -1;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      const chunk = Buffer.from(step.value);
      got += chunk.length;
      if (got > 1024 * 1024 * 1024) throw fail('download', 'too large');
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      const pct = total ? Math.min(99, Math.floor(got * 100 / total)) : 0;
      if (pct !== last && onProgress) { last = pct; onProgress(pct); }
    }
    await new Promise((resolve, reject) => { out.on('error', reject); out.end(resolve); });
  } catch (e) {
    out.destroy();
    try { fs.unlinkSync(file); } catch (_) { /* not written */ }
    throw e.code ? e : fail('download');
  }
  if (hash.digest('hex') !== installer.sha256 || (installer.size && got !== installer.size)) {
    try { fs.unlinkSync(file); } catch (_) { /* gone */ }
    throw fail('damaged');
  }
  return file;
}

/**
 * The whole update: o = {apiUrl, current: '3.0.0', dir, fetchFn, onProgress(percent), start(file)}.
 * `start` runs the installer (the caller then closes the app). Resolves to {version, file}.
 */
async function run(o) {
  const mine = versionOf(o.current);
  if (!mine) throw fail('no-version');
  const rel = await latest(o.apiUrl, o.fetchFn);
  if (!newer(rel.version, mine)) throw fail('up-to-date');
  if (!rel.installer) throw fail('no-installer');
  const file = await download(rel.installer, o.dir, o.fetchFn, o.onProgress);
  if (o.onProgress) o.onProgress(100);
  await o.start(file);
  return { version: rel.version.join('.'), file };
}

module.exports = { versionOf, newer, apiFromConfig, latest, download, run };
