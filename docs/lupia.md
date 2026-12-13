# Migration from PDF Preview to Lupia

The app has used **Lupia** in both English and German since 0.5.2. The name evokes a magnifying glass and covers formats beyond PDF.

- Keep the application ID `de.tbuck.pdfpreview` so existing installations can retain settings, reading positions and drafts.
- Use the [Lupia repository](https://github.com/Rasalas/lupia) and [web app](https://rasalas.github.io/lupia/). Leave the old repository name available for GitHub redirects and update checks in older versions.
- When testing an upgrade from 0.5.1, check that only one installation appears and **Open with** still works. Previously published packages retain their original names.
