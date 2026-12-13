import {unzipSync,zipSync,strFromU8,strToU8} from 'fflate'
import {execFileSync} from 'node:child_process'
import {chromium,webkit} from 'playwright'
import {readFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const files=readdirSync('Beispieldaten')
const path=id=>resolve('Beispieldaten',files.find(s=>s.startsWith(id+' ')))
for(const engine of [chromium,webkit]) {
  const browser=await engine.launch()
  try {
    const page=await browser.newPage({locale:'de-DE',viewport:{width:1250,height:840}})
    const errors=[]
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message,e.stack?.slice(0,480))})
    page.on('dialog',dialog=>dialog.type()==='beforeunload'?dialog.accept():dialog.dismiss())
    page.setDefaultTimeout(10000)
    await page.route('http://localhost/**',r=>r.fulfill({path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html')}))
    const open=async id=>{
      await page.goto('http://localhost/')
      await page.locator('input[type=file]').first().setInputFiles(path(id))
      console.log(engine.name(),id)
    }
    await page.goto('http://localhost/')
    const settings=page.locator('dialog.settings')
    for(const [name,choice,save,open] of [['Einstellungen','en','Sichern','Blank document'],['Settings','de','Save','Leeres Dokument']]) {
      await page.getByRole('button',{name,exact:true}).click()
      const selected=settings.locator('[role=tab][aria-selected=true]')
      await selected.waitFor()
      assert.equal(await selected.evaluate(el=>getComputedStyle(el).outlineStyle),'none')
      assert.equal(await settings.locator('footer').count(),0)
      await page.keyboard.press('ArrowDown')
      await settings.locator('#panel-shortcuts').waitFor()
      assert.equal(await selected.evaluate(el=>getComputedStyle(el).outlineStyle),'solid')
      await page.keyboard.press('End')
      const info=settings.locator('#panel-info')
      await info.waitFor()
      assert.ok(await info.evaluate(el=>el.scrollHeight===el.clientHeight && el.scrollWidth===el.clientWidth))
      const nav=await settings.getByRole('tablist').boundingBox()
      assert.ok(nav.x+nav.width<=(await info.boundingBox()).x+1)
      await page.keyboard.press('Home')
      const initial=await settings.locator('#panel-general select').inputValue()
      await settings.locator('#panel-general select').selectOption(choice)
      await settings.locator('footer').waitFor()
      await settings.locator('#panel-general select').selectOption(initial)
      await settings.locator('footer').waitFor({state:'detached'})
      await settings.locator('#panel-general select').selectOption(choice)
      await settings.getByRole('button',{name:save,exact:true}).click()
      await settings.waitFor({state:'detached'})
      await page.getByRole('button',{name:open,exact:true}).waitFor()
    }
    const exportText=async label=>{
      await page.getByLabel('Mehr',{exact:true}).click()
      const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('menuitem',{name:label}).click()])
      assert.match(file.suggestedFilename(),/\.pdf$/)
      return execFileSync('pdftotext',['-layout',await file.path(),'-'],{encoding:'utf8'})
    }
    await open('06')
    const word=page.locator('.ocr-layer span').first()
    await word.waitFor({timeout:45000})
    const original=await word.textContent()
    await page.keyboard.press('Control+Shift+p')
    const palette=page.getByRole('combobox',{name:'Befehl suchen'})
    await palette.waitFor()
    assert.ok(await palette.evaluate(el=>el===document.activeElement && getComputedStyle(el).outlineStyle==='none'))
    await palette.fill('korrigieren')
    await page.keyboard.press('Enter')
    await page.locator('.corrections input').first().fill('Mondufer')
    await page.getByRole('button',{name:'Übernehmen',exact:true}).click()
    await page.locator('.ocr-layer').getByText('Mondufer',{exact:true}).waitFor()
    await page.keyboard.press('Control+z')
    await page.waitForFunction(text=>document.querySelector('.ocr-layer span')?.textContent===text,original)
    console.log(engine.name(),'language switch and OCR correction with undo passed')
    for (const [id,label] of [['60','Abend am Mondsee'],['61','Abend am Mondsee'],['64','Mondsee/62 Abendmessung.xlsx'],['65','Steg Nord'],['66','lea@example.org']]){
      await open(id)
      await page.locator('article').getByText(label,{exact:false}).first().waitFor()
      if (id==='60'||id==='61') assert.match(await exportText('Text als PDF sichern'),/Abend am Mondsee/)
    }
    for(const id of ['62','63']){
      await open(id)
      await page.locator('td').getByText('leicht bewölkt',{exact:true}).first().waitFor()
      await page.getByLabel('Tabellenblatt').selectOption({label:'Im Wald'})
      await page.locator('td').getByText('Lichtung',{exact:true}).first().waitFor()
      const single=await exportText('Tabellenblatt als PDF sichern')
      assert.match(single,/Lichtung/)
      assert.doesNotMatch(single,/leicht bewölkt/)
      const all=await exportText('Alle sichtbaren Blätter als PDF sichern')
      assert.match(all,/leicht bewölkt.*\f.*Im Wald.*Lichtung/s)

      // An export of the whole workbook must respect hidden sheets.
      const archive=unzipSync(readFileSync(path(id)))
      const xlsx=id==='62'
      const key=xlsx?'xl/workbook.xml':'content.xml'
      const xml=strFromU8(archive[key])
      archive[key]=strToU8(xlsx ? xml.replace('state="visible"','state="veryHidden"') :
        xml.replace('table:name="Am Steg"','table:name="Am Steg" table:display="false"'))
      await page.goto('http://localhost/')
      await page.locator('input[type=file]').first().setInputFiles({
        name:xlsx?'hidden.xlsx':'hidden.ods', mimeType:'application/octet-stream', buffer:Buffer.from(zipSync(archive)),
      })
      await page.locator('td').getByText('Lichtung',{exact:true}).first().waitFor()
      const visible=await exportText('Alle sichtbaren Blätter als PDF sichern')
      assert.match(visible,/Lichtung/)
      assert.doesNotMatch(visible,/leicht bewölkt|Am Steg/)
    }
    await open('01')
    await page.locator('.viewer-page:not(.is-loading)').first().waitFor()
    await page.keyboard.press('Control+Shift+p')
    const search=page.getByRole('combobox',{name:'Befehl suchen'})
    await search.fill('vergleichen')
    await page.keyboard.press('Enter')
    await page.locator('.compare input[type=file]').setInputFiles(path('02'))
    await page.locator('.compare section canvas').waitFor()
    await page.getByLabel('Unterschiede hervorheben').check()
    await page.locator('.compare .difference img').waitFor()
    await page.keyboard.press('Escape')
    await page.goto('http://localhost/')
    await page.locator('input[webkitdirectory]').evaluate((el,base64)=>{
      const files=['A.png','B.png','C.png'].map(name=>{
        const file=new File([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],name)
        Object.defineProperty(file,'webkitRelativePath',{value:'Bilder/'+name})
        return file
      })
      Object.defineProperty(el,'files',{value:files})
      el.dispatchEvent(new Event('change',{bubbles:true}))
    },readFileSync(path('04')).toString('base64'))
    for(const name of ['A.png','B.png']) {
      await page.locator('.viewer-page:not(.is-loading)').waitFor()
      await page.getByText(name,{exact:true}).first().waitFor()
      await page.keyboard.press('Control+r')
      await page.keyboard.press('ArrowRight')
      await page.waitForFunction(old=>!document.title.startsWith(old+' '),name[0])
    }
    const persisted=()=>page.evaluate(()=>new Promise(resolve=>{
      const db=indexedDB.open('vorschau-web')
      db.onsuccess=()=>{
        const req=db.result.transaction('session').objectStore('session').get('current')
        req.onsuccess=()=>{db.result.close(); resolve(req.result ? 1+req.result.others.length : 0)}
      }
    }))
    async function waitForDrafts(n){
      for(let i=0;i<80;i++){
        if(await persisted()===n) return
        await page.waitForTimeout(100)
      }
      assert.equal(await persisted(),n)
    }
    await waitForDrafts(2)
    await page.reload()
    await page.locator('.restore').nth(1).waitFor()
    assert.deepEqual((await page.locator('.restore strong').allTextContents()).sort(),['A','B'])
    await page.locator('.restore').first().getByText('Verwerfen').click()
    await page.waitForFunction(()=>document.querySelectorAll('.restore').length===1)
    await waitForDrafts(1)
    await page.getByText('Wiederherstellen',{exact:true}).click()
    await page.locator('.viewer-page:not(.is-loading)').waitFor()
    await page.reload()
    await page.locator('.restore').first().waitFor()
    assert.equal(await page.locator('.restore').count(),1)
    assert.deepEqual(errors,[])
    console.log(engine.name(),'office, archive, calendar, contacts, compare, palette, multi-document recovery passed')
  } finally {await browser.close()}
}
