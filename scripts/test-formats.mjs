import { chromium, webkit } from 'playwright'
import { zipSync, strToU8 } from 'fflate'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import QRCode from 'qrcode'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const vertices = [[0,0,0],[1,0,0],[0,1,0],[0,0,1]]
const faces = [[0,2,1],[0,1,3],[0,3,2],[1,2,3]]
const stl = 'solid T\n' + faces.map(t => 'facet normal 0 0 1\nouter loop\n' + t.map(i => 'vertex ' + vertices[i].join(' ') + '\n').join('') + 'endloop\nendfacet\n').join('') + 'endsolid T'
const ply = ['ply','format ascii 1.0','element vertex 4','property float x','property float y','property float z',
  'element face 4','property list uchar int vertex_indices','end_header', ...vertices.map(v => v.join(' ')),
  ...faces.map(f => '3 ' + f.join(' ')), ''].join('\n')
const binary = Buffer.from(new Float32Array(faces.flat().flatMap(i => vertices[i])).buffer)
const json = JSON.stringify({
  asset: { version: '2.0' }, scene: 0, scenes: [{ nodes:[0] }], nodes: [{ mesh:0 }],
  meshes: [{ primitives:[{ attributes:{ POSITION:0 } }] }], buffers: [{ byteLength:binary.length }],
  bufferViews: [{ buffer:0, byteLength:binary.length }],
  accessors: [{ bufferView:0, componentType:5126, count:12, type:'VEC3', min:[0,0,0], max:[1,1,1] }],
})
const chunk = Buffer.from(json.padEnd(Math.ceil(json.length/4)*4))
const words = (...values) => Buffer.from(new Uint32Array(values).buffer)
const glb = Buffer.concat([words(0x46546c67,2,28+chunk.length+binary.length,chunk.length,0x4e4f534a),
  chunk,words(binary.length,0x004e4942),binary])
