#!/bin/bash
set -euo pipefail
version=$(node -p 'require("./package.json").version')
file="RemiPet-Check-$version-arm64.dmg"
(cd dist/check/mac && shasum -a 256 -c "$file.sha256")
image="dist/check/mac/$file"
hdiutil verify "$image"
tmp=$(mktemp -d)
trap 'if [[ -d "$tmp/volume/RemiPet Check.app" ]]; then hdiutil detach "$tmp/volume" || exit 1; fi; rm -rf "$tmp"' EXIT
hdiutil attach -readonly -nobrowse -mountpoint "$tmp/volume" "$image"
test "$(readlink "$tmp/volume/Applications")" = /Applications
ditto "$tmp/volume/RemiPet Check.app" "$tmp/RemiPet Check.app"
hdiutil detach "$tmp/volume"
codesign --verify --deep --strict "$tmp/RemiPet Check.app"
test "$(plutil -extract CFBundleShortVersionString raw "$tmp/RemiPet Check.app/Contents/Info.plist")" = "$version"
node scripts/smoke.cjs "$tmp/RemiPet Check.app/Contents/MacOS/RemiPet Check"
