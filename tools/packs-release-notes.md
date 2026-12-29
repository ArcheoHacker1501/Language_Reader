Language packs for the offline translation of **Language Reader** (version 2.0 and later).

Each `.lrpack` file holds one translation model, for example `tr-en.lrpack` for Turkish → English. The app downloads the packs it needs by itself: *Settings → Meanings and translations → On this device*.

To install a pack by hand, download the file here and choose *Add a pack from a file* in the same place. For meanings in a language other than English two packs are needed: the one from the language of the book into English and the one from English into your language (`tr-en.lrpack` and `en-it.lrpack` for a Turkish book with Italian meanings).

The models are the ones Mozilla trains and publishes for [Firefox Translations](https://github.com/mozilla/translations), repacked without changes by `tools/build-packs.js`. They are under the [Mozilla Public License 2.0](https://www.mozilla.org/MPL/2.0/). `catalog.json` is the list the app reads.

This is not a version of the app: the apps themselves are in the other releases.
