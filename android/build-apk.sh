#!/usr/bin/env bash
# Language Reader — builds the Android APK with the plain SDK command-line tools.
# No Gradle and no downloads: useful where Google's Maven repository cannot be reached.
#
#   Debian/Ubuntu:  sudo apt install default-jdk-headless aapt dalvik-exchange zipalign apksigner android-sdk-platform-23
#   Usage:          android/build-apk.sh
#
# The APK is written to android/release/. It is signed with android/signing/release.keystore;
# the first run creates that key. Keep the signing folder private and backed up: Android only
# accepts an update that is signed with the same key as the installed app.
set -euo pipefail
cd "$(dirname "$0")"

APP_ID=app.languagereader
MIN_SDK=24
TARGET_SDK=34
VERSION_NAME=$(grep -o "versionName '[^']*'" app/build.gradle | cut -d"'" -f2)
VERSION_CODE=$(grep -o "versionCode [0-9]*" app/build.gradle | awk '{print $2}')
ANDROID_JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
DX=$(command -v dx || command -v dalvik-exchange)
OUT=build/manual
APK=release/Language-Reader-$VERSION_NAME.apk

[ -f "$ANDROID_JAR" ] || { echo "android.jar not found: set ANDROID_JAR" >&2; exit 1; }
[ -f ../core/www/index.html ] || { echo "core/www is missing" >&2; exit 1; }
rm -rf "$OUT"
mkdir -p "$OUT/classes" "$OUT/gen" "$OUT/dex" release

# 1. Resources, assets and manifest. Gradle takes the package name from build.gradle; here it is
#    written into a copy of the manifest. resources.arsc must stay uncompressed (-0 arsc).
sed "s|<manifest xmlns:android=\"http://schemas.android.com/apk/res/android\">|<manifest xmlns:android=\"http://schemas.android.com/apk/res/android\" package=\"$APP_ID\">|" \
  app/src/main/AndroidManifest.xml > "$OUT/AndroidManifest.xml"
grep -q "package=\"$APP_ID\"" "$OUT/AndroidManifest.xml"
aapt package -f -m -J "$OUT/gen" -M "$OUT/AndroidManifest.xml" -S app/src/main/res -A ../core -I "$ANDROID_JAR" \
  --min-sdk-version "$MIN_SDK" --target-sdk-version "$TARGET_SDK" \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  -0 arsc -F "$OUT/unaligned.apk"

# 2. Java -> classes -> classes.dex
javac -source 8 -target 8 -Xlint:-options -proc:none -encoding UTF-8 -bootclasspath "$ANDROID_JAR" \
  -d "$OUT/classes" $(find app/src/main/java "$OUT/gen" -name '*.java')
"$DX" --dex --min-sdk-version="$MIN_SDK" --output="$OUT/dex/classes.dex" "$OUT/classes"
(cd "$OUT/dex" && aapt add ../unaligned.apk classes.dex >/dev/null)

# 3. Align, then sign
zipalign -f -p 4 "$OUT/unaligned.apk" "$OUT/aligned.apk"
if [ ! -f signing/keystore.properties ]; then
  mkdir -p signing
  LR_KS_PASS=$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 28)
  export LR_KS_PASS
  keytool -genkeypair -keystore signing/release.keystore -storetype PKCS12 -alias languagereader \
    -keyalg RSA -keysize 3072 -validity 10950 -dname "CN=Language Reader" \
    -storepass:env LR_KS_PASS -keypass:env LR_KS_PASS >/dev/null 2>&1
  ( umask 077; printf 'storeFile=release.keystore\nstorePassword=%s\nkeyAlias=languagereader\nkeyPassword=%s\n' "$LR_KS_PASS" "$LR_KS_PASS" > signing/keystore.properties )
  echo "Created a new signing key in android/signing/ — keep it private and backed up."
fi
prop() { grep "^$1=" signing/keystore.properties | cut -d= -f2-; }
LR_KS_PASS=$(prop storePassword); LR_KEY_PASS=$(prop keyPassword)
export LR_KS_PASS LR_KEY_PASS
apksigner sign --ks "signing/$(prop storeFile)" --ks-key-alias "$(prop keyAlias)" \
  --ks-pass env:LR_KS_PASS --key-pass env:LR_KEY_PASS \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out "$APK" "$OUT/aligned.apk"
rm -f "$APK.idsig"
apksigner verify --min-sdk-version "$MIN_SDK" "$APK"
echo "Built $APK ($(du -h "$APK" | cut -f1))"
