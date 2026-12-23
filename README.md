<img src="assets/icon.svg" width="64" height="64" alt="">

# Lupia

Open a folder, browse its files and edit PDFs right where you read them. Lupia runs on macOS, Windows, Linux and in your browser. Your files stay on your device. No account required.

**[Open Lupia in your browser](https://rasalas.github.io/lupia/)** · [Download the desktop app](https://github.com/Rasalas/lupia/releases/latest) · [Watch the demo](docs/media/demo.mp4) · [Release notes](https://github.com/Rasalas/lupia/releases)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/dark.png">
  <img src="docs/media/hero.png" alt="A four-page quote in Lupia with a highlighted heading, an approval note, an arrow and a signature.">
</picture>

## Try it

Drop a file into the window, paste an image or open a folder. Use **←** and **→** to move between files. In a PDF, switch from **Files** to **Pages** to rearrange pages without changing the order of files in the folder.

The [examples](examples) follow a fictional trip to a lake. [Start here](examples/00%20Start%20here.md) for a tour, or try one of these tasks.

| Open | What you can do |
| --- | --- |
| [A three-page scan](examples/22%20Scan%20mit%20drei%20Seiten.pdf) | Let Lupia recognize the text, search for “Bootshaus” and add a note to the result. |
| [An email with attachments](examples/20b%20Postmappe.eml) | Open the attached message, read its PDF and choose which attachments to print. |
| [Weather observations](examples/12%20Messwerte.csv) | Sort by temperature and filter for clear skies. |
| [A sample invoice](examples/02%20Rechnung%20mit%20XML.pdf) | Compare the PDF with its embedded invoice data and extract the original XML. |

## What else can I open?

- **PDFs and scans** — Combine files, rotate pages, fill forms, highlight text, redact content and sign copies. Text recognition runs locally in English and German.
- **Photos and images** — Straighten a horizon, crop a photo, copy a region or print a label at its original size. Inspect QR codes and barcodes before opening a link.
- **Design files** — View the saved composite in PSD, PSB and PSDT files, or read the embedded PDF in compatible Illustrator AI and AIT files. Lupia labels embedded previews from Affinity (AF, AFFINITY, AFPHOTO, AFDESIGN, AFPUB), CorelDRAW (CDR, CDT), InDesign (INDD, INDT, IDML), EPS, XD, Krita and OpenRaster. Previews depend on what the author saved and can be smaller or omit pages. Edits export as copies. Design files are limited to 160 MiB.
- **Color palettes** — Browse Adobe ASE and ACO swatches and copy screen colors as hex values. Print colors are approximated without a press profile.
- **Books, documents and slides** — Read EPUB, Markdown, DOCX, ODT, RTF, RTFD with attachments, DjVu and CBZ/CBR comics. Present PDF, PPTX and ODP files. Office previews simplify the original layout.
- **Data and code** — Browse spreadsheets, inspect SQL and SQLite relationships and switch between rendered content and source code for Markdown or HTML.
- **Media and 3D models** — Bookmark a recording, step through a video frame by frame or rotate a 3MF or STEP model.
- **Maps and drawings** — Follow GPX, KML and GeoJSON routes offline, inspect an elevation profile or explore layers and layouts in DWG and DXF drawings.
- **File inspection** — Try out fonts, open files inside archives or extract them, check package signatures on desktop and inspect file headers, embedded images or raw bytes for unfamiliar files.

[User guide and shortcuts](docs/guide.md) · [Screenshots](docs/screenshots.md) · [File manager integrations](integrations/README.md)

## Saving and privacy

On desktop, **Save** can update the original. Choose **Save a copy** to keep it. The browser downloads a copy. To remove sensitive information, use **Redact**. Cropping only hides content. [Check the exported copy](docs/guide.md#redaction) before sharing it.

Local recovery is on by default. Drafts can contain **unencrypted originals**, including content you later redact. You can turn recovery off in **Settings → General**. The [privacy guide](docs/guide.md#privacy) explains local storage and network requests.

## Desktop updates

The desktop app checks GitHub daily and downloads signed updates in the background. You choose when to install them. [Update settings and installation details](docs/guide.md#desktop-installation-and-updates) explain how to change this behavior.

## Development

```sh
npm ci
npm run dev
```

See the [development guide](docs/development.md) for tests, desktop builds and releases.

## License

[MIT](LICENSE) © Torben Buck · [Third-party software and licenses](docs/development.md#third-party-software)
