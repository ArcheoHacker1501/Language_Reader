/* Language Reader — bridge to the native shells (Android WebView, iOS WKWebView, Electron).
 * In a plain browser every function falls back to the web platform.
 * Licensed under GPL-3.0-or-later. */
(function (root) {
  'use strict';
  const LR = root.LR = root.LR || {};
  const A = root.LRAndroid || null;                                         // @JavascriptInterface object (android/)
  const I = root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.lrNative ? root.webkit.messageHandlers.lrNative : null; // ios/
  const IQ = I && root.webkit.messageHandlers.lrAsk ? root.webkit.messageHandlers.lrAsk : null; // ios/: questions that get an answer
  const D = root.lrDesktop || null;                                         // contextBridge object (windows/, macos/)

  const name = A ? 'android' : (I ? 'ios' : (D ? 'electron' : 'web'));

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
  }

  const P = LR.platform = {
    name,
    native: name !== 'web',

    /** 'ok' when the native engine took the request, 'missing' when it has no voice for the language,
     *  'none' when there is no engine. On iOS the answer arrives as a promise. */
    nativeSpeak(text, bcp, rate) {
      try {
        if (A && A.speak) return A.speak(String(text), String(bcp), Number(rate) || 1) || 'ok';
        if (IQ) return IQ.postMessage({ cmd: 'speak', text: String(text), lang: String(bcp), rate: Number(rate) || 1 }).then((r) => r || 'ok', () => 'none');
        if (I) { I.postMessage({ cmd: 'speak', text: String(text), lang: String(bcp), rate: Number(rate) || 1 }); return 'ok'; }
      } catch (e) { console.warn(e); }
      return 'none';
    },
    nativeStop() {
      try { if (A && A.stopSpeak) A.stopSpeak(); else if (I) I.postMessage({ cmd: 'stop' }); } catch (_) { /* ignore */ }
    },
    hasNativeSpeech: !!(A && A.speak) || !!I,
    installVoices() { try { if (A && A.installTts) { A.installTts(); return true; } } catch (_) { /* ignore */ } return false; },

    openExternal(url) {
      if (!/^https?:\/\//i.test(url)) return;
      try {
        if (A && A.openExternal) return void A.openExternal(url);
        if (I) return void I.postMessage({ cmd: 'open', url });
        if (D && D.openExternal) return void D.openExternal(url);
      } catch (_) { /* fall through */ }
      root.open(url, '_blank', 'noopener');
    },

    /** Files handed to the app from outside ("Open with…"). Resolves to [{name, url}] (url is fetchable). */
    async takeIncoming() {
      try {
        if (A && A.takeIncoming) return JSON.parse(A.takeIncoming() || '[]');
        if (IQ) return (await IQ.postMessage({ cmd: 'incoming' })) || [];
        if (D && D.takeIncoming) return (await D.takeIncoming()) || [];
      } catch (e) { console.warn(e); }
      return [];
    },

    /** Returns true when the native shell saved (or offered to save) the file. */
    saveFile(filename, blob) {
      if (A && A.saveFile) {
        blobToBase64(blob).then((b64) => A.saveFile(filename, blob.type || 'application/octet-stream', b64)).catch((e) => console.warn(e));
        return true;
      }
      if (I) {
        blobToBase64(blob).then((b64) => I.postMessage({ cmd: 'save', name: filename, mime: blob.type || 'application/octet-stream', data: b64 })).catch((e) => console.warn(e));
        return true;
      }
      return false;
    },

    /** Tell the shell which colour the app is showing, so the system bars around it can match. */
    setChrome(color, dark) {
      try {
        if (A && A.setChrome) A.setChrome(String(color), !!dark);
        else if (I) I.postMessage({ cmd: 'chrome', color: String(color), dark: !!dark });
        else if (D && D.setChrome) D.setChrome(String(color), !!dark);
      } catch (_) { /* ignore */ }
    },

    /** Address to fetch a file of another site from. The shells let such downloads through (the
     *  host of the language packs sends no cross-origin permission); iOS needs its own route. */
    remoteUrl(url) { return I ? 'remote?u=' + encodeURIComponent(url) : url; },

    keepAwake(on) {
      try { if (A && A.keepScreenOn) A.keepScreenOn(!!on); else if (I) I.postMessage({ cmd: 'awake', on: !!on }); } catch (_) { /* ignore */ }
    }
  };

  // The shells call these.
  root.LRNative = {
    /** Hardware back button (Android). Return true when the app handled it. */
    back() { return LR.app && LR.app.back ? !!LR.app.back() : false; },
    /** A file arrived while the app was already running. */
    incoming() { if (LR.app && LR.app.checkIncoming) LR.app.checkIncoming(); },
    /** The app is going to the background: save what is pending. */
    pause() { LR.bus && LR.bus.emit('pause'); },
    /** An exported file was written (or not) to the place the user picked. */
    saved(ok) { if (LR.util && LR.t) LR.util.toast(LR.t(ok ? 'common.fileSaved' : 'common.fileNotSaved'), ok ? undefined : { error: true }); }
  };
  if (D && D.onIncoming) D.onIncoming(() => root.LRNative.incoming());
  P.blobToBase64 = blobToBase64;
})(typeof window !== 'undefined' ? window : globalThis);
