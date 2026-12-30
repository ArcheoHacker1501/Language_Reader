#!/usr/bin/env node
/* Language Reader — builds the dictionaries that work without a connection (new in 4.0).
 *
 * A dictionary (dict-<from>-<to>.lrdict) is a zip with dict.json and the entries of one language, cut into
 * small files ("buckets") so that the app reads only the one a word falls into:
 *
 *   dict.json   {format: "lr-dict-1", id, from, to, ver, entries, buckets, source, licence}
 *   b/<n>.json  {"<word in lower case>": [["<word>", "<part of speech>", ["<meaning>", …]], …], …}
 *               n = hash(word in lower case) mod buckets, written with four hexadecimal digits
 *
 * The entries come from Wiktionary as extracted by the Wiktextract project and published on kaikki.org:
 *   edition "en"  the English Wiktionary: words of every language, explained in English
 *                 https://kaikki.org/dictionary/raw-wiktextract-data.jsonl.gz   (about 3 GB)
 *   other editions (it, de, fr, es, pt, tr, ru, nl, pl, el, cs, id, …): explanations in that language
 *                 https://kaikki.org/dictionary/downloads/<code>/<code>-extract.jsonl.gz
 * Only dictionary words are kept ("went: past of go" is left out: the app finds base forms itself),
 * with up to eight meanings per part of speech. Wiktionary text is under CC BY-SA 4.0 and GFDL.
 *
 *   node tools/build-dicts.js --edition en --langs tr,it,de --out dicts [--input file.jsonl[.gz]] [--merge dict-catalog.json]
 *
 *   --edition  which Wiktionary (the language of the explanations); default en
 *   --langs    the languages to make dictionaries for (codes of the app); default: every language of the app
 *   --input    read this file instead of downloading
 *   --merge    a catalog published earlier: dictionaries that are not rebuilt stay in the list
 *   --min      smallest number of words worth publishing (default 300)
 *   --ver      the version written into the dictionaries (default: today's date, YYYY-MM-DD); the app offers
 *              a dictionary again when the list names a later version than the one on the device
 *
 * Needs Node 20 or newer and nothing else. Licensed under GPL-3.0-or-later.
 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto'), readline = require('readline'), os = require('os');
const { Readable } = require('stream');

// codes of the app -> code of the language in Wiktionary (Croatian and Serbian are one entry there: Serbo-Croatian)
const APP_LANGS = ['en', 'it', 'de', 'fr', 'es', 'pt', 'tr', 'nl', 'ru', 'pl', 'uk', 'cs', 'sv', 'da', 'nb', 'fi', 'el', 'hu', 'ro', 'bg', 'sh', 'ca', 'la', 'ar', 'he', 'fa', 'hi', 'zh', 'ja', 'ko', 'id', 'vi'];
const WIKT = { hr: 'sh', sr: 'sh', bs: 'sh', hbs: 'sh', no: 'nb' };
const MAX_GLOSS = 220, MAX_SENSES = 8, MAX_WORD = 60, BUCKET_BYTES = 48000;

function args() {
  const o = { edition: 'en', out: 'dicts', min: 300 };
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) { if (a[i].startsWith('--')) { o[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; } }
  o.edition = String(o.edition).toLowerCase();
  o.langs = (o.langs && o.langs !== true ? String(o.langs).split(',') : APP_LANGS).map((s) => s.trim().toLowerCase()).filter(Boolean).map((c) => WIKT[c] || c);
  o.langs = Array.from(new Set(o.langs));
  o.min = Number(o.min) || 0;
  return o;
}
const urlOf = (edition) => (edition === 'en' ? 'https://kaikki.org/dictionary/raw-wiktextract-data.jsonl.gz' : 'https://kaikki.org/dictionary/downloads/' + edition + '/' + edition + '-extract.jsonl.gz');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/* ---------- the same small zip writer as tools/build-packs.js ---------- */
function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = zlib.deflateRawSync(f.data, { level: 9 });
    const crc = zlib.crc32(f.data) >>> 0;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0, 10); head.writeUInt16LE(0x21, 12);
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

