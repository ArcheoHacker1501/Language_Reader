# Language Reader for Android

One small Java activity that shows the shared reader (`../core/www`) in a WebView and connects it to
Android: the system voices, "Open with" for PDF and EPUB, the pen, the back button. No libraries.

Works on Android 7.0 or newer with an up-to-date *Android System WebView* (it updates through the
Play Store like any other app).

## Install

1. Copy `Language-Reader-<version>.apk` to the tablet or phone (from the Releases page, or from
   `release/` here if you built it) and tap it.
2. Android asks to allow the app you opened it with (Files, Chrome…) to **install unknown apps**:
   allow it, go back, and press **Install**.
3. If Play Protect asks, choose **Install anyway**; it only means the app does not come from the Play Store.

**Updates (from 4.0).** *Settings → About → Check for updates*: the app downloads the new APK from the
project's releases, checks it (the checksum GitHub publishes, the same app, a higher version, the same
signing key) and hands it to Android, which asks you to confirm. The first time Android also asks to
allow Language Reader to install updates. Nothing is removed: books, notes and saved words stay.
Never uninstall the app to update it: uninstalling deletes them.

**Voices.** The app reads with the tablet's text-to-speech engine. To add a language:
*Settings → Accessibility (or General management) → Text-to-speech → engine settings → Install voice data*.

## Build

With Gradle (JDK 17 and the Android SDK, or simply open this folder in Android Studio):

```
cd android
./gradlew assembleRelease      # app/build/outputs/apk/release/
```

Without Gradle, with the plain SDK tools (this is how the first APK was made):

```
android/build-apk.sh           # writes release/Language-Reader-<version>.apk
```

## The signing key

Android only installs an update over an existing app if both are signed with the same key.
`build-apk.sh` creates the key on its first run in `signing/` (`release.keystore` and
`keystore.properties`); the Gradle build uses the same files when they are there.

**Keep `signing/` private and keep a backup.** It is listed in `.gitignore`; never upload it.
To let GitHub Actions sign releases with it, add these repository secrets:
`ANDROID_KEYSTORE_BASE64` (the output of `base64 -w0 signing/release.keystore`),
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` (the values in
`keystore.properties`). Without them the workflow signs with a throw-away debug key.
