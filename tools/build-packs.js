#!/usr/bin/env node
/*
 * Language Reader — builds the language packs for offline translation.
 *
 * A pack (<from>-<to>.lrpack) is a zip with pack.json and the files of one translation model that
 * Mozilla trains for Firefox Translations (model, lexical shortlist, vocabulary). The models are
 * taken from Mozilla's public registry, checked against the checksum the registry gives, and
 * repacked; catalog.json lists what was built so the app can offer it for download.
 *
 *   node tools/build-packs.js --out <dir>                  every pair with a released model
 *   node tools/build-packs.js --out <dir> --only tr-en,en-it
 *   node tools/build-packs.js --out <dir> --merge old/catalog.json   keep entries that are not rebuilt
 *   node tools/build-packs.js --out <dir> --registry <url|file> --status Release
 *   node tools/build-packs.js --out <dir> --local <dir>    from files on disk: <dir>/<pair>/model.<pair>…
 *
 * --status is the release status a model must have in the registry (Release by default; "any" takes
 * the best model whatever its status). Where Mozilla releases one model for computers and a smaller
 * one for phones, the smaller one is packed.
 *
 * Needs Node 18 or newer and nothing else. The models are under the Mozilla Public License 2.0.
 * This script is part of Language Reader, GPL-3.0-or-later.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const REGISTRY = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json';
const HUB = 'en';

function args() {
  const a = process.argv.slice(2), o = { out: '', only: '', registry: REGISTRY, status: 'Release', local: '', merge: '', jobs: 3 };
  for (let i = 0; i < a.length; i++) {
    const k = a[i].replace(/^--/, '');
    if (!(k in o) || !a[i].startsWith('--')) throw new Error('Unknown option ' + a[i]);
    o[k] = a[++i] === undefined ? '' : a[i];
  }
  if (!o.out) throw new Error('Say where to write the packs: --out <dir>');
  o.only = String(o.only || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  o.jobs = Math.max(1, Math.min(8, Number(o.jobs) || 3));
  return o;
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/* ---------- zip (deflate), enough for a handful of files ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = zlib.deflateRawSync(f.data, { level: 9 });
    const crc = crc32(f.data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0, 10); head.writeUInt16LE(0x21, 12);           // fixed time stamp: the same input gives the same pack
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(f.data.length, 22);
    head.writeUInt16LE(name.length, 26); head.writeUInt16LE(0, 28);
    parts.push(head, name, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(0, 12); cen.writeUInt16LE(0x21, 14);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(f.data.length, 24);
    cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += head.length + name.length + data.length;
  }
  const cdir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat(parts.concat([cdir, end]));
}

/* ---------- getting the models ---------- */
async function download(url, tries) {
  let last;
  for (let i = 0; i < (tries || 4); i++) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) { last = e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
  throw new Error('Cannot download ' + url + ': ' + (last && last.message));
}
const gunzip = (buf) => (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf) : buf);
const baseName = (p) => path.posix.basename(p).replace(/\.gz$/i, '');
const score = (e) => { const m = (e.metrics && e.metrics['flores200-plus']) || {}; return Number(m.comet22) || (Number(m.bleu) || 0) / 100; };

const size = (e) => e.files.model.uncompressedSize || 0;

/**
 * How well an entry's status answers the one asked for; 0 leaves the entry out.
 * Most models are marked "Release". For a few pairs (Chinese, Japanese, Korean, Russian) Mozilla
 * releases two instead: a larger one for computers, "Release Desktop", and a smaller one for phones,
 * "Release Android". The packs run inside a web view with little memory, on tablets too, so the
 * smaller one is preferred.
 */
function fits(e, status) {
  const s = String(e.releaseStatus || '');
  if (status === 'any') return 1;
  if (s === status) return 3;
  if (status === 'Release') return s === 'Release Android' ? 2 : (s === 'Release Desktop' ? 1 : 0);
  return 0;
}