const archive = zipSync({
  '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="r0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
  '3D/3dmodel.model': strToU8(`<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object type="model" id="1"><mesh><vertices>${vertices.map(([x,y,z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('')}</vertices><triangles>${faces.map(([a,b,c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('')}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`),
})
const eml = `From: Test <test@example.org>
To: Recipient <you@example.org>
Subject: Nachricht zur Probe
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="test"

--test
Content-Type: text/html; charset=utf-8

<p>Lokale Nachricht</p><img src="cid:test-logo"><img src="https://invalid.example/track"><script>alert('no')</script>
--test
Content-Type: application/octet-stream
Content-Transfer-Encoding: base64
Content-Disposition: attachment; filename="../probe.txt"

SGFsbG8=
--test
Content-Type: image/png
Content-ID: <test-logo>
Content-Disposition: inline; filename="logo.png"
Content-Transfer-Encoding: base64

${(await QRCode.toBuffer('Logo')).toString('base64')}
--test--`.replaceAll('\n','\r\n')

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  const page = await browser.newPage({locale:'de-DE', viewport: { width: 1100, height: 720 } })
  try {
    page.setDefaultTimeout(7500)
    const errors = []
    page.on('pageerror', e => errors.push(e))
    await page.route(/^https?:/, route => {
      const url = new URL(route.request().url())
      if (url.hostname !== 'localhost') { errors.push(url.href); return route.abort() }
      return route.fulfill({ path: resolve('dist', url.pathname.slice(1) || 'index.html') })
    })
    page.on('console', message => { if (message.type() === 'error') console.error(message.text().slice(0,200)) })
    const print = async (hasImage = false) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')])
      assert.match(download.suggestedFilename(), /\.pdf$/)
      if (hasImage) assert.match(execFileSync('pdfimages', ['-list',await download.path()], {encoding:'utf8'}), /\bimage\b/)
      return execFileSync('pdftotext',['-layout',await download.path(),'-'],{ encoding:'utf-8' })
    }
    const open = async (name, data) => {
      await page.goto('http://localhost/')
      await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(data) })
    }
    // Tiny, single-file archives exercise the bundled worker and its WASM in both engines.
    for (const [name, entry, encoded] of [
      ['sample.7z', 'note.txt', 'N3q8ryccAAQpsuKsGgAAAAAAAABaAAAAAAAAAEhlllcBABVMdXBpYSBzYW1wbGUgZG9jdW1lbnQKAAEEBgABCRoABwsBAAEhIQEADBYACAoB3mcC3AAABQEZDAAAAAAAAAAAAAAAABETAG4AbwB0AGUALgB0AHgAdAAAABkAFAoBAIAJaxedi90BFQYBACCApIEAAA=='],
      ['test.rar', 'sample.txt', 'UmFyIRoHAM+QcwAADQAAAAAAAABbmnQAgCoABQAAAAUAAAADi/u73QAAAAAUMAoApIEAAHNhbXBsZS50eHRMdXBpYcQ9ewBABwA='],
    ]) {
      await open(name, Buffer.from(encoded, 'base64'))
      await page.locator('.zip-entry').getByText(entry, {exact:true}).waitFor()
    }
    for (const [name, data] of [['Test.stl', stl], ['Test.ply',ply], ['Test.glb',glb], ['Test.3mf',archive], ['Test.obj',vertices.map(v => 'v '+v.join(' ')).concat(faces.map(f => 'f '+f.map(i=>i+1).join(' '))).join('\n')]]) {
      await open(name, data)
      await page.getByText('4 Dreiecke').waitFor()
      await page.getByLabel('Drahtgitter').click()
      await page.getByLabel('Ansicht zurücksetzen').click()
      assert.equal(await page.locator('.model-stage canvas,.model-stage svg').count(), 1)
      if (name === 'Test.stl') assert.match(await print(true), /Test.stl/)
    }
    await open('Test.eml',eml)
    await page.frameLocator('.mail-preview iframe').getByText('Lokale Nachricht').waitFor()
    await page.frameLocator('.mail-preview iframe').locator('img[src^="data:image/png"]').waitFor()
    const mail = await print(true)
    for (const part of ['Nachricht zur Probe', 'Lokale Nachricht', 'probe.txt', 'test@example.org']) assert.ok(mail.includes(part), mail)
    assert.doesNotMatch(mail, /invalid.example|alert/)
    const saved = page.waitForEvent('download')
    await page.getByRole('button',{name:'probe.txt sichern'}).click()
    const download = await saved
    assert.equal(download.suggestedFilename(), 'probe.txt')
    assert.equal(readFileSync(await download.path(), 'utf8'), 'Hallo')
    if (process.env.MSG_FIXTURE) {
      await open('Test.msg',readFileSync(process.env.MSG_FIXTURE))
      await page.getByText('Synthetic msgReader release smoke').waitFor()
      await page.getByText(/Release smoke plain-text/).waitFor()
      assert.match(await print(), /Release smoke plain-text/)
    }
    await page.goto('http://localhost/')
    const send = async (value, drop = false) => page.evaluate(({ value, drop }) => {
      const data = new DataTransfer()
      data.setData('text/plain', value)
      const event = new Event(drop ? 'drop' : 'paste', { bubbles: true, cancelable: true })
      Object.defineProperty(event, drop ? 'dataTransfer' : 'clipboardData', { value: data })
      document.querySelector('main').dispatchEvent(event)
    }, { value, drop })
    const image = await QRCode.toDataURL('Test')
    await send('# Ausdruck\n\n**Fett**\n\n![Grafik](' + image + ')\n\n| Nummer | Bezeichnung |\n| --- | --- |\n' +
      Array.from({ length: 95 }, (_,i) => '| ' + i + ' | Position-' + i + ' |').join('\n'))
    const selector = page.getByLabel('Textformat')
    await page.locator('.text-preview img').waitFor()
    assert.equal(await selector.inputValue(),'md')
    const markdown = await print(true)
    const sheets = markdown.split('\f').filter(p => p.trim())
    assert.ok(sheets.length > 1)
    assert.ok(sheets.every(p => p.includes('Bezeichnung')), markdown.slice(0,200))
    assert.ok(markdown.includes('Position-94'))
    await selector.selectOption('txt')
    await page.locator('article pre').waitFor()
    assert.match(await page.locator('article pre').textContent(), /^# Ausdruck/)
    await send('Spalte;Menge\n'+Array.from({ length: 125 },(_,i) => 'Eintrag'+i+';42').join('\n'), true)
    await page.locator('.table-preview table').waitFor()
    assert.equal(await selector.inputValue(), 'csv')
    assert.match(await print(),/Eintrag124/)
    await page.goto('http://localhost/')
    await page.evaluate(async src => {
      const data = new DataTransfer()
      data.items.add(new File([await (await fetch(src)).blob()],'Bild.png',{type:'image/png'}))
      const event = new Event('paste',{bubbles:true,cancelable:true})
      Object.defineProperty(event,'clipboardData',{value:data})
      document.querySelector('main').dispatchEvent(event)
    },image)
    await page.locator('.viewer-page:not(.is-loading)').first().waitFor()
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'STL, 3MF, OBJ, PLY, GLB, paste, drop, Markdown/CSV pagination, EML, attachments, isolation, PDF text and images', process.env.MSG_FIXTURE ? 'and MSG' : '', 'passed')
  } catch (e) {
    console.error(await page.locator('main').innerText().then(s => s.slice(0,200)))
    throw e
  } finally { await browser.close() }
}
