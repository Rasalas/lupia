// Regenerates the screenshots and the demo video in docs/media from the current code.
// Usage: npm run media            (screenshots and video)
//        npm run media -- --no-video
//        npm run media -- --video-only
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { click, glide, pointAt, showPointer, sign, speed, rest, typeText } from './pointer.mjs'
import { chromium } from 'playwright'
import { build } from 'vite'
import { writeDemoFiles } from './demo-files.mjs'

const root = resolve(import.meta.dirname, '../..')
const out = join(root, 'docs/media')
const withVideo = !process.argv.includes('--no-video')

await build({ root, logLevel: 'warn' })
const url = 'http://localhost/'
async function mediaPage(context) {
  const page = await context.newPage()
  // Keep the capture offline and independent of an available preview port.
  await page.route(/^https?:/, route => {
    const resource = new URL(route.request().url())
    if (resource.origin !== new URL(url).origin) return route.abort()
    return route.fulfill({ path: join(root,'dist',resource.pathname.slice(1) || 'index.html') })
  })
  return page
}
let browser

try {
  browser = await chromium.launch()
  await mkdir(out, { recursive: true })
  const scratch = await browser.newPage()
  const files = await writeDemoFiles(join(tmpdir(), 'pdf-preview-media'), scratch)
  await scratch.close()

  if (!process.argv.includes('--video-only')) {
    await screenshots(files)
    await phone(files)
    await folderScreenshots()
    await betaScreenshots()
  }
  if (withVideo) await video(files)
} finally {
  await browser?.close()
}

async function betaScreenshots() {
  const context=await browser.newContext({viewport:{width:1250,height:855},deviceScaleFactor:2,locale:'de-DE'})
  try {
    const page=await mediaPage(context)
    await page.goto(url)
    await page.locator('.app-mark').evaluate(img=>img.decode())
    await shot(page,'start')
    const open=async name=>page.locator('input[type=file]').first().setInputFiles(join(root,'Beispieldaten',name))
    await page.emulateMedia({colorScheme:'dark'})
    await open('20b Postmappe.eml')
    await page.locator('.mail-files button').first().waitFor()
    await page.keyboard.press('Control+p')
    const proof=page.getByRole('dialog',{name:'Druckvorschau'})
    await proof.getByRole('button',{name:'Alle',exact:true}).click()
    await proof.getByText('Seite 1 von 6',{exact:true}).waitFor()
    await proof.locator('canvas:visible').first().waitFor()
    await page.waitForTimeout(500)
    await shot(page,'print')
    await page.goto(url)
    await page.emulateMedia({colorScheme:'light'})
    await open('01 Mondsee Querformat.pdf')
    await page.locator('.viewer-page:not(.is-loading)').first().waitFor()
    await page.keyboard.press('Control+Shift+p')
    await page.getByRole('combobox',{name:'Befehl suchen'}).fill('Seite')
    await page.waitForTimeout(200)
    await shot(page,'commands')
  } finally {await context.close()}
}

async function screenshots(files) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'de-DE' })
  const page = await mediaPage(context)
  await page.goto(url)
  await page.waitForSelector('.empty h1')

  await page.locator('input[type=file]').first().setInputFiles([files.offer, files.photo, files.plan])
  await settle(page, 4)
  await fitPage(page)
  await page.locator('.thumb').first().click()
  await page.click('button[aria-label="Bearbeiten"]')
  await annotate(page)
  await select(page, 'Auswählen (Text und Markierungen)')
  await page.locator('.thumb').first().click()
  await settle(page, 4)
  await shot(page, 'hero')

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(300)
  await shot(page, 'dark')
  await page.emulateMedia({ colorScheme: 'light' })

  await page.click('button[aria-label="Im Dokument suchen"]')
  await page.fill('input[type=search]', 'Katalog')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.viewer mark.hit.is-active')
  await page.waitForTimeout(400)
  await shot(page, 'search')
  await page.click('.search-cancel')

  // Freeze the sidebar mid-drag so the insertion marker is visible.
  await page.locator('.thumb').nth(2).click()
  await page.locator('.thumb').nth(3).click({ modifiers: ['ControlOrMeta'] })
  await page.evaluate(() => {
    const list = document.querySelector('.sidebar-list')
    const target = document.querySelectorAll('.thumb')[1].getBoundingClientRect()
    const dataTransfer = new DataTransfer()
    dataTransfer.setData('application/x-vorschau-pages', 'x')
    list.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: target.left + 50, clientY: target.top + 4, dataTransfer }))
  })
  await page.waitForTimeout(200)
  await shot(page, 'reorder')
  await context.close()
}

