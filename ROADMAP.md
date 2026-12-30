# Roadmap

Where Language Reader stands and what is planned next.

## Version 4.0.0: what it brought

### Reading

- **Saved words are marked in the text**, in whatever form they stand: a dotted line under *çölde*,
  *çöllerin*, *çölün* once *çöl* is saved. The page is not changed (CSS Custom Highlight API); the
  marks can be switched off in the reading settings.
- **How a Turkish word is built.** The card shows the pieces the analyser found:
  *evlerimizden* = ev + ler (plural) + imiz (our) + den (from).
- **Ambiguous words.** A written form can belong to more than one dictionary word (Italian *stato*:
  essere, stare, stato; *letto*: leggere, letto). For the 28 languages with word lists the card now
  offers the other base forms, as it did for Turkish, and always the word as written. They come from
  new tables (`core/www/lemma/alt/`, 3 MB for 27 languages) made from UniMorph and the
  lemmatization lists; see `tools/lemma/README.md`.

### Saved words and flashcards

- **Correcting by hand:** the pen beside a saved word changes its base form and its meanings.
- **The other way round:** from the meaning to the word, when turning the card and in *Choose*.
- **Statistics:** words per book, learned words (known four times in a row), days in a row, the
  answers of the last two weeks. The backup carries the study days.
- **Anki deck:** a ready `.apkg` with the base form, the meaning, the sentence with the word in
  bold and its translation; one deck per book. Importing it again updates the notes. Checked by
  importing it with Anki's own library.

### Dictionaries without a connection

The Wiktionary entries of a language (part of speech and meanings) can be kept on the device
(`.lrdict` files, Settings → Translation → "Dictionaries on this device"). They are asked first, so
with a dictionary and a language pack nothing is sent out at all. When the dictionary explains in the
reader's language its meanings are also the dictionary translations of the card. A language can have
two dictionaries on the device, one in the reader's language and the English one, which knows more
words: a word the first does not have is looked up in the second.
The files are made by `tools/build-dicts.js` in the "Dictionaries" workflow from the data of
Wiktextract / kaikki.org and published in the release `dictionaries`. The converter was written
against the published layout of that data and tried on sample entries; the first run of the
workflow is its first run on the full data.

### Updates from inside the app

Once a day (and with a button in the settings) the app looks at the releases of the repository.
On **Windows** the program downloads the new installer, checks it against the SHA-256 that GitHub
publishes for the file and starts it; on **Android** the app downloads the APK, checks the same
checksum, that it is the same app, newer and signed with the same key, and hands it to the system
installer, which asks for confirmation. On **macOS and iOS** the app can only point to the download
page, because these builds are not signed by Apple. The web app updates by itself.
For this to work a release must have the version number in its tag (`Language_Reader_4.1.0`) and
hold the `.exe` and the `.apk`; the `.apk` must be signed with the same key as before.
Updating from inside starts with 4.0.0: this version itself is still installed by hand, over the old one.
Not yet tried on a real Windows PC or Android device.

### Smaller things

- A book without an author no longer shows "null" on its drawn cover (a slip that was there since 1.0).
- Pressing the speaker twice in a row no longer ends in a false "no voice" message when the built-in
  voice is used; quotation marks and dashes are kept away from that voice, which cannot name them.
- A panel that is closing takes no more taps; a flashcard takes one answer even when a key is pressed twice.
- A book added with two quick taps on "Add" is on the shelf once, not twice; the shelf no longer shows
  every book twice when it is drawn by two things at the same moment.
- A book that cannot be stored because the device is full gives a message, and nothing of it stays behind.
- A word saved on two devices is one card after a backup of one is restored on the other (before, the
  word was stored twice, and deleting it brought it back at the next start).
- Opening a book, going back to the shelf and opening another one in quick succession are carried out
  one after the other: text, notes and bookmarks of two books can no longer mix.
- The installed web app keeps what it fetched on demand (the offline translator, the base-form tables,
  the built-in voice) when it updates itself; before, it could not translate without a connection
  right after an update.
- An older version of the app installed over a newer one finds the books and words that are there,
  instead of showing an empty shelf.
- The word "constructor" can be looked up in a dictionary kept on the device.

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

- **Sync between devices.** The same saved words, notes and reading position on the tablet and the PC.
- **Dictionaries in more languages of explanation**, as the other Wiktionary editions on kaikki.org mature.
- **Translation in the background.** Translate the page being read ahead of the reader, so that
  a tap answers at once.
- **macOS and iOS.** Both are built but have not been tried on a device; they need testers.

## Not planned

Translating a whole book in advance with the free online service: a novel has several hundred
thousand characters and the free allowance is 50,000 a day.
