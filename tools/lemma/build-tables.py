#!/usr/bin/env python3
# Language Reader — packs the word lists of simplemma into core/www/lemma/<code>.bin.
#
#   pip install simplemma==2.0.0
#   python3 tools/lemma/build-tables.py [code ...]        (no code: all 27 languages)
#
# Writes one table per language, tools/lemma/tables.json (entries, bytes, sha256) and, for
# verify-tables.js, the pairs of each list as text in $TMPDIR/lemma-pairs/<code>.tsv
# (all of them up to 1.2 million entries, otherwise half a million taken at random).
# Licensed under GPL-3.0-or-later.
import sys, os, time, json, random, hashlib, tempfile
here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
import dafsa
from simplemma.strategies.dictionaries.dictionary_factory import DefaultDictionaryFactory

LANGS = ['en', 'it', 'de', 'fr', 'es', 'pt', 'nl', 'ru', 'pl', 'uk', 'cs', 'sv', 'da', 'nb', 'fi', 'el', 'hu', 'ro', 'bg', 'hbs', 'ca', 'la', 'ar', 'he', 'fa', 'hi', 'id']
out_dir = os.path.join(here, '..', '..', 'core', 'www', 'lemma')
pairs_dir = os.path.join(tempfile.gettempdir(), 'lemma-pairs')
os.makedirs(pairs_dir, exist_ok=True)
stats_file = os.path.join(here, 'tables.json')
stats = json.load(open(stats_file)) if os.path.exists(stats_file) else {}
factory = DefaultDictionaryFactory()
text = lambda x: x.decode('utf-8') if isinstance(x, bytes) else x
for lang in (sys.argv[1:] or LANGS):
    t = time.time()
    d = factory.get_dictionary(lang)
    entries = []; identity = skipped = n = 0
    keep = 1.0 if len(d) <= 1200000 else 500000 / len(d)
    rnd = random.Random(7)
    with open(os.path.join(pairs_dir, lang + '.tsv'), 'w', encoding='utf-8') as tsv:
        for k, v in d.items():
            k, v = text(k), text(v)
            kb, vb = k.encode('utf-8'), v.encode('utf-8')
            if not kb or 0 in kb or 0 in vb or len(kb) > 250 or '\t' in k or '\n' in k or '\t' in v or '\n' in v:
                skipped += 1; continue
            n += 1
            if kb == vb: identity += 1
            entries.append(kb + b'\x00' + dafsa.rule_for(kb, vb))
            if keep == 1.0 or rnd.random() < keep: tsv.write(k + '\t' + v + '\n')
    entries.sort()
    states, root = dafsa.build(entries)
    blob = dafsa.serialize(states, root)
    with open(os.path.join(out_dir, lang + '.bin'), 'wb') as f: f.write(blob)
    stats[lang] = {'entries': n, 'same_as_form': identity, 'skipped': skipped, 'states': len(states), 'bytes': len(blob), 'sha256': hashlib.sha256(blob).hexdigest()}
    print(lang, n, 'entries', len(blob), 'bytes', round(time.time() - t, 1), 's', flush=True)
    json.dump(stats, open(stats_file, 'w'), indent=1)
print('total', sum(s['bytes'] for s in stats.values()), 'bytes,', sum(s['entries'] for s in stats.values()), 'entries')
