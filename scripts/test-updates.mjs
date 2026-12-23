// Test the update UI and IPC boundary without installing anything on the host.
import {chromium,webkit} from 'playwright'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
for(const engine of [chromium,webkit]) {
  const browser=await engine.launch()
  try {
    const page=await browser.newPage({locale:'de-DE',viewport:{width:950,height:700}})
    page.setDefaultTimeout(11000)
    await page.route('http://localhost/**',r=>r.fulfill({path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html')}))
    await page.route('https://api.github.com/repos/Rasalas/lupia/releases**',r=>r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:[{tag_name:'v99.1.0-beta.2',prerelease:true}]}))
    await page.addInitScript(({qr,invoice,mail})=>{
      window.calls=[]
      window.integration = {mode:'mac',state:'off',login:'off'}
      window.actions=[]
      window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'}},transformCallback:()=>1,invoke:async(cmd,args)=>{
        if(cmd==='quick_preview')return location.search==='?finder'?'finder':location.search==='?preview'
        if(location.search==='?finder') {
          if(location.hash==='#folder') {
            if(cmd==='take_opened_files')return ['/test/Examples/']
            if(cmd==='finder_folder')return {count:37,limited:false,entries:[['Photos',true],['Report.txt',false]]}
          }
          if(location.hash==='#log') {
            const data=new TextEncoder().encode(window.rotated ?? (Array.from({length:800},(_,i)=>
              '2026-12-14 08:04:23 INFO entry '+i+' '+ 'x'.repeat(175)).join('\n')+'\nERROR last line'+(window.extra??'')))
            if(cmd==='take_opened_files')return ['/test/App.LOG']
            if(cmd==='plugin:fs|stat')return {size:data.length}
            if(cmd==='read_text_preview') {
              if(args.length>131072 || args.length===undefined) throw new Error('Unbounded log read')
              return data.slice(args.offset,args.offset+args.length).buffer
            }
          }
          if(location.hash==='#text') {
            if(cmd==='take_opened_files')return ['/test/Example.txt']
            if(cmd==='plugin:fs|stat')return {size:window.extra?.length??3}
            if(cmd==='read_text_preview')return new TextEncoder().encode(window.extra??'Old').buffer
          }
          if(location.hash==='#mail') {
            if(cmd==='take_opened_files')return ['/test/Invite.eml']
            if(cmd==='plugin:fs|read_file')return Uint8Array.from(atob(mail),c=>c.charCodeAt(0)).buffer
          }
          if(location.hash==='#invoice') {
            if(cmd==='take_opened_files')return ['/test/Invoice.xml']
            if(cmd==='read_text_preview')return Uint8Array.from(atob(invoice),c=>c.charCodeAt(0)).buffer
          }
          if(cmd==='take_opened_files')return [location.hash==='#html'?'/test/17 Druckprobe.html':'/test/portrait.png']
          if(cmd==='open_in_lupia')window.opened=args.path
          if(cmd==='plugin:fs|read_file') {
            if(location.hash==='#html')return new TextEncoder().encode('<p>HTML</p>').buffer
            if(location.hash==='#qr')return Uint8Array.from(atob(qr),c=>c.charCodeAt(0)).buffer
            const canvas=document.createElement('canvas')
            canvas.width=300
            canvas.height=500
            return Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0)).buffer
          }
          if(cmd==='dismiss_preview')window.closedPreview=true
          if(cmd==='plugin:window|set_fullscreen')window.full=args.value
          if(cmd==='plugin:window|is_fullscreen')return !!window.full
        }
        if(cmd==='preview_integration'){
          const {action}=args
          if(action!=='status') window.actions.push(action)
          const status=window.integration
          if(action==='start')status.state='permission'
          if(action==='login'){status.login='on';status.state='on'}
          if(action==='unlogin')status.login='off'
          if(action==='stop')status.state='off'
          if(action==='menu')status.menu=true
          if(action.startsWith('zoom-'))status.zoomWindow=action==='zoom-window'
          return status
        }
        if(cmd==='default_apps')return {mode:'types',list:[]}
        if(['take_opened_files','pinned_items','recent_items'].includes(cmd))return []
        if(cmd!=='signed_update')return
        window.calls.push(args)
        if(args.action==='startup')return localStorage.cached||null
        if(args.action==='check')return args.beta?'99.1.0-beta.2':'99.0.0'
        if(args.action==='download')return localStorage.cached=args.version
        if(['plan','restart'].includes(args.action))return args.version
      }}
    },{qr:readFileSync('examples/04 QR-Code.png','base64'),
       mail:readFileSync('examples/20 Einladung.eml','base64'),
       invoice:readFileSync('examples/18b SEPA-Testrechnung – nicht bezahlen.xml','base64')})
    await page.goto('http://localhost/')
    const calls=()=>page.evaluate(()=>window.calls)
    const schedule=page.getByRole('button',{name:'Beim Beenden installieren'})
    const now=page.getByRole('button',{name:'Jetzt aktualisieren'})
    await now.waitFor()
    await schedule.click()
    await schedule.waitFor({state:'detached'})
    assert.deepEqual((await calls()).map(c=>c.action),['startup','check','download','plan'])
    assert.equal((await calls()).at(-1).version,'99.0.0')
    // Not installed yet, for example because the computer was switched off: the plan is renewed.
    await page.reload()
    await page.waitForFunction(()=>window.calls.length)
    assert.equal((await calls())[0].version,'99.0.0')
    await page.keyboard.press('Control+Comma')
    // Hidden desktop panels must not displace the active panel or its navigation.
    const settings=page.locator('dialog.settings')
    for (const [width,height] of [[720,750],[640,480],[950,700]]) {
      await page.setViewportSize({width,height})
      for (const tab of ['types','preview','shortcuts','print','info','general']) {
        await settings.locator('#tab-'+tab).click()
        const panels=settings.locator('[role=tabpanel]:visible')
        assert.deepEqual(await panels.evaluateAll(nodes=>nodes.map(el=>el.id)),['panel-'+tab])
        const nav=await settings.getByRole('tablist').boundingBox()
        const pane=await panels.boundingBox()
        assert.ok(pane.x>=nav.x+nav.width-1 && Math.abs(pane.y-nav.y)<=8 && pane.width>350)
        if (tab==='shortcuts') await panels.locator('input').first().click({trial:true})
      }
    }
    const quick=settings.locator('#tab-preview')
    await quick.click()
    assert.deepEqual(await page.evaluate(()=>window.actions),[])
    const finder=settings.getByRole('switch',{name:'Leertaste im Finder'})
    await finder.click()
    await settings.getByRole('button',{name:'Bedienungshilfen öffnen …'}).click()
    const login=settings.getByRole('switch',{name:'Bei der Anmeldung starten'})
    await login.click()
    await settings.locator('#panel-preview [role=switch]:checked').nth(1).waitFor()
    await login.click()
    await finder.click()
    assert.deepEqual(await page.evaluate(()=>window.actions),['start','accessibility','login','unlogin','stop'])
    const resize=settings.getByRole('switch',{name:'Fenster beim Zoomen anpassen'})
    assert.equal(await resize.isChecked(),false)
    await resize.click()
    await page.waitForFunction(()=>window.integration.zoomWindow===true)
    await resize.click()
    await page.waitForFunction(()=>window.integration.zoomWindow===false)
    for(const mode of ['windows','linux']) {
      await settings.locator('#tab-general').click()
      await page.evaluate(mode=>{window.integration={mode,state:mode==='linux'?'conflict':'off',login:'off'}},mode)
      await quick.click()
      assert.equal(await resize.count(),0)
      if(mode==='windows')await settings.getByRole('switch',{name:'Leertaste im Explorer'}).waitFor()
      else {
        const gnome=settings.getByRole('switch',{name:'Leertaste in GNOME Dateien'})
        assert.ok(await gnome.isDisabled())
        await settings.getByRole('switch',{name:'Vorschau im Kontextmenü'}).click()
        assert.equal(await page.evaluate(()=>window.actions.at(-1)),'menu')
      }
    }
    await settings.locator('#tab-shortcuts').click()
    await page.keyboard.press('Escape')
    await settings.waitFor({state:'detached'})
    await page.keyboard.press('Control+Comma')
    await page.getByText('Version 99.0.0 wird beim Beenden installiert.').waitFor()
    await page.getByText('Installation zurücknehmen').click()
    await schedule.waitFor()
    assert.deepEqual((await calls()).at(-1),{action:'plan',beta:false,tag:null,version:null})
    await now.click()
    await page.waitForFunction(()=>window.calls.at(-1).action==='restart')
    assert.equal((await calls()).at(-1).version,'99.0.0')
    assert.equal(await page.evaluate(()=>localStorage.plannedUpdate),'99.0.0')
    await page.getByText('Updates im Hintergrund herunterladen').click()
    await page.getByText('Beta-Versionen erhalten').click()
    await page.locator('dialog.settings footer .is-primary').click()
    await page.waitForFunction(()=>window.calls.some(c=>c.tag==='v99.1.0-beta.2'))
    await page.keyboard.press('Control+Comma')
    await page.getByRole('button',{name:'Herunterladen',exact:true}).waitFor()
    assert.equal((await calls()).some(c=>c.action==='download'),false)
    await page.getByText('Automatisch nach Updates suchen').click()
    await page.locator('dialog.settings footer .is-primary').click()
    await page.evaluate(()=>{delete localStorage.cached;delete localStorage.lastUpdateCheck})
    await page.reload()
    await page.waitForTimeout(5400)
    assert.deepEqual((await calls()).map(c=>c.action),['startup'])
    await page.keyboard.press('Control+Comma')
    await page.getByRole('button',{name:'Nach Updates suchen',exact:true}).click()
    await page.getByRole('button',{name:'Herunterladen',exact:true}).click()
    await schedule.waitFor()
    assert.equal((await calls()).at(-1).version,'99.1.0-beta.2')
    await page.goto('http://localhost/?preview')
    await page.waitForFunction(()=>document.querySelector('.quick'))
    assert.deepEqual(await calls(),[])
    await page.setViewportSize({width:420,height:700})
    await page.mouse.move(150,300)
    await page.goto('http://localhost/?finder')
    const photo=page.locator('.viewer-pages.is-photo .viewer-page')
    await photo.waitFor()
    const frame={x:0,y:0,width:420,height:700}
    await page.waitForFunction(()=>document.querySelector('.viewer-page')?.clientWidth===420)
    assert.deepEqual(await photo.boundingBox(),frame)
    const hidden=()=>page.waitForFunction(()=>getComputedStyle(document.querySelector('.finder-title')).opacity==='0')
    await hidden()
    await page.mouse.move(200,66)
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.finder-title')).opacity==='1')
    assert.deepEqual(await photo.boundingBox(),frame)
    await page.getByRole('button',{name:'Vollbild',exact:true}).click()
    await page.waitForFunction(()=>window.full)
    await page.mouse.move(200,350)
    await hidden()
    await page.mouse.move(10,4)
    await page.getByRole('button',{name:'Schließen',exact:true}).click()
    await page.waitForFunction(()=>window.closedPreview)
    assert.deepEqual(await calls(),[])
    await page.setViewportSize({width:400,height:400})
    await page.mouse.move(380,380)
    await page.goto('http://localhost/?finder#qr')
    await page.reload()
    await page.locator('.code-target').click()
    await page.locator('.value-popover').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)))
    const actions=await page.locator('.value-popover').boundingBox()
    const title=await page.locator('.finder-title').boundingBox()
    assert.ok(actions.y>=title.y+title.height+8 && actions.y+actions.height<=392,
      `Code actions must stay clear of the Finder controls ${JSON.stringify({actions,title})}`)
    await page.mouse.move(180,12)
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.finder-title')).opacity==='1')
    assert.deepEqual(await page.locator('.value-popover').boundingBox(),actions)
    await page.getByRole('button',{name:'In Lupia öffnen'}).click()
    assert.equal(await page.evaluate(()=>window.opened),'/test/portrait.png')
    await page.goto('http://localhost/?finder#html')
    await page.reload()
    await page.locator('.html-preview').waitFor()
    assert.equal(await page.locator('.source-tabs').isVisible(),false)
    assert.equal((await page.locator('.html-preview').boundingBox()).y,0)
    await page.goto('http://localhost/?finder#invoice')
    await page.reload()
    await page.locator('.invoice-paper .payment-target img').waitFor()
    for (const [width,theme] of [[720,'dark'],[360,'light']]) {
      await page.setViewportSize({width,height:820})
      await page.emulateMedia({colorScheme:theme})
      await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
      const paper=page.locator('.invoice-paper')
      assert.equal((await paper.boundingBox()).width,width)
      assert.ok(await paper.evaluate(el=>el.scrollWidth===el.clientWidth))
      const colors=await paper.evaluate(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).color])
      assert.deepEqual(colors,theme==='dark'
        ? ['rgb(25, 30, 41)','rgb(238, 243, 255)']
        : ['rgb(255, 255, 255)','rgb(21, 35, 60)'])
      assert.equal(await paper.locator('.payment-target img').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)')
    }
    await page.setViewportSize({width:576,height:820})
    await page.goto('http://localhost/?finder#mail')
    await page.reload()
    const mail=page.locator('.mail-preview .html-preview')
    await mail.waitFor()
    const {x,width}=await mail.boundingBox()
    assert.equal(width,520)
    assert.equal(x,28)
    assert.equal(await page.locator('.mail-preview > header').evaluate(el=>getComputedStyle(el).paddingLeft),'28px')
    await page.setViewportSize({width:500,height:360})
    await page.goto('http://localhost/?finder#folder')
    await page.reload()
    await page.getByText('37 sichtbare Einträge').waitFor()
    assert.equal(await page.locator('.folder-preview h1').textContent(),'Examples')
    assert.equal(await page.locator('.folder-preview li').count(),2)
    assert.equal(await page.locator('.finder-open').count(),0)
    await page.goto('http://localhost/?finder#log')
    await page.reload()
    await page.locator('.log-error').waitFor()
    const log=page.locator('.log-preview .text-preview')
    assert.equal(await log.locator('.log-info').count(),499)
    assert.ok(await log.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight<2 && el.scrollWidth>el.clientWidth))
    await page.getByRole('button',{name:'Zeilenumbruch'}).click()
    await page.waitForFunction(()=>{const el=document.querySelector('.log-preview .text-preview');return el.scrollWidth===el.clientWidth})
    await page.getByText('Ältere Zeilen').click()
    await page.getByText('Abschnitt 2 vom Ende').waitFor()
    assert.match(await log.locator('pre').textContent(),/entry 0 /)
    await page.getByRole('button',{name:'Zum Dateiende'}).click()
    await log.locator('.log-error').waitFor()
    assert.equal(await log.locator('.log-error').textContent(),'ERROR')
    await page.evaluate(()=>{window.extra='\nWARN new entry'})
    await log.locator('.log-warn').waitFor()
    assert.ok(await log.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight<2))
    await log.evaluate(el=>{el.scrollTop=111;window.extra+='\nWARN second entry'})
    await page.getByText('Änderungen anzeigen').waitFor()
    assert.equal(await log.locator('.log-warn').count(),1)
    assert.equal(await log.evaluate(el=>el.scrollTop),111)
    await page.getByText('Änderungen anzeigen').click()
    await log.locator('.log-warn').nth(1).waitFor()
    await page.evaluate(()=>{window.rotated='INFO after rotation'})
    await page.waitForFunction(()=>document.querySelector('.log-preview pre')?.textContent==='INFO after rotation')
    await page.goto('http://localhost/?finder#text')
    await page.reload()
    await page.getByText('Old',{exact:true}).waitFor()
    await page.evaluate(()=>{window.extra='Updated'})
    await page.getByText('Neu laden',{exact:true}).waitFor()
    assert.equal(await page.locator('.text-preview pre').textContent(),'Old')
    await page.getByText('Neu laden',{exact:true}).click()
    await page.getByText('Updated',{exact:true}).waitFor()
    // Unsaved changes come first, in a native dialog. Staying withdraws the update.
    const quitting=await browser.newPage({locale:'de-DE',viewport:{width:950,height:700}})
    quitting.setDefaultTimeout(11000)
    await quitting.route('http://localhost/**',r=>r.fulfill({path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html')}))
    await quitting.addInitScript(()=>{
      localStorage.recovery='off'
      const callbacks=[]
      window.calls=[]
      window.listeners={}
      window.confirm=async()=>true // as replaced by the dialog plugin
      window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener(){}}
      window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'}},transformCallback:fn=>callbacks.push(fn)-1,unregisterCallback(){},invoke:async(cmd,args)=>{
        if(cmd==='quick_preview')return false
        if(['take_opened_files','pinned_items','recent_items'].includes(cmd))return []
        if(cmd==='plugin:event|listen')return window.listeners[args.event]=callbacks[args.handler]
        if(cmd==='plugin:dialog|message'){window.calls.push(args.message);return window.answer}
        if(cmd==='exit_after_flush')window.calls.push(cmd)
        if(cmd==='signed_update'){window.calls.push(args.action+':'+args.version);return '99.0.0'}
      }}
    })
    await quitting.goto('http://localhost/')
    const update=quitting.getByRole('button',{name:'Jetzt aktualisieren'})
    const question='Ungesicherte Änderungen gehen verloren. Trotzdem beenden?'
    for(const [answer,last] of [['Abbrechen','plan:null'],['OK','exit_after_flush']]) {
      await quitting.evaluate(answer=>{window.answer=answer;window.calls=[]},answer)
      await update.click()
      await quitting.waitForFunction(()=>window.calls.includes('restart:99.0.0'))
      await quitting.evaluate(()=>window.listeners['document-command']({payload:'request-exit'}))
      await quitting.waitForFunction(last=>window.calls.at(-1)===last,last)
      assert.deepEqual(await quitting.evaluate(()=>window.calls),['restart:99.0.0',question,last])
      assert.equal(await quitting.evaluate(()=>localStorage.plannedUpdate),answer==='OK'?'99.0.0':undefined)
    }
    console.log(engine.name(),'automatic download, consent, cancellation, beta channel, manual check and quick preview passed')
  }finally{await browser.close()}
}
