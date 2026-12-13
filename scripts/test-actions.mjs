// Local, disposable files only. Requires OpenSSL and pdfsig (Poppler).
import { chromium, webkit } from 'playwright'
import { zipSync, strToU8 } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import QRCode from 'qrcode'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const doc = await PDFDocument.create()
for (let i = 1; i <= 5; i++) doc.addPage().drawText('Beispiel ' + i)
const pdf = { name: 'Test.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
const qr = { name: 'Code.png', mimeType: 'image/png', buffer: await QRCode.toBuffer('https://example.com/test', { width: 420 }) }
const epub = { name: 'Buch.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(zipSync({
  'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="Book/contents.opf"/></rootfiles></container>'),
  'Book/contents.opf': strToU8('<package><metadata><title>Lesebuch</title></metadata><manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>'),
  'Book/a.xhtml': strToU8('<html><body><h1>Anfang</h1><a href="b.xhtml">Folgen</a><script>alert(1)</script><img src="pic.png"/></body></html>'),
  'Book/pic.png': qr.buffer,
  'Book/b.xhtml': strToU8('<html><body><h1>Schluss</h1><p>Text</p></body></html>'),
})) }
const cwd = mkdtempSync(resolve(tmpdir(), 'preview-actions-'))
try {
  const openssl = (args) => execFileSync('openssl', args, { cwd, stdio: 'pipe' })
  openssl(['req', '-x509', '-newkey', 'rsa:2048', '-keyout', 'key.pem', '-out', 'crt.pem', '-nodes', '-days', '1', '-subj', '/CN=Local Preview Test'])
  openssl(['pkcs12', '-export', '-out', 'test.p12', '-inkey', 'key.pem', '-in', 'crt.pem', '-passout', 'pass:demo'])
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1260, height: 800 } })
      const errors = []
      page.on('pageerror', (err) => errors.push(err))
      page.setDefaultTimeout(10000)
      await page.route('http://localhost/**', (route) => route.fulfill({ path: resolve('dist', new URL(route.request().url()).pathname.slice(1) || 'index.html') }))
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', { value: { write: async ([item]) => {
          const image = await createImageBitmap(await item.getType('image/png'))
          window.copied = [image.width, image.height]
        } } })
      })
      const open = async (file) => {
        await page.goto('http://localhost/')
        await page.locator('input[type=file]').first().setInputFiles(file)
        await page.locator('.viewer-page:not(.is-loading)').first().waitFor()
      }
      const menu = async (label) => {
        await page.getByLabel('Mehr', { exact: true }).click()
        await page.getByRole('menuitem', { name: label }).click()
      }
      await page.goto('http://localhost/')
      await page.locator('.empty footer button').click()
      await page.locator('dialog.about[open]').waitFor()
      await page.mouse.click(10,10)
      await page.locator('dialog.about').waitFor({ state: 'hidden' })
      await page.route('https://api.github.com/repos/Rasalas/pdf-preview/releases/latest', (route) =>
        route.fulfill({ json: { tag_name: 'v99.1.0' }, headers: { 'Access-Control-Allow-Origin': '*' } }))
      await page.locator('.empty footer button').click()
      await page.getByText('Nach Updates suchen').click()
      await page.getByText(/99.1.0 ist verfügbar/).waitFor()
      await page.keyboard.press('Escape')
      const input = page.locator('input[type=file]').first()
      await input.setInputFiles(epub)
      await page.locator('.book-content h1').waitFor()
      await page.waitForFunction(() => document.querySelector('.book-content img')?.naturalWidth === 420)
      assert.equal(await page.locator('.book-content script').count(),0)
      await page.getByText('Folgen').click()
      await page.getByRole('heading', { name: 'Schluss' }).waitFor()
      await page.reload()
      await input.setInputFiles(epub)
      await page.getByRole('heading', { name: 'Schluss' }).waitFor()
      await open(qr)
      await page.locator('.qr-codes > button').click()
      await page.getByText('https://example.com/test').waitFor()
      await menu('Bild kopieren')
      await page.waitForFunction(() => window.copied)
      assert.deepEqual(await page.evaluate(() => window.copied), [420, 420])
      await page.keyboard.press('ControlOrMeta+p')
      await page.locator('dialog.print-layout[open]').waitFor()
      await page.getByRole('button', { name: 'Breite in cm' }).click()
      await page.getByLabel('Breite (cm)').fill('14')
      const [proof] = await Promise.all([page.waitForEvent('download'), page.getByText('Als PDF sichern …').click()])
      const proofPdf = await PDFDocument.load(readFileSync(await proof.path()))
      assert.equal(proofPdf.getPageCount(), 1)
      assert.ok(Math.abs(proofPdf.getPage(0).getWidth()-595.28) < 0.1)
      await page.reload()
      await input.setInputFiles(Array.from({ length: 7 }, (_,i) => ({...qr, name: i + '.png'})))
      await page.locator('.viewer-page').first().waitFor()
      await page.keyboard.press('ControlOrMeta+p')
      await page.locator('.print-count').getByText('4', { exact: true }).click()
      await page.getByLabel('Schnittmarken').check()
      const [grid] = await Promise.all([page.waitForEvent('download'), page.getByText('Als PDF sichern …').click()])
      assert.equal((await PDFDocument.load(readFileSync(await grid.path()))).getPageCount(),2)
      await open(pdf)
      await menu('Bereich kopieren')
      const box = await page.locator('.area-copy').boundingBox()
      await page.mouse.move(box.x + 50, box.y + 40)
      await page.mouse.down()
      await page.mouse.move(box.x + 175, box.y + 144, { steps: 4 })
      await page.mouse.up()
      await page.locator('.area-frame button').click()
      await page.waitForFunction(() => window.copied)
      const [w, h] = await page.evaluate(() => window.copied)
      assert.ok(w > 100 && w < 380 && h < w)
      await page.locator('.viewer').evaluate((el) => { el.scrollTop = 2650 })
      await page.waitForFunction(() => document.querySelectorAll('.viewer-page')[2].querySelector('canvas').width > 0)
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      await open(pdf)
      await page.waitForFunction(() => document.querySelector('.viewer').scrollTop > 2400)
      const top = await page.locator('.viewer').evaluate((el) => el.scrollTop)
      assert.ok(Math.abs(top - 2614) < 10, 'Position ' + top)
      await menu('Tastenkürzel')
      const shortcut = page.locator('.shortcuts input[aria-label="Hervorheben"]')
      await shortcut.press('d')
      await page.getByText(/Bereits belegt/).waitFor()
      await shortcut.press('j')
      await page.locator('dialog.shortcuts .is-primary').click()
      await page.keyboard.press('j')
      await page.locator('.viewer.tool-highlight').waitFor()
      await page.getByLabel('Farbe #7ee36a').click()
      assert.equal(await page.locator('.viewer').evaluate((el) => el.style.getPropertyValue('--marker')), '#7ee36a')
      await page.keyboard.press('v')
      await page.locator('.viewer.tool-select').waitFor()
      const text = page.locator('.viewer .textLayer span').filter({ hasText: 'Beispiel 3' }).first()
      await text.scrollIntoViewIfNeeded()
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      await text.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el.firstChild)
        getSelection().removeAllRanges()
        getSelection().addRange(range)
      })
      await page.getByText('Notiz', { exact: true }).click()
      await page.getByLabel('Notiz', { exact: true }).fill('Notiz zum Test')
      await page.getByText('Übernehmen', { exact: true }).click()
      const [marked] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('ControlOrMeta+s')])
      await open({ ...pdf, buffer: readFileSync(await marked.path()) })
      await page.getByLabel('Markierungen und Notizen').click()
      await page.getByText('Notiz zum Test').waitFor()
      assert.match(await page.locator('.highlights-panel blockquote').textContent(), /Beispiel 3/)
      await open(pdf)
      await menu('Digitale Signaturen')
      await page.locator('input[name=certificate]').setInputFiles(resolve(cwd, 'test.p12'))
      await page.locator('input[name=password]').fill('demo')
      const [dl] = await Promise.all([page.waitForEvent('download'), page.getByText('Signierte Kopie sichern …').click()])
      const file = await dl.path()
      const report = execFileSync('pdfsig', ['-nocert', file], { encoding: 'utf8' })
      assert.match(report, /Signature is Valid/)
      const signed = readFileSync(file)
      await open({ ...pdf, buffer: signed })
      await page.getByLabel('Digitale Signaturen prüfen').click()
      await page.getByText(/Local Preview Test · Signierte Daten unverändert/).waitFor()
      const changed = Buffer.from(signed)
      changed[7] = changed[7] === 55 ? 54 : 55
      await open({ ...pdf, buffer: changed })
      await page.getByLabel('Digitale Signaturen prüfen').click()
      await page.getByText(/ungültig|stimmt nicht/).waitFor()
      assert.deepEqual(errors, [])
      console.log(engine.name(), 'dialogs, updates, EPUB, QR, copy, print, resume, shortcuts, notes, signed PDF, independent pdfsig check and tamper detection passed')
    } finally { await browser.close() }
  }
} finally { rmSync(cwd, { force: true, recursive: true }) }
