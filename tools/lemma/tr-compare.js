#!/usr/bin/env node
/* Language Reader — compares the JavaScript port of the Turkish analyzer (core/www/js/trmorph.js) with zemberek-python.
 *   node tools/lemma/tr-compare.js words words-ref.json     the set of analyses of every word
 *   node tools/lemma/tr-compare.js sents sents-ref.json     the analysis chosen for every word of every sentence
 * (the reference files come from tr-reference.py)
 * Licensed under GPL-3.0-or-later. */
const fs = require('fs'), path = require('path');
const www = path.join(__dirname, '..', '..', 'core', 'www');
const TM = require(path.join(www, 'js', 'trmorph.js'));
const lexj = JSON.parse(fs.readFileSync(path.join(www, 'lemma', 'tr-lex.json'), 'utf8'));
const M = TM.create(JSON.parse(fs.readFileSync(path.join(www, 'lemma', 'tr-graph.json'), 'utf8')), { items: lexj.items, stems: new Map(Object.entries(lexj.stems)) },
  new Uint8Array(fs.readFileSync(path.join(www, 'lemma', 'tr-model.bin'))));
const [mode, file] = process.argv.slice(2);
const ref = JSON.parse(fs.readFileSync(file, 'utf8'));
let n = 0, same = 0; const examples = [];
if (mode === 'words') {
  for (const w of Object.keys(ref)) {
    if (ref[w].length && ref[w][0].startsWith('ERR ')) continue;
    n++;
    const mine = M.analyze(w).map((a) => a.key).sort();
    if (mine.join('\n') === ref[w].join('\n')) same++; else if (examples.length < 10) examples.push(w + '\n   js  ' + mine.join(' | ') + '\n   ref ' + ref[w].join(' | '));
  }
} else {
  for (const row of ref) {
    if (!row) continue;
    const words = row.map((r) => r[0]);
    // the analyses in the order of the reference, so that equal scores are settled the same way
    const lists = row.map((r) => { const by = new Map(M.analyze(r[0]).map((a) => [a.key, a])); return r[1].map((k) => by.get(k)).filter(Boolean); });
    const best = M.disambiguate(lists, words, true);
    row.forEach((r, i) => { n++; if (lists[i].length === r[1].length && best[i].key === r[2]) same++; else if (examples.length < 10) examples.push(words.join(' ').slice(0, 100) + '\n   ' + r[0] + ': js ' + best[i].key + ' | ref ' + r[2]); });
  }
}
console.log(mode + ':', n, 'compared,', same, 'the same,', n - same, 'different');
if (examples.length) console.log(examples.join('\n'));
process.exit(n === same ? 0 : 1);
