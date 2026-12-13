// Run against the built app. Count actual Tesseract jobs, including on a warm worker.
import { chromium, webkit } from 'playwright'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({locale:'de-DE',viewport:{width:1250,height:840}})
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('http://localhost/**', r => r.fulfill({path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html')}))
    await page.addInitScript(() => {
      window.jobs = 0
      const post = Worker.prototype.postMessage
      Worker.prototype.postMessage = function(message,...args) {
        if (message?.action === 'recognize') window.jobs++
        return post.call(this, message, ...args)
      }
    })
    await page.goto('http://localhost/')
    const open = () => page.locator('input[type=file]').first().setInputFiles(resolve('Beispieldaten/22 Scan mit drei Seiten.pdf'))
    const save = page.getByRole('button',{name:'Durchsuchbare PDF sichern …'})
    await open()
    await save.waitFor({timeout:90000})
    const count = await page.evaluate(() => window.jobs)
    assert.ok(count >= 3)
    const download = page.waitForEvent('download')
    await save.click()
    const file = await download
    assert.match(file.suggestedFilename(),/durchsuchbar\.pdf$/)
    const text = execFileSync('pdftotext',[await file.path(),'-'],{encoding:'utf8'})
    const sheets = text.split('\f').filter(p=>p.trim())
    assert.equal(sheets.length,3)
    assert.ok(sheets.every(s => s.trim().length > 20))
    await page.getByRole('button',{name:'Zur Startseite'}).click()
    await page.getByRole('button',{name:'Leeres Dokument'}).waitFor()
    await open()
    for (const i of [0,1,2]) {
      const sheet = page.locator('.viewer-page').nth(i)
      await sheet.scrollIntoViewIfNeeded()
      await sheet.locator('.ocr-layer span').first().waitFor({state:'attached',timeout:4000})
    }
    await page.waitForTimeout(1500)
    assert.equal(await page.evaluate(() => window.jobs),count)
    assert.equal(await save.count(),0)
    assert.deepEqual(errors,[])
    console.log(engine.name(),'3 searchable pages, OCR jobs on reopen: 0')
  } finally { await browser.close() }
}