/** One entry per language pair: the released model, the best one when there are several. */
function choose(registry, status, only) {
  const out = [];
  for (const key of Object.keys(registry.models || {}).sort()) {
    const list = (registry.models[key] || []).filter((e) => e && e.files && e.files.model && e.files.model.path && fits(e, status));
    if (!list.length) continue;
    list.sort((a, b) => fits(b, status) - fits(a, status) || score(b) - score(a) || size(a) - size(b));
    const e = list[0];
    const from = String(e.sourceLanguage || key.split('-')[0]).toLowerCase(), to = String(e.targetLanguage || key.split('-')[1]).toLowerCase();
    const id = from + '-' + to;
    if (only.length && !only.includes(id)) continue;
    if (from !== HUB && to !== HUB) continue;          // the app reaches other pairs through English
    out.push({ id, from, to, entry: e });
  }
  return out;
}

async function fromRegistry(job, base) {
  const f = job.entry.files, files = {};
  const get = async (ref) => gunzip(await download(base + '/' + ref.path));
  files.model = { name: baseName(f.model.path), data: await get(f.model) };
  if (f.model.uncompressedSize && files.model.data.length !== f.model.uncompressedSize) throw new Error(job.id + ': model has ' + files.model.data.length + ' bytes, the registry says ' + f.model.uncompressedSize);
  if (f.model.uncompressedHash && sha256(files.model.data) !== String(f.model.uncompressedHash).toLowerCase()) throw new Error(job.id + ': model checksum differs from the registry');
  if (!f.lexicalShortlist || !f.lexicalShortlist.path) throw new Error(job.id + ': no lexical shortlist in the registry');
  files.lex = { name: baseName(f.lexicalShortlist.path), data: await get(f.lexicalShortlist) };
  if (f.vocab && f.vocab.path) files.vocab = { name: baseName(f.vocab.path), data: await get(f.vocab) };
  else if (f.srcVocab && f.trgVocab) {
    files.srcvocab = { name: baseName(f.srcVocab.path), data: await get(f.srcVocab) };
    files.trgvocab = { name: baseName(f.trgVocab.path), data: await get(f.trgVocab) };
  } else throw new Error(job.id + ': no vocabulary in the registry');
  const m = (job.entry.metrics && job.entry.metrics['flores200-plus']) || {};
  return {
    files, arch: job.entry.architecture || '',
    source: { registry: REGISTRY, path: path.posix.dirname(f.model.path), releaseStatus: job.entry.releaseStatus || null, comet22: m.comet22 || null, bleu: m.bleu || null }
  };
}

function fromDisk(dir, pair) {
  const d = path.join(dir, pair), files = {};
  const pick = (re) => fs.readdirSync(d).find((n) => re.test(n));
  const read = (name) => ({ name: name.replace(/\.gz$/i, ''), data: gunzip(fs.readFileSync(path.join(d, name))) });
  const model = pick(/^model\..*\.bin(\.gz)?$/), lex = pick(/^lex\..*\.bin(\.gz)?$/), vocab = pick(/^vocab\..*\.spm(\.gz)?$/);
  if (!model || !lex) throw new Error(pair + ': model or shortlist missing in ' + d);
  files.model = read(model); files.lex = read(lex);
  if (vocab) files.vocab = read(vocab);
  else { files.srcvocab = read(pick(/^srcvocab\..*\.spm(\.gz)?$/)); files.trgvocab = read(pick(/^trgvocab\..*\.spm(\.gz)?$/)); }
  // Mozilla's two usual sizes can be told apart by the file; anything else is left unnamed
  const mb = files.model.data.length / 1e6;
  return { files, arch: mb < 20 ? 'tiny' : (mb > 30 && mb < 33 ? 'base-memory' : ''), source: { note: 'built from model files on disk' } };
}

