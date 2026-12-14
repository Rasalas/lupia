// Run after npm run build. Exercise the actual range, decoder and wheel listener.
import { chromium, webkit } from 'playwright'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

for (const engine of [webkit, chromium]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({locale:'de-DE'})
    page.setDefaultTimeout(6000)
    await page.route('http://localhost/**', r => r.fulfill({ path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html') }))
    await page.goto('http://localhost/')
    await page.locator('input[type=file]').first().setInputFiles('examples/52 Mondaufgang.mp4')
    const video = page.locator('.media-preview > video')
    const rail = page.getByRole('slider',{name:'Wiedergabeposition'})
    const settle = () => page.waitForFunction(()=>{
      const el = document.querySelector('.media-preview > video')
      return !el.seeking && !document.querySelector('.scrub-time') && Math.abs(el.currentTime-document.querySelector('.time-rail input').valueAsNumber)<.08
    })
    await video.evaluate(async el=>{el.muted=true;await el.play();el.pause();el.currentTime=8})
    await settle()
    const result = await video.evaluate(async el=>{
      const descriptor=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime')
      let writes=0
      Object.defineProperty(el,'currentTime',{configurable:true,get:()=>descriptor.get.call(el),set:n=>{writes++;descriptor.set.call(el,n)}})
      const wheel=(deltaX,extra={})=>el.dispatchEvent(new WheelEvent('wheel',{deltaX,bubbles:true,cancelable:true,...extra}))
      const before=el.currentTime
      const ignored=[wheel(5,{deltaY:30}),wheel(5,{ctrlKey:true}),wheel(5,{metaKey:true})]
      for(let i=0;i<20;i++)wheel(-2)
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      const shown=document.querySelector('.time-rail input').valueAsNumber
      delete el.currentTime
      return {writes,before,shown,ignored}
    })
    console.log(engine.name(),result)
    assert.deepEqual(result.ignored,[true,true,true])
    assert.ok(result.shown>result.before+.05 && result.shown-result.before<1,'small rightward swipe moves forward by less than a second')
    assert.ok(result.writes<=2,'one decoder request per animation frame')
    await settle()
    assert.ok(await video.evaluate((el,t)=>el.paused && Math.abs(el.currentTime-t)<.03,result.shown))
    const swipe = async (deltaX,shiftKey=false)=>{
      await page.evaluate(()=>window.dispatchEvent(new Event('lupia-scroll-start')))
      const before=await video.evaluate(el=>el.currentTime)
      await video.dispatchEvent('wheel',{deltaX,shiftKey})
      await page.evaluate(()=>window.dispatchEvent(new Event('lupia-scroll-end')))
      await settle()
      return (await video.evaluate(el=>el.currentTime))-before
    }
    const coarse=await swipe(-36)
    const fine=await swipe(-36,true)
    assert.ok(coarse>.8 && fine>0 && fine<coarse/10)
    await swipe(36)
    await page.evaluate(()=>window.dispatchEvent(new Event('lupia-scroll-start')))
    await video.evaluate(el=>el.play())
    await video.dispatchEvent('wheel',{deltaX:30})
    await page.locator('.scrub-time').waitFor()
    assert.ok(await video.evaluate(el=>el.paused))
    await page.evaluate(()=>window.dispatchEvent(new Event('lupia-scroll-end')))
    await video.dispatchEvent('wheel',{deltaX:120})
    await page.waitForFunction(()=>!document.querySelector('.media-preview > video').paused)
    const resumed=await video.evaluate(el=>el.currentTime)
    assert.ok(resumed<result.shown && resumed>result.shown-1.6,'reverse direction, ignore inertial tail')
    const box=await rail.boundingBox()
    await page.mouse.move(box.x+box.width*.25,box.y+box.height/2)
    await page.mouse.down()
    await page.mouse.move(box.x+box.width*.75,box.y+box.height/2,{steps:8})
    assert.ok(await video.evaluate(el=>el.paused))
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    const target=Number(await rail.inputValue())
    assert.ok(Math.abs(target-13.5)<.35)
    await page.keyboard.down('Shift')
    await page.mouse.move(box.x+box.width*.95,box.y+box.height/2,{steps:5})
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await page.waitForFunction(()=>!document.querySelector('.media-preview > video').paused)
    await settle()
    assert.ok(await video.evaluate((el,t)=>el.currentTime>=t-.03 && el.currentTime<t+.75,target))
    console.log(engine.name(),'scrub direction, timing, pause and resume passed')
  } finally { await browser.close() }
}
