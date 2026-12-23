// Run after a production build. Optional arguments are paths to additional samples.
import { chromium, webkit } from 'playwright'
import { basename, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { crc32 } from 'node:zlib'
import { zipSync, unzipSync, gzipSync } from 'fflate'
import initSqlJs from 'sql.js'
import { CadDocument, DxfWriter, DwgWriter, Layer, Line, Spline, ACadVersion, XYZ } from '@node-projects/acad-ts'

// Akte/notiz.txt is encrypted with "geheim", offen.txt is not.
const LOCKED_ZIP =
  'UEsDBAoACQAAAPNdl10/RxfWFwAAAAsAAAAOAAAAQWt0ZS9ub3Rpei50eHRPfzxfho1W4JT5IwyU2S7LGAK/dgmJrFBLBwg/RxfWFwAAAAsAAABQSwMECgAAAAAA812XXS/My' +
  'w0JAAAACQAAAAkAAABvZmZlbi50eHRvcGVuIG5vdGVQSwECHgMKAAkAAADzXZddP0cX1hcAAAALAAAADgAAAAAAAAABAAAApIEAAAAAQWt0ZS9ub3Rpei50eHRQSwECHgMKAAAAAADzXZddL8zLDQkAAAAJAAAACQAAAAAAAAABAAAApIFTAAAAb2ZmZW4udHh0UEsFBgAAAAACAAIAcwAAAIMAAAAAAA=='

/** A RAR 4 archive with uncompressed files. */
function storedRar(files) {
  const block = (type, flags, fields) => {
    const head = Buffer.concat([Buffer.from([0, 0, type, 0, 0, 0, 0]), fields])
    head.writeUInt16LE(flags, 3)
    head.writeUInt16LE(head.length, 5)
    head.writeUInt16LE(crc32(head.subarray(2)) & 0xffff, 0)
    return head
  }
  const parts = [Buffer.from('Rar!\x1a\x07\0', 'latin1'), block(0x73, 0, Buffer.alloc(6))]
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text)
    const fields = Buffer.alloc(25)
    fields.writeUInt32LE(data.length, 0)
    fields.writeUInt32LE(data.length, 4)
    fields[8] = 3
    fields.writeUInt32LE(crc32(data), 9)
    fields[17] = 20
    fields[18] = 0x30
    fields.writeUInt16LE(name.length, 19)
    fields.writeUInt32LE(0o100644, 21)
    parts.push(block(0x74, 0x8000, Buffer.concat([fields, Buffer.from(name)])), data)
  }
  return Buffer.concat([...parts, block(0x7b, 0x4000, Buffer.alloc(0))])
}

// A non-square line is enough to catch missing coordinates in production builds.
const doc = new CadDocument()
doc.header.version = ACadVersion.AC1032
doc.header.codePage = 'ANSI_1252'
const line = new Line()
line.startPoint = new XYZ(0, 0, 0)
line.endPoint = new XYZ(70, 50, 0)
doc.modelSpace.entities.add(line)
const extra = new Layer('Route')
doc.layers.add(extra)
const route = new Line()
route.startPoint = new XYZ(0, 50, 0)
route.endPoint = new XYZ(70, 0, 0)
route.layer = extra
doc.modelSpace.entities.add(route)
const dxf = new Uint8Array(1024 * 1024)
new DxfWriter(dxf, doc).write()

const plan = new CadDocument()
plan.header.version = ACadVersion.AC1032
plan.header.codePage = 'ANSI_1252'
const spline = new Spline()
spline.controlPoints.push(new XYZ(1, 1, 0), new XYZ(10, 36, 0), new XYZ(30, 40, 0), new XYZ(58, 15, 0))
spline.knots.push(0, 0, 0, 0, 1, 1, 1, 1)
plan.modelSpace.entities.add(spline)
const border = new Line()
border.endPoint = new XYZ(70, 0, 0)
plan.paperSpace.entities.add(border)
const plans = new Uint8Array(1024 * 1024)
new DxfWriter(plans, plan).write()

