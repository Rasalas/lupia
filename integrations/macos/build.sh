#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
out="${1:?Specify a new output directory}"
app="$out/Lupia im Finder.app"
[[ ! -e "$app" ]] || { echo "Output already exists" >&2; exit 1; }
viewer="$app/Contents/Helpers/Lupia Preview.app"
if [[ "${2:-}" == --embed ]]; then
  # The installed app already includes the warm viewer entry point.
  mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
  for arch in arm64 x86_64; do
    xcrun swiftc -swift-version 5 -O -target "$arch-apple-macosx12.0" integrations/macos/*.swift -o "$out/LupiaFinder-$arch"
  done
  lipo -create "$out/LupiaFinder-arm64" "$out/LupiaFinder-x86_64" -output "$app/Contents/MacOS/LupiaFinder"
  rm "$out/LupiaFinder-arm64" "$out/LupiaFinder-x86_64"
  codesign --force --sign - "$app/Contents/MacOS/LupiaFinder"
else
  if [[ -z "${LUPIA_PREVIEW_BINARY:-}" ]]; then
    npm run build:desktop
    cargo build --locked --release --manifest-path src-tauri/Cargo.toml --bin lupia --features tauri/custom-protocol
    LUPIA_PREVIEW_BINARY=src-tauri/target/release/lupia
  fi
  mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$viewer/Contents/MacOS"
  cp integrations/macos/Preview.plist "$viewer/Contents/Info.plist"
  cp "$LUPIA_PREVIEW_BINARY" "$viewer/Contents/MacOS/LupiaPreview"
  codesign --force --options runtime --sign "${LUPIA_SIGNING_IDENTITY:--}" "$viewer"
  xcrun swiftc -swift-version 5 -O -target "$(uname -m)-apple-macosx12.0" integrations/macos/*.swift -o "$app/Contents/MacOS/LupiaFinder"
fi
cp integrations/macos/Info.plist "$app/Contents/"
cp src-tauri/icons/icon.icns "$app/Contents/Resources/"
cp 'examples/01 Mondsee Querformat.pdf' "$app/Contents/Resources/Mondsee.pdf"
"$app/Contents/MacOS/LupiaFinder" --self-test
codesign --force --options runtime --sign "${LUPIA_SIGNING_IDENTITY:--}" "$app"
codesign --verify --deep --strict "$app"
