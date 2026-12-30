#!/usr/bin/env python3
# Language Reader — writes core/www/lemma/tr-graph.json and tr-lex.json: the morphotactics graph, the root
# lexicon and the stem table of Zemberek, as zemberek-python builds them, for the JavaScript port (js/trmorph.js).
#
#   pip install zemberek-python==0.2.3 simplemma==2.0.0
#   PYTHONHASHSEED=0 python3 tools/lemma/tr-export.py
#   cp <site-packages>/zemberek/resources/ambiguity/model-compressed core/www/lemma/tr-model.bin
#
# PYTHONHASHSEED=0: zemberek-python builds a few odd stem forms in an order that depends on Python's hash seed;
# with the seed fixed the export and the reference (tr-reference.py) describe the same analyzer.
# Licensed under GPL-3.0-or-later.
import json, logging, sys
logging.disable(logging.CRITICAL)
from zemberek import TurkishMorphology
from zemberek.morphology.morphotactics.conditions import Conditions as C
from zemberek.morphology.morphotactics.operator import Operator
from zemberek.morphology.morphotactics import TurkishMorphotactics as TM
from zemberek.core.turkish import PhoneticAttribute, RootAttribute

m = TurkishMorphology.create_with_defaults()
mt = m.morphotactics
st = mt.stem_transitions

PATTR = [a.name for a in PhoneticAttribute]
RATTR = [a.name for a in RootAttribute]

# ---- items
items = sorted(m.lexicon.item_set, key=lambda i: i.id_)
item_idx = {}
def item_index(it):
    if it is None: return -1
    k = it.id_
    if k not in item_idx:
        item_idx[k] = len(item_list); item_list.append(it)
    return item_idx[k]
item_list = []
for it in items: item_index(it)

# ---- states / morphemes
states = []; state_idx = {}
morphs = []; morph_idx = {}
def morph_index(mo):
    if mo.id_ not in morph_idx:
        morph_idx[mo.id_] = len(morphs); morphs.append(mo)
    return morph_idx[mo.id_]
canon = {}
def state_index(s):
    # states are told apart by object: the graph holds different states that share one id
    if id(s) not in state_idx:
        state_idx[id(s)] = len(states); states.append(s)
        canon.setdefault(s.id_, state_idx[id(s)])
    return state_idx[id(s)]
def state_eq(s):
    # conditions compare states by id
    state_index(s)
    return canon[s.id_]

unknown_cls = set()
def cond(c):
    if c is None: return None
    n = type(c).__name__
    if n == 'CombinedCondition':
        return {'t': 'and' if c.operator == Operator.AND else 'or', 'c': [cond(x) for x in c.conditions]}
    if n == 'NotCondition': return {'t': 'not', 'c': cond(c.condition)}
    if n == 'HasPhoneticAttribute': return {'t': 'pa', 'a': PATTR.index(c.attribute.name)}
    if n == 'HasRootAttribute': return {'t': 'ra', 'a': RATTR.index(c.attribute.name)}
    if n == 'CurrentGroupContainsAny': return {'t': 'cgca', 's': sorted(set(state_eq(s) for s in c.states))}
    if n == 'DictionaryItemIsAny': return {'t': 'dia', 'i': sorted(item_index(i) for i in c.items)}
    if n == 'DictionaryItemIsNone': return {'t': 'din', 'i': sorted(item_index(i) for i in c.items)}
    if n == 'DictionaryItemIs': return {'t': 'di', 'i': (item_index(c.item) if c.item is not None else -1)}
    if n == 'LastDerivationIs': return {'t': 'ldi', 's': state_eq(c.state)}
    if n == 'LastDerivationIsAny': return {'t': 'ldia', 's': sorted(set(state_eq(s) for s in c.states))}
    if n == 'HasAnySuffixSurface': return {'t': 'hass'}
    if n == 'PreviousMorphemeIs': return {'t': 'pmi', 'm': morph_index(c.morpheme)}
    if n == 'PreviousMorphemeIsAny': return {'t': 'pmia', 'm': sorted(morph_index(x) for x in c.morphemes)}
    if n == 'HasTail': return {'t': 'tail'}
    if n == 'ContainsMorpheme': return {'t': 'cm', 'm': sorted(morph_index(x) for x in c.morphemes)}
    if n == 'PreviousStateIs': return {'t': 'psi', 's': state_eq(c.state)}
    if n == 'PreviousStateIsNot': return {'t': 'psin', 's': state_eq(c.state)}
    if n == 'PreviousStateIsAny': return {'t': 'psia', 's': sorted(set(state_eq(s) for s in c.states))}
    if n == 'RootSurfaceIs': return {'t': 'rsi', 'x': c.surface}
    if n == 'RootSurfaceIsAny': return {'t': 'rsia', 'x': list(c.surfaces)}
    if n == 'PreviousGroupContains': return {'t': 'pgc', 's': sorted(set(state_eq(s) for s in c.states))}
    if n == 'PreviousGroupContainsMorpheme': return {'t': 'pgcm', 'm': sorted(morph_index(x) for x in c.morphemes)}
    if n == 'HasTailSequence': return {'t': 'hts', 'm': [morph_index(x) for x in c.morphemes]}
    if n == 'ContainsMorphemeSequence': return {'t': 'cms', 'm': [morph_index(x) for x in c.morphemes]}
    if n == 'NoSurfaceAfterDerivation': return {'t': 'nsad'}
    if n == 'SecondaryPosIs': return {'t': 'spi', 'p': c.pos.name}
    unknown_cls.add(n)
    return {'t': '?' + n}

