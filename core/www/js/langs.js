/* Language Reader — supported book/translation languages and a small offline language detector.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};

  // code: ISO 639-1; name: native name; en: English name; bcp: speech locale; mm: MyMemory code;
  // rtl: right-to-left script; cjk: no spaces between words.
  const LIST = [
    { code: 'en', name: 'English', en: 'English', bcp: 'en-US', mm: 'en-GB' },
    { code: 'it', name: 'Italiano', en: 'Italian', bcp: 'it-IT', mm: 'it-IT' },
    { code: 'de', name: 'Deutsch', en: 'German', bcp: 'de-DE', mm: 'de-DE' },
    { code: 'fr', name: 'Français', en: 'French', bcp: 'fr-FR', mm: 'fr-FR' },
    { code: 'es', name: 'Español', en: 'Spanish', bcp: 'es-ES', mm: 'es-ES' },
    { code: 'pt', name: 'Português', en: 'Portuguese', bcp: 'pt-PT', mm: 'pt-PT' },
    { code: 'tr', name: 'Türkçe', en: 'Turkish', bcp: 'tr-TR', mm: 'tr-TR' },
    { code: 'nl', name: 'Nederlands', en: 'Dutch', bcp: 'nl-NL', mm: 'nl-NL' },
    { code: 'ru', name: 'Русский', en: 'Russian', bcp: 'ru-RU', mm: 'ru-RU' },
    { code: 'pl', name: 'Polski', en: 'Polish', bcp: 'pl-PL', mm: 'pl-PL' },
    { code: 'uk', name: 'Українська', en: 'Ukrainian', bcp: 'uk-UA', mm: 'uk-UA' },
    { code: 'cs', name: 'Čeština', en: 'Czech', bcp: 'cs-CZ', mm: 'cs-CZ' },
    { code: 'sv', name: 'Svenska', en: 'Swedish', bcp: 'sv-SE', mm: 'sv-SE' },
    { code: 'da', name: 'Dansk', en: 'Danish', bcp: 'da-DK', mm: 'da-DK' },
    { code: 'nb', name: 'Norsk', en: 'Norwegian', bcp: 'nb-NO', mm: 'nb-NO' },
    { code: 'fi', name: 'Suomi', en: 'Finnish', bcp: 'fi-FI', mm: 'fi-FI' },
    { code: 'el', name: 'Ελληνικά', en: 'Greek', bcp: 'el-GR', mm: 'el-GR' },
    { code: 'hu', name: 'Magyar', en: 'Hungarian', bcp: 'hu-HU', mm: 'hu-HU' },
    { code: 'ro', name: 'Română', en: 'Romanian', bcp: 'ro-RO', mm: 'ro-RO' },
    { code: 'bg', name: 'Български', en: 'Bulgarian', bcp: 'bg-BG', mm: 'bg-BG' },
    { code: 'hr', name: 'Hrvatski', en: 'Croatian', bcp: 'hr-HR', mm: 'hr-HR' },
    { code: 'sr', name: 'Српски', en: 'Serbian', bcp: 'sr-RS', mm: 'sr-Cyrl-RS' },
    { code: 'ca', name: 'Català', en: 'Catalan', bcp: 'ca-ES', mm: 'ca-ES' },
    { code: 'la', name: 'Latina', en: 'Latin', bcp: 'la', mm: 'la-XN' },
    { code: 'ar', name: 'العربية', en: 'Arabic', bcp: 'ar-SA', mm: 'ar-SA', rtl: true },
    { code: 'he', name: 'עברית', en: 'Hebrew', bcp: 'he-IL', mm: 'he-IL', rtl: true },
    { code: 'fa', name: 'فارسی', en: 'Persian', bcp: 'fa-IR', mm: 'fa-IR', rtl: true },
    { code: 'hi', name: 'हिन्दी', en: 'Hindi', bcp: 'hi-IN', mm: 'hi-IN' },
    { code: 'zh', name: '中文', en: 'Chinese', bcp: 'zh-CN', mm: 'zh-CN', cjk: true },
    { code: 'ja', name: '日本語', en: 'Japanese', bcp: 'ja-JP', mm: 'ja-JP', cjk: true },
    { code: 'ko', name: '한국어', en: 'Korean', bcp: 'ko-KR', mm: 'ko-KR' },
    { code: 'id', name: 'Bahasa Indonesia', en: 'Indonesian', bcp: 'id-ID', mm: 'id-ID' },
    { code: 'vi', name: 'Tiếng Việt', en: 'Vietnamese', bcp: 'vi-VN', mm: 'vi-VN' }
  ];
  const BY = Object.create(null);
  LIST.forEach((l) => { BY[l.code] = l; });

  const STOP = {
    en: 'the and of to in is that it was for with as his he be on at by had not are but from they this have her she or an were which you one all their there been would what when',
    it: 'di che e la il un a per non in una sono mi ho lo ha le si con ma come io da se ci questo ti del più della nel era gli anche alla sua suo delle dei quando cosa',
    de: 'der die und in den von zu das mit sich des auf für ist im dem nicht ein eine als auch es an werden aus er hat dass sie nach wird bei einer um am sind noch wie einem über ich war',
    fr: 'de la le et les des en un du une que est pour qui dans par plus pas au sur ne se ce il sont avec son mais comme ou elle nous vous je était cette aux',
    es: 'de la que el en y los del se las por un para con no una su al lo como más pero sus le ya este sí porque esta entre cuando muy sin sobre también había era',
    pt: 'de que e do da em um para é com não uma os no se na por mais as dos como mas foi ao ele das tem à seu sua ou ser quando muito há nos já está eu também',
    tr: 've bir bu da de için ile çok ama gibi daha en ne o kadar ben sen var olarak sonra değil ya her ki mi mı diye onu şey bana beni ise yok olan kendi bile hiç artık',
    nl: 'de van het een en in is dat op te zijn met voor niet aan er ook als maar om door over ze bij uit nog naar dan hij was heeft wordt of dit ik je',
    pl: 'i w nie na z się że do to jest o jak ale po co tak za od go już był czy tylko przez ich mnie jej może ja',
    cs: 'a se na je v že to s z do o ale jak by si po jsem tak pro jeho byl jako co už když jsou nebo',
    sv: 'och i att det som en på är av för med till den har de inte om ett han men var jag sig från vi så kan',
    da: 'og i at det en den til er som på de med han af for ikke der var mig sig men et har om vi min havde ham hun nu',
    nb: 'og i det er på en at som til av for med har de ikke den han jeg var et om seg men så hun fra vi kan',
    fi: 'ja on ei että se oli hän mutta kun niin myös ovat tai joka sen kuin jos nyt vain olen minä sitä mitä',
    hu: 'a az és hogy nem is egy de meg ez volt csak el már mint még én ha van azt vagy kell ki',
    ro: 'și de în a la cu pe că nu este o un care se din mai pentru sau dar au ce fi era lui îl sunt',
    ca: 'de la que i el a en les per un amb no és una es del els al com més però seva',
    hr: 'i je u se na da su za od s a ne što to kao koji ili ali bio sam',
    id: 'yang dan di itu dengan untuk tidak ini dari dalam akan pada juga saya ke karena ada mereka kami kita bisa',
    vi: 'và của là có trong được cho không một người với những này đã các để tôi',
    la: 'et in est non ad ut cum quod qui sed si de ex atque esse quam aut per'
  };
  const STOPSETS = {};
  Object.keys(STOP).forEach((k) => { STOPSETS[k] = new Set(STOP[k].split(' ')); });

  function count(re, s) { const m = s.match(re); return m ? m.length : 0; }

  /** Guess the language of a text sample. Returns {code, confidence 0..1} or null. */
  function detect(text) {
    const s = (text || '').slice(0, 30000);
    const letters = count(/\p{L}/gu, s);
    if (letters < 40) return null;
    const cyr = count(/[\u0400-\u04FF]/g, s), grk = count(/[\u0370-\u03FF\u1F00-\u1FFF]/g, s);
    const arab = count(/[\u0600-\u06FF\u0750-\u077F]/g, s), heb = count(/[\u0590-\u05FF]/g, s);
    const deva = count(/[\u0900-\u097F]/g, s), hang = count(/[\uAC00-\uD7AF\u1100-\u11FF]/g, s);
    const kana = count(/[\u3040-\u30FF]/g, s), han = count(/[\u4E00-\u9FFF\u3400-\u4DBF]/g, s);
    const share = (n) => n / letters;
    if (share(kana) > 0.08) return { code: 'ja', confidence: 0.95 };
    if (share(hang) > 0.3) return { code: 'ko', confidence: 0.95 };
    if (share(han) > 0.3) return { code: 'zh', confidence: 0.9 };
    if (share(grk) > 0.4) return { code: 'el', confidence: 0.95 };
    if (share(heb) > 0.4) return { code: 'he', confidence: 0.95 };
    if (share(deva) > 0.4) return { code: 'hi', confidence: 0.9 };
    if (share(arab) > 0.4) {
      const fa = count(/[پچژگک]/g, s);
      return { code: fa / arab > 0.03 ? 'fa' : 'ar', confidence: 0.8 };
    }
    if (share(cyr) > 0.4) {
      const uk = count(/[іїєґІЇЄҐ]/g, s), sr = count(/[јљњћђџЈЉЊЋЂЏ]/g, s), bg = count(/ъ/g, s), ru = count(/[ыэёЫЭЁ]/g, s);
      if (uk / cyr > 0.01) return { code: 'uk', confidence: 0.85 };
      if (sr / cyr > 0.005) return { code: 'sr', confidence: 0.8 };
      if (bg / cyr > 0.008 && ru / cyr < 0.004) return { code: 'bg', confidence: 0.75 };
      return { code: 'ru', confidence: 0.85 };
    }
    const words = s.toLowerCase().match(/[\p{L}\p{M}]+/gu) || [];
    if (words.length < 15) return null;
    let best = null, second = 0;
    for (const code in STOPSETS) {
      const set = STOPSETS[code];
      let hits = 0;
      for (let i = 0; i < words.length; i++) if (set.has(words[i])) hits++;
      let score = hits / words.length;
      // characteristic letters break ties between close relatives
      if (code === 'tr') score += Math.min(0.08, count(/[ğışİ]/g, s) / letters * 2);
      if (code === 'de') score += Math.min(0.04, count(/[ßäöü]/g, s) / letters * 2);
      if (code === 'pt') score += Math.min(0.04, count(/[ãõ]/g, s) / letters * 4);
      if (code === 'es') score += Math.min(0.04, count(/[ñ¿¡]/g, s) / letters * 4);
      if (code === 'ro') score += Math.min(0.04, count(/[ășțâî]/g, s) / letters * 2);
      if (code === 'cs') score += Math.min(0.04, count(/[ěřůž]/g, s) / letters * 2);
      if (code === 'pl') score += Math.min(0.04, count(/[łąęśżź]/g, s) / letters * 2);
      if (code === 'hu') score += Math.min(0.04, count(/[őű]/g, s) / letters * 4);
      if (code === 'vi') score += Math.min(0.06, count(/[ăơưđ]/g, s) / letters * 2);
      if (!best || score > best.score) { second = best ? best.score : 0; best = { code, score }; }
      else if (score > second) second = score;
    }
    if (!best || best.score < 0.06) return null;
    const conf = Math.max(0.2, Math.min(0.99, (best.score - second) / best.score + 0.3));
    return { code: best.code, confidence: conf };
  }

  /** Normalise codes such as "tr-TR", "eng", "it_IT" to one of ours. */
  function normalize(code) {
    if (!code) return null;
    const c = String(code).toLowerCase().replace('_', '-').split('-')[0];
    const map3 = { eng: 'en', ita: 'it', deu: 'de', ger: 'de', fra: 'fr', fre: 'fr', spa: 'es', por: 'pt', tur: 'tr', nld: 'nl', dut: 'nl', rus: 'ru', pol: 'pl', ukr: 'uk', ces: 'cs', cze: 'cs', swe: 'sv', dan: 'da', nor: 'nb', no: 'nb', nn: 'nb', fin: 'fi', ell: 'el', gre: 'el', hun: 'hu', ron: 'ro', rum: 'ro', bul: 'bg', hrv: 'hr', srp: 'sr', cat: 'ca', lat: 'la', ara: 'ar', heb: 'he', iw: 'he', fas: 'fa', per: 'fa', hin: 'hi', zho: 'zh', chi: 'zh', jpn: 'ja', kor: 'ko', ind: 'id', in: 'id', vie: 'vi' };
    const r = map3[c] || c;
    return BY[r] ? r : null;
  }

  LR.langs = {
    list: LIST,
    get: (code) => BY[code] || null,
    name: (code) => (BY[code] ? BY[code].name : code || ''),
    detect, normalize
  };
})(typeof window !== 'undefined' ? window : globalThis);
