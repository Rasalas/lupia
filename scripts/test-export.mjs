// Run after npm run build. All requests are fulfilled from dist, with no external server.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { unzipSync } from 'fflate'
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, degrees, rgb } from 'pdf-lib'
import { chromium, webkit } from 'playwright'

const textOf = (input) => execFileSync('pdftotext', ['-layout', '-', '-'], { input, encoding: 'utf8' })
const source = await PDFDocument.create()
for (let n = 1; n <= 3; n++) {
  const page = source.addPage([420, 540])
  page.drawText(`Rechnung 2026 / ${n}`, { x: 45, y: 465, size: 23 })
  if (n === 1) page.drawText('Anfang Geheimnis Ende', { x: 45, y: 440, size: 15 })
  page.drawRectangle({ x: 50, y: 390, width: 100, height: 15, color: rgb(1, 0, 0) })
  if (n === 1) page.drawText('Vertraulich', { x: 50, y: 390, size: 12 })
}
const pdf = { name: 'Rechnung.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) }

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({locale:'de-DE', viewport: { width: 1280, height: 840 } })
    const errors = []
    page.on('console', (m) => { if (m.type() === 'error') console.error(m.text()) })
    page.on('pageerror', (e) => errors.push(e))
    await page.route('http://localhost/**', (route) => {
      const file = new URL(route.request().url()).pathname.slice(1) || 'index.html'
      return route.fulfill({ path: resolve('dist', file) })
    })
    await page.goto('http://localhost/')
    const click = (text) => page.getByText(text, { exact: true }).click()
    const download = async (trigger) => {
      const [result] = await Promise.all([page.waitForEvent('download'), trigger()])
      return readFile(await result.path())
    }
    const submit = () => page.locator('.export-dialog button[type=submit]').click()
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.open-area button').first().click()])
    await chooser.setFiles(pdf)
    await page.waitForSelector('.viewer .textLayer span')
    const selectText = async (selector, word) => {
      await page.locator(selector).filter({ hasText: word }).first().evaluate((span, word) => {
        const node = span.firstChild
        const range = document.createRange()
        const i = node.textContent.indexOf(word)
        range.setStart(node, i)
        range.setEnd(node, i + word.length)
        getSelection().removeAllRanges()
        getSelection().addRange(range)
      }, word)
    }
    const maskWord = async (selector, word) => {
      await selectText(selector, word)
      await page.locator('.selection-actions').getByText('Schwärzen').click()
      await page.waitForSelector('.redaction-note')
      return download(() => page.keyboard.press('ControlOrMeta+s'))
    }
    await selectText('.viewer .textLayer span', 'Geheimnis')
    await page.locator('.selection-actions').getByText('Hervorheben').click()
    await page.keyboard.press('ControlOrMeta+z')
    const partial = textOf(await maskWord('.viewer .textLayer span', 'Geheimnis'))
    assert.match(partial, /Anfang\s+Ende/)
    assert.doesNotMatch(partial, /Geheimnis/)
    assert.match(partial, /Vertraulich/)
    await page.keyboard.press('ControlOrMeta+z')
    await page.waitForSelector('.redaction-note', { state: 'hidden' })
    await page.getByLabel('Bearbeiten', { exact: true }).click()
    await page.getByLabel('Bereich schwärzen').click()
    const box = await page.locator('.viewer .ann-layer').first().boundingBox()
    const move = (x, y) => page.mouse.move(box.x + x * box.width / 420, box.y + y * box.height / 540)
    await move(40, 128)
    await page.mouse.down()
    await move(165, 160)
    await page.mouse.up()
    await page.waitForSelector('.redaction-note')
    const copy = await download(() => page.keyboard.press('ControlOrMeta+s'))
    assert.match(textOf(copy), /Rechnung 2026/)
    assert.match(textOf(copy), /Anfang Geheimnis Ende/)
    assert.doesNotMatch(textOf(copy), /Vertraulich/)
    const masked = await PDFDocument.load(copy)
    assert.equal(masked.getPageCount(), 3)
    const images = masked.context.enumerateIndirectObjects().map(([, o]) => o)
      .filter((o) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
    assert.equal(images.length, 3)
    // Inspect the embedded image, not just how a viewer composites it with other content.
    const pixels = decodePDFRawStream(images[0]).decode()
    const width = images[0].dict.get(PDFName.of('Width')).asNumber()
    const pixel = (x, y) => {
      const offset = (Math.floor(y * width / 420) * width + Math.floor(x * width / 420)) * 3
      return Array.from(pixels.subarray(offset, offset + 3))
    }
    assert.deepEqual(pixel(130, 140), [0, 0, 0])
    assert.deepEqual(pixel(180, 140), [255, 255, 255])
    await page.locator('.thumb').nth(1).click({ modifiers: ['Shift'] })
    await click('Auswahl sichern')
    assert.equal(await page.locator('.export-dialog select').inputValue(), 'selected')
    await click('Einzel-PDFs')
    await page.getByLabel('Bilder komprimieren').check()
    const split = unzipSync(await download(submit))
    assert.deepEqual(Object.keys(split), ['Seite 1.pdf', 'Seite 2.pdf'])
    assert.match(textOf(split['Seite 1.pdf']), /Anfang Geheimnis Ende/)
    assert.doesNotMatch(textOf(split['Seite 1.pdf']), /Vertraulich/)
    assert.match(textOf(split['Seite 2.pdf']), /Rechnung 2026/)
    await page.locator('.thumb').first().click()
    await page.locator('.thumb').first().click({ button: 'right' })
    await click('Nach rechts drehen')
    await page.locator('.export-button').click()
    await page.locator('.export-dialog select').selectOption('selected')
    const turned = textOf(await download(submit))
    assert.match(turned, /Rechnung/)
    assert.doesNotMatch(turned, /Vertraulich/)
    await page.locator('.export-button').click()
    await page.getByLabel('Text außerhalb der Schwärzungen behalten').uncheck()
    assert.equal(textOf(await download(submit)).trim(), '')
    await page.locator('.export-button').click()
    await click('PNG-Bilder')
    await page.locator('.export-dialog select').selectOption('custom')
    await page.getByLabel('Seitenbereich').fill('1')
    const png = await download(submit)
    const rotated = await page.evaluate(async (data) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      const pixel = (x, y) => Array.from(ctx.getImageData(x * 3, y * 3, 1, 1).data)
      return [image.width, image.height, pixel(400, 130), pixel(400, 180)]
    }, png.toString('base64'))
    assert.deepEqual(rotated, [1620, 1260, [0, 0, 0, 255], [255, 255, 255, 255]])
    await page.keyboard.press('ControlOrMeta+z')
    await page.keyboard.press('ControlOrMeta+z')
    await page.waitForSelector('.redaction-note', { state: 'hidden' })
    await page.locator('.export-button').click()
    await page.getByLabel(/Mit Passwort schützen/).check()
    const password = page.getByLabel('Passwort', { exact: true })
    await password.fill('Grüße')
    await page.getByText(/Apple Vorschau kann/).waitFor()
    await click('Passwort erzeugen')
    const generated = await password.inputValue()
    assert.match(generated, /^[a-zA-Z0-9_-]{24}$/)
    assert.ok(await page.locator('.export-dialog button[type=submit]').isDisabled())
    await page.getByLabel('Passwort wiederholen').fill(generated)
    const locked = await download(submit)
    assert.ok(locked.includes('/AESV3'))
    // Re-open through the actual qpdf worker to verify interoperability with the import path.
    await page.reload()
    const reopen = (buffer=locked) => page.locator('input[type=file]').first().setInputFiles({ ...pdf, buffer })
    const home = () => page.getByLabel('Zur Startseite', { exact:true }).click()
    const prompt = page.locator('input[name=pdf-password]')
    const remember = page.getByLabel('Für dieses Fenster merken und bei anderen Dateien probieren')
    const visible = () => page.locator('.viewer .textLayer span').first().waitFor()
    const unlock = async (keep=false) => {
      await prompt.fill(generated)
      assert.equal(await remember.isChecked(),false)
      if (keep) await remember.check()
      await click('Öffnen')
      await visible()
    }
    await reopen()
    await prompt.fill('wrong')
    await remember.check()
    await click('Öffnen')
    await page.locator('#password-error').waitFor()
    await unlock()
    await home()
    await reopen()
    await unlock(true)
    await home()
    // A different file opens with the remembered password, too.
    await reopen(Buffer.concat([locked, Buffer.from('\n')]))
    await visible()
    await home()
    const zipped = mkdtempSync(join(tmpdir(), 'lupia-zip-'))
    writeFileSync(join(zipped, 'brief.txt'), 'gleiches Passwort')
    execFileSync('zip', ['-qP', generated, 'Post.zip', 'brief.txt'], { cwd: zipped })
    await page.locator('input[type=file]').first().setInputFiles(join(zipped, 'Post.zip'))
    await page.getByRole('button', { name: /brief\.txt.*öffnen/ }).click()
    await page.getByText('gleiches Passwort').waitFor()
    rmSync(zipped, { recursive: true })
    await home()
    await reopen()
    await visible()
    await home()
    await page.getByRole('button',{name:'Einstellungen',exact:true}).click()
    await click('Gemerkte Passwörter vergessen')
    await page.keyboard.press('Escape')
    await reopen()
    await unlock(true)
    await page.keyboard.press('ControlOrMeta+r')
    await page.waitForTimeout(600)
    const hasDecryptedDraft = await page.evaluate(() => new Promise((resolve,reject) => {
      const open = indexedDB.open('vorschau-web')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const request = db.transaction('session').objectStore('session').get('current')
        request.onsuccess = () => {
          const first = request.result
          resolve([first,...first?.others ?? []].some(doc => Object.values(doc?.sources ?? {}).some(s => s.encrypted)))
          db.close()
        }
      }
    }))
    assert.equal(hasDecryptedDraft,false)
    await page.reload()
    await reopen()
    await unlock()
    console.log(engine.name(),'PDF passwords: opt-in, exact file, forget, no plaintext draft, reset on reload')
    assert.equal(await page.locator('.thumb').count(), 3)
    await page.locator('.export-button').click()
    await click('Einzel-PDFs')
    await page.locator('.export-dialog select').selectOption('custom')
    await page.getByLabel('Seitenbereich').fill('1, 3')
    const parts = unzipSync(await download(submit))
    assert.deepEqual(Object.keys(parts), ['Seite 1.pdf', 'Seite 3.pdf'])
    for (const data of Object.values(parts)) assert.equal((await PDFDocument.load(data)).getPageCount(), 1)
    // A real scan. Exercise the app's local OCR, then reopen the invisible text
    // it wrote to PDF and redact a second word from the embedded layer.
    const scan = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 1600
      canvas.height = 600
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = 'black'
      ctx.font = '56px Arial'
      ctx.fillText('Rechnung Dezember Geheimnis Betrag', 80, 150)
      ctx.fillText('Vielen Dank für Ihren Auftrag', 80, 280)
      ctx.fillText('Lieferung erfolgt wie vereinbart', 80, 410)
      return canvas.toDataURL().split(',')[1]
    })
    await page.reload()
    await page.locator('input[type=file]').first().setInputFiles({ name: 'Scan.png', mimeType: 'image/png', buffer: Buffer.from(scan, 'base64') })
    const first = await page.locator('.ocr-layer span').filter({ hasText: 'Rechnung' }).first().boundingBox()
    const last = await page.locator('.ocr-layer span').filter({ hasText: 'Dezember' }).first().boundingBox()
    await page.mouse.move(first.x + 1, first.y + first.height / 2)
    await page.mouse.down()
    await page.mouse.move(last.x + last.width - 1, last.y + last.height / 2, { steps: 12 })
    await page.mouse.up()
    assert.match(await page.evaluate(() => getSelection().toString()), /Rechnung\s+Dezember/)
    await page.getByLabel('Text kopieren').waitFor()
    await page.evaluate(() => getSelection().removeAllRanges())
    const recognized = await maskWord('.ocr-layer span', 'Geheimnis')
    assert.match(textOf(recognized), /Rechnung\s+Dezember\s+Betrag/)
    assert.doesNotMatch(textOf(recognized), /Geheimnis/)
    await page.reload()
    await page.locator('input[type=file]').first().setInputFiles({ ...pdf, buffer: recognized })
    const twice = await maskWord('.textLayer:not(.ocr-layer) span', 'Dezember')
    assert.match(textOf(twice), /Rechnung\s+Betrag/)
    assert.doesNotMatch(textOf(twice), /Geheimnis|Dezember/)
    // A nonzero crop origin and a rotation already present in the input PDF.
    const cropped = await PDFDocument.create()
    const original = cropped.addPage([600, 800])
    original.drawText('Rechnung Geheimnis Dezember', { x: 120, y: 680, size: 18 })
    original.drawText('Beschnitten', { x: 10, y: 25, size: 12 })
    original.setCropBox(80, 460, 450, 300)
    original.setRotation(degrees(90))
    await page.reload()
    await page.locator('input[type=file]').first().setInputFiles({ ...pdf, buffer: Buffer.from(await cropped.save()) })
    const rotatedText = textOf(await maskWord('.viewer .textLayer span', 'Geheimnis'))
    assert.match(rotatedText, /Rechnung\s+Dezember/)
    assert.doesNotMatch(rotatedText, /Geheimnis|Beschnitten/)
    assert.deepEqual(errors, [])
    console.log(`${engine.name()} – text and scan redaction, encryption and split export passed`)
  } finally {
    await browser.close()
  }
}
