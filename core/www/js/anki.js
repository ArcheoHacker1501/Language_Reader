/* Language Reader — a ready Anki deck from the saved words (4.0).
 * Writes an .apkg file: a zip with "collection.anki2" (an SQLite file, made with sql.js) and an empty media list.
 * One note per saved word: base form, meaning, the sentence with the word in bold, its translation,
 * the form met in the book and what it meant there. Words of a book go to the deck "Language Reader::<book>".
 * Importing the same deck again updates the notes instead of doubling them (the note ids stay the same).
 * Licensed under GPL-3.0-or-later.
 */
(function (root) {
  'use strict';
  const LR = root.LR, U = LR.util;
  const MODEL = 1767100000001, SEP = '\u001f';

  /* SHA-1 (the first field of a note is stored with a checksum; some pages have no crypto.subtle) */
  function sha1(text) {
    const d = new TextEncoder().encode(text), n = d.length, words = new Uint32Array(((n + 8) >> 6) * 16 + 16);
    for (let i = 0; i < n; i++) words[i >> 2] |= d[i] << (24 - (i % 4) * 8);
    words[n >> 2] |= 0x80 << (24 - (n % 4) * 8);
    words[words.length - 1] = n * 8;
    let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    const w = new Uint32Array(80), rol = (x, k) => (x << k) | (x >>> (32 - k));
    for (let o = 0; o < words.length; o += 16) {
      for (let i = 0; i < 16; i++) w[i] = words[o + i];
      for (let i = 16; i < 80; i++) w[i] = rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
      let a = h0, b = h1, c = h2, e = h4, dd = h3;
      for (let i = 0; i < 80; i++) {
        const f = i < 20 ? (b & c) | (~b & dd) : i < 40 ? b ^ c ^ dd : i < 60 ? (b & c) | (b & dd) | (c & dd) : b ^ c ^ dd;
        const k = i < 20 ? 0x5A827999 : i < 40 ? 0x6ED9EBA1 : i < 60 ? 0x8F1BBCDC : 0xCA62C1D6;
        const tmp = (rol(a, 5) + f + e + k + w[i]) | 0;
        e = dd; dd = c; c = rol(b, 30); b = a; a = tmp;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + dd) | 0; h4 = (h4 + e) | 0;
    }
    return [h0, h1, h2, h3, h4].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  /** A positive whole number below 2^44 that stays the same for the same text. */
  const idOf = (text) => 1000000000000 + (parseInt(sha1(text).slice(0, 11), 16) % 8000000000000);
  // text for a field: control characters go (Anki separates the fields of a note with one of them, and PDF texts
  // now and then carry such characters), the signs of HTML are written out
  const clean = (s) => String(s || '').replace(/[\u0000-\u001f\u007f]+/g, ' ');
  const esc = (s) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  let sqlP = null;
  function sql() {
    if (!sqlP) {
      sqlP = (async () => {
        if (typeof root.initSqlJs !== 'function') {
          await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/sqljs/sql-wasm.js'; s.onload = res; s.onerror = () => rej(new Error('sql.js')); document.head.appendChild(s); });
        }
        const r = await fetch('vendor/sqljs/sql-wasm.wasm');
        if (!r.ok) throw new Error('sql-wasm.wasm ' + r.status);
        return root.initSqlJs({ wasmBinary: new Uint8Array(await r.arrayBuffer()) });
      })().catch((e) => { sqlP = null; throw e; });
    }
    return sqlP;
  }

  const CSS_CARD = '.card { font-family: Georgia, "Noto Serif", serif; font-size: 22px; line-height: 1.45; text-align: center; color: #1c2126; background: #fbfaf7; }\n' +
    '.word { font-size: 34px; font-weight: 600; }\n.meaning { font-size: 28px; }\n.sentence { margin-top: .8em; font-style: italic; }\n.sentence b { font-style: normal; background: #ffe566; color: #1c2126; padding: 0 .12em; border-radius: .2em; }\n' +
    '.small { margin-top: .7em; font-size: 17px; color: #5c6670; }\n.nightMode.card { color: #e8e6e1; background: #1b1d20; }\n.nightMode .small { color: #a4acb4; }';
  const BACK_REST = '{{#Meaning}}<div class="meaning">{{Meaning}}</div>{{/Meaning}}{{#InSentence}}<div class="small">{{Form}} — {{InSentence}}</div>{{/InSentence}}{{#Translation}}<div class="small">{{Translation}}</div>{{/Translation}}{{#Book}}<div class="small">{{Book}}</div>{{/Book}}';

  /** The sentence with the word as it stood there in bold (or replaced by a gap). */
  function sentenceHtml(v, gap) {
    const s = clean(v.sentence), w = clean(v.form || v.word);
    if (!s.trim()) return '';
    const i = LR.vocab.findIn(s, w);
    if (i < 0) return gap ? '' : esc(s);
    return esc(s.slice(0, i)) + (gap ? '<b>&nbsp;…&nbsp;</b>' : '<b>' + esc(s.slice(i, i + w.length)) + '</b>') + esc(s.slice(i + w.length));
  }

  /**
   * words: saved-word records; opts: {reverse: also cards from the meaning to the word, titleOf(bookId) -> title, deck: name of the top deck}
   * Resolves to {blob, notes, cards, decks}.
   */
  async function build(words, opts) {
    opts = opts || {};
    const SQL = await sql();
    const db = new SQL.Database();
    const now = Date.now(), sec = Math.floor(now / 1000), top = opts.deck || 'Language Reader';
    db.run('CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);' +
      'CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);' +
      'CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);' +
      'CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);' +
      'CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);' +
      'CREATE INDEX ix_notes_usn on notes (usn); CREATE INDEX ix_cards_usn on cards (usn); CREATE INDEX ix_revlog_usn on revlog (usn); CREATE INDEX ix_cards_nid on cards (nid); CREATE INDEX ix_cards_sched on cards (did, queue, due); CREATE INDEX ix_revlog_cid on revlog (cid); CREATE INDEX ix_notes_csum on notes (csum);');

    const fields = ['Word', 'Meaning', 'Sentence', 'SentenceGap', 'Translation', 'Form', 'InSentence', 'Book', 'Reverse'];
    const fld = (name, ord) => ({ name, ord, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] });
    const tmpl = (name, ord, qfmt, afmt) => ({ name, ord, qfmt, afmt, did: null, bqfmt: '', bafmt: '' });
    const deckIds = new Map();
    const deck = (name) => { if (!deckIds.has(name)) deckIds.set(name, idOf('deck|' + name)); return deckIds.get(name); };
    const topId = deck(top);
    const model = {
      id: MODEL, name: 'Language Reader', type: 0, mod: sec, usn: -1, sortf: 0, did: topId,
      tmpls: [
        tmpl('Word → meaning', 0, '<div class="word">{{Word}}</div>{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}', '{{FrontSide}}<hr id="answer">' + BACK_REST),
        tmpl('Meaning → word', 1, '{{#Reverse}}{{#Meaning}}<div class="meaning">{{Meaning}}</div>{{#SentenceGap}}<div class="sentence">{{SentenceGap}}</div>{{/SentenceGap}}{{/Meaning}}{{/Reverse}}',
          '<div class="meaning">{{Meaning}}</div><hr id="answer"><div class="word">{{Word}}</div>{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}{{#InSentence}}<div class="small">{{Form}} — {{InSentence}}</div>{{/InSentence}}{{#Translation}}<div class="small">{{Translation}}</div>{{/Translation}}')
      ],
      flds: fields.map(fld), css: CSS_CARD, latexPre: '\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n',
      latexPost: '\\end{document}', latexsvg: false, req: [[0, 'any', [0]], [1, 'all', [1, 8]]], tags: [], vers: []
    };
    const insN = db.prepare('INSERT INTO notes VALUES (?,?,?,?,?,?,?,?,?,?,?)'), insC = db.prepare('INSERT INTO cards VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const used = new Set();
    let notes = 0, cards = 0, due = 1;
    const list = words.filter((v) => v && v.word).slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
    for (const v of list) {
      const title = opts.titleOf ? opts.titleOf(v.bookId || '') : (v.bookTitle || '');
      const did = title ? deck(top + '::' + String(title).replace(/::/g, ': ').replace(/["\n\r\t]/g, ' ').trim().slice(0, 80)) : topId;
      const meaning = LR.vocab.meaningOf(v), there = v.meaning && v.ctx && v.meaning.trim().toLowerCase() !== v.ctx.trim().toLowerCase() ? v.ctx : '';
      const form = v.form && v.form.toLowerCase() !== v.word.toLowerCase() ? v.form : (there ? v.word : '');
      const reverse = opts.reverse && meaning ? '1' : '';
      const f = [esc(v.word), esc(meaning), sentenceHtml(v, false), reverse ? sentenceHtml(v, true) : '', esc(v.sentenceT), esc(form), esc(there), esc(title), reverse];
      let nid = idOf('note|' + v.lang + '|' + v.word);
      while (used.has(nid)) nid++;
      used.add(nid);
      insN.run([nid, 'lr' + sha1(v.lang + '|' + v.word).slice(0, 14), MODEL, sec, -1, ' language-reader ' + String(v.lang || '').replace(/[^\w-]/g, '') + ' ', f.join(SEP), clean(v.word), parseInt(sha1(clean(v.word)).slice(0, 8), 16), 0, '']);
      notes++;
      for (let ord = 0; ord < (reverse ? 2 : 1); ord++) { insC.run([nid * 2 + ord, nid, did, ord, sec, -1, 0, 0, due++, 0, 0, 0, 0, 0, 0, 0, 0, '']); cards++; }
    }
    insN.free(); insC.free();
    const deckJson = { 1: { id: 1, name: 'Default', mod: sec, usn: 0, lrnToday: [0, 0], revToday: [0, 0], newToday: [0, 0], timeToday: [0, 0], collapsed: false, browserCollapsed: true, desc: '', dyn: 0, conf: 1, extendNew: 0, extendRev: 0 } };
    deckIds.forEach((id, name) => { deckJson[id] = { id, name, mod: sec, usn: -1, lrnToday: [0, 0], revToday: [0, 0], newToday: [0, 0], timeToday: [0, 0], collapsed: false, browserCollapsed: true, desc: name === top ? 'Words saved in Language Reader.' : '', dyn: 0, conf: 1, extendNew: 0, extendRev: 0 }; });
    const conf = { activeDecks: [1], curDeck: 1, newSpread: 0, collapseTime: 1200, timeLim: 0, estTimes: true, dueCounts: true, curModel: String(MODEL), nextPos: due, sortType: 'noteFld', sortBackwards: false, addToCur: true };
    const dconf = { 1: { id: 1, name: 'Default', mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
      new: { bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20 }, rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 },
      lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 } } };
    const models = {}; models[MODEL] = model;
    db.run('INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, ?)', [sec, now, now, JSON.stringify(conf), JSON.stringify(models), JSON.stringify(deckJson), JSON.stringify(dconf), '{}']);
    const bytes = db.export();
    db.close();
    const zip = root.fflate.zipSync({ 'collection.anki2': [bytes, { level: 6 }], media: [new TextEncoder().encode('{}'), { level: 0 }] });
    return { blob: new Blob([zip], { type: 'application/octet-stream' }), notes, cards, decks: deckIds.size };
  }

  LR.anki = { build, _sha1: sha1, _sentenceHtml: sentenceHtml };
})(typeof window !== 'undefined' ? window : globalThis);
