/* Language Reader — project-level settings. Edit this file if you publish your own build.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};
  LR.config = {
    // Shown in "About" and sent to Wikimedia as the contact for dictionary requests (their API policy
    // asks apps to identify themselves). Put the address of your repository here.
    contact: 'https://github.com/ArcheoHacker1501/Language_Reader',
    // Where the source code lives (GPL: every copy must say where to get the source).
    source: 'https://github.com/ArcheoHacker1501/Language_Reader',
    // Language packs for offline translation: `base` holds catalog.json and the .lrpack files
    // (made by tools/build-packs.js and the "Language packs" workflow); `page` is where a person
    // can download them by hand.
    packs: {
      base: 'https://github.com/ArcheoHacker1501/Language_Reader/releases/download/language-packs/',
      page: 'https://github.com/ArcheoHacker1501/Language_Reader/releases/tag/language-packs'
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
