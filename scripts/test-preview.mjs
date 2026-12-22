// Run after npm run build. Generate local fixtures with ImageMagick and FFmpeg.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { chromium, webkit } from 'playwright'

const avif = execFileSync('magick', ['-size', '480x320', 'gradient:#224477-#ffcc77', 'avif:-'])
const png = execFileSync('magick', ['-size', '240x360', 'gradient:#cc6677-#442255', 'png:-'])
async function textClip() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({locale:'de-DE'})
    const frames = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 320
      canvas.height = 240
      const ctx = canvas.getContext('2d')
      return ['Mondsee', 'Berlin'].map(text => {
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.fillStyle = 'black'
        ctx.font = '36px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(text, 160, 120)
        return canvas.toDataURL().split(',')[1]
      })
    })
    return execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'image2pipe', '-framerate', '1', '-i', 'pipe:0',
      '-f','lavfi','-i','sine=frequency=440:duration=2','-f','lavfi','-i','sine=frequency=660:duration=2',
      '-map','0:v','-map','1:a','-map','2:a','-c:a','aac','-metadata:s:a:0','language=deu','-metadata:s:a:1','language=eng',
      '-vf','fps=25,tpad=stop_mode=clone:stop_duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-'],
      { input: Buffer.concat(frames.map(data => Buffer.from(data, 'base64'))) })
  } finally { await browser.close() }
}
const video = await textClip()
const tmp = mkdtempSync(resolve(tmpdir(), 'preview-track-'))
const track = resolve(tmp, 'Track.mp3')
execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=8',
  '-i', 'pipe:0', '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-c:v', 'copy', '-id3v2_version', '3',
  '-metadata:s:v', 'comment=Cover (front)', '-metadata', 'title=Testton', track], { input: png })
