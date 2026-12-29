# Roadmap

What is planned for the next versions of Language Reader. Nothing here is built yet.

## Version 2.0.0

### 1. Offline translations

**Today.** Reading, highlights, pen notes, bookmarks and pronunciation work without a connection.
Meanings and sentence translations do not: they come from online services, and only what has
already been looked up is kept on the device.

**Goal.** Tap a word on a plane or in the countryside and still get its meaning in the sentence and
the hidden translation of the sentence.

**Plan.** Two pieces, each downloaded once per language from inside the app (*Settings → Offline
languages*), so the installers stay small:

1. **An offline dictionary.** A pack per book language built from Wiktionary data (free licence),
   with the inflected forms mapped to their dictionary form, so that *kaçıyordu* finds *kaçmak*.
   It answers at once and has no daily limit, but it lists every meaning without choosing one.
2. **A translation engine that runs on the device.** The open models of the Firefox Translations
   project (Bergamot) run in the same web engine the app already uses. They translate the sentence
   and report which words correspond to which, and that is exactly what the app needs to mark the
   meaning *in this sentence*. Language pairs that the models do not cover directly go through
   English.

The app would then answer in this order: what it already knows, the offline packs, the online
service when there is a connection (still the best quality).

**To find out before building.** Which of the 33 book languages have a model, and how good it is;
how large the packs are (first estimate: tens of megabytes per language) and how fast a tablet
translates a sentence; whether iPhone and iPad give the engine enough memory.

**Not planned.** Translating a whole book in advance with the free online service: a novel has
several hundred thousand characters and the free allowance is 50,000 a day.

### 2. Flashcards from the saved words of each book

**Today.** The star in the word card saves the word together with its meaning, its sentence, the
translation of the sentence and the book it comes from. All saved words are in one list that can
be exported to Quizlet or Anki.

**Goal.** Every book has its own word list, and the list can be studied inside the app.

**Plan.**

- **A list per book.** *Words* in the book's menu on the shelf and in the reader's side panel, with
  the number of saved words. Tapping a word goes back to the place in the book where it was saved.
  The list of all books together stays.
- **Flashcards.** The front shows the word inside its sentence, the back the meaning, the
  dictionary form and the translation of the sentence, with a button to hear it. Flip with a tap,
  answer *I knew it* or *Not yet* with a swipe or the arrow keys.
- **Repetition that adapts.** Words answered *Not yet* come back in the same session; words that
  are known return after longer and longer intervals. The shelf shows how many cards of each book
  are due today.
- **Two more ways to study, as in Quizlet.** *Choose*: pick the right meaning among four taken from
  the same list. *Write*: type the word for a given meaning.
- **Your data.** Progress stays on the device, is part of the backup, and the export to Quizlet and
  Anki can be limited to one book.

**To decide.** Whether the two sides can be swapped (meaning first), and whether a session mixes
several books.
