// Run after npm run build. Images opened from Explorer in a simulated Windows app.
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ locale:'de-DE', viewport:{ width:1800, height:1000 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('http://localhost/**', r => r.fulfill({ path:resolve('dist', new URL(r.request().url()).pathname.slice(1) || 'index.html') }))
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { value:'Win32' })
    Object.defineProperty(navigator, 'clipboard', { value:{
      writeText:async text => { window.copiedText = text },
      write:async ([item]) => {
        const bitmap = await createImageBitmap(await item.getType('image/png'))
        window.copiedPixels = [bitmap.width, bitmap.height]
      },
    } })
    const sizes = { 'Groß.png':[4000,2000], 'Klein.png':[200,100], 'Riesig.png':[7000,3500] }
    const image = async name => {
      const canvas = document.createElement('canvas')
      ;[canvas.width, canvas.height] = sizes[name]
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#258'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = '#f00'
      ctx.fillRect(0, 0, canvas.width / 10, canvas.height)
      return (await new Promise(done => canvas.toBlob(done))).arrayBuffer()
    }
    const name = path => path.split('\\').at(-1)
    const opened = new URLSearchParams(location.search).get('open')
    localStorage.setItem('updatePreferences', '{"automatic":false}')
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      metadata:{ currentWindow:{ label:'main' } }, transformCallback:() => 1,
      invoke:async (command, args) => {
        switch (command) {
          case 'quick_preview': return location.search.includes('quick')
          case 'take_opened_files': return opened ? ['C:\\Fotos\\' + opened] : []
          case 'list_folder': return [...Object.keys(sizes), 'Notiz.md'].map(file => 'C:\\Fotos\\' + file)
          case 'thumbnail_bytes':
          case 'plugin:fs|read_file': return image(name(args.path))
          case 'read_text_preview': return new TextEncoder().encode('# Notiz').buffer
          case 'recent_items':
          case 'pinned_items': return []
          case 'plugin:event|listen': return 1
          default: return null
        }
      },
    }
  })
  const open = async (file, mode = '') => {
    await page.goto('http://localhost/?open=' + encodeURIComponent(file) + mode)
    await page.locator('.viewer-page:not(.is-loading), .markdown, article').first().waitFor()
  }
  const files = page.locator('.file-sidebar')
  const widthIs = value => page.waitForFunction(v => Math.abs(document.querySelector('.viewer-page').clientWidth - v) <= 2, value)
  const zoom = page.locator('.zoom-menu')
  const toggle = page.getByRole('button', { name:'Dateien und Seiten ein-/ausblenden' })
  const button = name => page.getByRole('button', { name, exact:true })
  const item = name => page.getByRole('menuitem', { name })

  // A photo fills the window without its siblings, a small image keeps its size.
  await open('Groß.png')
  assert.equal(await files.count(), 0)
  assert.equal(await page.locator('.folder-count').innerText(), '1 von 3')
  await widthIs(1800 - 48)
  assert.match(await zoom.innerText(), /^44 %/)
  await button('Vergrößern').click()
  await widthIs(2000)
  await button('Verkleinern').click()
  await widthIs(1320)
  if (process.env.PREVIEW_SHOTS) await page.screenshot({ path:resolve(process.env.PREVIEW_SHOTS, 'image-toolbar.png') })

  // Chromium leaves the clicked button focused, which used to swallow Space.
  await page.keyboard.press('Space')
  await page.locator('.app.focus').waitFor()
  await page.keyboard.press('Space')
  await page.locator('.app:not(.focus)').waitFor()

  // Zooming to full resolution must not allocate an oversized canvas.
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => document.querySelector('.title-input').value === 'Klein')
  await widthIs(200)
  assert.match(await zoom.innerText(), /^100 %/)
  await page.locator('.viewer-page').click({ button:'right' })
  await item('An Fenster anpassen').click()
  await widthIs(1752)
  await page.locator('.zoom-group button[aria-label=Vergrößern]:disabled').waitFor()
  await button('Verkleinern').click()
  await widthIs(800)
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => document.querySelector('.title-input').value === 'Riesig')
  await page.locator('.viewer-page:not(.is-loading)').waitFor()
  await page.locator('.viewer').click({ button:'right', position:{ x:8, y:8 } })
  await item('Originalgröße').click()
  await widthIs(7000)
  await page.waitForFunction(() => {
    const { width, height } = document.querySelector('.viewer-page canvas')
    return width > 4096 && width * height < 1.01 * 4096 ** 2
  })
  for (const percent of [90, 75, 67, 50, 33, 25, 15, 10, 5]) {
    await page.keyboard.press('Control+-')
    await widthIs(70 * percent)
  }
  await page.locator('.zoom-group button[aria-label=Verkleinern]:disabled').waitFor()

  // Double-click keeps the point under the pointer, dragging moves the enlarged photo.
  await open('Groß.png')
  const viewer = page.locator('.viewer')
  const scrolled = () => viewer.evaluate(el => [el.scrollLeft, el.scrollTop])
  await page.mouse.dblclick(400, 300)
  await widthIs(4000)
  const [x, y] = await scrolled()
  const at = await page.locator('.viewer-page').boundingBox()
  assert.ok(Math.abs((400 - at.x) / 4000 - (400 - 24) / 1752) < .002)
  await page.mouse.move(900, 500)
  await page.mouse.down()
  await page.mouse.move(700, 450, { steps:4 })
  await page.mouse.up()
  assert.deepEqual(await scrolled(), [x + 200, y + 50])
  await page.mouse.move(600, 300)
  assert.deepEqual(await scrolled(), [x + 200, y + 50])
  assert.equal(await page.locator('.area-copy').count(), 0)
  await page.keyboard.down('Alt')
  await page.mouse.down()
  await page.mouse.move(800, 400, { steps:4 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await page.locator('.area-copy').waitFor()
  await page.keyboard.press('Escape')
  await page.mouse.dblclick(400, 300)
  await widthIs(1752)
  // A plain drag means the same at every size, so it does not select an area here either.
  await page.mouse.move(400, 300)
  await page.mouse.down()
  await page.mouse.move(700, 500, { steps:4 })
  await page.mouse.up()
  assert.equal(await page.locator('.area-copy').count(), 0)
  await page.keyboard.down('Alt')
  await page.mouse.down()
  await page.mouse.move(400, 300, { steps:4 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await page.locator('.area-copy').waitFor()
  await page.keyboard.press('Escape')

  // The menu acts on the image itself.
  await open('Groß.png')
  await page.locator('.viewer-page').click({ button:'right' })
  if (process.env.PREVIEW_SHOTS) await page.screenshot({ path:resolve(process.env.PREVIEW_SHOTS, 'image-menu.png') })
  await item('Nach rechts drehen').click()
  await page.waitForFunction(() => { const el = document.querySelector('.viewer-page'); return el.clientHeight > el.clientWidth })
  await page.locator('.viewer-page').click({ button:'right' })
  await item('Bild kopieren').click()
  await page.waitForFunction(() => window.copiedPixels)
  assert.deepEqual(await page.evaluate(() => window.copiedPixels), [2000,4000])
  // The left strip is now at the top. Flipping vertically moves it to the bottom at full size.
  await page.locator('.viewer-page').click({ button:'right' })
  await item('Vertikal spiegeln').click()
  await page.waitForFunction(() => {
    const c = document.querySelector('.viewer-page:not(.is-loading) canvas')
    if (!c?.width) return false
    const red = y => c.getContext('2d').getImageData(c.width / 2, c.height * y, 1, 1).data[0] > 200
    return red(.98) && !red(.02)
  })
  await page.evaluate(() => { window.copiedPixels = undefined })
  await page.locator('.viewer-page').click({ button:'right' })
  await item('Bild kopieren').click()
  await page.waitForFunction(() => window.copiedPixels)
  assert.deepEqual(await page.evaluate(() => window.copiedPixels), [2000,4000])
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => {
    const c = document.querySelector('.viewer-page:not(.is-loading) canvas')
    return c?.width && c.getContext('2d').getImageData(c.width / 2, c.height * .02, 1, 1).data[0] > 200
  })
  await page.locator('.viewer-page').click({ button:'right' })
  await item('Pfad kopieren').click()
  assert.equal(await page.evaluate(() => window.copiedText), 'C:\\Fotos\\Groß.png')
  await page.locator('.viewer-page').click({ button:'right' })
  await item('Drucken …').click()
  await page.locator('.print-proof').waitFor()
  await page.keyboard.press('Escape')

  // Images and documents remember their sidebar separately.
  await open('Klein.png')
  await toggle.click()
  await files.waitFor()
  await open('Groß.png')
  await files.waitFor()
  await toggle.click()
  await files.waitFor({ state:'detached' })
  await open('Klein.png')
  assert.equal(await files.count(), 0)
  await open('Notiz.md')
  await files.waitFor()
  await toggle.click()
  await open('Notiz.md')
  assert.equal(await files.count(), 0)

  // A narrow window must not store its automatically closed sidebar.
  await page.evaluate(() => localStorage.setItem('sidebar-document', 'open'))
  await page.setViewportSize({ width:700, height:800 })
  await open('Notiz.md')
  assert.equal(await files.count(), 0)
  await toggle.click()
  await files.waitFor()
  await toggle.click()
  await page.setViewportSize({ width:1200, height:800 })
  await files.waitFor()

  // Quick preview offers only what does not edit the image.
  await open('Klein.png', '&quick')
  await page.locator('.viewer-page').click({ button:'right' })
  assert.deepEqual((await page.locator('.menu .menu-label').allInnerTexts()).map(text => text.trim()),
    ['Bild kopieren','Vergrößern','Verkleinern','An Fenster anpassen','Originalgröße'])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control++')
  await widthIs(250)

  assert.deepEqual(errors, [])
  console.log('sidebar memory, image zoom, context menu and Space passed')
} finally { await browser.close() }
