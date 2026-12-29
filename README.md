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

## Get the app

| Platform | Folder | What you get |
| --- | --- | --- |
| Windows 10/11 | [`windows/`](windows) | Installer (`Language-Reader-Setup-…exe`) |
| Android 7+ (tablets and phones) | [`android/`](android) | `Language-Reader-….apk` |
| macOS 12+ (experimental) | [`macos/`](macos) | Disk images for Apple silicon and Intel |
| iPhone and iPad (experimental) | [`ios/`](ios) | Unsigned `.ipa` and Xcode project; or the web app from Safari |
| Any browser from 2023 or later | [`core/www`](core/www) | The web app, installable |

Ready-made installers are on the [Releases page](https://github.com/ArcheoHacker1501/Language_Reader/releases/latest). They are not signed with a
paid certificate, so Windows SmartScreen and Android ask for a confirmation the first time; each
folder's README explains what to press.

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

## What comes next

Version 2.0 is planned to bring offline translations and flashcards made from the words saved in
each book: see the [roadmap](ROADMAP.md).

## How it is built

`core/www` is the whole reader: plain HTML, CSS and JavaScript, no build step. Every platform
folder is a thin shell around it.

```
core/www    the reader (also works as an installable web app)
windows     Electron shell and installer settings
macos       the same Electron shell, packaged for the Mac
android     WebView shell in Java (Gradle project, plus a script that needs no Gradle)
ios         WKWebView shell in Swift (Xcode project)
tools       small scripts: offline file list, eSpeak bundle, Xcode project
```

Try it in a browser: `python3 -m http.server -d core/www 8000`, then open `http://localhost:8000`.

GitHub Actions builds the Windows, macOS, Android and iOS apps on every push. A new tag such as
`v1.1.0` or `Language_Reader_1.1.0` also attaches them to the release with that tag; for a release
that already exists, use *Actions → Attach builds to a release → Run workflow* and type its tag. Every push to `main`
also publishes the web app with GitHub Pages (switch it on once under
*Settings → Pages → Source: GitHub Actions*).

If you publish a copy of your own, put the address of your repository in `core/www/js/config.js`.

## What has been tested

Version 1.0.0 was checked with scripted tests in Chromium (import of PDF and EPUB, both reading
modes, word lookup, highlights, pen input, phone and tablet sizes) and, for the desktop shell, in
Electron on Linux; the test scripts are not in this repository yet. The Windows installer and the
Android APK were built and inspected but not run on real devices before release. The macOS disk
images and the iOS package are built by GitHub Actions and had never been started on a Mac, an
iPhone or an iPad: treat them as experimental. Reports and fixes are welcome.

## Licence

Language Reader is free software under the [GNU General Public License, version 3 or later](LICENSE).

It includes [PDF.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [fflate](https://github.com/101arrowz/fflate) (MIT),
the [Literata](https://github.com/googlefonts/literata) typeface (SIL Open Font License) and
[meSpeak.js](https://www.masswerk.at/mespeak/) with eSpeak (GPL) as an offline fallback voice.
The desktop apps are built on [Electron](https://www.electronjs.org/) (MIT). Licence texts are in `core/www/vendor`.
