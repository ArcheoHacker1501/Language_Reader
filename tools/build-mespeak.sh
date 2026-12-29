#!/usr/bin/env bash
# Rebuilds core/www/vendor/mespeak from the npm package "mespeak" (offline eSpeak fallback voice).
# Usage: tools/build-mespeak.sh   (needs Node.js and npm)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
out="$here/core/www/vendor/mespeak"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
npm init -y >/dev/null
npm install --no-audit --no-fund mespeak@2.0.2 esbuild >/dev/null
mkdir -p "$out/voices/en"
npx esbuild node_modules/mespeak/src/index.js --bundle --format=iife --global-name=meSpeak \
  --minify-whitespace --legal-comments=inline --outfile="$out/mespeak.js"
# Browsers no longer allow "unload" handlers; "pagehide" does the same job.
sed -i.bak 's/window.addEventListener("unload"/window.addEventListener("pagehide"/' "$out/mespeak.js" && rm -f "$out/mespeak.js.bak"
cp node_modules/mespeak/src/mespeak_config.json "$out/"
for v in it de fr es pt-pt tr nl pl cs el fi hu ro sv ca la zh; do cp "node_modules/mespeak/voices/$v.json" "$out/voices/"; done
cp node_modules/mespeak/voices/en/en-us.json "$out/voices/en/"
echo "eSpeak bundle written to $out"
