#!/bin/bash
# Keep the Developer ID private key and App Store Connect credentials on this Mac.
set -euo pipefail
cd "$(dirname "$0")/.."
profile=${LUPIA_NOTARY_PROFILE:-Lupia-Notary}
identity=${LUPIA_SIGNING_IDENTITY:-$(security find-identity -v -p codesigning | awk '/"Developer ID Application: / {print $2}')}
if ! [[ "$identity" =~ ^[0-9A-Fa-f]{40}$ ]]; then
  echo 'Set LUPIA_SIGNING_IDENTITY to a single Developer ID Application certificate fingerprint.' >&2
  exit 1
fi
xcrun notarytool history --keychain-profile "$profile" --output-format json >/dev/null
version=$(node -p "require('./package.json').version")
if [[ ${1:-} == --stage ]]; then
  # Only stage a committed revision that is already available on GitHub.
  [[ -z "$(git status --porcelain)" ]] || { echo 'Commit changes before staging.' >&2; exit 1; }
  commit=$(git rev-parse HEAD)
  test "$(gh api "repos/{owner}/{repo}/commits/$commit" --jq .sha)" = "$commit"
fi
case "${1:-}" in
  ""|--stage)
    LUPIA_SIGNING_IDENTITY="$identity" node scripts/build-eidas.mjs --universal
    npm run tauri build -- --target universal-apple-darwin --bundles app --config src-tauri/eidas-bin/bundle.json
    ;;
  --package-only) ;; # Resume after the universal build.
  *) echo "Usage: $0 [--stage | --package-only]" >&2; exit 1 ;;
esac
target="$PWD/src-tauri/target"
out="$target/notarized/$version"
mkdir -p "$out"
tmp=$(mktemp -d "$target/notarize.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
app="$tmp/Lupia.app"
ditto "$target/universal-apple-darwin/release/bundle/macos/Lupia.app" "$app"
test "$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")" = "$version"
test "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" = de.tbuck.pdfpreview
archs=$(lipo -archs "$app/Contents/MacOS/lupia")
[[ " $archs " == *" arm64 "* && " $archs " == *" x86_64 "* ]]

LUPIA_SIGNING_IDENTITY="$identity" bash integrations/macos/build.sh "$app/Contents/Library/LoginItems" --embed

# The PyInstaller archives must already contain signed native dependencies.
for arch in aarch64 x86_64; do
  helper="lupia-eidas-$arch"
  built="src-tauri/eidas-bin/$helper-universal-apple-darwin"
  codesign --verify --strict -R='anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists' "$built"
  ditto "$built" "$app/Contents/MacOS/$helper"
  codesign --force --options runtime --timestamp --sign "$identity" "$app/Contents/MacOS/$helper"
done
codesign --force --options runtime --timestamp --entitlements src-tauri/Entitlements.plist --sign "$identity" "$app"
codesign --verify --deep --strict --all-architectures "$app"

notarize() {
  local archive="$1" destination="$2" log="$out/$3.json" id status
  echo "Submitting $(basename "$archive") to Apple"
  xcrun notarytool submit "$archive" -p "$profile" --output-format json > "$log"
  id=$(plutil -extract id raw -o - "$log")
  echo "Submission $id"
  xcrun notarytool wait "$id" -p "$profile" --output-format json > "$out/$3-result.json"
  status=$(plutil -extract status raw -o - "$out/$3-result.json")
  if [[ "$status" != Accepted ]]; then
    xcrun notarytool log "$id" -p "$profile" "$out/$3-issues.json"
    echo "Apple returned $status. See $out/$3-issues.json" >&2
    exit 1
  fi
  xcrun stapler staple "$destination"
  xcrun stapler validate "$destination"
}

ditto -c -k --keepParent "$app" "$tmp/Lupia.zip"
notarize "$tmp/Lupia.zip" "$app" app
spctl --assess --type execute --verbose=2 "$app"
prefix="Lupia_${version}_universal"
COPYFILE_DISABLE=1 tar -czf "$tmp/$prefix.app.tar.gz" -C "$tmp" Lupia.app
mkdir "$tmp/volume"
mv "$app" "$tmp/volume/"
ln -s /Applications "$tmp/volume/Applications"
dmg="$tmp/$prefix.dmg"
hdiutil create -quiet -volname Lupia -format UDZO -fs HFS+ -srcfolder "$tmp/volume" "$dmg"
codesign --timestamp --sign "$identity" "$dmg"
notarize "$dmg" "$dmg" dmg
hdiutil verify "$dmg"
bash scripts/verify-macos.sh "$tmp" "$version"
mv "$dmg" "$tmp/$prefix.app.tar.gz" "$out/"
echo "Notarized packages in $out"

if [[ ${1:-} == --stage ]]; then
  test "$(git rev-parse HEAD)" = "$commit"
  [[ -z "$(git status --porcelain)" ]]
  prerelease=false
  [[ "$version" != *-beta.* ]] || prerelease=true
  # A draft does not publish the tag. Push it only after both uploads succeed.
  gh release create "v$version" --target "$commit" --draft --prerelease="$prerelease" \
    --title "Lupia $version" --notes "Release notes pending review." "$out/$prefix.dmg" "$out/$prefix.app.tar.gz"
fi
