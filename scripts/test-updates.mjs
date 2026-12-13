// Test the update UI and IPC boundary without installing anything on the host.
import {chromium,webkit} from 'playwright'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
for(const engine of [chromium,webkit]) {
  const browser=await engine.launch()
  try {
    const page=await browser.newPage({locale:'de-DE',viewport:{width:950,height:700}})
    page.setDefaultTimeout(11000)
    await page.route('http://localhost/**',r=>r.fulfill({path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html')}))
    await page.route('https://api.github.com/repos/Rasalas/lupia/releases**',r=>r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:[{tag_name:'v99.1.0-beta.2',prerelease:true}]}))
    await page.addInitScript(()=>{
      window.calls=[]
      window.__TAURI_INTERNALS__={transformCallback:()=>1,invoke:async(cmd,args)=>{
        if(cmd==='quick_preview')return location.search==='?preview'
        if(['take_opened_files','pinned_items','recent_items'].includes(cmd))return []
        if(cmd!=='signed_update')return
        window.calls.push(args)
        if(args.action==='startup')return localStorage.cached||null
        if(args.action==='check')return args.beta?'99.1.0-beta.2':'99.0.0'
        if(args.action==='download')return localStorage.cached=args.version
      }}
    })
    await page.goto('http://localhost/')
    const calls=()=>page.evaluate(()=>window.calls)
    const schedule=page.getByRole('button',{name:'Beim nächsten Start installieren'})
    await schedule.click()
    assert.deepEqual((await calls()).map(c=>c.action),['startup','check','download'])
    await page.reload()
    await page.waitForFunction(()=>window.calls.length)
    assert.equal((await calls())[0].version,'99.0.0')
    await page.keyboard.press('Control+Comma')
    await page.getByText('Installation zurücknehmen').click()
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
    console.log(engine.name(),'automatic download, consent, cancellation, beta channel, manual check and quick preview passed')
  }finally{await browser.close()}
}
