import { chromium, webkit } from 'playwright'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { writeBarcode } from 'zxing-wasm/writer'
import { prepareZXingModule } from 'zxing-wasm/writer'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

prepareZXingModule({ overrides: { wasmBinary: readFileSync(fileURLToPath(import.meta.resolve('zxing-wasm/writer/zxing_writer.wasm'))) } })
const tests = []
for (const format of ['Code128','QRCode']) {
  const { image } = await writeBarcode('Test-123', { format, scale: 4 })
  tests.push(Buffer.from(await image.arrayBuffer()))
}
for (const name of ['04 QR-Code.png','05 Barcode.png','06 Etikett 10 x 6 cm.png']) tests.push(readFileSync(resolve('Beispieldaten',name)))
for (const path of process.argv.slice(2)) tests.push(readFileSync(path))
for (const engine of [chromium,webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({locale:'de-DE'})
    await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>{window.clip=v}}}))
    await page.addInitScript(()=>{
      window.waves=0
      window.events=[]
      for (const event of ['animationstart','animationend']) {
        document.addEventListener(event,e=>{
          if (e.target.matches('.code-target')) window.events.push([e.animationName,event])
        })
      }
      document.addEventListener('animationstart',e=>{
        if (e.animationName==='code-wave' && e.target.matches('.code-target')) {
          window.waves++
          window.ripple=getComputedStyle(e.target,'::after').backgroundImage
        }
      })
    })
    const errors = []
    page.on('pageerror', e => errors.push(e.name))
    await page.route(/^https?:/, route => {
      const url = new URL(route.request().url())
      if (url.hostname !== 'localhost') { errors.push('network');return route.abort() }
      return route.fulfill({ path:resolve('dist',url.pathname.slice(1) || 'index.html') })
    })
    for (const [i,buffer] of tests.entries()) {
      await page.emulateMedia({reducedMotion:i===1 ? 'reduce' : 'no-preference'})
      await page.mouse.move(0,0)
      await page.goto('http://localhost/')
      // Sample the wide barcode before the wave fades out. The bright front
      // should have passed both ends while the ripple is still visible.
      if (i===3) await page.addStyleTag({content:`
        .code-target.detected::before,.code-target.detected::after {
          animation-play-state:paused!important; animation-delay:-.62s!important;
        }`})
      await page.locator('input[type=file]').first().setInputFiles({ name:'code.png',mimeType:'image/png',buffer })
      await page.locator('.viewer-page:not(.is-loading)').first().waitFor({timeout:5000})
      const found = await page.locator('.qr-codes > button').waitFor({ timeout:4000 }).then(()=>true,()=>false)
      console.log(engine.name(), i, 'code detected',found, errors)
      if (!found) process.exitCode = 1
      if (found) {
        const button=page.locator('.qr-codes > button').first()
        if (i===2 || i===3 || i===4) {
          await page.waitForFunction(()=>window.waves===1)
          assert.match(await page.evaluate(()=>window.ripple),/radial-gradient\(circle closest-side/)
        }
        if (i===2) {
          await page.waitForFunction(()=>window.events.some(([name,type])=>name==='code-lock' && type==='animationend'))
          assert.deepEqual(await page.evaluate(()=>window.events),[
            ['code-wave','animationstart'],['code-wave','animationend'],
            ['code-lock','animationstart'],['code-lock','animationend'],
          ])
          assert.equal(await button.evaluate(el=>getComputedStyle(el,'::before').opacity),'0')
        }
        if (i===3) {
          const wave=await button.evaluate(el=>{
            const style=getComputedStyle(el,'::after')
            if (parseFloat(style.left)<0 || parseFloat(style.top)<0) throw new Error('wave exceeds symbol bounds')
            return {size:style.backgroundSize.split(' ').map(parseFloat),opacity:Number(style.opacity),
              width:el.offsetWidth,height:el.offsetHeight}
          })
          assert.ok(wave.width>2*wave.height)
          assert.ok(wave.opacity>.5 && wave.size[0]>Math.hypot(wave.width,wave.height))
          assert.equal(wave.size[0],wave.size[1])
        }
        if (i===1) assert.equal(await button.evaluate(el=>getComputedStyle(el,'::after').animationName),'none')
        await button.hover()
        await page.locator('.qr-codes p').waitFor({timeout:2000})
        if (i===2) {
          const url='https://example.org/mondsee'
          assert.equal(await page.locator('.qr-codes p').innerText(),url)
          assert.equal(await page.locator('.qr-codes a').getAttribute('href'),url)
          await button.click()
          await page.mouse.move(0,0)
          await page.locator('.qr-codes footer button').click()
          await page.waitForFunction(url=>window.clip===url,url)
          await page.keyboard.press('Escape')
          await page.locator('.qr-codes p').waitFor({state:'detached'})
        }
      }
      if (found && i<2) {
        await page.locator('.qr-codes > button').click()
        assert.equal(await page.locator('.qr-codes p').first().textContent(),'Test-123')
      }
    }
    const reopen=async ()=>{
      await page.mouse.move(0,0)
      await page.goto('http://localhost/')
      await page.locator('input[type=file]').first().setInputFiles({name:'code.png',mimeType:'image/png',buffer:tests[2]})
      await page.locator('.code-target').waitFor()
    }
    await reopen()
    await page.waitForTimeout(450)
    assert.equal(await page.evaluate(()=>window.waves),0)
    await page.locator('.code-target').hover()
    await page.getByText('https://example.org/mondsee',{exact:true}).waitFor()
    const history=await page.evaluate(()=>{
      const key='code-hints-v1'
      const saved=localStorage.getItem(key)
      localStorage.setItem(key,JSON.stringify({...JSON.parse(saved),day:'yesterday'}))
      return saved
    })
    assert.doesNotMatch(history,/example.org|mondsee|code.png/)
    await reopen()
    await page.waitForFunction(()=>window.waves===1)
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
}
