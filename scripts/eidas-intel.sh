#!/bin/bash
# cryptography no longer publishes Intel macOS wheels. Cross-compile its
# dependency for the Intel helper instead of pinning an obsolete wheel.
set -euo pipefail
dest="$PWD/src-tauri/eidas-bin/openssl-intel-3.5.10"
if [[ -f "$dest/lib/libcrypto.a" && -f "$dest/lib/libssl.a" ]]; then exit 0; fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
curl --fail --location --retry 3 https://github.com/openssl/openssl/releases/download/openssl-3.5.10/openssl-3.5.10.tar.gz -o openssl.tar.gz
echo '809c73022dfbda5dc7c6c6908cb838d59cbbace61c02f4e6b5cbf0b3c456ca03  openssl.tar.gz' | shasum -a 256 -c -
tar -xzf openssl.tar.gz
cd openssl-3.5.10
./Configure darwin64-x86_64-cc no-shared no-tests no-apps --prefix="$dest" --libdir=lib -mmacosx-version-min=11.0
make -j 6 build_libs
make install_dev
