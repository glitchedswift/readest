#!/usr/bin/env bash
# Prepare an unsigned `tauri ios build --no-sign` IPA for AltStore (macOS only).
#
# AltStore re-signs the app with the user's own Apple ID, and reads the
# entitlements to request from the app's code signature. An unsigned app has
# none, so this ad-hoc signs the app and its extensions with the one
# entitlement a free Apple ID can use: the App Group the widget and share
# extension share with the app (AltStore rewrites it for the user's team).
# Sign in with Apple, iCloud, CarPlay and associated domains are left out: a
# free account cannot provision them and the install would fail.
#
# Usage: altstore-ipa.sh <unsigned.ipa> <out.ipa> <out-dir-for-metadata>
# Writes <out-dir>/Info.json (the app's Info.plist as JSON) and
# <out-dir>/entitlements.txt (comma-separated entitlement keys in the IPA).
set -euo pipefail

in_ipa=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
out_ipa=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
meta_dir=$(mkdir -p "$3" && cd "$3" && pwd)

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
ditto -x -k "$in_ipa" "$work"
app=$(find "$work/Payload" -maxdepth 1 -name '*.app' | head -n 1)

cat > "$work/entitlements.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.application-groups</key>
  <array>
    <string>group.com.bilingify.readest</string>
  </array>
</dict>
</plist>
EOF

# Inside out: embedded frameworks, then extensions, then the app itself.
find "$app" -depth \( -name '*.framework' -o -name '*.dylib' \) -print0 |
  while IFS= read -r -d '' lib; do codesign -f -s - "$lib"; done
find "$app/PlugIns" -maxdepth 1 -name '*.appex' -print0 2>/dev/null |
  while IFS= read -r -d '' ext; do codesign -f -s - --entitlements "$work/entitlements.plist" "$ext"; done
codesign -f -s - --entitlements "$work/entitlements.plist" "$app"
codesign --verify --deep --strict "$app"

plutil -convert json -o "$meta_dir/Info.json" "$app/Info.plist"
codesign -d --entitlements - --xml "$app" 2>/dev/null |
  plutil -convert json -o - - |
  python3 -c 'import json,sys; print(",".join(sorted(json.load(sys.stdin))))' > "$meta_dir/entitlements.txt"

rm -f "$out_ipa"
(cd "$work" && zip -qry "$out_ipa" Payload)
echo "AltStore IPA: $out_ipa ($(stat -f %z "$out_ipa") bytes)"
echo "Entitlements: $(cat "$meta_dir/entitlements.txt")"