const sql = await initSqlJs()
const db = new sql.Database()
db.run(
  "CREATE TABLE sites(id INTEGER PRIMARY KEY); CREATE TABLE visits(site INTEGER REFERENCES sites(id), label TEXT, password TEXT); INSERT INTO visits VALUES(1, 'Mondsee', 'hidden-value')",
)
const png = readFileSync('examples/04 QR-Code.png')
const fixtures = [
  ['layouts.dxf', plans.slice(0, plans.indexOf(0)), '.viewer-page:not(.is-loading) canvas'],
  ['drawing.dxf', dxf.slice(0, dxf.indexOf(0)), '.viewer-page:not(.is-loading) canvas'],
  ['drawing.dwg', new Uint8Array(DwgWriter.writeToBuffer(doc)), '.viewer-page:not(.is-loading) canvas'],
  ['broken.db', 'missing header', '.binary-info'],
  ['broken.jxl', 'missing header', '.binary-info'],
  ['notes.rtf', String.raw`{\rtf1\ansi Hello {\b World}\par Gr\'fc\'dfe}`, '.rich-text'],
  ['sample.ttf', readFileSync('node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf'), '.font-preview textarea'],
  [
    'route.gpx',
    '<gpx><trk><trkseg><trkpt lat="47" lon="13"><ele>310</ele></trkpt><trkpt lat="48" lon="14"><ele>460</ele></trkpt></trkseg></trk></gpx>',
    '.map-preview footer svg',
  ],
  [
    'point.kml',
    '<kml><Placemark><Point><coordinates>13,47</coordinates></Point></Placemark></kml>',
    '.map-preview canvas',
  ],
  ['point.geojson', '{"type":"Point","coordinates":[10,52]}', '.map-preview canvas'],
  ['places.sqlite', db.export(), '.schema-node'],
  ['pages.cbz', zipSync({ 'page10.png': png, 'page2.png': png }), '.page-art img'],
  [
    'cube.step',
    readFileSync('node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp'),
    '.model-controls',
  ],
  ['text.gz', gzipSync(Buffer.from('compressed data')), '.zip-entry'],
  ['file.bin', Buffer.concat([Buffer.alloc(10), png]), '.binary-actions'],
  [
    'package.apk',
    zipSync({ 'AndroidManifest.xml': Buffer.from('test'), 'META-INF/DATA.RSA': png }),
    '.binary-info',
  ],
  ...[
    ['67 Abendrunde.gpx', '.map-preview footer svg'],
    ['68 Feldnotizen.rtf', '.rich-text'],
    ['69 Messungen.sqlite', '.schema-node'],
    ['70 Abendrunde.tar.gz', '.archive-filter'],
    ['71 Lichtwechsel.cbz', '.page-art img'],
  ].map(([name, selector]) => [name, readFileSync(resolve('examples', name)), selector]),
  ...process.argv
    .slice(2)
    .map((path) => [
      basename(path),
      readFileSync(path),
      /\.(?:tar|gz|bz2|xz|tgz)$/.test(path)
        ? '.zip-entry'
        : path.endsWith('.cbr')
          ? '.page-art img'
          : path.endsWith('.djvu')
            ? '.page-art canvas'
            : /\.(woff2?|otf)$/.test(path)
              ? '.font-preview textarea'
              : '.viewer-page:not(.is-loading) canvas',
    ]),
]
db.close()
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 920, height: 690 } })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 160))
    })
    await page.route('http://localhost/**', (r) =>
      r.fulfill({ path: resolve('dist', new URL(r.request().url()).pathname.slice(1) || 'index.html') }),
    )
    for (const [name, buffer, selector] of fixtures) {
      if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) continue
      errors.length = 0
      await page.goto('http://localhost/')
      await page
        .locator('input[type=file]')
        .first()
        .setInputFiles({ name, buffer: Buffer.from(buffer), mimeType: 'application/octet-stream' })
      try {
        const element = page.locator(selector).first()
        await element.waitFor()
        if (/\.(dwg|dxf)$/.test(name)) {
          const ink = await element.evaluate((c) => {
            const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
            let count = 0
            for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 16 && pixels[i] < 220) count++
            return count
          })
          assert.ok(ink > 30, 'No visible linework')
          if (name === 'layouts.dxf') assert.equal(await page.locator('.viewer-page').count(), 2)
          if (name === 'drawing.dxf') {
            await page.locator('.drawing-layers').click()
            await page.getByRole('checkbox', { name: 'Route' }).uncheck()
            await page.locator('.drawing-dialog .is-primary').click()
            await page.locator('.drawing-layers').filter({ hasText: '1/2' }).waitFor()
            await page.waitForFunction((ink) => {
              const c = document.querySelector('.viewer-page:not(.is-loading) canvas')
              if (!c) return false
              const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
              let n = 0
              for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 16 && pixels[i] < 220) n++
              return n > 30 && n < ink * 0.75
            }, ink)
          }
        }
        if (name === 'notes.rtf') assert.match(await element.innerText(), /World\s+Grüße/)
        if (name === 'places.sqlite') {
          await page.locator('.table-tabs button').filter({ hasText: 'visits' }).click()
          await page.getByText('Mondsee', { exact: true }).first().waitFor()
          assert.doesNotMatch(await page.innerText('body'), /hidden-value/)
        }
        if (name === 'pages.cbz') {
          assert.equal(await element.getAttribute('alt'), 'page2.png')
          await page.locator('.paged-book .table-tools button').nth(1).click()
          await page.locator('img[alt="page10.png"]').waitFor()
        }
        if (name === '70 Abendrunde.tar.gz') {
          await element.fill('Feldnotizen')
          assert.equal(await page.locator('.zip-entry').count(), 1)
          await page.getByRole('button', { name: 'Open 68 Feldnotizen.rtf' }).click()
          await page.locator('.rich-text').waitFor()
          await page.getByRole('button', { name: 'Back to 70 Abendrunde.tar.gz' }).click()
          assert.equal(await element.inputValue(), 'Feldnotizen')
        }
        if (name === '67 Abendrunde.gpx') {
          await element.hover()
          await page.locator('.map-preview footer strong').waitFor()
        }
        if (name === 'file.bin') {
          await page.getByRole('button', { name: 'Hex' }).click()
          await page.locator('.binary-info pre').waitFor()
          await page.locator('.binary-info summary').click()
          await page.waitForFunction(() => document.querySelector('.binary-info img')?.naturalWidth > 0)
        }
        if (name === 'package.apk') {
          assert.match(await element.innerText(), /Signature data found/)
          await page.locator('summary').last().click()
          await page.getByText('AndroidManifest.xml', { exact: true }).waitFor()
        }
        if (name === 'text.gz') assert.match(await page.innerText('body'), /compressed data/)
        assert.deepEqual(errors, [])
        console.log(engine.name(), name, 'ok')
      } catch (e) {
        console.error(
          engine.name(),
          name,
          'FAIL',
          e.message.slice(0, 170),
          errors.slice(0, 3),
          (await page.innerText('body')).slice(-160),
        )
        process.exitCode = 1
      }
    }
    if (!process.env.ONLY || /archive/.test(process.env.ONLY)) {
      errors.length = 0
      const inner = zipSync({ 'tief.txt': Buffer.from('nested text') })
      const archive = Buffer.from(
        zipSync({
          'Fotos/Übung 1.png': png,
          'Fotos/zwei.png': png,
          '__MACOSX/Fotos/._zwei.png': Buffer.from('x'),
          'liste.csv': Buffer.from('a,b\n1,2'),
          'innen.zip': inner,
          'Plan.pdf': readFileSync('examples/01 Mondsee Querformat.pdf'),
        }),
      )
      // Finder writes UTF-8 names without the matching flag.
      for (let i = 0; i < archive.length - 10; i++) {
        const header = archive.readUInt32LE(i)
        if (header === 0x04034b50) archive.writeUInt16LE(0, i + 6)
        if (header === 0x02014b50) archive.writeUInt16LE(0, i + 8)
      }
      await page.goto('http://localhost/')
      await page
        .locator('input[type=file]')
        .first()
        .setInputFiles({ name: 'Archiv.zip', buffer: archive, mimeType: 'application/zip' })
      const back = (name) => page.getByRole('button', { name: 'Back to ' + name }).click()
      await page.getByRole('button', { name: 'Open Fotos/Übung 1.png' }).click()
      await page.locator('.viewer-page:not(.is-loading) canvas').first().waitFor()
      await page.keyboard.press('ArrowRight')
      await page.locator('.title-input[title="zwei.png"]').waitFor()
      await back('Archiv.zip')
      assert.equal(await page.locator('.zip-entry').count(), 5)
      await page.getByRole('button', { name: 'Open innen.zip' }).click()
      await page.getByRole('button', { name: 'Open tief.txt' }).click()
      await page.getByText('nested text').waitFor()
      await back('innen.zip')
      await back('Archiv.zip')
      // A PDF inside an archive gets the usual view and print dialog.
      await page.getByRole('button', { name: 'Open Plan.pdf' }).click()
      await page.locator('.viewer-page:not(.is-loading) canvas').first().waitFor()
      await page.keyboard.press('Meta+p')
      const print = page.getByRole('dialog', { name: 'Print preview' })
      await print.locator('canvas:visible').first().waitFor()
      await page.keyboard.press('Escape')
      await print.waitFor({ state: 'detached' })
      await back('Archiv.zip')
      const saved = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Save liste.csv' }).click()
      assert.equal(readFileSync(await (await saved).path(), 'utf8'), 'a,b\n1,2')
      assert.deepEqual(errors, [])
      console.log(engine.name(), 'archive navigation ok')

      const locked = { name: 'Akte.zip', buffer: Buffer.from(LOCKED_ZIP, 'base64'), mimeType: 'application/zip' }
      const dialog = page.locator('dialog.password')
      const open = async () => {
        await page.goto('http://localhost/')
        await page.locator('input[type=file]').first().setInputFiles(locked)
        await page.getByRole('button', { name: 'Open offen.txt' }).waitFor()
      }
      const entry = page.getByRole('button', { name: 'Open Akte/notiz.txt' })
      const input = dialog.locator('input:not([type=checkbox])')
      await open()
      await entry.click()
      await input.fill('falsch')
      await input.press('Enter')
      await dialog.locator('[role=alert]').waitFor()
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      assert.equal(await page.locator('.zip-entry').count(), 2)
      await entry.click()
      await input.fill('geheim')
      await dialog.locator('input[type=checkbox]').check()
      await input.press('Enter')
      await page.getByText('secret note').waitFor()
      await dialog.waitFor({ state: 'detached' })
      await back('Akte.zip')
      // Opening the same archive again uses the password remembered for this window.
      await page.locator('input[type=file]').first().setInputFiles({ ...locked, name: 'Kopie.zip' })
      await page.getByRole('heading', { name: 'Kopie.zip' }).waitFor()
      await entry.click()
      await page.getByText('secret note').waitFor()
      // Other archives try it silently. If it does not fit, the first prompt shows no error.
      const other = mkdtempSync(join(tmpdir(), 'lupia-zip-'))
      writeFileSync(join(other, 'brief.txt'), 'another note')
      for (const [name, password] of [['Gleich.zip', 'geheim'], ['Fremd.zip', 'anders']]) {
        execFileSync('zip', ['-qP', password, name, 'brief.txt'], { cwd: other })
        await page.locator('input[type=file]').first().setInputFiles(join(other, name))
        await page.getByRole('heading', { name }).waitFor()
        await page.getByRole('button', { name: 'Open brief.txt' }).click()
        if (password === 'anders') {
          await input.waitFor()
          assert.equal(await dialog.locator('[role=alert]').count(), 0)
          await input.fill(password)
          await input.press('Enter')
        }
        await page.getByText('another note').waitFor()
        await dialog.waitFor({ state: 'detached' })
        await back(name)
      }
      rmSync(other, { recursive: true })
      // A new window asks again.
      await open()
      await entry.click()
      await input.waitFor()
      assert.deepEqual(errors, [])
      console.log(engine.name(), 'archive passwords ok')

      // The desktop app receives RAR contents as a plain ZIP, together with the chosen entry.
      const desktop = await browser.newPage({ locale: 'en-US' })
      desktop.setDefaultTimeout(10000)
      await desktop.route('http://localhost/**', (r) =>
        r.fulfill({ path: resolve('dist', new URL(r.request().url()).pathname.slice(1) || 'index.html') }),
      )
      await desktop.addInitScript(() => {
        let id = 0
        window.unpacked = []
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
          transformCallback: () => ++id,
          unregisterCallback() {},
          async invoke(command, args, options) {
            if (command === 'quick_preview') return false
            if (/^(take_opened_files|recent_items|pinned_items)$/.test(command)) return []
            if (command !== 'unpack_archive') return null
            window.unpacked.push([[...args], options.headers])
            return ['/target/Reise', 0]
          },
        }
      })
      await desktop.goto('http://localhost/')
      const rar = storedRar({ 'Reise/a.txt': 'first', 'Reise/b.txt': 'second' })
      await desktop
        .locator('input[type=file]')
        .first()
        .setInputFiles({ name: 'Reise.rar', buffer: rar, mimeType: 'application/vnd.rar' })
      for (const [button, expected, index] of [
        ['Extract to …', { 'Reise/a.txt': 'first', 'Reise/b.txt': 'second' }],
        ['Extract “b.txt” to …', { 'Reise/b.txt': 'second' }, '0'],
      ]) {
        await desktop.getByRole('button', { name: button, exact: true }).click()
        await desktop.getByText('Extracted “Reise”.').first().waitFor()
        const [bytes, headers] = await desktop.evaluate(() => window.unpacked.pop())
        const files = Object.entries(unzipSync(new Uint8Array(bytes)))
        assert.deepEqual(Object.fromEntries(files.map(([k, v]) => [k, Buffer.from(v).toString()])), expected)
        assert.deepEqual([headers.name, headers.index], ['Reise.zip', index])
        await desktop.locator('.toast button').last().click()
      }
      await desktop.getByRole('button', { name: 'Open Reise/b.txt' }).click()
      await desktop.getByText('second').waitFor()
      await desktop.close()
      console.log(engine.name(), 'RAR ok')
    }
    if (!process.env.ONLY || /rtfd/.test(process.env.ONLY)) {
      await page.goto('http://localhost/')
      await page.locator('input[webkitdirectory]').setInputFiles(resolve('examples/72 Reiseplan.rtfd'))
      await page.waitForFunction(() => document.querySelector('.rich-text img')?.naturalWidth > 0)
      const body = await page.locator('.rich-text').textContent()
      assert.doesNotMatch(body, /¬|￼/)
      assert.match(body, /Route\n+Bis Samstag!/)
      await page.getByRole('button', { name: 'Open Plan.pdf' }).click()
      await page.locator('.viewer-page:not(.is-loading) canvas').first().waitFor()
      await page.locator('button[aria-label*="72 Reiseplan.rtfd"]').first().click()
      await page.locator('.rich-text img').waitFor()
      console.log(engine.name(), 'RTFD ok')
    }
  } finally {
    await browser.close()
  }
}
