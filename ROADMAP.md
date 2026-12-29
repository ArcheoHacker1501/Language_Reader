# Roadmap

Where Language Reader stands and what is planned next.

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

- **Dictionary entries offline.** A dictionary pack per language built from Wiktionary data, with
  inflected forms mapped to their dictionary form, so that *kaçıyordu* also shows *kaçmak* and its
  senses without a connection.
- **Cards the other way round.** Meaning first, word second, also for *Choose*.
- **Translation in the background.** Translate the page being read ahead of the reader, so that
  even the first tap on a sentence answers at once.
- **macOS and iOS.** Both are built but have not been tried on a device; they need testers.

## Not planned

Translating a whole book in advance with the free online service: a novel has several hundred
thousand characters and the free allowance is 50,000 a day.
