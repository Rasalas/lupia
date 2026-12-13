import { execFileSync } from 'node:child_process'
import { chromium, webkit } from 'playwright'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

for (const engine of [chromium,webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({locale:'de-DE',viewport:{width:1170,height:755},colorScheme:'dark'})
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror',e=>errors.push(String(e)))
    await page.route('http://localhost/**',r=>r.fulfill({path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html')}))
    await page.goto('http://localhost/')
    const click = name=>page.getByRole('button',{name,exact:true}).click()
    const editor = page.locator('.photo-editor')
    const slider = name=>page.getByRole('slider',{name,exact:true})
    const frame = page.locator('.photo-frame')
    const drag = async(a,b)=>{
      const box = await frame.boundingBox()
      await page.mouse.move(box.x+box.width*a[0],box.y+box.height*a[1])
      await page.mouse.down()
      await page.mouse.move(box.x+box.width*b[0],box.y+box.height*b[1],{steps:6})
      await page.mouse.up()
    }
    await page.locator('input[type=file]').first().setInputFiles(resolve('Beispieldaten/31 Mondsee.png'))
    await page.locator('.viewer-page:not(.is-loading)').waitFor()
    await click('Bearbeiten')
    await click('Bild anpassen')
    await frame.waitFor()
    await page.waitForFunction(()=>document.querySelector('.photo-frame canvas')?.width===1000)
    await click('1:1')
    assert.match(await editor.innerText(),/640 × 640 px/)
    await click('An Kante ausrichten')
    await drag([.2,.3],[.8,.4])
    assert.ok(Math.abs(Number(await slider('Winkel').inputValue())+6.1)<.25)
    await slider('Vertikal').press('ArrowRight')
    const snap=async name=>{if(process.env.PREVIEW_SHOTS)await page.screenshot({path:resolve(process.env.PREVIEW_SHOTS,name+'-'+engine.name()+'.png')})}
    await snap('crop')
    await click('Licht & Farbe')
    await slider('Sättigung').press('Home')
    await page.waitForFunction(()=>{
      const pixel = document.querySelector('.photo-frame canvas').getContext('2d').getImageData(700,160,1,1).data
      return pixel[0]===pixel[1] && pixel[1]===pixel[2]
    })
    await click('Original zeigen')
    await page.waitForFunction(()=>{
      const pixel = document.querySelector('.photo-frame canvas').getContext('2d').getImageData(700,160,1,1).data
      return pixel[0]!==pixel[2]
    })
    await editor.getByRole('button',{name:'Bearbeitung',exact:true}).click()
    await click('Bereiche')
    await drag([.3,.4],[.42,.65])
    await click('Verpixeln')
    await drag([.5,.4],[.65,.7])
    await click('Letzten Bereich entfernen')
    await click('Übernehmen')
    await editor.waitFor({state:'detached'})
    const aspect = () => page.locator('.viewer-page').evaluate(el=>el.clientWidth/el.clientHeight)
    await page.locator('.viewer-page:not(.is-loading)').waitFor()
    assert.ok(Math.abs(await aspect()-1)<.01)
    await page.keyboard.press('Control+z')
    assert.ok(await aspect()>1.5)
    await page.keyboard.press('Control+Shift+z')
    assert.ok(Math.abs(await aspect()-1)<.01)
    await page.keyboard.press('Control+k')
    await frame.waitFor()
    assert.ok(Number(await slider('Winkel').inputValue())<-5)
    await page.setViewportSize({width:375,height:720})
    await snap('mobile')
    assert.ok(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth && el.querySelector('aside').scrollWidth<=el.querySelector('aside').clientWidth))
    await editor.getByRole('button',{name:'Abbrechen'}).click()
    await page.setViewportSize({width:1170,height:755})
    await page.locator('.export-button').click()
    assert.equal(await page.getByRole('button',{name:'PNG Originalformat'}).getAttribute('aria-pressed'),'true')
    const downloaded = page.waitForEvent('download')
    await page.locator('.export-dialog button[type=submit]').click()
    const file = await downloaded
    assert.match(file.suggestedFilename(),/bearbeitet\.png$/)
    const bytes=readFileSync(await file.path())
    assert.equal(bytes.readUInt32BE(16),640)
    assert.equal(bytes.readUInt32BE(20),640)
    // Reload only once autosave has committed the edit and its original.
    await page.evaluate(()=>new Promise((resolve,reject)=>{
      const db = indexedDB.open('vorschau-web')
      db.onerror = ()=>reject(db.error)
      db.onsuccess = ()=>{
        const timeout = setTimeout(()=>{db.result.close();reject(new Error('Autosave timed out'))},5000)
        const check = ()=>{
          const req = db.result.transaction('session').objectStore('session').get('current')
          req.onsuccess = ()=>{
            const draft = req.result
            if (!(draft?.sources[draft.pages[0].sourceId]?.photo?.settings.angle < -5)) return setTimeout(check,100)
            clearTimeout(timeout)
            db.result.close()
            resolve()
          }
        }
        check()
      }
    }))
    await page.reload()
    await click('Wiederherstellen')
    await page.locator('.viewer-page:not(.is-loading)').waitFor()
    await page.keyboard.press('Control+k')
    await frame.waitFor()
    assert.ok(Number(await slider('Winkel').inputValue())<-5)
    assert.match(await editor.innerText(),/640 × 640 px/)
    const jpg = execFileSync('magick',['-size','480x320','gradient:#113366-#eecc11','jpeg:-'])
    await page.goto('http://localhost/')
    await page.locator('input[type=file]').first().setInputFiles({name:'Sommer.jpeg',mimeType:'image/jpeg',buffer:jpg})
    await page.locator('.viewer-page:not(.is-loading)').waitFor()
    await page.keyboard.press('Control+k')
    await frame.waitFor()
    await click('1:1')
    await click('Übernehmen')
    await editor.waitFor({state:'detached'})
    await page.locator('.export-button').click()
    assert.equal(await page.getByRole('button',{name:'JPEG Originalformat'}).getAttribute('aria-pressed'),'true')
    await snap('save')
    for (const trigger of [()=>page.locator('.export-dialog button[type=submit]').click(),()=>page.keyboard.press('Control+s')]) {
      const [copy] = await Promise.all([page.waitForEvent('download'), trigger()])
      assert.equal(copy.suggestedFilename(),'Sommer – bearbeitet.jpeg')
      const info = execFileSync('magick',['identify','-format','%m %wx%h',await copy.path()]).toString()
      assert.equal(info,'JPEG 320x320')
    }
    assert.deepEqual(errors,[])
    console.log(engine.name(),'photo editor, compare, undo, re-edit, mobile, export, draft restore passed')
  }finally{await browser.close()}
}
