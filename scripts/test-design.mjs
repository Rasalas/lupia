// Run after npm run build. Extra paths allow testing vendor files without shipping them.
import { chromium, webkit } from 'playwright'
import { basename, resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { writePsd } from 'ag-psd'
import { zipSync } from 'fflate'

const png = readFileSync('examples/04 QR-Code.png')
const pdf = readFileSync('examples/01 Mondsee Querformat.pdf')
const width = 60, height = 40
const data = new Uint8ClampedArray(width * height * 4)
for (let i=0; i<data.length; i+=4) data.set([75, 110, 190, 255], i)
const psd = psb => Buffer.from(writePsd({ width, height, imageData:{ width, height, data }, children:[] }, { psb }))
const xmp = Buffer.from('<xmpGImg:image>' + png.toString('base64') + '</xmpGImg:image>')
const fixtures = [
  ['test.psd', psd(false), 'Flattened image'], ['test.psb', psd(true), 'Flattened image'],
  ['test.ai', pdf, 'Embedded PDF', 3],
  ['test.af', Buffer.concat([Buffer.from([0,255,75,65]), png])],
  ['test.cdr', zipSync({ 'previews/page2.png':png, 'previews/page1.png':png }), 'Embedded preview', 2],
  ['test.xd', zipSync({ 'preview.png':png })], ['test.indd', xmp],
  ['test.idml', zipSync({ 'META-INF/metadata.xml':xmp })],
  ['test.eps', xmp], ['test.kra', zipSync({ 'mergedimage.png':png })],
  ...process.argv.slice(2).map(path => [basename(path),readFileSync(path),null]),
]
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({locale:'en-US',viewport:{width:920,height:690}})
    page.setDefaultTimeout(7500)
    const errors=[]
    page.on('pageerror', e=>errors.push(e.message))
    await page.route('http://localhost/**', r => r.fulfill({ path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html') }))
    for (const [name, buffer, label='Embedded preview', count=1] of fixtures) {
      await page.goto('http://localhost/')
      await page.locator('input[type=file]').first().setInputFiles({ name, mimeType:'application/octet-stream', buffer:Buffer.from(buffer) })
      const canvas = page.locator('.viewer-page:not(.is-loading) canvas').first()
      try {
        await canvas.waitFor()
      } catch (e) {
        console.error(name, errors, (await page.locator('body').innerText()).slice(-400))
        throw e
      }
      const actual = await page.locator('.design-preview-label').innerText()
      if (label) assert.equal(actual, label)
      if (name.startsWith('test.')) assert.equal(await page.locator('.viewer-page').count(),count)
      if (label === 'Flattened image') {
        const sample = await canvas.evaluate(c => [...c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data])
        assert.deepEqual(sample,[75,110,190,255])
      }
      console.log(engine.name(), name, actual)
    }
    await page.goto('http://localhost/')
    await page.locator('input[type=file]').first().setInputFiles({
      name:'test.aco', mimeType:'application/octet-stream', buffer:Buffer.from('000100010000ffff000000000000','hex'),
    })
    assert.equal(await page.locator('.swatch-info code').innerText(),'#FF0000')
    await page.goto('http://localhost/')
    await page.locator('input[type=file]').first().setInputFiles({
      name:'empty.indd', mimeType:'application/octet-stream', buffer:Buffer.alloc(64),
    })
    await page.getByText(/has no readable preview/).first().waitFor()
    assert.equal(await page.locator('.viewer-page').count(),0)
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
}
