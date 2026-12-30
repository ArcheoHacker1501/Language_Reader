#!/usr/bin/env python3
# Language Reader — "other base forms" of ambiguous words: core/www/lemma/alt/<code>.bin  (new in 4.0)
#
# The main tables (build-tables.py) give one base form per written form. Many forms have more than one
# (Italian "stato": essere, stare, stato; "porta": portare, porgere, porta). This script collects the base
# forms that two open word lists give and packs, for every written form, the ones the main table does not give
# (only words that the main table itself has as a base form are offered):
#   * lemmatization-lists by Michal Měchura (ODbL 1.0)     https://github.com/michmech/lemmatization-lists
#   * UniMorph (CC BY-SA 3.0)                               https://github.com/unimorph/<iso3>
#
#   pip install simplemma==2.0.0
#   python3 tools/lemma/build-alts.py <dir with lemmatization-lists> <dir with the unimorph repositories> [code ...]
#
# Besides the tables it writes tools/lemma/alts.json (forms, entries, bytes, sha256) and, for verify-alts.js, every
# form with its base forms as text in $TMPDIR/lemma-alts/<code>.tsv.
#
# Key of an entry: the written form in lower case, the byte 1 and a digit (0-3, or A-D when the base form starts
# with a capital); value: the rule that turns the form into the base form, as in the main tables. A form that is itself a dictionary word is listed with itself.
# Licensed under GPL-3.0-or-later.
import sys, os, re, json, time, hashlib, tempfile, unicodedata, collections
here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
import dafsa
from simplemma.strategies.dictionaries.dictionary_factory import DefaultDictionaryFactory

ISO3 = {'en': 'eng', 'it': 'ita', 'de': 'deu', 'fr': 'fra', 'es': 'spa', 'pt': 'por', 'nl': 'nld', 'ru': 'rus', 'pl': 'pol', 'uk': 'ukr', 'cs': 'ces', 'sv': 'swe', 'da': 'dan',
        'nb': 'nob', 'fi': 'fin', 'el': 'ell', 'hu': 'hun', 'ro': 'ron', 'bg': 'bul', 'hbs': 'hbs', 'ca': 'cat', 'la': 'lat', 'ar': 'ara', 'he': 'heb', 'fa': 'fas', 'hi': 'hin', 'id': 'ind'}
MAX = 4
mm_dir, um_dir = sys.argv[1], sys.argv[2]
out_dir = os.path.join(here, '..', '..', 'core', 'www', 'lemma', 'alt')
os.makedirs(out_dir, exist_ok=True)
pairs_dir = os.path.join(tempfile.gettempdir(), 'lemma-alts')
os.makedirs(pairs_dir, exist_ok=True)
stats_file = os.path.join(here, 'alts.json')
stats = json.load(open(stats_file)) if os.path.exists(stats_file) else {}
text = lambda x: x.decode('utf-8') if isinstance(x, bytes) else x
HEBREW = re.compile('[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]'); ARABIC = re.compile('[\u0640\u064B-\u065F\u0670]')
def canon(w, lang):
    w = unicodedata.normalize('NFC', w.strip())
    if lang == 'he': w = HEBREW.sub('', w)
    elif lang in ('ar', 'fa'): w = ARABIC.sub('', w)
    elif lang == 'la': w = unicodedata.normalize('NFC', re.sub('[\u0304\u0306]', '', unicodedata.normalize('NFD', w)))
    elif lang in ('ru', 'uk', 'bg'): w = unicodedata.normalize('NFC', unicodedata.normalize('NFD', w).replace('\u0301', ''))
    return w
