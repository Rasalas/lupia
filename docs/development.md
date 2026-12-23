# Developing Lupia

## Web app

Use Node.js 22 and npm to match CI. Run the following in the repository root.

```sh
npm ci
npm run dev
```

For a production build and the browser tests, stop the development server and run these commands. The static site goes into `dist/`. The browser tests use the fixtures in [examples](../examples).

```sh
npm run lint
npm test
npm run build
npx playwright install chromium webkit
node scripts/test-example-folder.mjs
node scripts/test-workspace.mjs
node scripts/test-updates.mjs
```

Additional tests in [scripts](../scripts) run individually with Node. Install Poppler for PDF extraction and inspection, and OpenSSL for certificate tests.

| Test scripts | Coverage |
| --- | --- |
| `test-interface.mjs`, `test-preview.mjs`, `test-beta.mjs` | Settings, browsing, media, Office documents, commands and recovery |
| `test-design.mjs` | Design file previews, color palettes and missing thumbnails in WebKit and Chromium |
| `test-zoom.mjs` | Photo and video zoom, dragging and subject tracking across a cut in WebKit and Chromium with FFmpeg |
| `test-clips.mjs` | Audio and video loops, full-resolution frame capture and compact player controls in WebKit and Chromium |
| `test-scrub.mjs` | Video scrubbing, trackpad direction, precision dragging and playback state in WebKit and Chromium with H.264 playback |
| `test-reading.mjs`, `test-moved-highlight.mjs` | Nested attachments, notes, zoom, long QR links and moved highlights |
| `test-photo.mjs`, `test-scan.mjs`, `test-codes.mjs` | Image editing, OCR and barcodes |
| `test-images.mjs` | Image sizes, sidebar memory, context menu and Space in a simulated Windows app |
| `test-actions.mjs`, `test-invoice.mjs` | Tools, signatures and embedded invoices |
| `test-print.mjs`, `test-formats.mjs`, `test-export.mjs` | Print layouts, attachments, PDF output and image exports |

Run `npm run media` to build the app and regenerate [screenshots and demos](media) from fictional documents in Chromium. Video generation requires FFmpeg. Use `npm run media -- --no-video` for screenshots alone. The **Screenshots and demo video** workflow opens a pull request with the generated files.

## Desktop app

Install Rust and the Tauri build dependencies for your platform. The desktop validation helper uses uv and bundles its Python runtime. It requires no Java installation.

```sh
npm run tauri dev
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
uv run --locked --project integrations/eidas python -m unittest discover -s integrations/eidas
node scripts/build-eidas.mjs
npm run tauri build -- --config src-tauri/eidas-bin/bundle.json
```

For a universal Mac build, install both Rust targets, `aarch64-apple-darwin` and `x86_64-apple-darwin`. Building the Intel helper on Apple Silicon uses Rosetta and a local OpenSSL build prepared by the script. Run `node scripts/build-eidas.mjs --universal` and add `--target universal-apple-darwin` to the Tauri build command.

## Signing on macOS

Use the universal build setup above, Xcode, a Developer ID Application certificate with its private key in Keychain and an App Store Connect team API key. Keep the Apple credentials on the signing Mac. Set up the Keychain profile once.

```sh
xcrun notarytool store-credentials Lupia-Notary --key /path/to/AuthKey_KEYID.p8 --key-id KEYID --issuer ISSUER_UUID
security find-identity -v -p codesigning
```

If several Developer ID Application identities are available, set `LUPIA_SIGNING_IDENTITY` to the certificate's SHA-1 fingerprint. Set `LUPIA_NOTARY_PROFILE` to use another Keychain profile. The release verifier checks the Lupia team ID in [verify-macos.sh](../scripts/verify-macos.sh).

Run `npm run release:mac` for a local build. It signs both validation helpers and the app, submits the app and DMG to Apple, staples the tickets and checks Gatekeeper. The verified DMG and updater archive in `src-tauri/target/notarized/<version>/` contain the same app.

## Publishing desktop releases

