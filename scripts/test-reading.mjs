import { chromium, webkit } from 'playwright'
import { resolve } from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import QRCode from 'qrcode'
import {PDFDocument} from 'pdf-lib'

const files=readdirSync('Beispieldaten')
for (const engine of [chromium,webkit]) {
  const browser=await engine.launch()
  try {
    const page=await browser.newPage({locale:'de-DE',viewport:{width:1130,height:768}})
    page.setDefaultTimeout(30000)
    const errors=[]
    page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
    await page.route('http://localhost/**',r=>r.fulfill({path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html')}))
    await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}}))
    const open=async (prefix,buffer)=>{
      await page.goto('http://localhost/')
      const name=buffer ? prefix : files.find(s=>s.startsWith(prefix))
      console.log(engine.name(),name)
      await page.locator('input[type=file]').first().setInputFiles({name,mimeType:'application/octet-stream',buffer:buffer || readFileSync(resolve('Beispieldaten',name))})
    }
    const click=name=>page.getByRole('button',{name,exact:true}).click()
    const mark=async selector=>{
      await page.locator(selector).first().evaluate(el=>{
        const range=document.createRange()
        range.selectNodeContents(el)
        getSelection().removeAllRanges()
        getSelection().addRange(range)
      })
      await page.locator('.selection-actions').getByText('Hervorheben').click()
      await page.locator(selector+' mark').first().click()
      await page.locator('.mark-note textarea').fill('Meine Notiz')
      await click('Kommentar übernehmen')
    }
    await open('20b')
    const left=async selector=>(await page.locator(selector).first().boundingBox()).x
    await page.locator('.mail-preview pre').waitFor()
    assert.ok(Math.abs(await left('.mail-preview h1')-await left('.mail-preview pre'))<2)
    await click('Treffpunkt.eml öffnen')
    await mark('.mail-preview pre')
    await click('Abend am See.pdf öffnen')
    await page.locator('.viewer-page:not(.is-loading)').first().waitFor()
    await click('Anhang drucken …')
    await page.locator('dialog.document-proof[open] canvas:visible').first().waitFor()
    await click('Abbrechen')
    await click('Zurück zur E-Mail')
    await page.locator('.mail-preview pre mark').waitFor()
    await click('Zurück zur E-Mail')
    await click('Einladung.msg öffnen')
    await page.getByText('Einladung zum Mondsee',{exact:true}).first().waitFor()
    await click('Zurück zur E-Mail')
    await click('Plan.pdf öffnen')
    await page.locator('.viewer-page:not(.is-loading)').first().waitFor()
    await open('21b')
    await click('Reiseplan.msg öffnen')
    const saving=page.waitForEvent('download')
    await click('Am See.pdf sichern')
    assert.deepEqual(readFileSync(await (await saving).path()),readFileSync('Beispieldaten/01 Mondsee Querformat.pdf'))
    await click('Am See.pdf öffnen')
    await page.locator('.viewer-page:not(.is-loading)').first().waitFor()
    await click('Zurück zur E-Mail')
    await page.getByText('Reiseplan für den Mondsee',{exact:true}).waitFor()
    await open('20 ')
    const mailBody=page.frameLocator('.mail-preview iframe').locator('body')
    await mailBody.waitFor()
    const htmlStart=(await mailBody.boundingBox()).x+await mailBody.evaluate(el=>parseFloat(getComputedStyle(el).paddingLeft))
    assert.ok(Math.abs(await left('.mail-preview h1')-htmlStart)<2)
    assert.ok(htmlStart - await left('.mail-preview') <= 33)
    for (const colorScheme of ['dark','light']) {
      await page.emulateMedia({colorScheme})
      await page.waitForFunction(mode=>document.documentElement.dataset.theme===mode,colorScheme)
      const colors=el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).color]
      const outer=await page.locator('.mail-preview').evaluate(colors)
      const frame=await page.locator('.mail-preview iframe').elementHandle().then(el=>el.contentFrame())
      await frame.waitForFunction(dark=>matchMedia('(prefers-color-scheme: dark)').matches===dark,colorScheme==='dark')
      assert.deepEqual(await mailBody.evaluate(el=>{
        const win=el.ownerDocument.defaultView
        return [win.getComputedStyle(el.ownerDocument.documentElement).backgroundColor,win.getComputedStyle(el.querySelector('h2')).color]
      }),outer)
    }
    // A manual theme also applies inside the sandboxed mail frame.
    for (const [mode,scheme] of [['Dunkel','dark'],['Hell','light'],['System','light']]) {
      await page.keyboard.press('Control+Comma')
      const dialog=page.locator('dialog.settings')
      await dialog.getByRole('radio',{name:mode,exact:true}).check()
      const reloaded=page.waitForEvent('framenavigated',frame=>frame.parentFrame()===page.mainFrame())
      await dialog.getByRole('button',{name:'Sichern',exact:true}).click()
      await reloaded
      await dialog.waitFor({state:'detached'})
      assert.equal(await page.locator('html').getAttribute('data-theme'),scheme)
      const expected=await page.locator('.mail-preview').evaluate(el=>getComputedStyle(el).backgroundColor)
      assert.equal(await mailBody.evaluate(el=>getComputedStyle(el.ownerDocument.documentElement).backgroundColor),expected)
    }
    await click('Lesen und markieren')
    await mark('.mail-preview pre')
    await page.emulateMedia({colorScheme:'dark'})
    await open('Farbige Nachricht.eml',Buffer.from([
      'Subject: Test','From: Team <team@example.org>','MIME-Version: 1.0','Content-Type: text/html; charset=utf-8','',
      '<p style="color:#003366;background-color:#f0f8ff">Ein Hinweis</p>'
    ].join('\r\n')))
    const hint=page.frameLocator('.mail-preview iframe').getByText('Ein Hinweis')
    await hint.waitFor()
    assert.equal(await hint.evaluate(el=>getComputedStyle(el).color),'rgb(238, 243, 255)')
    const original=page.waitForEvent('framenavigated',frame=>frame.parentFrame()===page.mainFrame())
    await click('Originalfarben')
    await original
    assert.equal(await hint.evaluate(el=>getComputedStyle(el).color),'rgb(0, 51, 102)')
    assert.equal(await hint.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(240, 248, 255)')
    await page.emulateMedia({colorScheme:'light'})
    await page.locator('.mail-colors').waitFor({state:'hidden'})
    await open('18 ')
    await page.locator('.payment-hint').waitFor()
    await mark('.invoice-preview h1')
    await open('09 ')
    await mark('[data-book-text] p')
    await click('Nächstes Kapitel')
    await click('Markierungen und Notizen')
    await page.locator('.text-quote').click()
    await page.locator('[data-book-text] mark').first().waitFor()
    assert.equal(await page.getByLabel('Inhaltsverzeichnis').inputValue(),'0')
    await open('09 ')
    await page.locator('[data-book-text] mark').first().waitFor()
    const article=page.locator('.book-content article')
    const font=()=>article.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))
    const initial=await font()
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('preview-magnify',{detail:[1.2,.5,.5]})))
    await page.waitForFunction(value=>parseFloat(getComputedStyle(document.querySelector('.book-content article')).fontSize)>value,initial)
    const middle=await font()
    await article.evaluate(el=>el.dispatchEvent(Object.assign(new Event('gesturechange',{bubbles:true}),{scale:1.2})))
    await page.waitForFunction(value=>parseFloat(getComputedStyle(document.querySelector('.book-content article')).fontSize)>value,middle)
    const highlight=page.locator('[data-book-text] mark').first()
    await highlight.click()
    await page.waitForFunction(()=>document.activeElement?.matches('.mark-note textarea'))
    await page.locator('.mark-note textarea').evaluate(el=>el.select())
    await page.keyboard.press('Delete')
    await page.keyboard.press('Backspace')
    assert.equal(await page.locator('.mark-note textarea').inputValue(),'')
    assert.ok(await highlight.isVisible())
    await page.keyboard.press('Escape')
    assert.ok(await highlight.evaluate(el=>document.activeElement===el))
    await page.keyboard.press('Enter')
    assert.equal(await page.locator('.mark-note textarea').inputValue(),'Meine Notiz')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Delete')
    await highlight.waitFor({state:'detached'})
    await open('09 ')
    await page.locator('[data-book-text] p').first().waitFor()
    assert.equal(await page.locator('[data-book-text] mark').count(),0)
    const pdf=await PDFDocument.create()
    const sheet=pdf.addPage([595,842])
    sheet.drawImage(await pdf.embedPng(await QRCode.toBuffer('https://example.org/oben',{scale:8})),
      {x:445,y:690,width:125,height:125})
    await page.setViewportSize({width:1100,height:620})
    await open('A4.pdf',Buffer.from(await pdf.save()))
    const target=page.locator('.qr-codes > button')
    const popup=page.locator('.value-popover')
    for (const zoom of [false,true]) {
      if (zoom) {
        await page.keyboard.press('Escape')
        await page.mouse.move(1,1)
        await page.keyboard.press('Control+=')
        await page.locator('.viewer').evaluate(el=>{el.scrollLeft=el.scrollWidth;el.scrollTop=25})
      }
      await target.hover()
      console.log('A4 target',zoom,await target.boundingBox(),await target.getAttribute('aria-expanded'))
      await popup.waitFor()
      const [view,paper,button,shown]=await Promise.all([page.locator('.viewer'),page.locator('.viewer-page').first(),target,popup].map(el=>el.boundingBox()))
      assert.ok(shown.y>=button.y+button.height-1 && shown.y<button.y+button.height+18,JSON.stringify({button,shown}))
      for (const rect of [view,paper]) assert.ok(shown.x>=rect.x && shown.x+shown.width<=rect.x+rect.width+1 &&
        shown.y>=rect.y && shown.y+shown.height<=rect.y+rect.height+1,JSON.stringify({shown,rect}))
    }
    const url='https://example.org/weg?text='+'lange-adresse'.repeat(90)
    await page.setViewportSize({width:365,height:550})
    await open('Lang.png',await QRCode.toBuffer(url,{scale:6}))
    const code=page.locator('.qr-codes > button')
    await code.hover()
    const panel=page.locator('.value-popover')
    const content=panel.locator('p')
    assert.equal(await content.innerText(),url)
    const box=await panel.boundingBox()
    assert.ok(box.x>=0 && box.x+box.width<=365 && box.y>=0 && box.y+box.height<=550,JSON.stringify(box))
    assert.ok(await content.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop>0 && el.scrollWidth<=el.clientWidth+1}))
    await panel.getByLabel('Kopieren').click()
    await page.waitForFunction(value=>window.copied===value,url)
    assert.equal(await panel.locator('a').getAttribute('href'),url)
    assert.deepEqual(errors,[])
  } finally {await browser.close()}
}
