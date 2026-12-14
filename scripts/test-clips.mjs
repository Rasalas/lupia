// Run after npm run build. Use actual playback, not a simulated media clock.
import { chromium, webkit } from 'playwright'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

for (const engine of [webkit, chromium]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({locale:'de-DE',viewport:{width:920,height:690}})
    page.setDefaultTimeout(6000)
    const errors=[]
    page.on('pageerror', e=>errors.push(e.message))
    await page.route('http://localhost/**', r => r.fulfill({ path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html') }))
    await page.goto('http://localhost/')
    await page.locator('input[type=file]').first().setInputFiles('examples/52 Mondaufgang.mp4')
    const video=page.locator('.video-surface > video')
    const toggle=page.locator('.loop-toggle')
    const position=async time=>{
      await video.evaluate(async (el,time)=>{
        el.muted=true
        el.pause()
        // Let WebKit process the pause before requesting the next frame, as on a slider drag.
        await new Promise(resolve=>requestAnimationFrame(resolve))
        el.currentTime=time
      },time)
      await page.waitForFunction(()=>{
        const el=document.querySelector('.video-surface > video')
        return !el.seeking && el.readyState>=2
      })
    }
    await page.waitForFunction(()=>document.querySelector('.video-surface > video')?.duration>0)
    await position(2)
    await page.keyboard.press('a')
    await position(2.5)
    await page.keyboard.press('b')
    await page.locator('.loop-range[data-active=true]').waitFor()
    assert.ok(await video.evaluate(el=>el.paused))
    await position(2.3)
    await video.evaluate(el=>el.play())
    await page.waitForFunction(()=>{
      const el=document.querySelector('.video-surface > video')
      return !el.paused && el.currentTime>=2 && el.currentTime<2.2
    })
    await toggle.click()
    await page.waitForFunction(()=>document.querySelector('.video-surface > video').currentTime>2.6)
    assert.equal(await toggle.getAttribute('aria-pressed'),'false')
    await page.getByRole('button',{name:'Standbild aufnehmen'}).click()
    const canvas=page.locator('.frame-capture canvas')
    await canvas.waitFor()
    const pixels=await canvas.evaluate(c=>c.toDataURL())
    const timestamp=await page.locator('.frame-capture time').textContent()
    const playing=await video.evaluate(el=>el.currentTime)
    await page.waitForFunction(t=>document.querySelector('.video-surface > video').currentTime>t+.2,playing)
    assert.equal(await canvas.evaluate(c=>c.toDataURL()),pixels)
    const download=page.waitForEvent('download')
    await page.getByRole('button',{name:'Als PNG sichern …'}).click()
    const file=await download
    const png=readFileSync(await file.path())
    assert.equal(png.readUInt32BE(16),800)
    assert.equal(png.readUInt32BE(20),512)
    assert.ok(file.suggestedFilename().endsWith(timestamp.replace(':','-')+'.png'))
    await page.keyboard.press('Escape')
    await canvas.waitFor({state:'hidden'})
    await page.setViewportSize({width:375,height:600})
    for (const selector of ['.loop-bar','.transport .tool']) {
      assert.ok(await page.locator(selector).evaluateAll(els=>els.every(el=>{
        const r=el.getBoundingClientRect()
        return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight
      })))
    }
    await page.locator('.loop-bar button').last().click()
    await page.locator('.loop-range').waitFor({state:'detached'})
    await page.setViewportSize({width:920,height:690})
    const sound=page.getByRole('slider',{name:'Lautstärke'})
    await sound.fill('0.1')
    await page.getByRole('button',{name:'Stummschalten'}).click()
    await page.reload()
    await page.locator('input[type=file]').first().setInputFiles('examples/52 Mondaufgang.mp4')
    await page.getByRole('button',{name:'Ton einschalten'}).click()
    await page.waitForFunction(()=>Math.abs(document.querySelector('.video-surface video').volume-.1)<.001)
    assert.equal(await video.evaluate(el=>el.muted),false)
    await page.reload()
    await page.locator('input[type=file]').first().setInputFiles('examples/50 Am Ufer.mp3')
    const audio=page.locator('.media-preview > audio')
    assert.equal(await audio.evaluate(el=>el.volume),1)
    await audio.evaluate(async el=>{el.muted=true;await el.play();el.pause()})
    await page.waitForFunction(()=>document.querySelector('.media-preview > audio')?.duration>1)
    await audio.evaluate(el=>{el.muted=true;el.pause();el.currentTime=el.duration-.8})
    await page.keyboard.press('a')
    await audio.evaluate(el=>{el.currentTime=el.duration})
    await page.keyboard.press('b')
    await page.locator('.loop-range[data-active=true]').waitFor()
    await audio.evaluate(el=>{el.currentTime=el.duration-.3;return el.play()})
    await page.waitForFunction(()=>{
      const el=document.querySelector('.media-preview > audio')
      return !el.paused && el.duration-el.currentTime>.45 && el.duration-el.currentTime<.81
    })
    assert.equal(await page.locator('.frame-capture').count(),0)
    assert.deepEqual(errors,[])
    console.log(engine.name(),'loop playback, repeat toggle, frozen PNG and compact controls passed')
  } finally {await browser.close()}
}
