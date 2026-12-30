# Roadmap

Where Language Reader stands and what is planned next.

## Version 3.0.0: what it brought

### Saved words in their base form

A word is saved in the form a dictionary lists, not as it happened to stand in the text:
*gidiyordum* is saved as *gitmek* (Turkish verbs always in -mak / -mek), *çocukluğunu* as
*çocukluk*, *andavano* as *andare*, *Häuser* as *Haus*. One flashcard per dictionary word; the form
met in the book and its sentence are kept with it. The base form is found on the device:

- **Turkish** is analysed word by word inside its sentence, with the lexicon, the rules and the
  model of Zemberek-NLP, ported to JavaScript. On the word lists and sentences used for checking,
  the port gives the same analyses as Zemberek's Python version. A few rules were added where the
  old model is known to stumble (*yedi* after an object is *yemek*, not seven), and words built
  with endings count as words of their own (*yaşlı*, *balıkçı*, *güzelleşmek*).
- **28 more languages** (English, Italian, German, French, Spanish, Portuguese, Dutch, Russian,
  Polish, Ukrainian, Czech, Swedish, Danish, Norwegian, Finnish, Greek, Hungarian, Romanian,
  Bulgarian, Croatian, Serbian, Catalan, Latin, Arabic, Hebrew, Persian, Hindi, Indonesian) use
  word lists that come with the app: 21 million forms in 25 MB (Croatian and Serbian share a list).
- Chinese and Vietnamese words do not change; Japanese and Korean keep the word as written unless
  the AI engine is in use.

What to know about it:

- The Turkish analyzer reads the sentence, and still errs now and then. When a Turkish word could
  have another base form, the card offers it: one tap changes it before the word is saved.
- A word list looks at the word alone. Where one form belongs to two words (Italian *porta*: the
  door, or *portare*) it gives one answer, right or wrong, and the card has no other to offer. With
  the AI engine, the AI decides from the sentence, and the form of the list stays on offer.
- Words saved with earlier versions are converted the first time 3.0 starts. Their form, their
  meaning in the sentence and their flashcard history are kept; two forms of one word become one
  card. A copy of the old list stays in the app's storage.

### The dictionary first

The card of a word now opens with its base form and what a dictionary says about it; what the word
means in this sentence comes after, marked like a highlighter. The same order holds on the back of
a flashcard, in the list of saved words and in the export. The dictionary part is the translation
of the base form (language pack or online service), the meanings given by the AI, and the
Wiktionary entry, which is now asked for the base form directly.

### Smaller things

- The title on the home screen is no longer cut at the bottom.

## Version 2.0.0: what it brought

### Offline translations

A language pack, downloaded once or added from a file, translates on the device: the meaning of a
word in its sentence, the word on its own and the hidden translation of the whole sentence, with no
connection and no daily limit. The packs are the models Mozilla makes for Firefox Translations and
run on the Bergamot engine inside the app. Languages other than English go through English
(Turkish → English → Italian). The app answers in this order: what it already knows, the pack on
the device, the online service.

What to know about it:

- A pack is 15 to 26 MB to download and 21 to 37 MB on the device, per direction (Chinese,
  Japanese and Korean: about 38 MB and 55 MB).
- While it translates, the engine needs about 400 MB of memory for each pack in use. It is released
  after a few minutes without look-ups.
- The models are small. They are good at ordinary sentences and weaker with names, rare words and
  very long sentences; the online services and the AI engine remain available.
- The meaning of a single word is read from how the model lines the two sentences up. That works
  well between languages with a similar word order and less well for books in Japanese, where a
  word often comes back with a neighbour attached. When the meanings are in Chinese or Japanese,
  which are written without spaces, the engine cannot mark single words at all: the card then
  shows the word translated on its own, next to the translated sentence.
- The dictionary entry (several senses, dictionary form) still comes from Wiktionary and needs a
  connection.

### Flashcards from the saved words of each book

Every book has its own list of saved words, on the shelf, in the book's menu and in the reader's side
panel; a word leads back to the place it was saved from. The list can be studied in three ways:
turn the card, choose among four meanings, write the word. Words that are missed come back in the
same session; words that are known return after one, three, seven, sixteen and thirty-five days.
The shelf shows how many words of each book are waiting. Progress is part of the backup, and the
export for Quizlet and Anki can be limited to one book.

## Next

- **Dictionary entries offline.** The base form is found offline since 3.0; the senses of a
  dictionary entry still need a connection. A dictionary pack per language built from Wiktionary
  data would bring them to the device.
- **Changing a saved word by hand.** Correct the base form or the meaning in the list of saved words.
- **Cards the other way round.** Meaning first, word second, also for *Choose*.
- **Translation in the background.** Translate the page being read ahead of the reader, so that
  even the first tap on a sentence answers at once.
- **macOS and iOS.** Both are built but have not been tried on a device; they need testers.

## Not planned

Translating a whole book in advance with the free online service: a novel has several hundred
thousand characters and the free allowance is 50,000 a day.