async function phone(files) {
  const { devices } = await import('playwright')
  const context = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 3, locale: 'de-DE' })
  const page = await mediaPage(context)
  await page.goto(url)
  await page.locator('input[type=file]').first().setInputFiles([files.offer, files.photo, files.plan])
  await settle(page, 0)
  await page.waitForFunction(() => document.querySelector('.viewer-page canvas')?.width > 0)
  await page.tap('button[aria-label="Bearbeiten"]')
  await page.tap('.markup-bar button[aria-label="Text hervorheben"]')
  const heading = page.locator('.viewer-page').first().locator('.textLayer span', { hasText: 'Angebot Nr.' })
  await heading.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    getSelection().removeAllRanges()
    getSelection().addRange(range)
  })
  // A tap on the active highlighter applies it to the selection, as on a phone.
  await page.tap('.markup-bar button[aria-label="Text hervorheben"]')
  await page.tap('.markup-bar button[aria-label="Auswählen (Text und Markierungen)"]')
  await page.waitForTimeout(400)
  await shot(page, 'phone-markup')
  await page.tap('.markup-done')
  await page.tap('button[aria-label="Seitenübersicht"]')
  await page.waitForFunction(() => document.querySelectorAll('.pages-panel .thumb img').length >= 4)
  await page.tap('.pages-panel-head button')
  await page.locator('.pages-panel .thumb').nth(2).tap()
  await page.locator('.pages-panel .thumb').nth(3).tap()
  await page.waitForTimeout(300)
  await shot(page, 'phone-pages')
  await context.close()
}

// Capture a real directory selection, with only the project's fictional
// examples. Never include other files a contributor may have added locally.
async function folderScreenshots() {
  const temp = await mkdtemp(join(tmpdir(), 'vorschau-'))
  const folder = join(temp, 'Exkursion')
  const context = await browser.newContext({
    viewport: { width: 1160, height: 760 }, deviceScaleFactor: 2, locale: 'de-DE',
  })
  try {
    await mkdir(folder)
    for (const sample of [
      '50 Am Ufer.mp3', '10 Beobachtungsbuch.md', '20 Einladung.eml', '07 Folien.pptx',
      '40 Kristall.3mf', '12 Messwerte.csv', '31 Mondsee.png', '01 Mondsee Querformat.pdf',
      '04 QR-Code.png',
    ]) {
      await copyFile(join(root, 'Beispieldaten', sample), join(folder, sample.replace(/^\d+ /, '')))
    }
    const page = await mediaPage(context)
    await page.addInitScript(() => localStorage.setItem('sidebarWidth', '264'))
    await page.goto(url)
    await page.locator('input[webkitdirectory]').setInputFiles(folder)
    await page.locator('.file-row[aria-current=true]').waitFor()
    const open = async (name, scheme, ready) => {
      await page.emulateMedia({ colorScheme: scheme })
      await page.locator('.file-row').filter({ hasText: name }).click()
      await page.locator(ready).first().waitFor()
      await page.waitForTimeout(350)
    }
    await open('Mondsee.png', 'dark', '.viewer-page:not(.is-loading) canvas')
    await shot(page, 'folder')
    await open('QR-Code.png', 'light', '.qr-codes > button')
    await page.locator('.qr-codes > button').click()
    await page.locator('.value-popover').waitFor()
    await page.waitForFunction(() => !document.querySelector('.code-target.detected,.code-target.show-corners'))
    await shot(page, 'code')
    await open('Einladung.eml', 'dark', '.mail-preview iframe')
    await page.frameLocator('.mail-preview iframe').locator('img').evaluate(img => img.decode())
    await shot(page, 'mail')
    await open('Beobachtungsbuch.md', 'light', '.text-preview .callout')
    await shot(page, 'markdown')
    await open('Messwerte.csv', 'light', '.data-grid td')
    await page.locator('.column-heading button').filter({ hasText: 'Temperatur' }).click()
    await shot(page, 'table')
    await open('Kristall.3mf', 'light', '.model-controls')
    await shot(page, 'model')
    await open('Am Ufer.mp3', 'dark', '.record .platter')
    await page.locator('.media-preview audio').evaluate(async audio => {
      audio.pause()
      if (audio.readyState < 1) await new Promise(resolve => audio.addEventListener('loadedmetadata', resolve, { once: true }))
      audio.currentTime = audio.duration * 0.6
    })
    await page.waitForFunction(() => !document.querySelector('.media-preview audio').seeking)
    await shot(page, 'audio')
  } finally {
    await context.close()
    await rm(temp, { recursive: true, force: true })
  }
}