# stems first so that root states get low indexes
stems = {}
def add_stem(t):
    stems.setdefault(t.surface, []).append(t)
for k, t in st.single_stems.items(): add_stem(t)
for k, ts in st.multi_stems.items():
    for t in ts: add_stem(t)
for ts in stems.values():
    for t in ts: state_index(t.to)

trans = []
out_of = {}
i = 0
while i < len(states):
    s = states[i]
    outs = []
    for tr in s.outgoing:
        outs.append(len(trans))
        trans.append({'to': state_index(tr.to), 'tpl': tr.surface_template, 'c': cond(tr.condition)})
    out_of[i] = outs
    i += 1
assert not unknown_cls, unknown_cls

def pmask(attrs):
    v = 0
    for a in attrs: v |= 1 << PATTR.index(a.name)
    return v

graph = {
    'pattr': PATTR, 'rattr': RATTR,
    'morphemes': [{'id': mo.id_, 'd': 1 if mo.derivational_ else 0} for mo in morphs],
    'states': [{'id': s.id_, 'e': canon[s.id_], 'm': morph_index(s.morpheme), 't': 1 if s.terminal_ else 0, 'd': 1 if s.derivative else 0, 'o': out_of[k]} for k, s in enumerate(states)],
    'trans': trans,
    'special': {'nom': morph_index(TM.nom), 'pnon': morph_index(TM.pnon), 'p3sg': morph_index(TM.p3sg)},
}
# morphemes may have been added while dumping states: rebuild the list at the end
graph['morphemes'] = [{'id': mo.id_, 'd': 1 if mo.derivational_ else 0} for mo in morphs]

lex_items = []
for it in item_list:
    lex_items.append({
        'id': it.id_, 'lemma': it.lemma, 'root': it.root, 'pos': it.primary_pos.name, 'spos': it.secondary_pos.name,
        'a': sorted(RATTR.index(a.name) for a in it.attributes),
        'ref': (item_index(it.reference_item) if it.reference_item is not None else -1),
    })
# reference items may have extended item_list
while len(lex_items) < len(item_list):
    it = item_list[len(lex_items)]
    lex_items.append({'id': it.id_, 'lemma': it.lemma, 'root': it.root, 'pos': it.primary_pos.name, 'spos': it.secondary_pos.name,
                      'a': sorted(RATTR.index(a.name) for a in it.attributes), 'ref': (item_index(it.reference_item) if it.reference_item is not None else -1)})
lex = {'items': lex_items, 'stems': {k: [[item_index(t.item), pmask(t.phonetic_attributes), state_index(t.to)] for t in ts] for k, ts in stems.items()}}
# ---- words that stand in dictionaries as headwords of their own (hasta is hasta, not has + ta): from simplemma's Turkish list
try:
    from simplemma.strategies.dictionaries.dictionary_factory import DefaultDictionaryFactory
    d = DefaultDictionaryFactory().get_dictionary('tr')
    text = lambda x: x.decode('utf-8') if isinstance(x, bytes) else x
    own = set(text(k) for k, v in d.items() if text(k) == text(v))
    own.add('işte')
    plain = str.maketrans('âîû', 'aiu')
    n = 0
    for it in lex['items']:
        if it['spos'] in ('ProperNoun', 'Abbreviation') or it['pos'] == 'Verb': continue
        if it['lemma'] in own or it['lemma'].translate(plain) in own:
            it['hw'] = 1; n += 1
    print('headword marks', n, file=sys.stderr)
except ImportError:
    print('simplemma is not installed: no headword marks', file=sys.stderr)
import os
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'core', 'www', 'lemma')
json.dump(graph, open(os.path.join(out, 'tr-graph.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
json.dump(lex, open(os.path.join(out, 'tr-lex.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('distinct ids', len(canon), 'dups', [k for k in canon if sum(1 for x in states if x.id_==k)>1]);
print('states', len(states), 'trans', len(trans), 'morphemes', len(morphs), 'items', len(lex_items), 'stem surfaces', len(stems))
from collections import Counter
print(Counter(t['tpl'] for t in trans).most_common(12))
