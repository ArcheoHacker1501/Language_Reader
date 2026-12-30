# Base forms: how the data in `core/www/lemma` is made

Since version 3.0 a saved word is kept in the form a dictionary lists (*gidiyordum* → *gitmek*,
*andavano* → *andare*). The app finds that form on the device, with the data files in
`core/www/lemma`. This folder holds the scripts that make those files and the ones that check them.
The licences of the data are in `core/www/lemma/NOTICE.txt`.

## 28 languages: tables "written form → base form"

The word lists of [simplemma](https://github.com/adbar/simplemma) 2.0.0, packed without changing
their content: 27 tables, since Croatian and Serbian share one (`hbs`). A list of several hundred thousand pairs becomes a file of a few hundred kilobytes:
each pair is written as `form, 0, cut, added letters` (the base form is the form without its last
`cut` bytes, plus the added letters), and all pairs of a language are stored as one minimal
automaton, in which equal beginnings and equal endings are kept once. `core/www/js/lemma.js` reads
the file as it is, with no unpacking.

    pip install simplemma==2.0.0
    python3 tools/lemma/build-tables.py        # writes core/www/lemma/<code>.bin and tools/lemma/tables.json
    node tools/lemma/verify-tables.js          # every pair must come back through the app's reader

`tables.json` lists entries, size and SHA-256 of each table. For 3.0.0: 21,641,673 pairs in
24,761,184 bytes. The check read 12,511,519 pairs back (all pairs of the lists up to 1.2 million
entries, half a million taken at random from the larger ones): none wrong.

A table looks at one word at a time. Where a written form belongs to two words it holds one answer,
and the lists themselves contain some mistakes. The card can offer another base form only when the
AI engine names one; the Turkish analyzer, below, gives its alternatives by itself.

## Turkish: a morphological analyzer

Turkish words carry too many endings for a table. `core/www/js/trmorph.js` is a JavaScript port of
the analysis core of [Zemberek-NLP](https://github.com/ahmetaa/zemberek-nlp), following its Python
port [zemberek-python](https://github.com/Loodos/zemberek-python) 0.2.3: the search over the
morphotactics graph, the surface forms of the suffix templates, the conditions of the graph, and
the averaged perceptron that chooses among the analyses of a word by the words around it. The
program is new; the graph, the lexicon and the weights are Zemberek's, exported as data:

    pip install zemberek-python==0.2.3 simplemma==2.0.0
    PYTHONHASHSEED=0 python3 tools/lemma/tr-export.py      # core/www/lemma/tr-graph.json, tr-lex.json
    cp <site-packages>/zemberek/resources/ambiguity/model-compressed core/www/lemma/tr-model.bin

How the port was checked against zemberek-python (3.0.0):

    PYTHONHASHSEED=0 python3 tools/lemma/tr-reference.py words words.txt words-ref.json
    node tools/lemma/tr-compare.js words words-ref.json
    PYTHONHASHSEED=0 python3 tools/lemma/tr-reference.py sents sents.json sents-ref.json
    node tools/lemma/tr-compare.js sents sents-ref.json

- 146,939 words (the 29,291 different words of four Turkish books and 120,000 forms taken at
  random from a Turkish word list): the same set of analyses for every word.
- 21,659 sentences with 188,523 words, 99,061 of them with more than one analysis: the same
  analysis chosen for every word.

`PYTHONHASHSEED=0` matters: zemberek-python builds a handful of odd stem forms in an order that
depends on Python's hash seed, so the export and the reference must be made with the same seed.

Zemberek's old resolver has known weak spots, and a learner needs the dictionary word, not the
root. `lemmaAt()` in `trmorph.js` therefore adds, after Zemberek's choice:

- a word written small is not a proper name or an abbreviation, and a name takes its endings after
  an apostrophe;
- a whole word that dictionaries list wins over a very short word with a case ending (*hasta*, not
  *has* + *ta*) — the mark `hw` in `tr-lex.json`, taken from simplemma's Turkish list;
- after an object or at the end of a sentence, a form that can be a verb is the verb (*ekmeği
  yedi*: *yemek*; *yedi cüce*: seven); with an object, *çıkardı* is *çıkarmak*;
- an entry of the lexicon is preferred to the same word built from a shorter root (*anlatmak*,
  not *anlamak* + causative);
- words built with -lI, -sIz, -lIk, -CI, -lAş, -lAn, -CA count as words of their own (*yaşlı*,
  *balıkçı*, *güzelleşmek*, *çocukluk*, *sessizce*); participles, verbal nouns and passives go
  back to the verb;
- the base form is spelled as the text spells it (*silahşor*, where the lexicon has *silâhşor*).

These rules are judgement calls. They were tried on the same 21,659 sentences, reading through
what they change; they are not measured against a hand-corrected text.


## Other base forms of ambiguous words (4.0)

`core/www/lemma/alt/<code>.bin` lists, for written forms that can belong to more than one dictionary word,
the base forms that the main table does not give. The card offers them as "Other base forms".

```
git clone --depth 1 https://github.com/michmech/lemmatization-lists lists
mkdir um && for c in eng ita deu fra spa por nld rus pol ukr ces swe dan nob fin ell hun ron bul hbs cat lat ara heb fas hin ind; do git clone --depth 1 https://github.com/unimorph/$c um/$c; done
pip install simplemma==2.0.0
python3 tools/lemma/build-alts.py lists um          # writes the tables and tools/lemma/alts.json
node tools/lemma/verify-alts.js                     # reads them back through js/lemma.js
```

Only words that the main table itself has as a base form are offered, and never a longer word that merely
ends with the form ("anessen" for "essen"). Licences of the sources: `core/www/lemma/NOTICE.txt`.
