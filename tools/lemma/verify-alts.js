#!/usr/bin/env node
/* Language Reader — reads every table of "other base forms" (core/www/lemma/alt/<code>.bin) through js/lemma.js:
 * the files must be the ones tools/lemma/alts.json describes, a few known words must come out right and, when
 * build-alts.py has just run, every form it wrote ($TMPDIR/lemma-alts/<code>.tsv) must give back its base forms.
 *   node tools/lemma/verify-alts.js
 * Licensed under GPL-3.0-or-later. */
const fs = require('fs'), path = require('path');
const www = path.join(__dirname, '..', '..', 'core', 'www');
globalThis.LR = { trMorph: require(path.join(www, 'js', 'trmorph.js')) };
globalThis.fetch = async (u) => { const p = path.join(www, u); if (!fs.existsSync(p)) return { ok: false, status: 404 }; const b = fs.readFileSync(p); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length), json: async () => JSON.parse(b.toString('utf8')) }; };
const L = require(path.join(www, 'js', 'lemma.js'));
const stats = JSON.parse(fs.readFileSync(path.join(__dirname, 'alts.json'), 'utf8'));
const WANT = { it: [['stato', 'stare'], ['letto', 'letto'], ['venti', 'venti'], ['porta', 'portare']], fr: [['suis', 'suivre'], ['porte', 'porter']], es: [['fui', 'ir'], ['vino', 'venir']], pt: [['foi', 'ir']],
  de: [['Essen', 'essen'], ['weiß', 'weißen']], en: [['left', 'leave'], ['saw', 'saw']], ru: [['стали', 'сталь']] };
(async () => {
  let bad = 0;
  let pairs = 0, tables = 0;
  for (const code of Object.keys(stats)) {
    const b = fs.readFileSync(path.join(www, 'lemma', 'alt', code + '.bin'));
    const sha = require('crypto').createHash('sha256').update(b).digest('hex');
    if (sha !== stats[code].sha256 || b.length !== stats[code].bytes) { console.log('FAIL', code, 'file differs from alts.json'); bad++; }
    // everything the builder wrote, read back the way the app reads it
    const tsv = path.join(require('os').tmpdir(), 'lemma-alts', code + '.tsv');
    if (!fs.existsSync(tsv)) continue;
    tables++;
    const fsa = new Uint8Array(b.buffer, b.byteOffset, b.length);
    let wrong = 0, n = 0;
    for (const line of fs.readFileSync(tsv, 'utf8').split('\n')) {
      if (!line) continue;
      const cols = line.split('\t'), got = L._altGet(fsa, cols[0]);
      n++;
      if (got.length !== cols.length - 1 || got.some((g, i) => g !== cols[i + 1])) { if (wrong++ < 3) console.log('FAIL', code, cols[0], '->', JSON.stringify(got), 'wanted', JSON.stringify(cols.slice(1))); }
    }
    if (n !== stats[code].forms) { console.log('FAIL', code, n, 'forms in the list,', stats[code].forms, 'in alts.json'); bad++; }
    if (wrong) { console.log('FAIL', code, wrong, 'of', n, 'forms read back wrong'); bad++; }
    pairs += n;
  }
  if (tables) console.log(tables + ' tables read back in full: ' + pairs + ' forms');
  for (const lang of Object.keys(WANT)) for (const [w, a] of WANT[lang]) {
    const r = await L.of({ word: w, src: lang });
    const fine = r.alts.includes(a) && r.lemma !== a;
    if (!fine) { bad++; console.log('FAIL', lang, w, '->', r.lemma, JSON.stringify(r.alts), 'wanted', a); }
  }
  console.log(Object.keys(stats).length + ' tables, ' + Object.values(stats).reduce((n, s) => n + s.entries, 0) + ' base forms, ' + Object.values(stats).reduce((n, s) => n + s.bytes, 0) + ' bytes; ' + (bad ? bad + ' PROBLEMS' : 'all checks passed'));
  process.exit(bad ? 1 : 0);
})();
