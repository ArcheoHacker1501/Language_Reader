# Language Reader

**A free, open-source reading app for learning languages from real books.**

Language Reader turns any PDF or EPUB into a book you can study from. Open a novel in Turkish,
German, French, Spanish, Italian, English or another of 33 languages, tap a word to see what it
means **in that sentence**, listen to how it sounds, and uncover the translation of the whole
sentence only when you want to check yourself. Highlight, write on the page with a pen, keep
bookmarks and collect the words you want to remember. It is made for Android tablets and phones
and for Windows, works in any modern browser, and has experimental macOS and iOS versions.
Your books stay on your device.

**[Download the latest version](https://github.com/ArcheoHacker1501/Language_Reader/releases/latest)**

## What it does

- **Your own books.** PDF and EPUB files are turned into a book on the device: chapters, table of
  contents and cover are kept, page headers and line breaks of the PDF are cleaned away.
- **Tap a word.** The meaning in the sentence comes first, marked like a highlighter; other
  meanings and the dictionary entry follow. A speaker button reads the word or the sentence.
- **Hidden translation.** The sentence is translated but blacked out until you press *Show translation*.
- **Read your way.** One continuous scroll or pages with arrows, swipes and keys; text size,
  typeface, spacing, light, sepia and dark colours.
- **Make it yours.** Highlights in four colours with notes, bookmarks, handwriting with a pen
  directly on the page, a list of saved words that exports to Quizlet or Anki.
- **Picks up where you stopped**, book by book.
- **33 book languages; the app itself in English, Italian, German, French, Spanish, Portuguese
  and Turkish.** Meanings are given in the language you choose (English at first).

## Where the meanings come from

- **Free, no account (default):** [MyMemory](https://mymemory.translated.net/) translates the
  sentence and marks the word in it; [English Wiktionary](https://en.wiktionary.org/) adds the
  dictionary entry. MyMemory allows about 5,000 characters a day, or 50,000 if you enter an email
  address in Settings. Results are remembered, so a word looked up once costs nothing again.
- **AI, with your own key (optional):** more precise meanings in context, the dictionary form and
  a short grammar note, from Anthropic, OpenAI, Google Gemini, OpenRouter or a local Ollama. You
  pay your provider; the key stays on your device.

Your books, notes and saved words never leave the device. The only thing sent out is the word you
tap and the sentence around it, to the service you chose. There are no accounts, ads or statistics.

## Licence

Language Reader is free software under the [GNU General Public License, version 3 or later](LICENSE).

It includes [PDF.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [fflate](https://github.com/101arrowz/fflate) (MIT),
the [Literata](https://github.com/googlefonts/literata) typeface (SIL Open Font License) and
[meSpeak.js](https://www.masswerk.at/mespeak/) with eSpeak (GPL) as an offline fallback voice.
The desktop apps are built on [Electron](https://www.electronjs.org/) (MIT). Licence texts are in `core/www/vendor`.
