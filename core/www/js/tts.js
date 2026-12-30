/* Language Reader — pronunciation.
 * Order of preference: the device's own speech engine (Android, iOS), the browser's voices
 * (Windows, macOS, Chrome), then a bundled offline eSpeak voice so that there is always some sound.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};
  const synth = root.speechSynthesis || null;
  let voicesP = null;

  function fail(code) { const e = new Error(code); e.code = code; return e; }

  function loadVoices() {
    if (!synth) return Promise.resolve([]);
    if (voicesP) return voicesP;
    const mine = voicesP = new Promise((resolve) => {
      const now = synth.getVoices();
      if (now && now.length) { resolve(now); return; }
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(synth.getVoices() || []); } };
      try { synth.addEventListener('voiceschanged', fin, { once: true }); } catch (_) { /* old engines */ }
      setTimeout(fin, 1200);
    }).then((v) => {
      // An empty answer is kept for a while, so that a device without voices does not wait
      // again on every tap; "voiceschanged" clears it as soon as voices do arrive.
      if (!v.length) setTimeout(() => { if (voicesP === mine) voicesP = null; }, 20000);
      return v;
    });
    return voicesP;
  }
  if (synth && synth.addEventListener) synth.addEventListener('voiceschanged', () => { voicesP = null; });

  const norm = (l) => String(l || '').toLowerCase().replace('_', '-');

  async function voicesFor(lang) {
    const all = await loadVoices();
    const code = norm(lang).split('-')[0];
    const alt = { nb: ['nb', 'no', 'nn'], zh: ['zh', 'cmn', 'yue'], he: ['he', 'iw'], id: ['id', 'in'] }[code] || [code];
    return all.filter((v) => alt.includes(norm(v.lang).split('-')[0]));
  }

  async function pickVoice(lang) {
    const list = await voicesFor(lang);
    if (!list.length) return null;
    const chosen = (LR.settings.get('ttsVoices') || {})[lang];
    const L = LR.langs.get(lang);
    const want = norm(L ? L.bcp : lang);
    const score = (v) => (v.voiceURI === chosen ? 100 : 0) + (norm(v.lang) === want ? 8 : 0) + (/natural|neural|premium|enhanced|online|google/i.test(v.name) ? 4 : 0) + (v.localService ? 1 : 0) + (v.default ? 1 : 0);
    return list.slice().sort((a, b) => score(b) - score(a))[0];
  }

  /* ---------- bundled eSpeak fallback ---------- */
  const ESPEAK = { en: 'en/en-us', it: 'it', de: 'de', fr: 'fr', es: 'es', pt: 'pt-pt', tr: 'tr', nl: 'nl', pl: 'pl', cs: 'cs', el: 'el', fi: 'fi', hu: 'hu', ro: 'ro', sv: 'sv', ca: 'ca', la: 'la', zh: 'zh' };
  const espeakLoaded = {};
  let espeakCore = null, player = null, clipUrl = null, silenceUrl = null, ticket = 0;

  /* One reusable <audio> element. Browsers that only allow sound during a tap (Safari) keep an
     element usable once it has been started inside one, so the tap starts a moment of silence and
     the synthesised clip is played through the same element when it is ready. */
  function silence() {
    if (silenceUrl) return silenceUrl;
    const n = 400, b = new Uint8Array(44 + n), dv = new DataView(b.buffer);
    const put = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
    put(0, 'RIFF'); dv.setUint32(4, 36 + n, true); put(8, 'WAVEfmt '); dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 8000, true); dv.setUint32(28, 8000, true);
    dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); put(36, 'data'); dv.setUint32(40, n, true);
    b.fill(128, 44);
    silenceUrl = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
    return silenceUrl;
  }
  function prime() {
    try {
      if (!player) player = new Audio();
      player.src = silence();
      const p = player.play();
      if (p && p.catch) p.catch(() => { /* replaced by the real clip */ });
    } catch (_) { /* no audio at all */ }
  }
  function mayNeedEspeak(lang) {
    if (!ESPEAK[lang] || LR.platform.hasNativeSpeech) return false;
    try {
      const code = norm(lang).split('-')[0];
      return !(synth && (synth.getVoices() || []).some((v) => norm(v.lang).split('-')[0] === code));
    } catch (_) { return true; }
  }

  /** Runs a call into eSpeak without its remarks on the console (it reports a missing English dictionary for every other voice). */
  function quiet(fn) {
    const warn = console.warn;
    console.warn = function () { /* not ours to fix, and of no use to anyone */ };
    try { return fn(); } finally { console.warn = warn; }
  }

  async function espeak(text, lang, rate, my) {
    const voice = ESPEAK[lang];
    if (!voice) return false;
    if (!espeakCore) {
      espeakCore = (async () => {
        // eSpeak keeps the console function it finds when it is loaded and writes its own remarks there for good
        // (for a sign it would name in English it reports the missing English dictionary): it gets one that drops them
        const real = console.warn;
        console.warn = function () { if (typeof arguments[0] === 'string' && /^Can't read dictionary file/.test(arguments[0])) return; return real.apply(console, arguments); };
        try { await LR.util.loadScript('vendor/mespeak/mespeak.js'); } finally { console.warn = real; }
        if (!root.meSpeak) throw new Error('eSpeak engine missing');
        const cfg = await (await fetch('vendor/mespeak/mespeak_config.json')).json();
        root.meSpeak.loadConfig(cfg);
      })().catch((e) => { espeakCore = null; throw e; });
    }
    await espeakCore;
    if (!espeakLoaded[voice]) {
      const v = await (await fetch('vendor/mespeak/voices/' + voice + '.json')).json();
      quiet(() => root.meSpeak.loadVoice(v));
      espeakLoaded[voice] = v.voice_id || voice;
    }
    if (my !== ticket) return true; // another request has taken over
    // eSpeak reads a long text slowly; cut it at a sentence end rather than freeze the page
    if (text.length > 600) { const cut = text.slice(0, 600); text = cut.slice(0, Math.max(cut.lastIndexOf('. '), cut.lastIndexOf(', '), 300)); }
    // signs eSpeak would try to name (in English, which it does not have here): quotation marks go, dashes become a pause
    text = text.replace(/[“”„‟«»‹›‘‚]/g, ' ').replace(/\s*[—–―]\s*/g, ', ').replace(/…/g, '...').replace(/\s+/g, ' ').trim();
    if (!text) return true;
    const wav = quiet(() => root.meSpeak.speak(text, { voice: espeakLoaded[voice], rawdata: 'array', speed: Math.round(150 * (rate || 1)), wordgap: 1 }));
    if (!wav || !wav.length) return false;
    if (my !== ticket) return true;
    if (!player) player = new Audio();
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = URL.createObjectURL(new Blob([new Uint8Array(wav)], { type: 'audio/wav' }));
    player.src = clipUrl;
    // a second press of the speaker (or closing the panel) stops this clip before it starts: that is no failure
    try { await player.play(); } catch (e) { if (my !== ticket) return true; throw e; }
    return true;
  }
  function stopAudio() { if (player) { try { player.pause(); } catch (_) { /* ignore */ } } }

  function stop() {
    ticket++;
    try { if (synth) synth.cancel(); } catch (_) { /* ignore */ }
    stopAudio();
    LR.platform.nativeStop();
  }

  /** Speak `text` in language `lang`. Resolves to the engine used; rejects with code 'tts-none'. */
  async function speak(text, lang) {
    text = String(text || '').trim();
    if (!text) return null;
    stop();
    const my = ticket;
    if (mayNeedEspeak(lang)) prime();
    const L = LR.langs.get(lang);
    const bcp = L ? L.bcp : lang;
    const rate = Number(LR.settings.get('ttsRate')) || 0.9;
    if (LR.platform.hasNativeSpeech) {
      const r = await LR.platform.nativeSpeak(text, bcp, rate);
      if (my !== ticket) return 'native';
      if (r === 'ok') return 'native';
      if (r === 'missing') { try { if (await espeak(text, lang, rate, my)) return 'espeak'; } catch (_) { /* fall through */ } throw fail('tts-missing'); }
    }
    if (synth) {
      const v = await pickVoice(lang);
      // the speaker was pressed again (or the panel closed) while the voices were being listed: this request is over,
      // and must not be spoken after the one that replaced it
      if (my !== ticket) return 'voice';
      if (v) {
        await new Promise((resolve, reject) => {
          const u = new SpeechSynthesisUtterance(text);
          u.voice = v; u.lang = v.lang; u.rate = rate;
          let started = false;
          u.onstart = () => { started = true; resolve(); };
          u.onend = () => resolve();
          u.onerror = (ev) => { if (started || ev.error === 'interrupted' || ev.error === 'canceled') resolve(); else reject(fail('tts-error')); };
          setTimeout(() => { if (my !== ticket) { resolve(); return; } try { synth.speak(u); } catch (e) { reject(fail('tts-error')); } }, 30);
          setTimeout(resolve, 2500); // some engines never fire onstart
        });
        return 'voice';
      }
    }
    try { if (await espeak(text, lang, rate, my)) return 'espeak'; } catch (e) { console.warn('eSpeak fallback failed', e); }
    throw fail('tts-none');
  }

  LR.tts = { speak, stop, voicesFor, hasEspeak: (lang) => !!ESPEAK[lang] };
})(typeof window !== 'undefined' ? window : globalThis);
