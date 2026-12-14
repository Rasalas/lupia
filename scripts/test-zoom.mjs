// Run after npm run build. A local movie with a moving patch and a hard cut.
import { chromium, webkit } from 'playwright'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const buffer=execFileSync('ffmpeg',[
  '-v','error','-f','lavfi','-i','color=0x143050:size=800x450:rate=30:duration=4',
  '-f','lavfi','-i','color=0xff9944:size=40x40:rate=30:duration=2',
  '-filter_complex','overlay=x=280+90*t:y=200:enable=lt(t\\,2)',
  '-an','-vcodec','libx264','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','-',
])
for(const engine of [webkit,chromium]) {
  const browser=await engine.launch()
  try {
    const page=await browser.newPage({locale:'de-DE',viewport:{width:820,height:690}})
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    page.setDefaultTimeout(7500)
    await page.route('http://localhost/**',r=>r.fulfill({path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html')}))
    await page.goto('http://localhost/')
    const input=page.locator('input[type=file]').first()
    const magnify=scale=>page.evaluate(k=>window.dispatchEvent(new CustomEvent('preview-magnify',{detail:[k,.5,.5]})),scale)
    await input.setInputFiles({name:'Moving.mp4',mimeType:'video/mp4',buffer})
    const video=page.locator('.video-surface video')
    await video.evaluate(async el=>{el.muted=true;await el.play();el.pause()})
    const initial=await video.boundingBox()
    const controls=await page.locator('.playback').boundingBox()
    await magnify(2)
    const reset=page.getByRole('button',{name:'Video einpassen'})
    await reset.waitFor()
    const big=await video.boundingBox()
    assert.ok(Math.abs(big.width/initial.width-2)<.01)
    assert.deepEqual(await page.locator('.playback').boundingBox(),controls)
    await page.mouse.move(410,320)
    await page.mouse.down()
    await page.mouse.move(345,315,{steps:5})
    await page.mouse.up()
    assert.ok((await video.boundingBox()).x<big.x-55)
    assert.ok(await video.evaluate(el=>el.paused))
    await reset.click()
    await video.dispatchEvent('wheel',{deltaY:-80,ctrlKey:true,clientX:440,clientY:280})
    await reset.waitFor()
    await magnify(.5)
    await reset.waitFor({state:'hidden'})
    assert.deepEqual(await video.boundingBox(),initial)
    // Select directly inside a previously enlarged and offset frame.
    await magnify(3)
    await reset.waitFor()
    await page.mouse.move(410,320)
    await page.mouse.down()
    await page.mouse.move(490,320,{steps:4})
    await page.mouse.up()
    const zoomed=await video.boundingBox()
    assert.ok(Math.abs(zoomed.width/initial.width-3)<.01)
    const track=page.locator('.track-subject')
    await track.click()
    const start=await video.evaluate(el=>el.currentTime)
    await page.mouse.click(zoomed.x+zoomed.width*(300+90*start)/800,zoomed.y+zoomed.height*220/450)
    await reset.waitFor()
    assert.ok(await video.evaluate(el=>el.paused))
    const first=await video.boundingBox()
    assert.ok(Math.abs(first.width-zoomed.width)<1,'keep the magnification after selecting')
    assert.ok(Math.abs(first.x+first.width*(300+90*start)/800-410)<8,'center the clicked patch')
    await video.evaluate(el=>el.play())
    await page.waitForFunction(()=>document.querySelector('.video-surface video').currentTime>1.3)
    const moved=await video.boundingBox()
    assert.ok(moved.x<first.x-120,'the viewport follows the target to the right')
    assert.equal(await track.getAttribute('aria-pressed'),'true')
    await page.getByText('Motiv verloren. Verfolgung beendet.').waitFor()
    assert.equal(await track.getAttribute('aria-pressed'),'false')
    await page.reload()
    const photo=await page.evaluate(()=>{
      const c=document.createElement('canvas')
      c.width=4200;c.height=2100
      return c.toDataURL().split(',')[1]
    })
    await input.setInputFiles({name:'Big.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')})
    const image=page.locator('.viewer-page')
    await page.waitForFunction(()=>document.querySelector('.viewer-page')?.clientWidth>500)
    const before=await image.boundingBox()
    await magnify(1.05)
    await page.waitForFunction(w=>document.querySelector('.viewer-page').clientWidth>w,before.width)
    assert.ok(Math.abs((await image.boundingBox()).width/before.width-1.05)<.005)
    await magnify(1/1.05)
    await page.waitForFunction(w=>Math.abs(document.querySelector('.viewer-page').clientWidth-w)<=1,before.width)
    assert.deepEqual(errors,[])
    console.log(engine.name(),'photo zoom, video zoom, dragging, subject tracking and scene cut passed')
  } finally {await browser.close()}
}
