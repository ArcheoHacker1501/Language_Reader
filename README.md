# Language Reader

**A free, open-source reading app for learning languages from real books.**

Language Reader turns any PDF or EPUB into a book you can study from. Open a text file in Turkish,
German, French, Spanish, Italian, English or another of 33 languages, tap a word to see what it
means **in that sentence**, listen to how it sounds, and uncover the translation of the whole
sentence only when you want to check yourself. Highlight, write on the page with a pen, keep
bookmarks and collect the words you want to remember. It is made for Android tablets and phones
and for Windows, works in any modern browser, and has experimental macOS and iOS versions.
Your books stay on your device.

**TO INSTALL: Download version 4.0.0** — click the file for your system and the download starts:

- **Windows:** [Language-Reader-Setup-4.0.0.exe](https://github.com/ArcheoHacker1501/Language_Reader/releases/download/Language_Reader_4.0.0/Language-Reader-Setup-4.0.0.exe)
- **Android:** [Language-Reader-4.0.0.apk](https://github.com/ArcheoHacker1501/Language_Reader/releases/download/Language_Reader_4.0.0/Language-Reader-4.0.0.apk)
- **macOS, Apple silicon:** [Language-Reader-4.0.0-mac-arm64.dmg](https://github.com/ArcheoHacker1501/Language_Reader/releases/download/Language_Reader_4.0.0/Language-Reader-4.0.0-mac-arm64.dmg)
- **macOS, Intel:** [Language-Reader-4.0.0-mac-x64.dmg](https://github.com/ArcheoHacker1501/Language_Reader/releases/download/Language_Reader_4.0.0/Language-Reader-4.0.0-mac-x64.dmg)
- **iPhone and iPad:** [Language-Reader-4.0.0-ios-unsigned.ipa](https://github.com/ArcheoHacker1501/Language_Reader/releases/download/Language_Reader_4.0.0/Language-Reader-4.0.0-ios-unsigned.ipa)
  (unsigned, it cannot be installed by tapping it: see [Installing on iPhone and iPad](#installing-on-iphone-and-ipad))

Earlier versions are on the [releases page](https://github.com/ArcheoHacker1501/Language_Reader/releases).

-------

You can find some **reading samples** (in Turkish) in the **[Reading_Samples](https://github.com/ArcheoHacker1501/Language_Reader/tree/main/Sample_Readings)** folder. 

-------


<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/word-card.png" alt="A Turkish story with the card of a tapped word"><br>Tap a word: its base form, how it is built, what the dictionary says and what it means in this sentence. The translation of the sentence stays hidden…</td>
<td width="50%" valign="top"><img src="docs/screenshots/translation.png" alt="The same card with the translation of the sentence shown"><br>…until you ask for it.</td>
</tr>
</table>

## What it does

- **Your own books.** PDF and EPUB files are turned into a book on the device: chapters, table of
  contents and cover are kept, page headers and line breaks of the PDF are cleaned away.
- **Tap a word.** The card gives the base form of the word and what the dictionary says about it
  first; what the word means in that sentence follows, marked like a highlighter. A speaker button
  reads the word or the sentence.
- **Hidden translation.** The sentence is translated but blacked out until you press *Show translation*.
- **Works offline (new in 2.0).** Download a language pack once and words and whole sentences are
  translated on the device itself, with no connection and no daily limit.
- **Flashcards (new in 2.0).** The words you save are kept book by book and can be studied inside
  the app: turn the card, choose among four meanings or write the word. Words you miss come back
  sooner, words you know after longer and longer pauses.
- **Base forms (new in 3.0).** A word is saved in the form a dictionary lists: *gidiyordum* as
  *gitmek*, *andavano* as *andare*, *Häuser* as *Haus*. One flashcard per word, with the dictionary
  meaning first and the form and meaning met in the book last. Turkish is analysed on the device,
  sentence by sentence; 28 more languages use word lists that come with the app. No connection needed.

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/library.png" alt="The shelf with books in several languages"><br>Your books, each with its language and how far you have read.</td>
<td width="50%" valign="top"><img src="docs/screenshots/annotate.png" alt="A page with highlights and pen marks"><br>Highlight sentences and write on the page with a pen.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/saved-words.png" alt="The list of saved words"><br>Saved words, in their base form, with the sentence they come from. They export to Quizlet and Anki.</td>
<td width="50%" valign="top"><img src="docs/screenshots/flashcards.png" alt="A flashcard with its answer"><br>Flashcards made from your saved words.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/statistics.png" alt="The statistics panel"><br>Statistics: words learned, days in a row, answers per day.</td>
<td width="50%" valign="top"><img src="docs/screenshots/offline.png" alt="The settings with the language packs"><br>Language packs to download once, for translations without a connection.</td>
</tr>
</table>

## Where the meanings come from

- **On the device, offline (from 2.0):** a language pack holds one of the translation models
  Mozilla makes for [Firefox Translations](https://github.com/mozilla/translations); the app runs it
  with the Bergamot engine. A pack is 15 to 26 MB (about 38 MB for Chinese, Japanese and Korean)
  and is downloaded in Settings, or added from a file
  ([all packs](https://github.com/ArcheoHacker1501/Language_Reader/releases/tag/language-packs)).
  Languages other than English are reached through English, with two packs. Once a pack is
  installed it is used first; the dictionary entry still comes from Wiktionary when there is a
  connection.
- **Free, no account (while no pack is installed):** [MyMemory](https://mymemory.translated.net/) translates the
  sentence and marks the word in it; [English Wiktionary](https://en.wiktionary.org/) adds the
  dictionary entry. MyMemory allows about 5,000 characters a day, or 50,000 if you enter an email
  address in Settings. Results are remembered, so a word looked up once costs nothing again.
- **AI, with your own key (optional):** more precise meanings in context, the dictionary form and
  a short grammar note, from Anthropic, OpenAI, Google Gemini, OpenRouter or a local Ollama. You
  pay your provider; the key stays on your device.

- **Dictionaries on the device (from 4.0):** a dictionary file holds the Wiktionary entries of one
  language (part of speech and meanings, in English or, where that edition exists, in your language),
  taken from [Wiktionary](https://www.wiktionary.org/) through
  [Wiktextract](https://github.com/tatuylonen/wiktextract) and [kaikki.org](https://kaikki.org/).
  It is downloaded in Settings, or added from a file
  ([all dictionaries](https://github.com/ArcheoHacker1501/Language_Reader/releases/tag/dictionaries)),
  and is asked before anything is sent out. With a dictionary in your language and the English one
  both on the device, a word the first does not have is looked up in the second.

Your books, notes and saved words never leave the device. The only thing sent out is the word you
tap and the sentence around it, to the service you chose. With a language pack the sentence is
translated on the device; only the word itself still goes to Wiktionary for its dictionary entry,
and that can be switched off; with a dictionary on the device not even that. Once a day the app reads
the list of releases of this repository to see whether a new version exists (this too can be switched
off). There are no accounts, ads or usage statistics.

## Installing on iPhone and iPad

iPhones and iPads only run apps that carry a signature, and Language Reader is not in the App
Store. There are two ways to get it onto a device. Neither had been tried on a real device when
this was written, so please [report](https://github.com/ArcheoHacker1501/Language_Reader/issues)
what happens.

### 1. The web app: nothing to sign

1. On the device, open <https://archeohacker1501.github.io/Language_Reader/> in Safari.
2. Tap the Share button, then **Add to Home Screen**.
3. From now on open Language Reader from its icon. The app on the Home Screen keeps its own
   library, apart from Safari's, so add your books there.
4. For translations without a connection, save the packs you need from the
   [language packs page](https://github.com/ArcheoHacker1501/Language_Reader/releases/tag/language-packs)
   to the Files app: for a Turkish book `tr-en.lrpack`, and `en-it.lrpack` as well if you want
   the meanings in Italian. Then choose *Settings → Meanings and translations → On this device →
   Add a pack from a file*. Inside a browser the Download button cannot fetch the packs itself.

After this first time the app opens without a connection, with your books and the packs you
added. Offline translation needs iOS or iPadOS 16.4 or later. The system may clear the data of a
web app when the device runs out of space: keep the files of your books, and use *Settings →
Your data → Save a backup* now and then for your notes, bookmarks and saved words.

### 2. The app itself: sign the .ipa with your Apple ID

`Language-Reader-4.0.0-ios-unsigned.ipa` cannot be installed by tapping it. A sideloading tool on
a computer signs it with your Apple ID and puts it on the device. You need a Windows PC or a Mac,
a cable and an Apple ID; a free one is enough.

1. Install [Sideloadly](https://sideloadly.io) or [AltStore Classic](https://altstore.io) on the
   computer, following the tool's own instructions. On Windows they rely on Apple's iTunes, some
   on iCloud too. Both are independent projects, not part of Language Reader.
2. Download the `.ipa` to the computer.
3. Connect the device with the cable, unlock it and tap **Trust** if it asks.
4. In the tool choose the `.ipa`, enter your Apple ID and start. The tool asks for the password
   of that Apple ID; a separate, free Apple ID made for this purpose works as well.
5. On the device (iOS 16 or later) turn on *Settings → Privacy & Security → Developer Mode*; the
   device restarts. If the switch is not there, it appears once an app has been installed this way.
6. Still on the device, open *Settings → General → VPN & Device Management*, tap your Apple ID
   and then **Trust**.
7. Open Language Reader.

With a free Apple ID the signature lasts 7 days and at most three apps can be installed this
way. When it runs out the app no longer opens: sign and install it again with the same Apple ID,
without deleting the app, and your books stay. A paid Apple Developer membership makes the
signature last a year.

To build the app yourself in Xcode, see [ios/README.md](ios/README.md).

## License

Language Reader is free software under the [GNU General Public License, version 3 or later](LICENSE).

It includes [PDF.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [fflate](https://github.com/101arrowz/fflate) (MIT),
the [Literata](https://github.com/googlefonts/literata) typeface (SIL Open Font License) and
[meSpeak.js](https://www.masswerk.at/mespeak/) with eSpeak (GPL) as an offline fallback voice, and the
[Bergamot translator](https://github.com/browsermt/bergamot-translator) (MPL 2.0); the language packs are
Firefox Translations models by Mozilla (MPL 2.0).
The base forms of Turkish words are found with the lexicon, the rules and the model of
[Zemberek-NLP](https://github.com/ahmetaa/zemberek-nlp) (Apache-2.0); those of 28 other languages come from the word
lists of [simplemma](https://github.com/adbar/simplemma) (MIT), whose sources and licences are listed in
`core/www/lemma/NOTICE.txt`. The other base forms of ambiguous words (4.0) were selected from
[UniMorph](https://unimorph.github.io/) (CC BY-SA 3.0) and the
[lemmatization lists](https://github.com/michmech/lemmatization-lists) of Michal Měchura (ODbL), see the same file.
Anki decks are written with [sql.js](https://github.com/sql-js/sql.js) (MIT), SQLite compiled to WebAssembly.
The dictionaries that work offline hold text of Wiktionary (CC BY-SA 4.0 and GFDL).
The desktop apps are built on [Electron](https://www.electronjs.org/) (MIT). Licence texts are in `core/www/vendor`.
