# Using Lupia

[Open Lupia](https://rasalas.github.io/lupia/) · [Download for desktop](https://github.com/Rasalas/lupia/releases/latest) · [Try the examples](../examples/00%20Start%20here.md)

## Open a file or folder

Drag a file into the window, press ⌘O or Ctrl+O, or paste text or an image. For pasted text, Lupia suggests a format such as Markdown, JSON, HTML, SQL or CSV. Change the format above the preview to see another rendering of the same text.

On desktop, opening a photo lets you browse neighboring pictures with ← and →. Choose **All files** to include other supported formats. The **Files** sidebar lists items in the folder. The **Pages** sidebar shows the pages you can edit in the current document. A single image opens without the sidebar. Lupia remembers whether you last showed or hid it, separately for images and documents. Use the home button to return to the start screen. The desktop app asks before moving a file to the trash and protects files with pending edits.

Open Settings with the gear on the home screen or the three-dot menu in a document. In **General**, choose English, German or the system language. The system option uses English unless the system language is German. Choose light, dark or system appearance independently.

## Work with PDFs and scans

Drag PDFs or images between page thumbnails to combine them. Select several thumbnails to move, rotate, duplicate or remove them together. Use the page menu to crop. Search works one line at a time and can find text hidden by cropping.

Lupia recognizes printed English and German on images and pages without a text layer. On desktop it starts in the background. On a phone, start recognition from the page menu, **More** or search. Rotate sideways pages first. Handwriting, shadows and blur can affect the result. Check important words against the scan.

Recognized text is selectable and searchable. Duplicates share the original page’s recognition results. You cannot edit or undo recognized text. Saving a searchable PDF includes a text layer inside the crop. Some characters outside the Western European character set may become question marks.

To copy an image region from a document, drag from a blank area and press ⌘C or Ctrl+C. Hold Option or Alt as you drag to start on text or to select a region of a photo. Use **More** to copy the whole image or page as PNG.

### Highlights, notes and forms

Select text and choose **Highlight** or **Note**. Click a highlight to edit its comment. Click the checkmark or outside the editor to apply changes, or press Esc to cancel. **Highlights and notes** lets you search quotes and comments. PDF text highlights can be saved as annotations and reopened in ordinary unsigned copies. Drawings, shapes and handwritten signatures become part of the page.

In EPUB, Markdown, plain text, email reading view and XML invoices, notes and highlights stay on the device. In CSV and TSV, double-click a cell to add a note. You can find annotated rows again after sorting.

Turn off markup tools to fill AcroForm fields. Tab and Shift+Tab move between fields. Saving or printing flattens the entries, so keep the original to fill it again. Password fields stay blank. Use undo inside the field while editing. Search excludes form entries. XFA, PDF JavaScript calculations and interactive signature fields are unsupported. Form entries and text boxes use Helvetica with a limited character set.

### Saving and exporting

On desktop **Save** updates an eligible PDF or image in place. Lupia compares the file with the last opened or saved version before replacing it. If another program changed it, save a copy. Protected or signed PDFs, forms, attachments, redactions, combined documents and some image formats also use the copy workflow. Browser downloads always create a copy.

Use the arrow beside Save and choose **Save a copy**. Export all pages, the selection or a range such as `1–3, 5, 8`. Separate PDFs and multiple PNGs are delivered in a ZIP. Image compression targets suitable JPEG and Flate images in RGB or grayscale and only replaces them when the size saving is significant.

Lupia can open password-protected RC4 and AES PDFs. Enter the opening password if prompted. Certificate-encrypted and DRM-protected documents are unsupported. Exported copies lose existing passwords and usage restrictions. Set a new password to apply AES-256 encryption to each exported PDF. ZIP containers, file names and PNGs remain unencrypted.

### Redaction

**Cropping, blurring and drawing a shape can leave sensitive information recoverable.** Choose **Redact** on selected text or draw a redaction rectangle. Press Esc to switch back to selection and adjust the rectangles.

If the document contains a redaction, Lupia renders every exported page again and overwrites the marked pixels. Bookmarks, comments, interactive fields, attachments and original PDF objects are omitted. Resolution is up to 216 dpi, or 144 dpi with compression.

By default Lupia rebuilds a searchable layer outside the marks. It removes intersecting PDF characters and entire intersecting OCR words. A misaligned text layer can leave sensitive text outside a mark. **Reopen the exported copy, search it and try copying the text.** For image-only output, turn off text retention when saving. The working draft still contains the original. See [Privacy](#privacy).

## Browse other formats

- **Photos.** Open JPEG, PNG, JPEG XL, AVIF, HEIC, WebP, GIF, BMP, TIFF, SVG, TGA, EXR, ICO or ICNS. EXR previews map bright values to the screen. ICNS needs an embedded PNG. Animated images show a still frame. Multipage TIFF scans become separate pages. BigTIFF and some compression methods are unsupported. In **Adjust image**, crop freely or choose a ratio. Use **Align to edge** to trace a horizon, then adjust perspective, light and color. Applying edits flattens markup and removes comments until you undo. Editing large images can reduce them to 8,192 pixels per side and about 16.8 megapixels. JPEG, PNG and supported WebP exports can keep the source format. Other formats generally export as PNG.
- **Camera RAW.** Try DNG, CR2, CR3, NEF, NRW, ARW, RAF, ORF, RW2, PEF, SRW or RAW files up to 160 MiB. Lupia uses a half-resolution development with camera white balance or falls back to the embedded preview when available. Support varies by camera. Save edits as a copy.
- **QR codes and barcodes.** Hover to inspect a value and click to keep it open. Long values scroll and copy in full. HTTP and HTTPS links can open in a browser. Detection covers images, PDFs and the first 32 embedded raster images in HTML or email.
- **Email.** In EML and Outlook MSG, click a supported attachment to open it. Follow nested messages and use the back arrow to return one level. Download an attachment separately or print an open PDF. HTML mail blocks scripts and remote images. Switch to reading view to add notes.
- **Books and text.** Choose chapters and adjust type size in DRM-free EPUBs. With recovery enabled, Lupia remembers book settings and reading positions in books and unchanged PDF page sequences. Text previews cover up to 2 MiB. Markdown supports YAML front matter and callouts up to 262,144 characters. External images and links stay inactive. Large sources display in sections. Printing uses the visible section.
- **Tables.** CSV and TSV previews detect titles, headers and existing index columns. Override the header choice if necessary. Click a header to sort ascending, descending and then back to file order. Combine column filters with a search across all columns. The view shows up to 100 columns and 100 rows at a time. Switch to source to see the original data.
- **Code.** JSON up to 1 MiB is formatted automatically. Click a masked value to reveal or copy it, then press Esc. Masking recognizes common keys and can miss secrets. Check before sharing your screen. HTML opens in an isolated preview with scripts disabled, so interactive sites may only show their loading screen.
- **SQL.** Inspect relationships and open individual table tabs. Lupia reads up to 16 MiB and previews up to 1,000 rows per table from simple INSERT statements. The diagram supports up to 160 tables, 4,800 columns and 320 references. Dialect-specific syntax may be skipped. No SQL runs.
- **Office and iWork.** DOC, DOCX, ODT and Pages previews show text. XLS, XLSX, ODS and Numbers show stored cell values with simplified formatting. For iWork, use single files saved in the modern format. Folder packages are unsupported. Some documents show only their embedded preview.
- **Rich text.** Select text in an RTF file to highlight it and add a local note. Lupia displays basic character formatting. Open an RTFD bundle on desktop or pick its folder in a browser. Select an attachment to preview it, use the download icon to save a copy and use Back to return to the text. The bundle can show up to 256 regular files, each up to 64 MiB. Referenced web images appear inline within a combined 16 MiB budget. Nested folders and symlinks are skipped.
- **Scans and comics.** Flip through DjVu, CBZ and CBR pages with the arrows above the page. Zoom in with the slider. For a DjVu page with embedded text, switch to **Text view** to select and annotate it. Export or print the current page. Archives must contain readable page images. The file limit is 128 MiB.
- **Fonts.** Type a sample and adjust its size in a TTF, OTF, WOFF or WOFF2 preview. The font stays local to the preview and is released on close.
- **Maps.** Open GPX, KML or GeoJSON, then drag or zoom the map. Hover over the elevation profile to locate a point along the route. The profile needs track points with altitudes. The offline map shows a coordinate grid and coarse coastlines. External links and layers are ignored.
- **Drawings.** Open a DWG or DXF drawing and choose **Layers** to hide or restore visible layers. Apply changes to update the preview and exported copy. Undo restores the previous selection. Zooming redraws large views from vector geometry. Lupia displays the model and supported paper-space drawings on up to eight sheets. Splines are approximated. Viewports, external references and unsupported entities may be missing. Exports are rasterized and unsuitable for measurement or scale printing.
- **SQLite.** Open DB, SQLite or SQLite3 to inspect ordinary tables and foreign keys. Lupia reads an in-memory copy of the main file, without applying a separate WAL. Use a consistent snapshot to see the latest writes. The preview limits files to 128 MiB, reads up to 100 tables and 500 rows per table, shortens long values and shows blob sizes. The row and column budgets can shorten large previews further.
- **Archives.** Filter filenames in ZIP, 7z, RAR, TAR and compressed TAR archives. Click an entry to open it, including PDFs with their usual tools and print dialog. The button with the archive's name in the toolbar or **Close** leads back to the list. Save a single entry with the button beside it. In the desktop app, **Extract to…** unpacks everything into a new folder at a location you choose and never replaces existing files. Links that point outside the archive and macOS metadata files are left out.

  Lupia opens password-protected ZIP archives. The desktop app also opens protected 7z archives. Protected RAR archives are unsupported. Listings show up to 3,000 entries. The desktop app has no size limit for archives except RAR. RAR archives and archives in the browser can be up to 64 MiB, which also applies to a decompressed GZ, XZ or BZ2 stream there. GZ, XZ and BZ2 also support single streams with a short preview of readable UTF-8 text.
- **Packages and unfamiliar files.** Inspect the detected type, size and modification time. Lupia checks the first and last MiB for complete JPEG or PNG previews. Open **Hex** to page through 1 KiB at a time. Expand **Package contents** for DMG, EXE and APK files to list entries without running the installer or mounting an image. The bundled readers handle files up to 128 MiB. Larger files and some uncommon containers need a local `7z` command on desktop. Some installers have no readable file listing.
- **Package signatures.** Signature data alone does not establish validity. In the desktop app choose **Verify signature** for a local file. DMG checks use macOS codesign and require an Apple-rooted signature. APK checks require Android SDK apksigner and a Java runtime. EXE checks use Windows WinVerifyTrust with cached information or a local osslsigncode installation on macOS and Linux. A failed check can also mean the file is unsigned or a trusted certificate is missing. A successful check alone cannot establish that the software is safe or that you trust its publisher.
- **Events and contacts.** Open ICS calendar events and VCF contact cards.
- **3D.** Drag to rotate STL, 3MF, OBJ, PLY, GLB and STEP (STP) files. Scroll to zoom and switch to wireframe for meshes. Only embedded resources load. Models are limited to 96 MiB. Without WebGL 2, simple meshes can have up to 25,000 triangles.

### Presentations and media

Press F5 to present from the beginning of a PDF, PPT, PPTX, Keynote or ODP file, or Shift+F5 to start here. Move the pointer to reveal controls and try the laser pointer. Set automatic advance to 5, 10, 15 or 30 seconds. Space pauses automatic advance or advances manually. Esc returns to the last displayed page. Legacy PPT and Keynote previews reflow slide text. PPTX and ODP previews include text, simple shapes and embedded PNG and JPEG images. Fonts, colors and layout may differ. Animations, masters and complex charts are omitted.

Media support depends on installed codecs. If the player cannot open MKV directly, Lupia can repackage compatible tracks such as H.264 and AAC into MP4 locally for playback. This leaves the original unchanged. Large files require streaming support. Playback starts where permitted. After you pause, browsing to another file keeps it paused until you press Play. Space toggles playback. Shift+←/→ skips five seconds and Alt+←/→ skips ten. Swipe horizontally over a video to scrub. Move slowly for fine adjustments or swipe faster to cover more time. Hold Shift for extra precision. When dragging the timeline, move the pointer farther above or below the track to slow down. Playback resumes on release if the video was playing. Comma and period step by a frame, approximately for variable frame rates. Bookmark and annotate a timestamp or pause a video to copy recognized text.

Photos open fitted to the window, and small pictures keep their original size. At 100%, one image pixel equals one display point. Use − and + in the toolbar, or click the percentage for more sizes. Double-click a photo to switch between the whole picture and its actual size, and drag an enlarged photo to move it. Right-click a photo to copy all or part of it, rotate, flip, adjust, zoom, print or save it. Flipping makes existing markup part of the picture. Undo restores it.

Pinch or hold ⌘/Ctrl while scrolling over a photo or video to zoom toward the pointer. Drag an enlarged video to move the crop. Click the percentage to fit the video again. Horizontal swipes still scrub.

Use the crosshair next to the timeline to follow a moving detail. Click a distinctive feature such as a jacket emblem. Playback resumes if it was running. Lupia matches a small pattern locally and stops tracking on seeking, manual dragging or loss of the pattern. Fast motion, similar objects and occlusion can cause lost or incorrect matches. Click the crosshair again to stop following. Zoom and tracking affect viewing only. Exports and stills keep the full frame.

Press **A** at the start of a passage and **B** at the end, or click the **A–B** control twice. Video and audio repeat the selection during playback. Use the repeat button to stop looping without losing the selection. Click either timestamp to move that boundary to the playhead, or **×** to clear both. Selections last until you switch files.

For a local video in the desktop app, click the scissors to open the selection in the video editor. Adjust the cut if needed and save an MP4 copy. To capture a single frame, click the camera, then copy the image or save a PNG. The camera freezes the frame at the video's own resolution without the player controls, even if playback continues.

3GP (including 3GPP and 3G2), MPEG video (MPG, MPEG and MPE), AVI, WMV, Opus, AAC and AIFF use the device player where available. If playback fails, desktop Lupia can use a local FFmpeg installation for temporary previews up to 128 MiB. The web and desktop apps also include a local fallback for input files up to 64 MiB, with up to about 96 MiB of converted output. Each conversion stops after 90 seconds. Clip editing is unavailable for converted previews.

Playback speed ranges from 0.5× to 2×. Load local SRT or WebVTT subtitles up to 5 MiB. Additional tracks depend on the player. Desktop video editing requires FFmpeg and FFprobe with H.264 encoding. Cuts produce a new MP4. Masks stay fixed throughout the video. Keep the audio, mute it or replace it with a microphone recording up to 16 MiB.

## Print or create a PDF

Press ⌘P or Ctrl+P. Scroll through the preview, choose pages or enter a range. **Save as PDF** uses the displayed layout. Copies, duplex and grayscale are printer options. In email, include individual printable attachments or all of them. They follow the message in order. The page range applies to the combined output. Attachments inside attached messages require separate selection.

- Set defaults in **Settings → Printing**. Changes in the preview apply to this job. Choose paper, orientation, up to 16 items per sheet and custom margins. Mirrored duplex margins swap left and right on even sheets. The shaded guide only appears in preview. Crop marks require at least 5 mm of space.
- Original image size uses file metadata. Without measurements, Lupia estimates 96 dpi and caps the long edge at 14.8 cm. For precise labels, set the width in centimeters and choose 100% in any subsequent print dialog.
- Text, Markdown, HTML and email use a simplified A4 layout with selectable text. Tables repeat headers where possible. Printing CSV and TSV respects sorting and filters up to 90,000 cells. Video prints a still frame.
- On macOS and Linux, configured CUPS printers can print directly. Driver support determines available options. On macOS you can also choose the system dialog. Windows and Linux without CUPS use the system PDF viewer. Safari opens the PDF in another tab.

## Electronic invoices

Standalone UBL and CII invoices open in a readable view. Switch to XML for the source, up to 2 MiB. For ZUGFeRD and Factur-X PDFs, open **Invoice details** and save the original embedded XML. The reader handles UTF-8 CII and older ZUGFeRD 1.0 attachments up to 8 MiB, uncompressed or Flate-compressed. Compare the values with the visible PDF. Lupia does not validate XSD, Schematron, PDF/A or the agreement between XML and PDF.

Keep the original for accounting. A complete unchanged invoice retains the PDF bytes, including XML, metadata and attachments. Encrypted inputs use the decrypted version. Automatic OCR leaves this copy unchanged. Editing, splitting, merging, compressing or re-encrypting creates an ordinary PDF without invoice XML. Redaction hides invoice details and removes attachments from the output.

For a positive EUR balance with one clear transfer account, Lupia generates a SEPA QR code locally. Click to enlarge it and copy individual fields. For unstructured references, a registered desktop payment app can receive a link after you choose to open it. Verify the recipient and amount separately. See the [payment link test case](payto-iban.md).

## Digital signatures

A handwritten mark is an image. To sign a PDF copy cryptographically, open **More → Digital signatures** and use your own PKCS#12 certificate and private key. Save an unchanged signed PDF without export options to preserve its original contents.

Lupia checks signed bytes, later changes, certificate dates and embedded chains. Desktop builds compare the chain with local system roots. For this window you can also supply an independently verified public root certificate. A root embedded in a PDF alone cannot establish trust. Basic checks use the current time. They cannot establish identity, a trusted signing time or qualified status.

Compare a full fingerprint through an independent channel before confirming or rejecting it. Decisions are stored locally with the name and fingerprint. Review them under saved certificates. A change can mean a renewal. A copied drawing or a different name will not trigger a certificate comparison.

Embedded OCSP responses and direct full revocation lists are checked for applicability, signature and freshness. Missing evidence leaves the status unknown. For eligible chains, desktop users can request online evidence from the displayed service. See [Privacy](#privacy).

### European trust lists on desktop

Choose **Check locally** in the signature panel. On first use, download and verify the EU and national lists. Lupia caches them and checks their signatures and validity before use. Missing or partially processed lists are reported. Personal decisions and custom roots do not affect this check.

The bundled [pyHanko](https://github.com/MatthiasValvekens/pyHanko) module checks revisions, chains, revocation evidence, timestamps, service status, certificate type and QSCD information. Without a verified earlier time, it evaluates the signature at check time. Missing intermediates are not fetched automatically. Missing evidence can leave a result indeterminate. An ETSI XML report, where available, may contain personal certificate details.

This local technical check has no independent conformity assessment or qualified validation service status. It supports up to 32 signatures and 256 MiB including fetched evidence. The browser provides basic checks only.

## Desktop installation and updates

Choose the [latest installer](https://github.com/Rasalas/lupia/releases/latest) for macOS, Windows or Linux. Windows users should keep the same installer type when upgrading. Windows installers lack a publisher certificate. Public Mac downloads through 0.5.7 have an ad hoc signature and no Apple notarization. Your operating system may ask for confirmation.

In **Settings → File types**, change individual defaults or review a group and uncheck exceptions. **All file types** covers the associations available to Lupia on your system. It skips existing Lupia defaults, general plain text and scripts. **PDFs and images** also includes pictures that currently open in other apps.

On macOS 12 or later, use **Currently in Preview** to try Lupia for just the types that Apple Preview opens today. macOS may ask for confirmation for individual types. **Stop** cancels the remaining requests. Lupia remembers the previous app identifier locally after each successful change. **Previous apps** lets you switch back while Lupia is still the default and the previous app is available. These settings affect double-clicking files in Finder. Quick Look stays unchanged.

Linux needs an installed desktop entry. Windows opens the system default apps settings.

Under **Settings → Quick preview**, enable the Space key for Finder, File Explorer or GNOME Files. **Start at login** runs only the helper. Linux also offers a context menu entry for Nautilus and Dolphin. See [quick preview in a file manager](../integrations/README.md).

On macOS, **Settings → Quick preview → Resize window when zooming** makes a pinch or ⌘/Ctrl-scroll grow or shrink the Finder preview window for photos and videos. It stays on its current screen. Changing files restores the preferred window size. The main app and full screen always zoom within the window.

Under **Settings → General**, check for updates manually or change daily checks and background downloads independently. Beta releases are optional. Leaving the beta channel waits for a newer stable release. Quick preview skips automatic checks and downloads.

Once a version is ready, choose **Update now** to quit, install it and start Lupia again. Lupia first saves your drafts or asks about unsaved changes. Choose **Install when quitting** to keep working and install it the next time you quit. You can cancel this in Settings. Lupia verifies the package signature and signed version again right before installing. With the Windows setup file (`.exe`), installing on quit happens in the background. The MSI and some Linux packages ask for administrator rights. The web app updates on reload.

## Privacy

Files and OCR stay on the device. Desktop installers include OCR resources. The web app loads about 7 MB of recognition code and language data from its own host on first use. Current Chrome, Edge, Firefox and Safari are supported.

Local recovery is enabled by default. Drafts can retain unencrypted originals, recognized text and attachments. Browsing and automatic recognition alone do not create an edited draft. Turning recovery off deletes the saved session. Separately saved handwritten signatures remain. Lupia never writes passwords for documents or archives to disk. If you tick **Remember for this window and try on other files**, it is kept in memory until the window closes. Before asking for a password, Lupia tries the last three remembered ones on your device.

Reading positions, shortcuts and a date and checksum for once-daily code hints are stored locally. Disabling history limits the code reminder to the current session. Update checks and downloads contact GitHub. Trust list refreshes contact EU and national providers.

Only explicit online revocation checks contact the displayed certificate service. It sees your IP address. OCSP requests include a certificate serial number and issuer hashes. List downloads add no serial number. Some services use plain HTTP, which Lupia flags. Responses stay in window memory at most until expiration. Documents and private keys stay local.

## Shortcuts

On Windows and Linux use Ctrl for ⌘ and Alt for Option. Change supported shortcuts in **Settings → Keyboard shortcuts**.

| Keys | Action |
| --- | --- |
| ⌘, · ⌘O | Settings · Open |
| ← / → · Space | Browse files · Toggle focus view outside media playback |
| ⌘S · ⇧⌘S · ⌘P | Save · Save a copy · Print |
| ⌘F · ⌘G · ⇧⌘G | Find · Next result · Previous result |
| H · N · ⇧N | Highlight · Add note · Highlights and notes |
| ⇧⌘C | Select a region |
| ⌘Z · ⇧⌘Z | Undo · Redo |
| ⌘R · ⌘L · ⌘D | Rotate right · Rotate left · Duplicate |
| ⌘K · Return · Esc | Crop · Apply · Cancel |
| ⌘A · Delete | Select all pages · Delete selected pages or markup |
| ↑ / ↓ · ⇧↑ / ⇧↓ · ⌥↑ / ⌥↓ | Select pages · Extend selection · Move selection in the sidebar |
| ⌘+ · ⌘− · ⌘0 | Zoom in · Zoom out · Reset zoom |
| ⌥⌘S · ⇧⌘A | Toggle sidebar · Toggle markup toolbar |

Pinch or hold ⌘ or Ctrl while scrolling to zoom in PDFs, images, Markdown, text and SQL diagrams.