async function video(files) {
  const dir = join(tmpdir(), 'pdf-preview-video')
  await rm(dir, { recursive: true, force: true })
  const size = { width: 1280, height: 800 }
  const context = await browser.newContext({ viewport: size, locale: 'de-DE', recordVideo: { dir, size } })
  await context.addInitScript(showPointer)
  const page = await mediaPage(context)
  const pause = (ms) => rest(page,ms)

  await page.goto(url)
  await page.waitForSelector('.empty h1')
  await glide(page, 1226, 412)
  await pause(530)
  // Show the drop overlay, then hand over the files as if they were dropped.
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([''], 'x.pdf', { type: 'application/pdf' }))
    document.querySelector('.workspace').dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }))
  })
  await glide(page, 682, 427)
  await pause(285)
  await page.locator('input[type=file]').first().setInputFiles([files.offer, files.photo, files.plan])
  await page.evaluate(() => document.querySelector('.workspace').dispatchEvent(new DragEvent('dragleave', { bubbles: true, relatedTarget: null })))
  await settle(page, 4)
  await pause(855)

  // Move the photo to the end of the document.
  await click(page, page.locator('.thumb').first())
  await pause(585)
  const photo = page.locator('.thumb').nth(2)
  await click(page, photo)
  await pause(325)
  await page.mouse.down()
  await pause(85)
  const last = await page.locator('.thumb').nth(3).boundingBox()
  await glide(page, last.x + last.width / 2, last.y + last.height * 0.85, { duration: 590 })
  await pause(118)
  await page.mouse.up()
  await glide(page,176,614)
  await pause(385)
  await page.keyboard.press('ControlOrMeta+r')
  await pause(735)

  // Back to page 1 and mark it up.
  await click(page, page.locator('.thumb').first())
  await pause(600)
  await fitPage(page, true)
  await pause(495)
  await click(page, page.locator('button[aria-label="Bearbeiten"]'))
  await annotate(page, { animate: true })
  await select(page, 'Auswählen (Text und Markierungen)', true)
  await pause(800)

  await click(page, page.locator('button[aria-label="Im Dokument suchen"]'))
  await typeText(page,'Katalog')
  await page.keyboard.press('Enter')
  await pause(1600)
  await click(page, page.locator('.search-cancel'))
  await page.keyboard.press('Escape')

  await pause(255)
  await click(page, page.locator('.export-button'))
  await pause(740)
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    click(page,page.locator('.export-dialog button[type=submit]')),
  ])
  if (!pdf.suggestedFilename().endsWith('.pdf') || await pdf.failure()) throw Error('PDF download failed')
  await pause(1250)

  const recording = page.video()
  await context.close()
  const webm = join(out, 'demo.webm')
  await rename(await recording.path(), webm)
  convert(webm)
}

