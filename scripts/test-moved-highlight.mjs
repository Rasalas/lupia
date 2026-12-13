import { chromium, webkit } from 'playwright'
import { PDFDocument } from 'pdf-lib'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

// Both lines have the same baseline offset, font and width. Moving the
// highlight changes its quotation but must not overwrite the attached note.
const doc=await PDFDocument.create()
const paper=doc.addPage([600,760])
for (const n of [1,2]) paper.drawText('Beispiel Nummer '+n,{x:60,y:650-50*n,size:22})
const file={name:'Zitate.pdf',mimeType:'application/pdf',buffer:Buffer.from(await doc.save())}
for (const engine of [chromium,webkit]) {
  const browser=await engine.launch()
  try {
    const page=await browser.newPage({locale:'de-DE',viewport:{width:1250,height:840}})
    page.setDefaultTimeout(10000)
    await page.route('http://localhost/**',route=>route.fulfill({path:resolve('dist',new URL(route.request().url()).pathname.slice(1)||'index.html')}))
    await page.goto('http://localhost/')
    await page.locator('input[type=file]').first().setInputFiles(file)
    const line=n=>page.locator('.viewer .textLayer span').filter({hasText:'Beispiel Nummer '+n}).first()
    await line(1).evaluate(el=>getSelection().selectAllChildren(el))
    await page.getByText('Notiz',{exact:true}).click()
    await page.getByLabel('Notiz',{exact:true}).fill('Unveränderter Kommentar')
    await page.getByText('Übernehmen',{exact:true}).click()
    const quote=page.locator('.highlights-panel blockquote')
    assert.match(await quote.innerText(),/Nummer 1/)
    await page.locator('.viewer .ann-highlight rect').first().scrollIntoViewIfNeeded()
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    const start=await line(1).boundingBox()
    const end=await line(2).boundingBox()
    await page.mouse.move(start.x+20,start.y+start.height/2)
    await page.mouse.down()
    await page.mouse.move(end.x+20,end.y+end.height/2,{steps:10})
    await page.mouse.up()
    assert.match(await quote.innerText(),/Nummer 2/)
    await page.getByText('Unveränderter Kommentar').waitFor()
    assert.equal(await page.locator('.mark-note').count(),0)
    await page.locator('.viewer .ann-highlight rect').first().click()
    assert.equal(await page.locator('.mark-note textarea').inputValue(),'Unveränderter Kommentar')
    await page.locator('.mark-note textarea').fill('Neue Notiz')
    await page.getByLabel('Kommentar übernehmen').click()
    await page.locator('.highlights-panel p').filter({hasText:'Neue Notiz'}).waitFor()
    assert.match(await quote.innerText(),/Nummer 2/)
    const highlight=page.locator('.viewer .ann-highlight rect').first()
    await highlight.click()
    await page.locator('.mark-note').getByLabel('Markierung entfernen').click()
    await highlight.waitFor({state:'detached'})
    await page.keyboard.press('Control+z')
    await page.locator('.highlights-panel p').filter({hasText:'Neue Notiz'}).waitFor()
    await highlight.click()
    await page.keyboard.press('Escape')
    await page.keyboard.down('Delete')
    await highlight.waitFor({state:'detached'})
    await page.keyboard.down('Delete')
    await page.keyboard.up('Delete')
    assert.equal(await page.locator('.viewer-page').count(),1)
    console.log(engine.name(),'move, edit, remove and undo highlight without deleting page')
  } finally {await browser.close()}
}
