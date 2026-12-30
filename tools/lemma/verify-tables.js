#!/usr/bin/env node
/* Language Reader — checks the packed tables with the reader the app itself uses (core/www/js/lemma.js):
 * every pair written by build-tables.py must come back, and words that are in no list must not.
 *   node tools/lemma/verify-tables.js
 * Licensed under GPL-3.0-or-later. */
const fs = require('fs'), os = require('os'), path = require('path'), readline = require('readline');
const L = require(path.join(__dirname, '..', '..', 'core', 'www', 'js', 'lemma.js'));
(async () => {
  const stats = JSON.parse(fs.readFileSync(path.join(__dirname, 'tables.json'), 'utf8'));
  let total = 0, bad = 0;
  for (const lang of Object.keys(stats)) {
    const fsa = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', '..', 'core', 'www', 'lemma', lang + '.bin')));
    const rl = readline.createInterface({ input: fs.createReadStream(path.join(os.tmpdir(), 'lemma-pairs', lang + '.tsv')) });
    let n = 0, b = 0;
    for await (const line of rl) {
      const i = line.indexOf('\t'); if (i < 0) continue;
      n++;
      if (L._tableGet(fsa, line.slice(0, i)) !== line.slice(i + 1)) { b++; if (b < 3) console.log('  wrong', lang, JSON.stringify(line)); }
    }
    for (const w of ['zzqxv', 'qqqqq', 'lemmatestxyz', '東京都庁']) if (L._tableGet(fsa, w) !== null) { b++; console.log('  found a word that is in no list', lang, w); }
    total += n; bad += b;
    console.log(lang.padEnd(4), String(n).padStart(8), 'pairs checked,', b, 'wrong');
  }
  console.log('total', total, 'pairs,', bad, 'wrong');
  process.exit(bad ? 1 : 0);
})();