Keep version-specific changes in English on [GitHub Releases](https://github.com/Rasalas/lupia/releases). Keep the README focused on using the app.

1. Check that the version in the app, manifests and lockfiles matches the intended tag. Preserve the public key in [tauri.conf.json](../src-tauri/tauri.conf.json). Existing installations use it to authenticate updates. Back up the private key separately from the repository. Only the signing step needs the Actions secret `TAURI_SIGNING_PRIVATE_KEY` and, for protected keys, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
2. Push the release commit to GitHub. From a clean checkout of that commit on the signing Mac, run `npm ci` and `npm run release:mac -- --stage`. This builds the notarized packages and uses the authenticated GitHub CLI to upload both to an unpublished draft. Beta versions create prerelease drafts.
3. After both uploads succeed, push the matching version tag at the same commit, for example `v0.5.8` or `v0.5.8-beta.1`. The [desktop workflow](../.github/workflows/release.yml) verifies the Mac downloads, builds for Windows and Linux, signs the updater packages and adds the remaining assets, including `latest.json` and SHA-256 checksums. Build artifacts remain available for seven days.
4. Run [Installer checks](../.github/workflows/test-installers.yml) with the numeric run ID of the successful tag build. It upgrades PDF Preview 0.5.1 on Windows and Ubuntu and launches the universal app on macOS. See [the migration notes](lupia.md).
5. Download the draft assets into a directory. Adjust the tag and directory below. Run the fixture test on macOS to exercise installation in a temporary app copy.
6. Replace the placeholder release notes and review download links and prerelease status before publishing. Signatures for the in-app updater are separate from publisher certificates and Apple notarization.

```sh
GITHUB_REF_NAME=v0.5.7 node scripts/sign-updates.mjs /path/to/assets --verify
LUPIA_UPDATE_FIXTURE=/path/to/assets cargo test --locked --manifest-path src-tauri/Cargo.toml --lib install_signed_fixture -- --ignored
```

## Web deployments

Each push to main publishes to [GitHub Pages](https://rasalas.github.io/lupia/). The [git.nrw](https://git.nrw) mirror uses [GitLab Pages](../.gitlab-ci.yml). To configure a mirror, create a group project with multiple maintainers. Under **Settings → Repository → Mirroring repositories**, add `https://github.com/Rasalas/lupia.git` as a pull mirror and enable pipelines on mirror updates. Find the site under **Deploy → Pages** after the first pipeline.

Set `VITE_HOST_NAME`, `VITE_PRIVACY_URL` and `VITE_IMPRINT_URL` for the host. `VITE_FUNDING` controls support links.

Run `node scripts/test-extended-formats.mjs` after a production build to exercise the additional document, font, CAD, map, database, comic and binary previews in Chromium and WebKit. To test the optional local playback conversion, run `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib formats::tests::preview_media_containers -- --ignored` with FFmpeg on the path.

## Third-party software

STEP decoding runs in a worker using occt-import-js. The build emits its WebAssembly module separately as `assets/occt-import-js-*.wasm`. To use a modified build, replace the module and its matching loader in `node_modules/occt-import-js/dist/` before rebuilding. See `licenses/occt-import-js/` for the OCCT and wrapper licenses. Additional notices for the document, font, drawing, database and archive decoders are in `licenses/`. The offline map uses Natural Earth data from world-atlas and topojson-client. XZ decoding uses xz-decompress by Tim Perry (MIT). The desktop app lists and extracts archives with the Rust crates zip, tar, sevenz-rust2, flate2, bzip2 and lzma-rust2 (MIT or Apache 2.0). RAR stays in the sandboxed WebAssembly decoder.

Lupia uses [PDF.js](https://mozilla.github.io/pdf.js/) (Apache 2.0), [pdf-lib](https://pdf-lib.js.org/) (MIT), [PDFium](https://pdfium.googlesource.com/pdfium/) via [@embedpdf/pdfium](https://github.com/embedpdf/embed-pdf-viewer) (BSD and MIT), [ag-psd](https://github.com/Agamnentzar/ag-psd) (MIT), [UTIF.js](https://github.com/photopea/UTIF.js) (MIT), [fflate](https://github.com/101arrowz/fflate) (MIT) and [qpdf](https://qpdf.sourceforge.io/) (Apache 2.0) via [qpdf-wasm](https://github.com/neslinesli93/qpdf-wasm) (ISC). PDF output uses [DejaVu Sans](../public/DejaVu-LICENSE.txt) for additional characters.

For browsers without native HEIC support, [libheif](https://github.com/strukturag/libheif) with libde265 (LGPL-3.0, packaged by [libheif-js](https://github.com/catdad-experiments/libheif-js)) loads on demand. The unmodified, replaceable file and license are in the app’s `heif/` directory.

OCR uses [Tesseract.js](https://github.com/naptha/tesseract.js), [Tesseract](https://github.com/tesseract-ocr/tesseract) via tesseract.js-core and [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) (Apache 2.0). The core includes Leptonica (BSD), libpng, libjpeg, libtiff, giflib and zlib under permissive licenses. Unmodified engine files, language data and licenses are in `ocr/`.

The media and package workers use the single-threaded FFmpeg core and 7z-wasm.
See [decoder sources and rebuild instructions](../public/licenses/decoder-sources.txt) for pinned revisions. Include matching source distributions and notices when redistributing the decoders.

After a production build, run `node scripts/test-decoder-fallbacks.mjs` to test the bundled workers in Chromium and WebKit. It uses FFmpeg to generate short input files. Passing sample paths instead skips fixture generation. For native package checks, set `LUPIA_FIXTURES` to a directory containing signed and modified copies named `signed.<ext>` and `modified.<ext>`. Set `LUPIA_EXTENSIONS` to the comma-separated extensions supported by the installed checkers, then run `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib check_signed_and_modified -- --ignored`.
