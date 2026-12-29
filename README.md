# Language Reader

**A free, open-source reading app for learning languages from real books.**

Language Reader turns any PDF or EPUB into a book you can study from. Open a novel in Turkish,
German, French, Spanish, Italian, English or another of 33 languages, tap a word to see what it
means **in that sentence**, listen to how it sounds, and uncover the translation of the whole
sentence only when you want to check yourself. Highlight, write on the page with a pen, keep
bookmarks and collect the words you want to remember. It is made for Android tablets and phones
and for Windows, works in any modern browser, and has experimental macOS and iOS versions.
Your books stay on your device.

**Download version 2.0.0** — click the file for your system and the download starts:

- **Windows:** [Language-Reader-Setup-2.0.0.exe](https://github.com/ArcheoHacker1501/Language_Reader/releases/download/Language_Reader_2.0.0/Language-Reader-Setup-2.0.0.exe)
- **Android:** [Language-Reader-2.0.0.apk](https://github.com/ArcheoHacker1501/Language_Reader/releases/download/Language_Reader_2.0.0/Language-Reader-2.0.0.apk)
- **macOS, Apple silicon:** [Language-Reader-2.0.0-mac-arm64.dmg](https://github.com/ArcheoHacker1501/Language_Reader/releases/download/Language_Reader_2.0.0/Language-Reader-2.0.0-mac-arm64.dmg)
- **macOS, Intel:** [Language-Reader-2.0.0-mac-x64.dmg](https://github.com/ArcheoHacker1501/Language_Reader/releases/download/Language_Reader_2.0.0/Language-Reader-2.0.0-mac-x64.dmg)
- **iPhone and iPad:** [Language-Reader-2.0.0-ios-unsigned.ipa](https://github.com/ArcheoHacker1501/Language_Reader/releases/download/Language_Reader_2.0.0/Language-Reader-2.0.0-ios-unsigned.ipa)
  (unsigned: it has to be signed before it can be installed, see [ios/README.md](ios/README.md))

Earlier versions are on the [releases page](https://github.com/ArcheoHacker1501/Language_Reader/releases).

## What it does

- **Your own books.** PDF and EPUB files are turned into a book on the device: chapters, table of
  contents and cover are kept, page headers and line breaks of the PDF are cleaned away.
- **Tap a word.** The meaning in the sentence comes first, marked like a highlighter; other
  meanings and the dictionary entry follow. A speaker button reads the word or the sentence.
- **Hidden translation.** The sentence is translated but blacked out until you press *Show translation*.
- **Works offline (new in 2.0).** Download a language pack once and words and whole sentences are
  translated on the device itself, with no connection and no daily limit.
- **Flashcards (new in 2.0).** The words you save are kept book by book and can be studied inside
  the app: turn the card, choose among four meanings or write the word. Words you miss come back
  sooner, words you know after longer and longer pauses.
- **Read your way.** One continuous scroll or pages with arrows, swipes and keys; text size,
  typeface, spacing, light, sepia and dark colours.
- **Make it yours.** Highlights in four colours with notes, bookmarks, handwriting with a pen
  directly on the page, a list of saved words that exports to Quizlet or Anki.
- **Picks up where you stopped**, book by book.
- **33 book languages; the app itself in English, Italian, German, French, Spanish, Portuguese
  and Turkish.** Meanings are given in the language you choose (English at first).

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

Your books, notes and saved words never leave the device. The only thing sent out is the word you
tap and the sentence around it, to the service you chose. With a language pack the sentence is
translated on the device; only the word itself still goes to Wiktionary for its dictionary entry,
and that can be switched off. There are no accounts, ads or statistics.

## License

Language Reader is free software under the [GNU General Public License, version 3 or later](LICENSE).

It includes [PDF.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [fflate](https://github.com/101arrowz/fflate) (MIT),
the [Literata](https://github.com/googlefonts/literata) typeface (SIL Open Font License) and
[meSpeak.js](https://www.masswerk.at/mespeak/) with eSpeak (GPL) as an offline fallback voice, and the
[Bergamot translator](https://github.com/browsermt/bergamot-translator) (MPL 2.0); the language packs are
Firefox Translations models by Mozilla (MPL 2.0).
The desktop apps are built on [Electron](https://www.electronjs.org/) (MIT). Licence texts are in `core/www/vendor`.