/** Highlight, arrow, note and signature on the first page. */
async function annotate(page, { animate = false } = {}) {
  const pageBox = () => page.locator('.viewer-page').first().boundingBox()
  const move = (x, y, straight = false) => (animate ? glide(page, x, y, {straight}) : page.mouse.move(x, y))
  const pause = (ms) => (animate ? rest(page,ms) : null)

  await select(page, 'Text hervorheben', animate)
  const heading = page.locator('.viewer-page').first().locator('.textLayer span', { hasText: 'Angebot Nr.' })
  const h = await heading.boundingBox()
  await move(h.x + 1, h.y + h.height / 2)
  await pause(125)
  await page.mouse.down()
  await move(h.x + h.width - 1, h.y + h.height / 2, true)
  await page.mouse.up()
  await pause(700)

  await select(page, 'Pfeil', animate)
  await select(page, 'Farbe #e5383b', animate)
  let box = await pageBox()
  await move(box.x + box.width * 0.7, box.y + box.height * 0.705)
  await pause(95)
  await page.mouse.down()
  await move(box.x + box.width * 0.79, box.y + box.height * 0.64, true)
  await page.mouse.up()
  await pause(500)

  await select(page, 'Text', animate)
  box = await pageBox()
  await move(box.x + box.width * 0.5, box.y + box.height * 0.735)
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.735)
  const note = 'Bitte bis Freitag freigeben'
  if (animate) {
    await glide(page,box.x + box.width*.46,box.y + box.height*.79)
    await typeText(page,note)
  } else await page.keyboard.type(note)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape') // deselect the note
  await pause(600)

  await select(page, 'Unterschrift', animate)
  const existing = page.locator('.signature-item button').first()
  if (await existing.count()) await click(page, existing, animate)
  else {
    await click(page, page.locator('.signature-new'), animate)
    await click(page, page.getByRole('radio', { name: 'Dunkelblau' }), animate)
    await sign(page, animate)
    await pause(350)
    await click(page, page.locator('.dialog button:has-text("Sichern")'), animate)
  }
  box = await pageBox()
  const spot = [box.x + box.width * 0.2, box.y + box.height * 0.83]
  await move(...spot)
  await pause(144)
  await page.mouse.click(...spot)
  await page.keyboard.press('Escape')
  await pause(800)
}

async function select(page, label, animate = false) {
  if (label === 'Pfeil') {
    const forms = page.getByLabel('Formen', { exact: true })
    if (animate) await pointAt(page, forms)
    return forms.selectOption('arrow')
  }
  await click(page, page.locator(`.markup-bar button[aria-label="${label}"]`), animate)
}

/** Zooms out until the first page fits the window, so all markup is in view. */
async function fitPage(page, animate = false) {
  for (let i = 0; i < 8; i++) {
    const fits = await page.evaluate(() => {
      const viewer = document.querySelector('.viewer').getBoundingClientRect()
      return document.querySelector('.viewer-page').getBoundingClientRect().height + 48 <= viewer.height
    })
    if (fits) return
    await page.keyboard.press('ControlOrMeta+Minus')
    if (animate) await rest(page,205)
    else await page.waitForTimeout(250)
  }
}

/** Waits until thumbnails and visible pages have rendered. */
async function settle(page, thumbs) {
  await page.waitForFunction((n) => document.querySelectorAll('.thumb img').length >= n, thumbs, { timeout: 20000 })
  await page.waitForFunction(() => !document.querySelector('.viewer-page.is-loading') || document.querySelectorAll('.viewer-page:not(.is-loading)').length >= 1)
  await page.waitForTimeout(500)
}

async function shot(page, name) {
  // Park the pointer in the toolbar, or the hovered thumbnail shows its page actions.
  if (page.viewportSize().width > 820) await page.mouse.move(640, 26)
  // Notes such as the hint that the photo page has no text would cover the shot.
  for (const close of await page.locator('.toast button[aria-label="Schließen"]').all()) await close.click()
  // Text recognition starts by itself on larger screens; its status would show in every shot.
  await page.waitForFunction(() => !document.querySelector('.task'), null, { timeout: 120_000 })
  await page.screenshot({ path: join(out, `${name}.png`) })
  console.log(`docs/media/${name}.png`)
}

function convert(webm) {
  const run = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, ...args])
  try {
    const timing = 'settb=1/60000,setpts=(PTS-STARTPTS)/' + speed
    run(['-vf', timing + ',fps=60', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '19', '-movflags', '+faststart', join(out, 'demo.mp4')])
    run([
      '-vf',
      timing + ',fps=15,scale=900:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
      join(out, 'demo.gif'),
    ])
    rmSync(webm)
    console.log('docs/media/demo.mp4\ndocs/media/demo.gif')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    console.warn('ffmpeg nicht gefunden: nur docs/media/demo.webm erzeugt.')
  }
}

