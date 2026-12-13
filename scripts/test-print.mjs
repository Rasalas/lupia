// Test the native job boundary without sending anything to a printer.
import {chromium,webkit} from 'playwright'
import {PDFDocument,decodePDFRawStream} from 'pdf-lib'
import {resolve} from 'node:path'
import {readdirSync,readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const files=readdirSync('Beispieldaten')
for(const engine of [chromium,webkit]) {
  const browser=await engine.launch()
  try {
    const page=await browser.newPage({locale:'de-DE',viewport:{width:1250,height:855},colorScheme:'dark'})
    page.setDefaultTimeout(12000)
    const errors=[]
    page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
    await page.route('http://localhost/**',r=>r.fulfill({path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html')}))
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,'platform',{value:'MacIntel'})
      window.__TAURI_INTERNALS__={transformCallback:()=>1,invoke:async(name,bytes,config)=>{
        switch(name) {
          case 'set_interface':window.interfaceOptions=bytes;return
          case 'quick_preview':return false
          case 'recent_items':case 'take_opened_files':return []
          case 'plugin:event|listen':return 1
          case 'print_queues':return ['Testdrucker','Einfach']
          case 'printer_options':return bytes.printer==='Einfach'?{PageSize:['A4']}:
            {PageSize:['*A4','A5','Letter'],Duplex:['*None','DuplexNoTumble','DuplexTumble'],ColorModel:['Gray','*RGB'],InputSlot:['*Auto','Tray1'],cupsPrintQuality:['Draft','*Normal','High']}
          case 'print_direct':
            window.job=config.headers
            if (window.rejectJob) throw Error('spool')
            window.output=bytes
            return
          case 'plugin:dialog|save':return '/Test.pdf'
          case 'plugin:fs|write_file':window.saved=bytes;return
          default:throw Error('Unhandled '+name)
        }
      }}
    })
    const modal=page.getByRole('dialog',{name:'Druckvorschau'})
    const click=name=>modal.getByRole('button',{name,exact:true}).click()
    const open=async(prefix,selector)=>{
      await page.goto('http://localhost/')
      await page.locator('input[type=file]').first().setInputFiles(resolve('Beispieldaten',files.find(s=>s.startsWith(prefix))))
      await page.locator(selector).first().waitFor()
      await page.keyboard.press('Meta+p')
      await modal.locator('canvas:visible').first().waitFor()
      assert.deepEqual(await page.evaluate(()=>window.interfaceOptions),{german:true,theme:'system'})
      await modal.getByRole('combobox',{name:'Drucker',exact:true}).waitFor()
    }
    const shot=async label=>{if(process.env.PREVIEW_SHOTS) {
      await page.mouse.move(0,0)
      await modal.screenshot({path:resolve(process.env.PREVIEW_SHOTS,'pv-'+label+'-'+engine.name()+'.png')})
    }}
    const output=key=>page.evaluate(k=>Array.from(window[k]),key).then(a=>Buffer.from(a))
    {
      const check=async (name,buffer,selector)=>{
        await page.goto('http://localhost/')
        await page.locator('input[type=file]').first().setInputFiles({name,buffer,mimeType:'application/octet-stream'})
        await page.locator(selector).first().waitFor()
        await page.keyboard.press('Meta+p')
        await modal.locator('canvas:visible').first().waitFor()
      }
      const mail=Buffer.from(['MIME-Version: 1.0','From: User <mail@example.org>','Subject: Test','Content-Type: multipart/mixed; boundary=example','',
        '--example','Content-Type: text/plain','','Test','--example','Content-Type: text/csv; name="test.csv"','Content-Disposition: attachment; filename="test.csv"','','Name,api_key','Anna,never_print_this','--example--',''].join('\r\n'))
      await check('Test.eml',mail,'.mail-files button')
      await modal.locator('.print-files input').first().check()
      await modal.getByText('Seite 1 von 2',{exact:true}).waitFor()
      await click('Als PDF sichern …')
      await modal.waitFor({state:'hidden'})
      const text=execFileSync('pdftotext',['-','-'],{input:await output('saved'),encoding:'utf8'})
      assert.match(text,/Anna/)
      assert.doesNotMatch(text,/never_print_this/)
      console.log(engine.name(),'masked attachment confirmed in PDF')
      const jpeg=readFileSync(resolve('Beispieldaten',files.find(s=>s.startsWith('32 '))))
      const exif=Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000','hex')
      await check('Test.jpg',Buffer.concat([jpeg.subarray(0,2),exif,jpeg.subarray(2)]),'.viewer-page:not(.is-loading)')
      await click('Als PDF sichern …')
      await modal.waitFor({state:'hidden'})
      const doc=await PDFDocument.load(await output('saved'))
      const stream=doc.context.lookup(doc.getPage(0).node.Contents().get(0))
      const operators=new TextDecoder().decode(decodePDFRawStream(stream).decode())
      assert.match(operators,/0 -[0-9.]+ [0-9.]+ 0 0 [0-9.]+ cm/)
      console.log(engine.name(),'verified EXIF orientation 6 in print PDF')
    }
    await open('02 ','.viewer-page:not(.is-loading)')
    await modal.getByText(/enthält die eingebettete/).waitFor()
    await click('Als PDF sichern …')
    await modal.waitFor({state:'hidden'})
    assert.ok((await output('saved')).equals(readFileSync(resolve('Beispieldaten',files.find(s=>s.startsWith('02 '))))))
    await open('20b ','.mail-files button')
    await shot('mail')
    assert.equal(await modal.locator('.print-files input:checked').count(),0)
    await click('Alle')
    await modal.getByText('Seite 1 von 6',{exact:true}).waitFor()
    const pages = modal.getByRole('combobox',{name:'Seiten',exact:true})
    await pages.selectOption('custom')
    await modal.getByLabel('Seitenbereich').fill('2–4')
    await modal.getByText('Seite 1 von 3',{exact:true}).waitFor()
    await pages.selectOption('all')
    await modal.getByText('Seite 1 von 6',{exact:true}).waitFor()
    await click('Nächste Druckseite')
    await modal.getByText('Seite 2 von 6',{exact:true}).waitFor()
    const stack=modal.locator('.print-stage')
    assert.equal(await stack.locator('.print-sheet').count(),6)
    await stack.evaluate(el=>{el.scrollTop=el.scrollHeight})
    await modal.getByText('Seite 6 von 6',{exact:true}).waitFor()
    await stack.locator('[data-sheet="6"] canvas:visible').waitFor()
    assert.ok(await stack.locator('canvas').count()<6)
    await click('Druckvorschau vergrößern')
    await stack.locator('[data-sheet="6"] canvas:visible').waitFor()
    await click('Ganze Druckseite')
    await stack.evaluate(el=>{el.scrollTop=el.children[3].offsetTop-100})
    await modal.getByText('Seite 4 von 6',{exact:true}).waitFor()
    await stack.locator('[data-sheet="4"] canvas:visible').waitFor()
    await shot('stack')
    await page.setViewportSize({width:360,height:690})
    await shot('narrow')
    await modal.getByText('Seite 4 von 6',{exact:true}).waitFor()
    assert.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    await page.setViewportSize({width:1250,height:855})
    await modal.locator('canvas:visible').first().waitFor()
    await click('Als PDF sichern …')
    await modal.waitFor({state:'hidden'})
    assert.equal(await page.evaluate(()=>window.job),undefined)
    const bytes=await output('saved')
    const text=execFileSync('pdftotext',['-','-'],{input:bytes,encoding:'utf8'})
    assert.match(text,/Unterlagen für den Mondsee/)
    assert.match(text,/Einladung zum Mondsee/)
    assert.match(text,/Treffpunkt am Ufer/)
    const count=(await PDFDocument.load(bytes)).getPageCount()
    assert.equal(count,6)
    const mailDoc=await PDFDocument.load(bytes)
    assert.ok(mailDoc.getPage(0).getHeight()>mailDoc.getPage(0).getWidth())
    assert.ok(mailDoc.getPage(3).getHeight()<mailDoc.getPage(3).getWidth())
    console.log(engine.name(),'mail + attachments',count,text.split('\f').map(s=>s.trim().slice(0,35)))
    await open('06 ','.viewer-page:not(.is-loading)')
    await shot('label')
    await modal.getByRole('combobox',{name:'Drucker',exact:true}).selectOption('Einfach')
    await modal.getByRole('combobox',{name:'Duplex',exact:true}).waitFor({state:'hidden'})
    await modal.getByRole('combobox',{name:'Papier',exact:true}).selectOption('A5')
    await modal.getByText(/Dieses Format/).waitFor()
    assert.ok(await modal.getByRole('button',{name:'Drucken',exact:true}).isDisabled())
    await modal.getByRole('combobox',{name:'Drucker',exact:true}).selectOption('')
    await modal.getByRole('button',{name:'Systemdialog …',exact:true}).waitFor()
    await click('Druckvorschau schließen')
    await open('01 ','.viewer-page:not(.is-loading)')
    await modal.getByRole('combobox',{name:'Seiten',exact:true}).selectOption('custom')
    const range=modal.getByLabel('Seitenbereich')
    await range.fill('9–1')
    assert.ok(await modal.getByRole('button',{name:'Drucken',exact:true}).isDisabled())
    await range.fill('2, 1')
    await modal.getByRole('combobox',{name:'Papier',exact:true}).selectOption('A5')
    await click('Querformat')
    await modal.getByLabel('Kopien').fill('2')
    await modal.getByRole('combobox',{name:'Duplex',exact:true}).selectOption('DuplexTumble')
    await modal.getByRole('combobox',{name:'Farbmodus',exact:true}).selectOption('Gray')
    await modal.locator('canvas:visible').first().waitFor()
    const margins=modal.getByRole('combobox',{name:'Ränder',exact:true})
    await margins.selectOption('custom')
    await modal.getByLabel('Links (mm)').fill('35')
    await modal.locator('.print-margin').first().waitFor()
    await shot('custom')
    await margins.selectOption('punch')
    await modal.locator('.print-margin').last().waitFor()
    assert.ok(await modal.getByLabel('Auf geraden Seiten spiegeln').isChecked())
    const edges=await modal.locator('.print-margin').evaluateAll(nodes=>nodes.map(el=>[parseFloat(el.style.left),parseFloat(el.style.right)]))
    assert.ok(Math.abs(edges[0][0]-25/210*100)<0.001)
    assert.deepEqual(edges[0],edges[1].reverse())
    await modal.locator('canvas:visible').first().waitFor()
    await shot('pdf')
    await page.evaluate(()=>{window.rejectJob=true})
    await click('Drucken')
    await modal.getByText(/Druck fehlgeschlagen/).waitFor()
    await page.evaluate(()=>{window.rejectJob=false})
    await click('Drucken')
    await modal.waitFor({state:'hidden'})
    const job=await page.evaluate(()=>window.job)
    assert.equal(job.printer,'Testdrucker')
    assert.equal(job.copies,'2')
    const opts=JSON.parse(job.options)
    assert.equal(opts.sides,'two-sided-short-edge')
    assert.equal(opts.ColorModel,'Gray')
    assert.equal(opts.media,'A5')
    const result=await PDFDocument.load(await output('output'))
    assert.equal(result.getPageCount(),2)
    assert.ok(Math.abs(result.getPage(0).getWidth()-210*72/25.4)<0.1)
    // Check the actual PDF clipping rectangles as well as the onscreen guides.
    for (const [index,sheet] of result.getPages().entries()) {
      const stream=result.context.lookup(sheet.node.Contents().get(0))
      const operators=new TextDecoder().decode(decodePDFRawStream(stream).decode())
      const box=operators.split('\n').find(line=>line.endsWith(' re')).split(' ').slice(0,4)
      assert.deepEqual(box.map(v=>Math.round(Number(v)*25.4/72)),[index?10:25,10,175,128])
    }
    await page.keyboard.press('Meta+Comma')
    const settings=page.getByRole('dialog',{name:'Einstellungen'})
    await settings.getByRole('tab',{name:'Drucken'}).click()
    await settings.getByLabel('Papier').selectOption('A5')
    await settings.getByLabel('Rand für Dokumente').selectOption('notes')
    await settings.getByLabel('macOS-Systemdialog vorauswählen').check()
    if (process.env.PREVIEW_SHOTS) await settings.screenshot({path:resolve(process.env.PREVIEW_SHOTS,'pv-defaults-'+engine.name()+'.png')})
    await settings.getByRole('button',{name:'Sichern',exact:true}).click()
    await settings.waitFor({state:'hidden'})
    await open('01 ','.viewer-page:not(.is-loading)')
    assert.equal(await margins.inputValue(),'notes')
    assert.equal(await modal.getByRole('combobox',{name:'Papier',exact:true}).inputValue(),'A5')
    await modal.getByRole('button',{name:'Systemdialog …',exact:true}).waitFor()
    await click('Abbrechen')
    await open('06 ','.viewer-page:not(.is-loading)')
    assert.equal(await margins.inputValue(),'narrow')
    assert.deepEqual(errors,[])
    console.log(engine.name(),'direct job, page range, format, duplex and retry passed')
  } finally {await browser.close()}
}
