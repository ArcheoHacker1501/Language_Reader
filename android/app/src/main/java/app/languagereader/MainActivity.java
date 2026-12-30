/*
 * Language Reader — Android shell.
 *
 * One Activity that shows the shared web reader (core/www, packed into the APK as assets) in a
 * WebView and gives it what a page cannot do alone: the system speech engine, "Open with…",
 * saving exported files, the back button and the colour of the system bars.
 *
 * It uses the Android SDK only — no libraries — and nothing newer than API 23 at compile time,
 * so it builds both with Gradle (see build.gradle) and with the plain SDK tools (build-apk.sh).
 *
 * Copyright (C) 2026 the Language Reader contributors.
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of
 * the License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 */
package app.languagereader;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends Activity {

    /** The page is served from this made-up https address, so that it gets a normal, secure web origin. */
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/www/index.html";

    private static final int REQ_OPEN = 1;
    private static final int REQ_SAVE = 2;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private TextToSpeech tts;
    private volatile boolean ttsReady;
    private volatile byte[] pendingSave;

    /** Files handed to the app by other apps ("Open with"). */
    private final Object lock = new Object();
    private final Map<String, Uri> incoming = new HashMap<String, Uri>();
    private final List<String[]> incomingNew = new ArrayList<String[]>();
    private int incomingSeq;

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT); // the window colour shows until the page has drawn
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // books, notes and settings live in IndexedDB
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);                    // the reader has its own text-size control
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.addJavascriptInterface(new Bridge(), "LRAndroid");

        try {
            tts = new TextToSpeech(getApplicationContext(), new TextToSpeech.OnInitListener() {
                @Override
                public void onInit(int status) {
                    ttsReady = status == TextToSpeech.SUCCESS;
                }
            });
        } catch (RuntimeException e) {
            tts = null;
        }

        if (getIntent() != null && ACTION_INSTALL_STATUS.equals(getIntent().getAction())) installStatus(getIntent());
        else takeIntent(getIntent());
        web.loadUrl(START_URL);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent != null && ACTION_INSTALL_STATUS.equals(intent.getAction())) { installStatus(intent); return; }
        if (takeIntent(intent)) js("window.LRNative&&window.LRNative.incoming()");
    }

    @Override
    protected void onPause() {
        js("window.LRNative&&window.LRNative.pause()");
        try {
            if (tts != null && ttsReady) tts.stop();
        } catch (RuntimeException ignored) {
            // the speech service may already be gone
        }
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        try {
            if (tts != null) {
                tts.stop();
                tts.shutdown();
            }
        } catch (RuntimeException ignored) {
            // nothing to do
        }
        if (fileCallback != null) {
            fileCallback.onReceiveValue(null);
            fileCallback = null;
        }
        if (web != null) {
            web.removeJavascriptInterface("LRAndroid");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** Back closes what is open in the page (a panel, the word card, the book); otherwise the app goes to the background. */
    @Override
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript(
                "(function(){try{return !!(window.LRNative&&window.LRNative.back());}catch(e){return false;}})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String handled) {
                        if (!"true".equals(handled)) moveTaskToBack(true);
                    }
                });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_OPEN) {
            ValueCallback<Uri[]> cb = fileCallback;
            fileCallback = null;
            if (cb == null) return;
            Uri[] picked = null;
            if (resultCode == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    picked = new Uri[clip.getItemCount()];
                    for (int i = 0; i < picked.length; i++) picked[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    picked = new Uri[] { data.getData() };
                }
            }
            cb.onReceiveValue(picked);
        } else if (requestCode == REQ_SAVE) {
            final byte[] bytes = pendingSave;
            pendingSave = null;
            if (resultCode != RESULT_OK || data == null || data.getData() == null || bytes == null) return;
            final Uri dest = data.getData();
            new Thread(new Runnable() {
                @Override
                public void run() {
                    boolean ok = false;
                    OutputStream out = null;
                    try {
                        out = getContentResolver().openOutputStream(dest);
                        if (out != null) {
                            out.write(bytes);
                            out.flush();
                            ok = true;
                        }
                    } catch (IOException e) {
                        ok = false;
                    } catch (RuntimeException e) {
                        ok = false;
                    } finally {
                        if (out != null) {
                            try {
                                out.close();
                            } catch (IOException ignored) {
                                // already reported through ok
                            }
                        }
                    }
                    final boolean done = ok;
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            js("window.LRNative&&window.LRNative.saved&&window.LRNative.saved(" + done + ")");
                        }
                    });
                }
            }).start();
        }
    }

    /* ---------------------------------------------------------------- updating the app from inside (4.0) */

    private static final String ACTION_INSTALL_STATUS = "app.languagereader.INSTALL_STATUS";
    private volatile boolean updating = false;

    /** Tells the page how the update is going: state is "progress" (detail: percent), "confirm", "failed" (detail: reason). */
    private void updateState(final String state, final String detail) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                js("window.LRNative&&window.LRNative.update&&window.LRNative.update(" + JSONObject.quote(state) + "," + JSONObject.quote(detail == null ? "" : detail) + ")");
            }
        });
    }

    /**
     * Downloads the APK of a new version, checks it and hands it to the system installer.
     * Accepted only: a file of a GitHub release (https), with the SHA-256 the release names, for this very
     * app (same package name, a higher version number, signed with the same key). The system then asks the
     * reader to confirm; books, notes and saved words stay, because the app is updated, not replaced.
     */
    private void downloadAndInstall(final String address, final String sha256) {
        if (updating) return;
        if (address == null || !address.matches("^https://github\\.com/[\\w.-]+/[\\w.-]+/releases/download/[^?#]+\\.apk$")
                || sha256 == null || !sha256.matches("^[0-9a-fA-F]{64}$")) {
            updateState("failed", "address");
            return;
        }
        updating = true;
        new Thread(new Runnable() {
            @Override
            public void run() {
                File file = new File(getCacheDir(), "update.apk");
                HttpURLConnection con = null;
                String stage = "download";              // what a failure is called on the page
                PackageInstaller installer = null;
                int session_id = -1;
                try {
                    con = (HttpURLConnection) new URL(address).openConnection();
                    con.setConnectTimeout(20000);
                    con.setReadTimeout(30000);
                    con.setInstanceFollowRedirects(true);
                    int code = con.getResponseCode();
                    if (code != 200 || !"https".equals(con.getURL().getProtocol())) throw new IOException("HTTP " + code);
                    long total = con.getContentLength(), got = 0;
                    if (total > 400L * 1024 * 1024) throw new IOException("too large");
                    MessageDigest md = MessageDigest.getInstance("SHA-256");
                    InputStream in = con.getInputStream();
                    OutputStream out = new FileOutputStream(file);
                    try {
                        byte[] buf = new byte[65536];
                        int n, last = -1;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                            md.update(buf, 0, n);
                            got += n;
                            if (got > 400L * 1024 * 1024) throw new IOException("too large");
                            int pct = total > 0 ? (int) Math.min(99, got * 100 / total) : 0;
                            if (pct != last) { last = pct; updateState("progress", String.valueOf(pct)); }
                        }
                    } finally {
                        try { out.close(); } catch (IOException ignored) { /* nothing to do */ }
                        try { in.close(); } catch (IOException ignored) { /* nothing to do */ }
                    }
                    StringBuilder hex = new StringBuilder();
                    for (byte b : md.digest()) hex.append(String.format(Locale.ROOT, "%02x", b & 0xff));
                    if (!hex.toString().equalsIgnoreCase(sha256)) { file.delete(); updateState("failed", "damaged"); return; }

                    // is it this app, newer, and signed with the same key? (the system checks the key again)
                    stage = "install";
                    PackageManager pm = getPackageManager();
                    PackageInfo mine = pm.getPackageInfo(getPackageName(), PackageManager.GET_SIGNATURES);
                    PackageInfo theirs = pm.getPackageArchiveInfo(file.getAbsolutePath(), PackageManager.GET_SIGNATURES);
                    if (theirs == null || !getPackageName().equals(theirs.packageName)) { file.delete(); updateState("failed", "other-app"); return; }
                    if (theirs.versionCode <= mine.versionCode) { file.delete(); updateState("failed", "not-newer"); return; }
                    if (theirs.signatures != null && theirs.signatures.length > 0 && mine.signatures != null && mine.signatures.length > 0
                            && !theirs.signatures[0].equals(mine.signatures[0])) { file.delete(); updateState("failed", "other-key"); return; }

                    installer = pm.getPackageInstaller();
                    PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                    params.setAppPackageName(getPackageName());
                    final int id = installer.createSession(params);
                    session_id = id;
                    PackageInstaller.Session session = installer.openSession(id);
                    try {
                        OutputStream to = session.openWrite("update", 0, file.length());
                        InputStream from = new FileInputStream(file);
                        try {
                            byte[] buf = new byte[65536];
                            int n;
                            while ((n = from.read(buf)) > 0) to.write(buf, 0, n);
                            session.fsync(to);
                        } finally {
                            try { from.close(); } catch (IOException ignored) { /* nothing to do */ }
                            try { to.close(); } catch (IOException ignored) { /* nothing to do */ }
                        }
                        Intent back = new Intent(MainActivity.this, MainActivity.class).setAction(ACTION_INSTALL_STATUS);
                        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? 0x02000000 : 0);   // API 31: FLAG_MUTABLE
                        session.commit(PendingIntent.getActivity(MainActivity.this, id, back, flags).getIntentSender());
                    } finally {
                        session.close();
                    }
                    session_id = -1;                    // handed over: the system owns the session now
                    file.delete();
                    updateState("confirm", "");
                } catch (Exception e) {
                    file.delete();
                    if (installer != null && session_id >= 0) {
                        try { installer.abandonSession(session_id); } catch (RuntimeException ignored) { /* already gone */ }
                    }
                    updateState("failed", stage);
                } finally {
                    if (con != null) con.disconnect();
                    updating = false;
                }
            }
        }, "update").start();
    }

    /** The system installer reports back: it wants the reader's confirmation, or it failed. */
    private void installStatus(Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            try {
                if (confirm != null) startActivity(confirm);
            } catch (RuntimeException e) {
                updateState("failed", "install");
            }
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            updateState("failed", status == PackageInstaller.STATUS_FAILURE_ABORTED ? "cancelled" : "install");
        }
    }

    /* ---------------------------------------------------------------- helpers */

    private void js(String code) {
        if (web != null) web.evaluateJavascript(code, null);
    }

    /** Remembers the files of a VIEW / SEND intent; the page collects them with LRAndroid.takeIncoming(). */
    private boolean takeIntent(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        List<Uri> uris = new ArrayList<Uri>();
        try {
            if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) {
                uris.add(intent.getData());
            } else if (Intent.ACTION_SEND.equals(action)) {
                Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (u != null) uris.add(u);
            } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                ArrayList<Uri> many = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (many != null) uris.addAll(many);
            }
        } catch (RuntimeException e) {
            return false; // a malformed intent from another app
        }
        boolean any = false;
        synchronized (lock) {
            for (Uri u : uris) {
                if (u == null || !"content".equals(u.getScheme())) continue;
                String id = "f" + (++incomingSeq);
                incoming.put(id, u);
                incomingNew.add(new String[] { id, nameOf(u) });
                any = true;
            }
        }
        // Do not import the same file again if the activity is created anew (rotation, theme change).
        setIntent(new Intent(Intent.ACTION_MAIN));
        return any;
    }

    private String nameOf(Uri uri) {
        String name = null;
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null);
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (RuntimeException ignored) {
            // some providers do not answer; fall back to the address
        } finally {
            if (c != null) c.close();
        }
        if (name == null || name.length() == 0) name = uri.getLastPathSegment();
        return name == null ? "book" : name;
    }

    private static String mimeOf(String path) {
        int dot = path.lastIndexOf('.');
        String ext = dot < 0 ? "" : path.substring(dot + 1).toLowerCase(Locale.ROOT);
        if (ext.equals("html")) return "text/html";
        if (ext.equals("js")) return "text/javascript";
        if (ext.equals("css")) return "text/css";
        if (ext.equals("json")) return "application/json";
        if (ext.equals("webmanifest")) return "application/manifest+json";
        if (ext.equals("svg")) return "image/svg+xml";
        if (ext.equals("png")) return "image/png";
        if (ext.equals("jpg") || ext.equals("jpeg")) return "image/jpeg";
        if (ext.equals("woff2")) return "font/woff2";
        if (ext.equals("txt")) return "text/plain";
        if (ext.equals("wasm")) return "application/wasm";
        return "application/octet-stream";
    }

    private static WebResourceResponse respond(int status, String reason, String mime, InputStream body) {
        boolean text = mime.startsWith("text/") || mime.endsWith("json") || mime.equals("image/svg+xml");
        Map<String, String> headers = new HashMap<String, String>();
        headers.put("Cache-Control", "no-cache");
        headers.put("X-Content-Type-Options", "nosniff");
        return new WebResourceResponse(mime, text ? "utf-8" : null, status, reason, headers, body);
    }

    private static WebResourceResponse notFound() {
        return respond(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]));
    }

    /* ---------------------------------------------------------------- language packs */

    /** Language packs for offline translation are files of the project's releases on GitHub. */
    private static boolean isPackUrl(Uri u) {
        if (u == null || !"https".equalsIgnoreCase(u.getScheme()) || !"github.com".equalsIgnoreCase(u.getHost())) return false;
        String p = u.getPath();
        return p != null && !p.contains("..") && p.matches("^/[^/]+/[^/]+/releases/download/[^/]+/[^/]+$");
    }

    private static WebResourceResponse packAnswer(int status, String reason, long length, InputStream body) {
        Map<String, String> headers = new HashMap<String, String>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-store");
        if (length >= 0) headers.put("Content-Length", String.valueOf(length));
        if (reason == null || reason.length() == 0) reason = status == 200 ? "OK" : "Error";
        return new WebResourceResponse("application/octet-stream", null, status, reason, headers, body);
    }

    /**
     * Downloads a language pack on behalf of the page. GitHub's download servers do not tell a browser
     * that other sites may read their files, so the page cannot fetch a pack by itself; the app fetches
     * it here and hands it over with that permission added. Runs on a WebView worker thread.
     */
    private static WebResourceResponse fetchPack(Uri u) {
        HttpURLConnection c = null;
        try {
            URL url = new URL(u.toString());
            for (int hop = 0; hop < 6; hop++) {
                c = (HttpURLConnection) url.openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(20000);
                c.setReadTimeout(60000);
                c.setRequestProperty("Accept", "application/octet-stream");
                c.setRequestProperty("Accept-Encoding", "identity");
                int code = c.getResponseCode();
                if (code >= 300 && code < 400) {
                    String next = c.getHeaderField("Location");
                    c.disconnect();
                    c = null;
                    if (next == null) break;
                    url = new URL(url, next);
                    if (!"https".equalsIgnoreCase(url.getProtocol())) break;
                    continue;
                }
                if (code < 200 || code > 599) break;
                long length = -1;
                try {
                    String cl = c.getHeaderField("Content-Length");
                    if (cl != null) length = Long.parseLong(cl.trim());
                } catch (NumberFormatException ignored) {
                    length = -1;
                }
                InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                if (in == null) in = new ByteArrayInputStream(new byte[0]);
                return packAnswer(code, c.getResponseMessage(), code >= 400 ? -1 : length, in);
            }
        } catch (IOException e) {
            // no connection, time-out: answered below
        } catch (RuntimeException e) {
            // malformed address or refused by the system
        }
        if (c != null) c.disconnect();
        return packAnswer(502, "Bad Gateway", 0, new ByteArrayInputStream(new byte[0]));
    }

    private void openOutside(String url) {
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (ActivityNotFoundException ignored) {
            // no browser installed
        } catch (RuntimeException ignored) {
            // refused by the system
        }
    }

    /* ---------------------------------------------------------------- the page */

    private final class Client extends WebViewClient {

        /** Serves the app's own files from the APK and fetches language packs; everything else (translation services) goes to the network. */
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (isPackUrl(u) && "GET".equalsIgnoreCase(request.getMethod())) return fetchPack(u);
            if (u == null || !HOST.equalsIgnoreCase(u.getHost())) return null;
            String path = u.getPath();
            if (path == null || path.contains("..")) return notFound();
            try {
                if (path.startsWith("/incoming/")) {
                    Uri src;
                    synchronized (lock) {
                        src = incoming.get(path.substring("/incoming/".length()));
                    }
                    if (src == null) return notFound();
                    InputStream in = getContentResolver().openInputStream(src);
                    return in == null ? notFound() : respond(200, "OK", "application/octet-stream", in);
                }
                if (path.startsWith("/www/")) {
                    String rel = path.substring(1);
                    if (rel.endsWith("/")) rel += "index.html";
                    return respond(200, "OK", mimeOf(rel), getAssets().open(rel, AssetManager.ACCESS_STREAMING));
                }
            } catch (IOException e) {
                return notFound();
            } catch (RuntimeException e) {
                return notFound();
            }
            return notFound();
        }

        /** The page never navigates away: links to other sites open in the browser. */
        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            if (url != null && HOST.equalsIgnoreCase(Uri.parse(url).getHost())) return false;
            openOutside(url);
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {

        /** "Add a book": the system file picker. Any type is offered; the app checks the content itself. */
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            pick.addCategory(Intent.CATEGORY_OPENABLE);
            pick.setType("*/*");
            pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try {
                startActivityForResult(pick, REQ_OPEN);
                return true;
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                return false;
            }
        }
    }

    /* ---------------------------------------------------------------- called from the page (window.LRAndroid) */

    private final class Bridge {

        /** Downloads and installs a new version (see downloadAndInstall). The page hears about it through LRNative.update(state, detail). */
        @JavascriptInterface
        public void installUpdate(String url, String sha256) {
            downloadAndInstall(url, sha256);
        }

        /** Reads text aloud. Returns "ok", "missing" (no voice for this language) or "none" (no speech engine). */
        @JavascriptInterface
        public String speak(String text, String languageTag, float rate) {
            TextToSpeech engine = tts;
            if (engine == null || !ttsReady || text == null) return "none";
            try {
                Locale wanted = Locale.forLanguageTag(languageTag == null ? "en" : languageTag);
                if (engine.isLanguageAvailable(wanted) < TextToSpeech.LANG_AVAILABLE) {
                    wanted = new Locale(wanted.getLanguage());
                    if (engine.isLanguageAvailable(wanted) < TextToSpeech.LANG_AVAILABLE) return "missing";
                }
                if (engine.setLanguage(wanted) < TextToSpeech.LANG_AVAILABLE) return "missing";
                engine.setSpeechRate(rate > 0.2f && rate < 3f ? rate : 1f);
                if (text.length() > 3900) text = text.substring(0, 3900);
                return engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "lr") == TextToSpeech.SUCCESS ? "ok" : "none";
            } catch (RuntimeException e) {
                return "none";
            }
        }

        @JavascriptInterface
        public void stopSpeak() {
            try {
                if (tts != null && ttsReady) tts.stop();
            } catch (RuntimeException ignored) {
                // nothing to stop
            }
        }

        /** Opens the system screen where voices for more languages can be installed. */
        @JavascriptInterface
        public void installTts() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivity(new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA));
                    } catch (RuntimeException e) {
                        try {
                            startActivity(new Intent("com.android.settings.TTS_SETTINGS"));
                        } catch (RuntimeException ignored) {
                            // no such screen on this device
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public void openExternal(final String url) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    openOutside(url);
                }
            });
        }

        /** JSON list of files other apps handed over since the last call: [{"name": …, "url": …}]. */
        @JavascriptInterface
        public String takeIncoming() {
            JSONArray list = new JSONArray();
            synchronized (lock) {
                for (String[] f : incomingNew) {
                    try {
                        JSONObject o = new JSONObject();
                        o.put("name", f[1]);
                        o.put("url", "https://" + HOST + "/incoming/" + f[0]);
                        list.put(o);
                    } catch (org.json.JSONException ignored) {
                        // cannot happen with string values
                    }
                }
                incomingNew.clear();
            }
            return list.toString();
        }

        /** Lets the user choose where to save an exported file (word list, backup). */
        @JavascriptInterface
        public void saveFile(final String name, final String mime, String base64) {
            final byte[] bytes;
            try {
                bytes = Base64.decode(base64 == null ? "" : base64, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pendingSave = bytes;
                    Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    create.addCategory(Intent.CATEGORY_OPENABLE);
                    create.setType(mime == null || mime.length() == 0 ? "application/octet-stream" : mime);
                    create.putExtra(Intent.EXTRA_TITLE, name == null ? "language-reader" : name);
                    try {
                        startActivityForResult(create, REQ_SAVE);
                    } catch (RuntimeException e) {
                        pendingSave = null;
                        js("window.LRNative&&window.LRNative.saved&&window.LRNative.saved(false)");
                    }
                }
            });
        }

        @JavascriptInterface
        public void keepScreenOn(final boolean on) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        /** Matches the status and navigation bars to the colour the page is showing. */
        @JavascriptInterface
        public void setChrome(final String color, final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        int c = Color.parseColor(color);
                        Window w = getWindow();
                        w.setStatusBarColor(c);
                        w.setNavigationBarColor(c);
                        w.getDecorView().setBackgroundColor(c);
                        int flags = w.getDecorView().getSystemUiVisibility();
                        final int lightStatus = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR; // API 23
                        final int lightNav = 0x00000010;                              // API 26: SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                        flags = dark ? (flags & ~lightStatus) : (flags | lightStatus);
                        if (Build.VERSION.SDK_INT >= 26) flags = dark ? (flags & ~lightNav) : (flags | lightNav);
                        w.getDecorView().setSystemUiVisibility(flags);
                    } catch (RuntimeException ignored) {
                        // an unknown colour string: keep the bars as they are
                    }
                }
            });
        }
    }
}
