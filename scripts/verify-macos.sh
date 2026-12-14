#!/bin/bash
# Check both public downloads, including the copy extracted by the updater.
set -euo pipefail
dir=${1:?expected a directory with both Mac packages}
version=${2:?expected a release version}
prefix="$dir/Lupia_${version}_universal"
tmp=$(mktemp -d)
mkdir "$tmp/volume"
mounted=false
cleanup() {
  if [[ "$mounted" == true ]]; then hdiutil detach "$tmp/volume" || return; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
requirement='anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "V4MWQ28RZ2"'
codesign --verify --strict -R="$requirement" "$prefix.dmg"
xcrun stapler validate "$prefix.dmg"
spctl --assess --type open --context context:primary-signature --verbose=2 "$prefix.dmg"
hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$tmp/volume" "$prefix.dmg"
mounted=true
tar -xzf "$prefix.app.tar.gz" -C "$tmp"
app="$tmp/Lupia.app"
test "$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")" = "$version"
test "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" = de.tbuck.pdfpreview
archs=$(lipo -archs "$app/Contents/MacOS/lupia")
[[ " $archs " == *" arm64 "* && " $archs " == *" x86_64 "* ]]
codesign --verify --strict --deep --all-architectures -R="$requirement" "$app"
finder="$app/Contents/Library/LoginItems/Lupia im Finder.app"
codesign --verify --strict --all-architectures -R="$requirement" "$finder"
archs=$(lipo -archs "$finder/Contents/MacOS/LupiaFinder")
[[ " $archs " == *" arm64 "* && " $archs " == *" x86_64 "* ]]
for arch in aarch64 x86_64; do
  codesign --verify --strict -R="$requirement" "$app/Contents/MacOS/lupia-eidas-$arch"
done
xcrun stapler validate "$app"
spctl --assess --type execute --verbose=2 "$app"
diff -qr "$app" "$tmp/volume/Lupia.app"
