#!/bin/sh
# Copies the web app (editions/free/src, the same files as the
# published site) into www/, which Capacitor packs into the APK.
# Run `npm run build` at the repository root first: app.bundle.js in
# editions/free/src is a link to src/build/bundles/app.bundle.js.
set -e
HERE=$(cd "$(dirname "$0")/.." && pwd)
SRC="$HERE/../free/src"
if [ ! -f "$SRC/app.bundle.js" ]; then
    echo "app.bundle.js is missing - run 'npm run build' at the repository root first" >&2
    exit 1
fi
rm -rf "$HERE/www"
mkdir -p "$HERE/www"
# -L copies what the app.bundle.js link points at.
rsync -aL --exclude 'app.bundle.js.map' --exclude '.DS_Store' "$SRC/" "$HERE/www/"
echo "www: $(find "$HERE/www" -type f | wc -l | tr -d ' ') files"