/* ---------- one entry of Wiktextract -> [word, part of speech, meanings] or null ---------- */
const norm = (w) => String(w).normalize('NFC').toLowerCase();
/** The hash the app uses to find the bucket of a word (FNV-1a over the UTF-16 units of the lower-case word). */
function hash(key) { let h = 0x811c9dc5; for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const FORM_TAGS = new Set(['form-of', 'inflection-of']);
function convert(e) {
  const word = tidy(e.word);
  if (!word || word.length > MAX_WORD || !Array.isArray(e.senses)) return null;
  const pos = tidy(e.pos || '').toLowerCase();
  if (pos === 'character' || pos === 'symbol' || pos === 'punct' || pos === 'romanization') return null;
  const out = [];
  for (const s of e.senses) {
    if (!s || (Array.isArray(s.form_of) && s.form_of.length) || (Array.isArray(s.tags) && s.tags.some((t) => FORM_TAGS.has(t)))) continue;
    const list = Array.isArray(s.raw_glosses) && s.raw_glosses.length ? s.raw_glosses : s.glosses;
    if (!Array.isArray(list) || !list.length) continue;
    let g = tidy(list[list.length - 1]);
    if (!g || /^(no-gloss|\?)$/.test(g)) continue;
    if (g.length > MAX_GLOSS) g = g.slice(0, MAX_GLOSS - 1).replace(/\s+\S*$/, '') + '…';
    if (out.indexOf(g) < 0) out.push(g);
    if (out.length >= MAX_SENSES) break;
  }
  return out.length ? [word, pos, out] : null;
}

/* ---------- reading the dump: one temporary file per language ---------- */
async function lines(o) {
  let input;
  if (o.input) {
    input = fs.createReadStream(o.input);
    if (/\.gz$/i.test(o.input)) input = input.pipe(zlib.createGunzip());
  } else {
    const url = urlOf(o.edition);
    console.log('downloading', url);
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error('Cannot download ' + url + ': HTTP ' + res.status);
    input = Readable.fromWeb(res.body).pipe(zlib.createGunzip());
  }
  return readline.createInterface({ input, crlfDelay: Infinity });
}
async function split(o, tmp) {
  const want = new Set(o.langs), files = new Map(), counts = new Map();
  // a quick look before parsing: does the line name one of the wanted languages at all? (the code of the entry itself is checked after parsing:
  // the line also holds the codes of translations and related words)
  const LANG = new RegExp('"lang_code":\\s*"(?:' + o.langs.map((c) => c.replace(/[^a-z-]/g, '')).join('|') + ')"');
  let n = 0, kept = 0;
  for await (const line of await lines(o)) {
    n++;
    if (n % 1000000 === 0) console.log(' ', n, 'lines read,', kept, 'entries kept');
    if (!LANG.test(line)) continue;
    let e;
    try { e = JSON.parse(line); } catch (_) { continue; }
    if (!e || !want.has(e.lang_code)) continue;
    const rec = convert(e);
    if (!rec) continue;
    const code = e.lang_code;
    if (!files.has(code)) files.set(code, fs.createWriteStream(path.join(tmp, code + '.ndjson')));
    if (!files.get(code).write(JSON.stringify(rec) + '\n')) await new Promise((r) => files.get(code).once('drain', r));
    counts.set(code, (counts.get(code) || 0) + 1); kept++;
  }
  await Promise.all(Array.from(files.values()).map((f) => new Promise((r) => f.end(r))));
  console.log(n, 'lines read,', kept, 'entries kept for', counts.size, 'languages');
  return counts;
}

/* ---------- one language -> one dictionary file ---------- */
async function pack(code, o, tmp, ver) {
  const words = new Map();   // lower-case word -> Map("word\tpos" -> [word, pos, meanings])
  let bytes = 0;
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(tmp, code + '.ndjson')), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    const [w, p, g] = JSON.parse(line), key = norm(w);
    if (!words.has(key)) words.set(key, new Map());
    const m = words.get(key), id = w + '\t' + p;
    if (m.has(id)) { const have = m.get(id)[2]; for (const x of g) { if (have.length < MAX_SENSES && have.indexOf(x) < 0) { have.push(x); bytes += x.length + 4; } } }
    else { m.set(id, [w, p, g.slice()]); bytes += line.length + 8; }
  }
  const entries = words.size;
  if (entries < o.min) { console.log(code, 'only', entries, 'words: left out'); return null; }
  let buckets = 16;
  while (buckets < 4096 && bytes / buckets > BUCKET_BYTES) buckets *= 2;
  const parts = Array.from({ length: buckets }, () => Object.create(null));    // (no inherited names: a word may be "constructor")
  for (const [key, m] of words) parts[hash(key) % buckets][key] = Array.from(m.values());
  const id = 'dict-' + code + '-' + o.edition;
  const meta = { format: 'lr-dict-1', id, from: code, to: o.edition, ver, entries, buckets,
    source: 'Wiktionary (' + o.edition + '.wiktionary.org) through Wiktextract / kaikki.org', licence: 'CC BY-SA 4.0 and GFDL' };
  const files = [{ name: 'dict.json', data: Buffer.from(JSON.stringify(meta, null, 1), 'utf8') }]
    .concat(parts.map((p, i) => ({ name: 'b/' + i.toString(16).padStart(4, '0') + '.json', data: Buffer.from(JSON.stringify(p), 'utf8') })));
  const blob = zip(files), file = id + '.lrdict';
  fs.writeFileSync(path.join(o.out, file), blob);
  console.log(code, entries, 'words,', buckets, 'buckets,', blob.length, 'bytes');
  return { id, from: code, to: o.edition, ver, file, size: blob.length, entries, sha256: sha256(blob) };
}

if (require.main === module) (async () => {
  const o = args();
  fs.mkdirSync(o.out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-dicts-'));
  const ver = typeof o.ver === 'string' && /^\d{4}-\d\d-\d\d$/.test(o.ver) ? o.ver : new Date().toISOString().slice(0, 10);
  const counts = await split(o, tmp);
  const made = [];
  for (const code of o.langs) {
    if (!counts.has(code)) { console.log(code, 'no entries'); continue; }
    const rec = await pack(code, o, tmp, ver);
    if (rec) made.push(rec);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  let old = [];
  if (o.merge && o.merge !== true && fs.existsSync(o.merge)) { try { const j = JSON.parse(fs.readFileSync(o.merge, 'utf8')); if (j && j.format === 1 && Array.isArray(j.dicts)) old = j.dicts; } catch (_) { old = []; } }
  const ids = new Set(made.map((d) => d.id));
  const dicts = old.filter((d) => d && d.id && !ids.has(d.id)).concat(made).sort((a, b) => a.id.localeCompare(b.id));
  fs.writeFileSync(path.join(o.out, 'dict-catalog.json'), JSON.stringify({ format: 1, generated: new Date().toISOString(), dicts }, null, 1));
  console.log(made.length, 'dictionaries built,', dicts.length, 'in the catalog');
  if (!made.length) process.exitCode = 2;
})().catch((e) => { console.error(e); process.exit(1); });

module.exports = { convert, hash, norm };
