// Run the macOS picker flow with real fixtures and a simulated native bridge.
// The Rust scope test checks access to the same files through tauri-plugin-fs.
import { chromium, webkit } from 'playwright'
import { resolve, basename } from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const root = resolve('Beispieldaten')
const files = readdirSync(root).filter(name=>/^(0\d|10) /.test(name)).sort().map(f=>resolve(root,f))
assert.equal(files.length,11)
const samples = Object.fromEntries(files.map(path=>[path,readFileSync(path).toString('base64')]))

for (const engine of [chromium,webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({locale:'de-DE',viewport:{width:1250,height:800}})
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', e=>errors.push(e.message))
    await page.route('http://localhost/**',r=>r.fulfill({path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html')}))
    await page.addInitScript(({root,samples})=>{
      Object.defineProperty(navigator,'platform',{value:'MacIntel'})
      window.recents=[]
      window.codeWaves=0
      document.addEventListener('animationstart',e=>{
        if (e.animationName==='code-wave' && e.target.matches('.qr-codes > button')) window.codeWaves++
      })
      window.__TAURI_INTERNALS__ = {
        metadata:{currentWindow:{label:'main'}},
        transformCallback:()=>1,
        invoke:async (name,args)=>{
          switch(name) {
            case 'plugin:opener|open_url': window.openedUrl = args.url; return
            case 'print_pdf': window.printedPDF=new TextDecoder().decode(args.slice(0,5)); return
            case 'plugin:window|is_fullscreen': return !!window.full
            case 'plugin:window|set_fullscreen': window.full = args.value; return
            case 'recent_items': return window.recents
            case 'remember_recent': window.recents.push([args.path,args.path===root]); return
            case 'reopen_recent': window.reopened=args.path; return
            case 'forget_recent': window.recents=[]; return []
            case 'quick_preview': return false
            case 'take_opened_files': return []
            case 'plugin:event|listen': return 1
            case 'pick_items': return [[root,true]]
            case 'list_folder': return Object.keys(samples)
            case 'thumbnail_bytes':
            case 'read_text_preview':
            case 'plugin:fs|read_file':
              return Uint8Array.from(atob(samples[args.path]),c=>c.charCodeAt(0)).buffer
            default: throw new Error('Unexpected native call '+name)
          }
        }
      }
    },{root,samples})
    await page.goto('http://localhost/')
    await page.locator('.open-picker button').click()
    for (const [i,file] of files.entries()) {
      if (i) await page.locator('.file-row').filter({hasText:basename(file)}).click()
      await page.waitForFunction(name=>document.querySelector('.file-row[aria-current=true] strong')?.textContent===name,basename(file))
      const selector = i===0 || i===10 ? '.reading-area article h1' : i===9 ? '.book-content article' :
        i>=4 && i<=6 ? '.qr-codes > button' : '.viewer-page:not(.is-loading) canvas'
      await page.locator(selector).first().waitFor()
      assert.equal(await page.locator('.preview-message[role=alert]').count(),0)
      if (i===0 || i===1) {
        await page.keyboard.press('Meta+p')
        const modal=page.locator('dialog.document-proof[open]')
        await modal.locator('canvas:visible').first().waitFor()
        assert.equal(await page.evaluate(()=>window.printedPDF),undefined)
        if (!i) {
          await modal.locator('.is-primary').click()
          await page.waitForFunction(()=>window.printedPDF==='%PDF-')
          await page.evaluate(()=>{delete window.printedPDF})
        } else await modal.getByText('Abbrechen').click()
        await modal.waitFor({state:'detached'})
      }
      if (i===7 || i===8) {
        const alreadyFull = i===8
        await page.evaluate(full=>{window.full=full},alreadyFull)
        await page.getByRole('button',{name:'Präsentieren',exact:true}).click()
        await page.locator('.presentation img[alt="Folie 1"]').waitFor()
        await page.waitForFunction(()=>window.full===true)
        const nav=page.locator('.presentation nav')
        const laser=nav.getByRole('button',{name:'Laserpointer'})
        await laser.hover()
        await page.waitForFunction(()=>getComputedStyle(document.querySelector('.presentation nav')).opacity==='0')
        await page.mouse.move(660,749)
        await laser.click()
        await page.mouse.move(390,240)
        const dot=page.locator('.presentation .laser-dot')
        await dot.waitFor()
        const box=await dot.boundingBox()
        assert.equal(box.x+box.width/2,390)
        assert.equal(box.y+box.height/2,240)
        await page.mouse.click(590,280)
        await page.waitForFunction(()=>getComputedStyle(document.querySelector('.presentation nav')).opacity==='0')
        assert.ok(await page.locator('.presentation img[alt="Folie 1"]').isVisible())
        await page.mouse.move(435,340)
        assert.equal(await nav.evaluate(el=>getComputedStyle(el).opacity),'0')
        await page.keyboard.press('l')
        await dot.waitFor({state:'hidden'})
        await page.keyboard.press('ArrowRight')
        await page.locator('.presentation img[alt="Folie 2"]').waitFor()
        await page.keyboard.press('Escape')
        await page.locator('.presentation').waitFor({state:'detached'})
        await page.waitForFunction(full=>window.full===full,alreadyFull)
      }
      if (i>=4 && i<=6) await page.waitForFunction(count=>window.codeWaves===count,i-3)
      if (i===4) {
        const button=page.locator('.qr-codes > button')
        await button.hover()
        await page.locator('.qr-codes p').waitFor()
        assert.equal(await page.evaluate(()=>window.openedUrl),undefined)
        await button.click()
        await page.locator('.value-popover').getByText('Öffnen').click()
        await page.waitForFunction(()=>window.openedUrl==='https://example.org/mondsee')
      }
      console.log(engine.name(),basename(file))
    }
    for (const i of [4,5,6,4]) {
      await page.locator('.file-row').filter({hasText:basename(files[i])}).click()
      await page.waitForFunction(name=>document.querySelector('.file-row[aria-current=true] strong')?.textContent===name,basename(files[i]))
      await page.locator('.qr-codes > button').waitFor()
    }
    await page.locator('.qr-codes > button').hover()
    await page.locator('.qr-codes p').waitFor()
    assert.equal(await page.evaluate(()=>window.codeWaves),3)
    await page.getByLabel('Zur Startseite').click()
    await page.locator('.recent-history').waitFor()
    assert.deepEqual(await page.evaluate(()=>window.recents),[[root,true]])
    await page.locator('.recent-history button[title]').first().click()
    await page.locator('.reading-area article h1').first().waitFor()
    assert.equal(await page.evaluate(()=>window.reopened),root)
    await page.getByLabel('Zur Startseite').click()
    await page.getByText('Verlauf leeren').click()
    await page.locator('.recent-history').waitFor({state:'detached'})
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
}