def good(w): return bool(w) and len(w) <= 40 and not re.search(r'[\s\d_/|()\[\]{}<>=+*#@.,;:!?"]', w)
factory = DefaultDictionaryFactory()
for lang in (sys.argv[3:] or list(ISO3)):
    t = time.time()
    main = {}
    for k, v in factory.get_dictionary(lang).items(): main[text(k)] = text(v)
    heads = set(main.values())          # base forms that are trusted: the ones the main table knows as base forms
    cand = collections.defaultdict(set); src = []
    def add(lemma, form, trusted):
        lemma, form = canon(lemma, lang), canon(form, lang)
        if not (good(lemma) and good(form)): return
        cand[form.lower()].add(lemma)
    f = os.path.join(mm_dir, 'lemmatization-%s.txt' % lang)
    if os.path.exists(f):
        src.append('lemmatization-lists')
        for line in open(f, encoding='utf-8-sig'):
            p = line.rstrip('\r\n').split('\t')
            if len(p) == 2: add(p[0], p[1], True)
    base = os.path.join(um_dir, ISO3[lang], ISO3[lang])
    for f in [base, base + '.1', base + '.2']:           # Finnish comes in two files
        if not os.path.exists(f): continue
        if 'unimorph' not in src: src.append('unimorph')
        for line in open(f, encoding='utf-8', errors='replace'):
            p = line.rstrip('\r\n').split('\t')
            if len(p) >= 2: add(p[0], p[1], False)
    heads_low = collections.defaultdict(set)
    for hd in heads: heads_low[hd.lower()].add(hd)
    entries = []; forms = extra = selfs = 0
    tsv = open(os.path.join(pairs_dir, lang + '.tsv'), 'w', encoding='utf-8')
    for form in set(cand) | set(heads_low):
        first = main.get(form) or main.get(form.capitalize())
        alts = []
        # the form is a dictionary word itself: offered first
        own = sorted(heads_low.get(form, ()))
        if len(own) > 1 and form in own and lang != 'de': own = [form]       # "porta" rather than the name "Porta"
        for hd in own:
            if hd != first and hd not in alts: alts.append(hd); selfs += 1
        # other base forms: only words that a trusted list has as a base form (no "leggersi", "corrercene")
        rest = sorted((l for l in cand.get(form, ()) if l != first and l not in alts and l in heads and l.lower() != form and not (len(l) > len(form) and l.lower().endswith(form))), key=lambda l: (0 if main.get(l) == l else 1, l))    # not "anessen" for "essen"
        alts = (alts + rest)[:MAX]
        if not alts: continue
        fb = form.encode('utf-8')
        if len(fb) > 240 or 0 in fb or 1 in fb: continue
        alts = [l for l in alts if 0 not in l.encode('utf-8')]
        if not alts: continue
        forms += 1
        tsv.write(form + '\t' + '\t'.join(alts) + '\n')
        for i, l in enumerate(alts):
            lb = l.encode('utf-8')
            # a base form with a capital (German nouns): the rule is kept for the small letter, the key says "capital" (A-D instead of 0-3)
            cap = len(l) > 0 and l[0] != l[0].lower() and len(l[0].lower()) == 1 and l[1:] == l[1:].lower()
            if cap: lb = (l[0].lower() + l[1:]).encode('utf-8')
            entries.append(fb + b'\x01' + bytes([(65 if cap else 48) + i]) + b'\x00' + dafsa.rule_for(fb, lb)); extra += 1
    tsv.close()
    entries.sort()
    states, root = dafsa.build(entries)
    blob = dafsa.serialize(states, root)
    with open(os.path.join(out_dir, lang + '.bin'), 'wb') as fh: fh.write(blob)
    stats[lang] = {'forms': forms, 'entries': extra, 'self': selfs, 'bytes': len(blob), 'sources': src, 'sha256': hashlib.sha256(blob).hexdigest()}
    print(lang, forms, 'forms', extra, 'base forms', len(blob), 'bytes', src, round(time.time() - t, 1), 's', flush=True)
    json.dump(stats, open(stats_file, 'w'), indent=1)
print('total', sum(s['bytes'] for s in stats.values()), 'bytes')
