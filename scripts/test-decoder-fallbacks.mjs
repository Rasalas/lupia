// Feed samples directly to the production workers so OS codecs and local tools
// cannot mask a broken WebAssembly bundle. Only fixture generation uses FFmpeg.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { zipSync } from 'fflate'
import { chromium, webkit } from 'playwright'
import { resolve, basename, dirname } from 'node:path'

const directory = mkdtempSync(resolve(tmpdir(), 'lupia-codecs-'))
try {
  const samples = process.argv.slice(2)
  if (!samples.length) {
    const codecs = { '3gp': 'h263', '3g2': 'mpeg4', mpg: 'mpeg1video', mpeg: 'mpeg2video' }
    for (const ext of ['avi', 'wmv', ...Object.keys(codecs), 'opus', 'aac', 'aiff']) {
      const video = ['avi', 'wmv'].includes(ext) || codecs[ext]
      const input = video ? ['-f', 'lavfi', '-i', 'testsrc2=size=176x144:rate=25'] : []
      const path = resolve(directory, 'fixture.' + ext)
      execFileSync('ffmpeg', [
        '-nostdin',
        '-loglevel',
        'error',
        ...input,
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=300',
        '-t',
        '0.6',
        ...(codecs[ext] ? ['-c:v', codecs[ext], '-c:a', ext.startsWith('3') ? 'aac' : 'mp2'] : []),
        path,
      ])
      samples.push(path)
    }
    const apk = resolve(directory, 'fixture.apk')
    writeFileSync(
      apk,
      zipSync({ 'AndroidManifest.xml': Buffer.from('fixture'), 'res/image.png': Buffer.from('fixture') }),
    )
    samples.push(apk)
  }
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      const p = await browser.newPage({ locale: 'en-US' })
      p.on('console', (m) => {
        if (m.type() === 'error') console.error(m.text().slice(0, 200))
      })
      p.on('pageerror', (e) => console.error(e.message.slice(0, 150)))
      await p.route('http://localhost/**', (r) =>
        r.fulfill({ path: resolve('dist', new URL(r.request().url()).pathname.slice(1) || 'index.html') }),
      )
      await p.goto('http://localhost/')
      for (const path of samples) {
        // A readable audio track alone can make a video look playable.
        // Test the actual player as well as the forced fallback for these fixtures.
        if (dirname(path) === directory && /\.(3gp|3g2|mpg|mpeg)$/.test(path)) {
          await p.goto('http://localhost/')
          await p.locator('input[type=file]').first().setInputFiles(path)
          await p.waitForFunction(() => {
            const v = document.querySelector('.media-preview video')
            return v?.readyState >= 2 && v.videoWidth === 176 && v.videoHeight === 144
          }, null, { polling: 100, timeout: 30000 })
        }
        const pkg = /\.(dmg|exe|apk)$/.test(path)
        const worker =
          '/assets/' +
          readdirSync('dist/assets').find((n) => n.startsWith(pkg ? 'package.worker-' : 'transcode.worker-'))
        const input = await p.evaluateHandle(() => document.createElement('input'))
        await input.evaluate((el) => (el.type = 'file'))
        await input.setInputFiles(path)
        const result = await input
          .evaluate(
            async (el, { worker, pkg }) => {
              const file = el.files[0]
              const w = new Worker(worker, { type: 'module' })
              try {
                const data = await new Promise((ok, err) => {
                  w.onmessage = (e) => ok(e.data)
                  w.onerror = (e) => err(new Error(e.message))
                  w.postMessage(
                    pkg
                      ? file
                      : {
                          file,
                          webm: !document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'),
                        },
                  )
                  setTimeout(() => err(Error('Timeout')), 30000)
                })
                if (!data) return null
                if (pkg) return [data.length, data.slice(0, 2)]
                const v = document.createElement('video')
                v.src = URL.createObjectURL(data)
                await new Promise((ok, err) => {
                  v.onloadedmetadata = ok
                  v.onerror = () => err(new Error(v.error.message))
                })
                return [v.duration, data.type, data.size]
              } finally {
                w.terminate()
              }
            },
            { worker, pkg },
          )
          .catch((e) => {
            console.error(e.message.slice(0, 130))
          })
        if (path === resolve(directory, 'fixture.apk') && result?.[1]?.[0] !== 'AndroidManifest.xml')
          throw Error('Missing first archive entry')
        console.log(engine.name(), basename(path), result)
        if (!result || !Number.isFinite(result[0]) || result[0] <= 0) process.exitCode = 1
      }
    } finally {
      await browser.close()
    }
  }
} finally {
  rmSync(directory, { recursive: true, force: true })
}