function writePack(outDir, job, got) {
  const meta = {
    format: 1, engine: 'bergamot', id: job.id, from: job.from, to: job.to, arch: got.arch,
    license: 'MPL-2.0', origin: 'Firefox Translations models by Mozilla, https://github.com/mozilla/translations',
    // models exported with their own quantisation ranges carry "alphas" in the file name
    source: got.source, config: { 'gemm-precision': /alphas/.test(got.files.model.name) ? 'int8shiftAlphaAll' : 'int8shiftAll' }, files: {}
  };
  const entries = [];
  let bytes = 0;
  for (const role of ['model', 'lex', 'vocab', 'srcvocab', 'trgvocab']) {
    const f = got.files[role];
    if (!f) continue;
    meta.files[role] = { name: f.name, size: f.data.length, sha256: sha256(f.data) };
    entries.push({ name: f.name, data: f.data });
    bytes += f.data.length;
  }
  const pack = zip([{ name: 'pack.json', data: Buffer.from(JSON.stringify(meta, null, 1), 'utf8') }].concat(entries));
  const file = job.id + '.lrpack';
  fs.writeFileSync(path.join(outDir, file), pack);
  return { id: job.id, from: job.from, to: job.to, file, size: pack.length, bytes, sha256: sha256(pack), arch: got.arch, model: meta.files.model.sha256.slice(0, 16), comet22: (got.source && got.source.comet22) || null };
}

(async () => {
  const o = args();
  fs.mkdirSync(o.out, { recursive: true });
  let jobs, base = '';
  if (o.local) {
    jobs = fs.readdirSync(o.local).filter((n) => fs.statSync(path.join(o.local, n)).isDirectory()).map((pair) => {
      const p = pair.toLowerCase().replace(/-/g, '');
      const from = p.startsWith(HUB) && p.length > 3 ? HUB : (p.endsWith(HUB) ? p.slice(0, -2) : p.slice(0, 2));
      const to = from === HUB ? p.slice(2) : (p.endsWith(HUB) ? HUB : p.slice(2));
      return { id: from + '-' + to, from, to, dir: pair };
    }).filter((j) => !o.only.length || o.only.includes(j.id));
  } else {
    const text = /^https?:/.test(o.registry) ? (await download(o.registry)).toString('utf8') : fs.readFileSync(o.registry, 'utf8');
    const registry = JSON.parse(text);
    base = String(registry.baseUrl || '').replace(/\/+$/, '');
    if (!base) throw new Error('The registry has no baseUrl');
    jobs = choose(registry, o.status, o.only);
    console.log('Registry of ' + (registry.generated || '?') + ': ' + jobs.length + ' pair(s) to build');
  }
  if (!jobs.length) throw new Error('Nothing to build');

  const done = [], failed = [];
  let next = 0;
  const worker = async () => {
    for (;;) {
      const job = jobs[next++];
      if (!job) return;
      try {
        const got = o.local ? fromDisk(o.local, job.dir) : await fromRegistry(job, base);
        const row = writePack(o.out, job, got);
        done.push(row);
        console.log('  ' + row.file.padEnd(22) + (row.size / 1e6).toFixed(1).padStart(6) + ' MB  ' + row.arch);
      } catch (e) { failed.push(job.id); console.error('  ' + job.id + ' FAILED: ' + e.message); }
    }
  };
  await Promise.all(Array.from({ length: o.local ? 1 : o.jobs }, worker));

  let packs = done;
  if (o.merge && fs.existsSync(o.merge)) {
    try {
      const old = JSON.parse(fs.readFileSync(o.merge, 'utf8'));
      const fresh = new Set(done.map((p) => p.id));
      packs = done.concat((old.packs || []).filter((p) => p && p.id && !fresh.has(p.id)));
    } catch (e) { console.error('Could not read ' + o.merge + ': ' + e.message); }
  }
  packs.sort((a, b) => a.id.localeCompare(b.id));
  const catalog = { format: 1, generated: new Date().toISOString(), engine: 'bergamot', license: 'MPL-2.0', origin: 'Firefox Translations models by Mozilla', packs };
  fs.writeFileSync(path.join(o.out, 'catalog.json'), JSON.stringify(catalog, null, 1));
  console.log(done.length + ' pack(s) written to ' + o.out + ', ' + packs.length + ' in the catalog' + (failed.length ? '; FAILED: ' + failed.join(', ') : ''));
  // A full run that loses pairs must not replace a good catalog silently.
  if (failed.length && (!done.length || failed.length > jobs.length / 4)) process.exit(1);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