const audio = readFileSync(track)
rmSync(tmp, { recursive: true })
const pdf = await PDFDocument.create()
pdf.addPage().drawText('Seite eins')
pdf.addPage()
const selection = {
  'Bild 2.avif': avif,
  'Bild 10.png': png,
  'Clip.mp4': video,
  'Dokument.md': Buffer.from('# Grüße\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![extern](https://example.com/image.jpg)\n\n<script>alert(1)</script>'),
  'Notiz.txt': Buffer.from('<i>Text bleibt Text</i>'),
  'Tabelle.csv': Buffer.from('Nummer;Preis;Name\n001;1,20;"a; b"'),
  'Track.mp3': audio,
  'Z.pdf': Buffer.from(await pdf.save()),
  'Z1.json': Buffer.from('{"name":"<b>Hallo</b>","anzahl":3}'),
  'Z2.sql': Buffer.from('CREATE TABLE kunden (id INT PRIMARY KEY, name TEXT); CREATE TABLE rechnungen (nr INT PRIMARY KEY, kunde INT REFERENCES kunden(id), preis DECIMAL(12,2)); INSERT INTO rechnungen VALUES (123, 42, 17.50);'),
  'Z3.html': Buffer.from('<meta http-equiv="refresh" content="0;url=https://example.com/"><script>document.body.innerText="oops"</script><style>h1 {color:green}</style><h1>Vorschau</h1><a href="https://example.com/">Link</a><img src="https://example.com/test.png">'),
  'Z4.ts': Buffer.from('const datei: string = "Datei"'),
  'Unterordner/Foto.png': png,
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({locale:'de-DE', viewport: { width: 1220, height: 800 } })
    page.setDefaultTimeout(7000)
    const errors = []
    const requests = []
    page.on('pageerror', (err) => errors.push(err))
    await page.route(/^https?:/, (route) => {
      const url = new URL(route.request().url())
      if (url.hostname !== 'localhost') {
        errors.push(url.href)
        return route.abort()
      }
      requests.push(url.pathname)
      return route.fulfill({ path: resolve('dist', url.pathname.slice(1) || 'index.html') })
    })
    await page.addInitScript(() => {
      const play = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function () { this.muted = true; return play.call(this) }
      const create = window.createImageBitmap.bind(window)
      window.createImageBitmap = (input, ...args) => input.type === 'image/avif' ? Promise.reject(new Error('No AVIF')) : create(input, ...args)
    })
    await page.goto('http://localhost/')
    const shot = async (name) => {
      if (process.env.PREVIEW_SHOTS) await page.screenshot({ path: resolve(process.env.PREVIEW_SHOTS, name + '.png') })
    }
    const checkStart = async () => {
      await page.locator('.empty').waitFor()
      assert.equal(await page.locator('.empty').evaluate((el) => el.getBoundingClientRect().top), 0)
      assert.ok(await page.locator('.open-actions > .button,.restore .button').evaluateAll((buttons) =>
        buttons.every((button) => getComputedStyle(button).borderRadius === '6px')))
    }
    await checkStart()
    await shot('welcome')
    const gear=page.getByRole('button',{name:'Einstellungen',exact:true})
    const bounds=await gear.boundingBox()
    assert.ok(bounds.y<=20 && page.viewportSize().width-bounds.x-bounds.width<=20)
    await gear.click()
    await page.getByRole('dialog',{name:'Einstellungen'}).waitFor()
    assert.equal(await page.locator('#tab-types').count(),0)
    await page.keyboard.press('Escape')
    await page.getByText('Leeres Dokument', { exact: true }).click()
    await page.locator('.viewer-page').waitFor()
    assert.equal(await page.locator('.viewer-page').count(), 1)
    await page.getByLabel('Mehr', { exact: true }).click()
    page.once('dialog',d=>d.accept())
    await page.getByRole('menuitem', { name: 'Dokument schließen' }).click()
    await checkStart()
    await page.getByRole('button', { name: 'Schließen widerrufen' }).click()
    await page.locator('.viewer-page').waitFor()
    // Reload only once autosave has committed the reopened page.
    await page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open('vorschau-web')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const timeout = setTimeout(() => { db.close(); reject(new Error('Autosave timed out')) }, 5000)
        const check = () => {
          const current = db.transaction('session').objectStore('session').get('current')
          current.onsuccess = () => {
            if (!current.result?.pages.length) return setTimeout(check, 100)
            clearTimeout(timeout)
            db.close()
            resolve()
          }
        }
        check()
      }
    }))
    await page.reload()
    await page.locator('.restore').waitFor()
    await checkStart()
    await shot('welcome-recover')
    await page.emulateMedia({ colorScheme: 'dark' })
    for (const width of [820, 720, 532, 530, 375, 320, 300]) {
      await page.setViewportSize({ width, height: width === 720 ? 1000 : 700 })
      await checkStart()
      const layout = await page.locator('.start-content').evaluate((start) => {
        const bounds = (selector) => start.querySelector(selector).getBoundingClientRect()
        const actions = bounds('.open-actions')
        const restore = bounds('.restore')
        const details = bounds('.restore > div')
        return {
          aligned: Math.abs(restore.left - actions.left) < 1 && Math.abs(restore.right - actions.right) < 1,
          centered: Math.abs(details.left + details.right - innerWidth) < 2,
          overflow: [...start.querySelectorAll('button, .restore, .open-actions')].some((el) => el.scrollWidth > el.clientWidth),
        }
      })
      assert.deepEqual(layout, { aligned: true, centered: true, overflow: false }, 'Recovery layout at ' + width)
      if (width === 720) await shot('welcome-recover-narrow')
      if (width === 375) await shot('welcome-recover-mobile')
    }
    await page.getByRole('button', { name: 'Verwerfen' }).click()
    await page.setViewportSize({ width: 1220, height: 800 })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.getByLabel('Öffnungsoptionen').click()
    await checkStart()
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('menuitem', { name: 'Ordner öffnen …' }).click(),
    ])
    assert.ok(await chooser.element().evaluate((el) => el.hasAttribute('webkitdirectory')))
    await page.locator('input[webkitdirectory]').evaluate((el, entries) => {
      const files = Object.entries(entries).map(([name, data]) => {
        const f = new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name.split('/').at(-1))
        Object.defineProperty(f, 'webkitRelativePath', { value: 'Demo/' + name })
        return f
      })
      Object.defineProperty(el, 'files', { value: files })
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }, Object.fromEntries(Object.entries(selection).map(([name, b]) => [name, b.toString('base64')])))
    const view = page.locator('.viewer-page:not(.is-loading)')
    await view.waitFor()
    assert.ok(requests.some((url) => /avif_dec.*wasm/.test(url)))
    assert.equal(await page.locator('.markup-bar').count(), 0)
    assert.equal(await page.locator('.file-row').count(), 12)
    const header = async () => page.locator('.folder-bar .tool').first().evaluate((el) => {
      const { x, y } = el.getBoundingClientRect()
      return [x, y, document.querySelector('.chrome').clientHeight]
    })
    const initialHeader = await header()
    const row = (name) => page.locator('.file-row').filter({ hasText: name })
    await row('Z.pdf').locator('img').waitFor()
    await row('Track.mp3').locator('img').waitFor()
    await page.waitForFunction(() => document.querySelector('.file-thumb video')?.readyState >= 2)
    assert.ok(await page.locator('.file-thumb video').evaluate((el) => el.paused && el.muted))
    await shot('folder')
    await page.getByLabel('Dateitypen im Ordner').selectOption('images')
    assert.equal(await page.locator('.file-row').count(), 2)
    await page.getByLabel('Dokumentname').fill('Entwurf')
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowRight')
    await page.waitForFunction(() => document.querySelector('.title-input')?.value === 'Bild 10')
    await page.keyboard.press('ArrowLeft')
    await page.waitForFunction(() => document.querySelector('.title-input')?.value === 'Entwurf')
    await page.getByLabel('Bearbeiten', { exact: true }).click()
    await page.getByLabel('Formen', { exact: true }).selectOption('arrow')
    await shot('editor')
    const sheet = await page.locator('.viewer-page .ann-layer').first().boundingBox()
    const arrow = page.locator('.viewer-page .ann line[stroke-linecap]').first()
    const slope = () => arrow.evaluate(line =>
      (line.y2.baseVal.value - line.y1.baseVal.value) / (line.x2.baseVal.value - line.x1.baseVal.value))
    await page.mouse.move(sheet.x + 30, sheet.y + 30)
    await page.mouse.down()
    await page.mouse.move(sheet.x + 130, sheet.y + 90, { steps: 4 })
    await page.keyboard.down('Shift')
    assert.ok(Math.abs(await slope() - 1) < .01)
    await page.keyboard.up('Shift')
    assert.ok(Math.abs(await slope() - .6) < .01)
    await page.keyboard.down('Shift')
    await page.mouse.up()
    await page.keyboard.up('Shift')
    assert.ok(Math.abs(await slope() - 1) < .01)
    await page.getByLabel('Dateitypen im Ordner').selectOption('all')
    await row('Clip.mp4').click()
    await page.waitForFunction(() => document.querySelector('.media-preview video')?.currentTime > 0)
    assert.deepEqual(await header(), initialHeader)
    assert.equal(await page.locator('.media-preview video').evaluate((el) => el.clientWidth), 320)
    const clip = page.locator('.video-surface > video')
    const word = page.locator('.video-text span').first()
    await clip.evaluate(el => { el.focus(); el.pause(); el.currentTime = 0.3 })
    await word.waitFor({ timeout: 15000 })
    assert.equal(await word.textContent(), 'Mondsee')
    await word.dblclick()
    assert.equal(await page.evaluate(() => getSelection().toString()), 'Mondsee')
    assert.equal(await clip.evaluate(el => el.paused), true)
    await page.getByLabel('Wiedergabeeinstellungen').click()
    await page.getByRole('button',{name:'1,5×',exact:true}).click()
    assert.equal(await clip.evaluate(el=>el.playbackRate),1.5)
    const tracks = await clip.evaluate(el=>el.audioTracks?.length ?? 0)
    if (tracks>1) {
      await page.getByLabel('Tonspur',{exact:true}).selectOption('1')
      await page.waitForFunction(()=>document.querySelector('.media-preview video').audioTracks[1].enabled)
    }
    console.log(engine.name(),'native audio tracks',tracks)
    const [subtitles] = await Promise.all([page.waitForEvent('filechooser'),page.getByText('Untertitel laden …').click()])
    await subtitles.setFiles({name:'Text.srt',mimeType:'text/plain',buffer:Buffer.from('1\r\n00:00:00,100 --> 00:00:01,900\r\nAm Ufer\r\n')})
    await page.waitForFunction(()=>Array.from(document.querySelector('.media-preview video').textTracks)
      .some(t=>t.mode==='showing' && t.cues?.[0].text==='Am Ufer'))
    await page.getByLabel('Untertitel',{exact:true}).selectOption('-1')
    await page.keyboard.press('Escape')
    await page.locator('.playback-settings').waitFor({state:'hidden'})
    await clip.evaluate(el => { el.currentTime = 1.4 })
    await word.waitFor({ state: 'detached' })
    await word.waitFor()
    assert.equal(await word.textContent(), 'Berlin')
    const frameBox = await clip.boundingBox()
    const wordBox = await word.boundingBox()
    assert.ok(Math.abs(frameBox.x + frameBox.width / 2 - wordBox.x - wordBox.width / 2) < 5)
    assert.ok(Math.abs(frameBox.y + frameBox.height / 2 - wordBox.y - wordBox.height / 2) < 5)
    await clip.click({ position: { x: 10, y: 10 } })
    await word.waitFor({ state: 'detached' })
    await clip.evaluate(el => { el.focus(); el.pause() })
    await page.waitForFunction(()=>!document.querySelector('.media-preview.is-playing'))
    await page.keyboard.press('ArrowRight')
    await page.locator('article table').waitFor()
    assert.equal(await page.locator('article h1').innerText(), 'Grüße')
    assert.equal(await page.locator('article img, article script, .media-preview video').count(), 0)
    await shot('markdown')
    await page.getByText('Quelltext').click()
    assert.match(await page.locator('pre').innerText(), /^# Grüße/)
    await page.keyboard.press('ArrowRight')
    await page.getByText('<i>Text bleibt Text</i>').waitFor()
    await page.keyboard.press('Space')
    await page.locator('.focus').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.folder-bar').waitFor()
    await page.keyboard.press('ArrowRight')
    await page.locator('.table-scroll td').first().waitFor()
    assert.deepEqual(await page.locator('.table-scroll td').allTextContents(), ['001', '1,20', 'a; b'])
    await shot('csv')
    await page.getByRole('button',{name:'Quelltext'}).click()
    assert.match(await page.locator('pre').innerText(), /001;1,20;/)
    await page.keyboard.press('ArrowRight')
    await page.locator('.media-preview img').waitFor()
    await page.getByText('Testton').waitFor()
    await page.waitForFunction(() => document.querySelector('audio')?.readyState >= 2)
    assert.ok(await page.locator('audio').evaluate((el) => el.paused))
    await shot('track')
    await page.locator('audio').evaluate(async (el) => { el.focus(); await el.play() })
    await page.keyboard.press('ArrowRight')
    await page.waitForFunction(() => document.querySelector('.title-input')?.value === 'Z')
    assert.deepEqual(await header(), initialHeader)
    await page.getByRole('button', { name: 'Seiten', exact: true }).click()
    await page.locator('.thumb').first().waitFor()
    assert.equal(await page.locator('.file-row').count(), 0)
    await shot('seiten')
    await page.getByRole('button', { name: 'Dateien', exact: true }).click()
    await row('Clip.mp4').click()
    await page.waitForFunction(() => document.querySelector('.media-preview video')?.currentTime > 0)
    await row('Z1.json').click()
    await page.locator('.hljs-attr').first().waitFor()
    assert.equal(await page.locator('pre').textContent(), JSON.stringify(JSON.parse(selection['Z1.json']), null, 2))
    assert.equal(await page.locator('pre b').count(), 0)
    await row('Z2.sql').click()
    await page.locator('.schema-board path[marker-end]').waitFor({ state: 'attached' })
    await shot('schema')
    await page.locator('.schema-node').filter({ hasText: 'rechnungen' }).click()
    await page.getByText('17.50').waitFor()
    await page.getByRole('button',{name:'kunde',exact:true}).click()
    await page.getByText('kunden.id').click()
    await page.getByRole('table', { name: 'kunden' }).waitFor()
    await page.getByText('Quelltext').click()
    await page.locator('.hljs-keyword').first().waitFor()
    await row('Z3.html').click()
    const frame = page.frameLocator('.html-preview')
    await frame.getByRole('heading', { name: 'Vorschau' }).waitFor()
    assert.equal(await frame.locator('a').getAttribute('href'), null)
    assert.equal(await frame.locator('img').getAttribute('src'), null)
    assert.equal(await page.locator('.html-preview').getAttribute('sandbox'), '')
    assert.equal(await frame.locator('script').count(), 0)
    await page.getByText('Quelltext').click()
    await page.locator('.hljs-tag').first().waitFor()
    await row('Z4.ts').click()
    await page.locator('.hljs-keyword').first().waitFor()
    await row('Notiz.txt').click()
    await page.getByText('<i>Text bleibt Text</i>').waitFor()
    await page.setViewportSize({ width: 375, height: 700 })
    const mobileHeader = await header()
    await page.getByLabel('Dateien und Seiten ein-/ausblenden').click()
    await row('Z.pdf').click()
    await page.waitForFunction(() => document.querySelector('.title-input')?.value === 'Z')
    assert.deepEqual(await header(), mobileHeader)
    assert.equal(await page.locator('.file-row').count(), 0)
    await page.keyboard.press('ArrowLeft')
    await page.locator('.media-preview audio').waitFor({state:'attached'})
    assert.ok(await page.locator('.folder-bar').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await page.getByText('Schließen', { exact: true }).click()
    await page.waitForFunction(() => document.querySelector('.title-input')?.value === 'Entwurf')
    await page.waitForFunction(() => document.querySelector('.viewer-page')?.clientWidth > 150)
    await shot('phone-photo')
    assert.ok(await page.locator('.toolbar').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await page.getByLabel('Mehr', { exact: true }).click()
    await page.getByText('Nach rechts drehen', { exact: true }).click()
    await page.getByLabel('Bearbeiten', { exact: true }).click()
    assert.ok(await page.locator('.markup-bar').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await shot('phone-edit')
    requests.length = 0

    // Simulate the Tauri IPC boundary. Verify a native open reads only the selected
    // sibling and that a disposable window never starts OCR or writes recovery data.
    await page.setViewportSize({ width: 1200, height: 800 })
    // When the sidebar returns, let WebKit finish reading the fixture blobs
    // before tearing down the document for the simulated desktop session.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    if (await row('Z.pdf').count()) await row('Z.pdf').locator('img').waitFor()
    await page.addInitScript(([data, track, clip]) => {
      const movie = Uint8Array.from(atob(clip), (c) => c.charCodeAt(0))
      const song = Uint8Array.from(atob(track), (c) => c.charCodeAt(0))
      window.tagReads = []
      Object.defineProperty(navigator, 'platform', { value: 'MacIntel' })
      const quick = !location.search.includes('picker')
      const first = '/Fotos/Bild 2.png'
      const paths = [first, '/Fotos/Bild 10.png', '/Fotos/Test.md']
      window.readPaths = []
      window.dismissed = 0
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        convertFileSrc: (path) => URL.createObjectURL(path.endsWith('.mp4') ? new Blob([movie], { type: 'video/mp4' }) : new Blob([song], { type: 'audio/mpeg' })),
        invoke: async (name, args, ipc) => {
          switch (name) {
            case 'default_apps': return {mode:'types',list:[
              {extensions:['pdf'],current:window.assoc?'Lupia':'Preview',active:window.assoc==='pdf'},
              {extensions:['png'],current:'Photos',active:false},
            ]}
            case 'make_default': window.assoc=args.extension; return
            case 'set_interface': return
            case 'replace_document': {
              const {path,digest} = ipc.headers
              const bitmap = await createImageBitmap(new Blob([args],{type:'image/png'}))
              window.replacements ??= []
              window.replacements.push([decodeURIComponent(path),digest,bitmap.width,bitmap.height])
              bitmap.close()
              if (window.conflict) throw 'changed'
              return 'new-digest'
            }
            case 'plugin:dialog|save':
              window.suggestedName = args.options.defaultPath
              return first
            case 'plugin:fs|write_file':
              window.createNew = JSON.parse(ipc.headers.options).createNew
              if (window.createNew) throw new Error('File exists (os error 17)')
              return
            case 'copy_png': {
              const img = await createImageBitmap(new Blob([args],{type:'image/png'}))
              window.copiedPixels = [img.width,img.height]
              img.close()
              return
            }
            case 'trash_file': window.trashRequest = args.path; return window.trashConfirmed === true
            case 'allow_media': return args.path.endsWith('.mp4') ? movie.length : song.length
            case 'export_video': window.exported = args; return true
            case 'read_media_range':
              window.tagReads.push(args.length)
              return song.slice(args.offset, args.offset + args.length).buffer
            case 'signed_update': return null // no pending update in the simulated desktop
            case 'quick_preview': return quick
            case 'pick_items': {
              const selection = window.testSelection
              window.testSelection = null
              return selection
            }
            case 'plugin:event|listen': return 1
            case 'take_opened_files': return quick ? [first] : []
            case 'list_folder': return args.path === '/Empty' ? [] : /\.mp[34]$/.test(args.path) ? [args.path] : paths
            case 'plugin:fs|read_file':
              window.readPaths.push(args.path)
              return Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer
            case 'thumbnail_bytes': return Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer
            case 'read_text_preview': return new TextEncoder().encode('# Lokale Datei').buffer
            case 'dismiss_preview': window.dismissed++; return
            default: throw new Error('Unexpected native call ' + name)
          }
        },
      }
      if (quick) indexedDB.open = () => { throw new Error('Quick preview must not use the recovery DB') }
    }, [png.toString('base64'), audio.toString('base64'), video.toString('base64')])
    await page.reload()
    await view.waitFor()
    assert.equal(await page.locator('.quick .folder-count').innerText(), '1 von 2')
    assert.deepEqual(await page.evaluate(() => window.readPaths), ['/Fotos/Bild 2.png'])
    await page.keyboard.press('Control+Shift+a')
    await page.keyboard.press('Delete')
    assert.equal(await view.count(), 1)
    assert.equal(await page.locator('.markup-bar,.sidebar,.export-button').count(), 0)
    await page.keyboard.press('ArrowRight')
    await page.waitForFunction(() => document.querySelector('.folder-bar strong')?.textContent === 'Bild 10.png')
    await page.getByLabel('Dateitypen im Ordner').selectOption('all')
    await page.keyboard.press('ArrowRight')
    await page.getByRole('heading', { name: 'Lokale Datei' }).waitFor()
    await page.keyboard.press('Space')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => window.dismissed === 2)
    assert.ok(!requests.some((url) => url.includes('tesseract')))
    // The macOS button can receive a file or a directory from the same NSOpenPanel.
    await page.goto('http://localhost/?picker')
    await page.locator('.open-actions').waitFor()
    assert.equal(await page.locator('.open-actions button').count(), 2)
    const pick = async (selection) => {
      await page.evaluate((items) => { window.testSelection = items }, selection)
      await page.locator('.open-picker button').click()
      await page.waitForFunction(() => window.testSelection === null)
    }
    await shot('welcome-mac')
    await gear.click()
    await page.getByRole('tab',{name:'Dateitypen'}).click()
    await page.getByRole('searchbox').fill('.PDF')
    const types=page.locator('#panel-types .type-row')
    await types.getByText('Preview',{exact:true}).waitFor()
    assert.equal(await types.count(),1)
    await types.getByRole('button',{name:'Lupia als Standard für .pdf verwenden'}).click()
    await types.getByText('Standard',{exact:true}).waitFor()
    await page.keyboard.press('Escape')
    await pick([])
    assert.equal(await page.locator('.toast').count(), 0)
    await pick([['/Empty', true]])
    await page.locator('.toast').waitFor()
    assert.equal(await page.locator('.toast').first().evaluate((el) => getComputedStyle(el).borderRadius), '0px')
    await pick([['/Fotos', true]])
    await view.waitFor()
    assert.equal(await page.locator('.file-row').count(), 3)
    assert.deepEqual(await page.evaluate(() => window.readPaths), ['/Fotos/Bild 2.png'])
    const primary = page.locator('.export-button')
    const options = page.getByRole('button',{name:'Weitere Speicheroptionen'})
    const saveCopy = page.locator('.export-dialog button[type=submit]')
    const checkSaveSurface = async () => {
      const colors = await page.locator('.save-split button').evaluateAll(buttons=>buttons.map(b=>getComputedStyle(b).backgroundColor))
      assert.equal(colors.length,2)
      assert.equal(colors[0],colors[1],'Beide Hälften von Sichern haben dieselbe Grundfarbe')
    }
    assert.ok(await primary.isDisabled())
    assert.ok(await options.isEnabled())
    await checkSaveSurface()
    await options.click()
    await page.getByRole('menuitem',{name:/Kopie sichern/}).click()
    await saveCopy.click()
    await page.getByText(/Diese Datei gibt es schon/).waitFor()
    assert.equal(await page.evaluate(()=>window.suggestedName),'Bild 2 – Kopie.png')
    assert.ok(await page.evaluate(()=>window.createNew))
    await page.keyboard.press('Meta+k')
    await page.locator('.photo-frame').waitFor()
    await page.getByRole('button',{name:'1:1',exact:true}).click()
    await page.getByRole('button',{name:'Übernehmen',exact:true}).click()
    await page.locator('.photo-editor').waitFor({state:'detached'})
    assert.ok(await primary.isEnabled())
    await checkSaveSurface()
    await options.click()
    await page.getByRole('menuitem',{name:/Kopie sichern/}).waitFor()
    if (process.env.PREVIEW_SHOTS) {
      await page.locator('.menu').evaluate(el=>Promise.all(el.getAnimations().map(anim=>anim.finished)))
      await shot('save-options')
    }
    await page.keyboard.press('Escape')
    await primary.click()
    await page.waitForFunction(()=>window.replacements?.length===1 && document.querySelector('.export-button .lucide-check'))
    await checkSaveSurface()
    const [[path,digest,w,h]] = await page.evaluate(()=>window.replacements)
    assert.equal(path,'/Fotos/Bild 2.png')
    assert.match(digest,/^[0-9a-f]{64}$/)
    assert.deepEqual([w,h],[240,240])
    assert.doesNotMatch(await row('Bild 2.png').innerText(),/bearbeitet/)
    await page.keyboard.press('Meta+z')
    assert.ok(await primary.isEnabled())
    await page.evaluate(()=>{window.conflict=true})
    await page.keyboard.press('Meta+s')
    await page.getByText(/Die Datei wurde außerhalb/).waitFor()
    assert.deepEqual(await page.evaluate(()=>window.replacements[1]),['/Fotos/Bild 2.png','new-digest',240,360])
    await page.keyboard.press('Escape')
    await saveCopy.waitFor({state:'detached'})
    assert.ok(await primary.isEnabled())
    await page.keyboard.press('Meta+Shift+z')
    assert.ok(await primary.isDisabled())
    await page.keyboard.press('Meta+Shift+s')
    await saveCopy.waitFor()
    await page.keyboard.press('Escape')
    await saveCopy.waitFor({state:'detached'})
    await row('Bild 2.png').click({ button: 'right' })
    await page.getByText('Datei in den Papierkorb …').click()
    await page.waitForFunction(() => window.trashRequest === '/Fotos/Bild 2.png')
    assert.equal(await page.locator('.file-row').count(), 3)
    await page.evaluate(() => { window.trashConfirmed = true })
    await page.getByLabel('Mehr', { exact: true }).click()
    await page.getByText('Datei in den Papierkorb …').click()
    await page.waitForFunction(() => document.querySelectorAll('.file-row').length === 2)
    assert.equal(await page.locator('.file-row[aria-current=true] strong').innerText(), 'Bild 10.png')
    await row('Bild 10.png').locator('img').waitFor()
    await page.reload()
    await pick([['/Fotos/Bild 10.png', false]])
    await view.waitFor()
    assert.equal(await page.locator('.file-row').count(), 0, 'A single image opens without its folder')
    await page.getByLabel('Dateien und Seiten ein-/ausblenden').click()
    assert.equal(await page.locator('.file-row').count(), 2)
    assert.equal(await page.locator('.file-row[aria-current=true] strong').innerText(), 'Bild 10.png')
    const imageBox = await view.boundingBox()
    await page.keyboard.down('Alt')
    await page.mouse.move(imageBox.x+imageBox.width*.25,imageBox.y+imageBox.height*.25)
    await page.mouse.down()
    await page.mouse.move(imageBox.x+imageBox.width*.75,imageBox.y+imageBox.height*.75,{steps:5})
    await page.mouse.up()
    await page.keyboard.up('Alt')
    await page.locator('.area-frame button').waitFor()
    await page.keyboard.press('Meta+c')
    await page.waitForFunction(()=>window.copiedPixels)
    const [imageWidth,imageHeight]=await page.evaluate(()=>window.copiedPixels)
    assert.ok(Math.abs(imageWidth-120)<=1 && Math.abs(imageHeight-180)<=1)
    await page.evaluate(() => { window.testSelection = [['/Fotos', true], ['/Fotos/Bild 2.png', false], ['/Andere/Z.md', false]] })
    await page.keyboard.press('Meta+o')
    await page.waitForFunction(() => window.testSelection === null)
    await page.waitForFunction(() => document.querySelectorAll('.file-row').length === 4)
    await view.waitFor()
    assert.equal(await page.locator('.file-row').count(), 4)
    await row('Bild 2.png').locator('img').waitFor()
    await row('Bild 10.png').locator('img').waitFor()
    await page.reload()
    await pick([['/Music/Track.mp3', false]])
    await page.locator('.media-preview img').waitFor()
    await page.getByText('Testton').waitFor()
    assert.deepEqual(await page.evaluate(() => window.readPaths), [])
    assert.ok(await page.evaluate(() => window.tagReads.length && window.tagReads.every((size) => size <= 1024 * 1024)))
    await page.reload()
    await pick([['/Movie/Clip.mp4', false]])
    await page.waitForFunction(()=>document.querySelector('.video-surface > video')?.duration>0)
    const positionClip=async time=>{
      await clip.evaluate((el,time)=>{el.pause(); el.currentTime=time},time)
      await page.waitForFunction(()=>{
        const el=document.querySelector('.video-surface > video')
        return el.readyState>=2 && !el.seeking
      })
    }
    await positionClip(.3)
    await page.locator('.loop-toggle').click()
    await positionClip(1.4)
    await page.locator('.loop-toggle').click()
    await page.getByRole('button',{name:'Standbild aufnehmen'}).click()
    await page.getByRole('button',{name:'Standbild kopieren'}).click()
    await page.waitForFunction(()=>window.copiedPixels?.[0]===320 && window.copiedPixels?.[1]===240)
    await page.getByRole('button',{name:'Als PNG sichern …'}).click()
    await page.locator('.frame-capture [role=status]').filter({hasText:'Diese Datei gibt es schon'}).waitFor()
    assert.ok(await page.evaluate(()=>window.createNew && window.suggestedName.endsWith('.png')))
    await page.keyboard.press('Escape')
    await page.locator('.export-clip').click()
    await page.waitForFunction(()=>document.querySelector('.video-editor video')?.duration>0)
    assert.equal(await page.getByLabel('Anfang (s)').inputValue(),'0.3')
    assert.equal(await page.getByLabel('Ende (s)').inputValue(),'1.4')
    await page.locator('.video-editor button').filter({hasText:'Vorschau ·'}).click()
    await page.waitForFunction(()=>{
      const video=document.querySelector('.video-editor video')
      return video.paused && !video.seeking && video.currentTime>1.3
    })
    const stoppedAt = await page.locator('.video-editor video').evaluate(el=>el.currentTime)
    assert.ok(Math.abs(stoppedAt-1.4)<.02, `Clip should stop at 1.4 s, stopped at ${stoppedAt} s`)
    await page.getByText('MP4-Kopie sichern …').click()
    await page.getByText('MP4-Kopie gesichert.').waitFor()
    assert.deepEqual(await page.evaluate(()=>window.exported.segments),[[.3,1.4]])
    await page.keyboard.press('Escape')
    await page.locator('.loop-bar button').last().click()
    await page.getByText('Video bearbeiten').click()
    await page.waitForFunction(() => document.querySelector('.video-editor video')?.duration > 0)
    const strip=await page.locator('.film-track').boundingBox()
    await page.mouse.move(strip.x+strip.width*.35,strip.y+strip.height/2)
    await page.mouse.down()
    await page.mouse.move(strip.x+strip.width*.65,strip.y+strip.height/2,{steps:5})
    await page.mouse.up()
    await page.waitForFunction(()=>{
      const video=document.querySelector('.video-editor video')
      return video.paused && !video.seeking && Math.abs(video.currentTime/video.duration-.65)<.01
    })
    await page.getByLabel('Anfang (s)').fill('0.2')
    await page.getByLabel('Ende (s)').fill('1.9')
    await page.getByText('Teil entfernen').click()
    await page.getByLabel('Entfernen von').fill('0.6')
    await page.locator('.video-editor input').last().fill('1.2')
    await page.getByText('Bereich verdecken').click()
    const mask = await page.locator('.masks.drawing').boundingBox()
    await page.mouse.move(mask.x + 10, mask.y + 10)
    await page.mouse.down()
    await page.mouse.move(mask.x + 120, mask.y + 90, { steps: 4 })
    await page.mouse.up()
    await page.getByText('MP4-Kopie sichern …').click()
    await page.getByText('MP4-Kopie gesichert.').waitFor()
    const edited = await page.evaluate(() => window.exported)
    assert.deepEqual(edited.segments, [[0.2,0.6],[1.2,1.9]])
    assert.equal(edited.masks.length, 1)
    assert.deepEqual(errors, [])
    console.log(engine.name(), '– AVIF fallback, file and page sidebars, drafts, MP4, MP3 covers, pause, CSV, Markdown, code, SQL, static HTML, keyboard, responsive layout, new documents and simulated native picker and quick preview passed')
  } finally {
    await browser.close()
  }
}
