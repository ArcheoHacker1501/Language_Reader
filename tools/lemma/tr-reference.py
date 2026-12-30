#!/usr/bin/env python3
# Language Reader — what zemberek-python says, to compare the JavaScript port with (tr-compare.js).
#
#   PYTHONHASHSEED=0 python3 tools/lemma/tr-reference.py words  words.txt   words-ref.json
#       one word per line -> every analysis of each word
#   PYTHONHASHSEED=0 python3 tools/lemma/tr-reference.py sents  sents.json  sents-ref.json
#       a JSON list of sentences -> tokens, their analyses and the analysis chosen in the sentence
# Licensed under GPL-3.0-or-later.
import json, logging, sys
logging.disable(logging.CRITICAL)
from zemberek import TurkishMorphology
mode, src, dst = sys.argv[1:4]
m = TurkishMorphology.create_with_defaults()
m.use_unidentified_token_analyzer = False
key = lambda a: a.item.id_ + ' ' + ' '.join(f"{md.surface}:{md.morpheme.id_}" for md in a.morpheme_data_list)
if mode == 'words':
    out = {}
    for w in open(src, encoding='utf-8').read().split('\n'):
        if not w: continue
        try: out[w] = sorted(key(a) for a in m.analyze_without_cache(word=w).analysis_results)
        except Exception as e: out[w] = ['ERR ' + type(e).__name__]
else:
    out = []
    for s in json.load(open(src, encoding='utf-8')):
        try:
            was = m.analyze_sentence(s)
            best = m.disambiguate(s, was).best_analysis() if was else []
            out.append([[wa.inp, [key(a) for a in wa.analysis_results], key(b)] for wa, b in zip(was, best)] if was else None)
        except Exception:
            out.append(None)
json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False)
print('done', len(out))
