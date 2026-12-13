// Playwright recordings omit the operating system pointer. Anchor the arrow at
// its tip, including over native modal dialogs in the browser's top layer.
export function showPointer() {
  const pointer = document.createElement('div')
  pointer.innerHTML = `<svg width="17" height="22" viewBox="0 0 17 22" fill="#141619" stroke="white" stroke-width="1.25" stroke-linejoin="round">
    <path d="M1.5 1.4 14.8 13.2 9.1 13.3 12.1 19.7 8.8 21.1 5.9 14.5 1.5 18.6Z"/>
  </svg>`
  pointer.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647;filter:drop-shadow(0 1px 1.3px #0005);line-height:0'
  function place(e) {
    const layer = document.querySelector('dialog[open]') ?? document.body
    if (pointer.parentNode !== layer) layer.append(pointer)
    const ink = e.target.closest?.('.signature-pad')
    pointer.firstChild.style.display = ink ? 'none' : 'block'
    pointer.style.background = ink ? '#1e3a8a' : ''
    pointer.style.borderRadius = ink ? '50%' : ''
    pointer.style.width = pointer.style.height = ink ? '5px' : ''
    pointer.style.transform = 'translate(' + (e.clientX - (ink ? 2.5 : 1.5)) + 'px,' + (e.clientY - (ink ? 2.5 : 1.4)) + 'px)'
  }
  addEventListener('pointermove', place, true)
  addEventListener('dragover', e => { if (e.isTrusted) place(e) }, true)
}

// Short corrections are quicker and straighter than crossing the screen.
// Use elapsed time so a busy video encoder can't stretch the movements.
const positions = new WeakMap()
export async function glide(page, x, y, { straight = false, duration } = {}) {
  const [sx,sy] = positions.get(page) ?? [x,y]
  const dx = x-sx, dy = y-sy
  const distance = Math.hypot(dx,dy)
  const ms = duration ?? Math.min(680, 95 + Math.sqrt(distance)*16)
  const bend = straight ? 0 : Math.min(44,distance*.09) / Math.max(distance,1)
  const start = performance.now()
  while (distance > 1) {
    const t = (performance.now()-start)/ms
    if (t >= 1) break
    const f = 1 - (1-t)**3 * (1+3*t)
    const arc = 4*f*(1-f)*bend
    await page.mouse.move(sx + dx*f - dy*arc, sy + dy*f + dx*arc)
    await page.waitForTimeout(6)
  }
  await page.mouse.move(x, y)
  positions.set(page, [x,y])
}

export async function pointAt(page, el) {
  await el.waitFor({state:'visible'})
  const b = await el.boundingBox()
  await glide(page, b.x + b.width/2, b.y + b.height/2)
  await page.waitForTimeout(95)
}

export async function click(page, el, animate = true) {
  if (animate) await pointAt(page, el)
  await el.click({delay: animate ? 68 : 0})
}

// Original handwritten "Max Mustermann" for the fictitious Studio Lindenhof quote.
// Trace the ink with simulated pen pressure, lifting between letters and flourishes.
export async function sign(page, animate) {
  const strokes = await page.locator('.signature-pad').evaluate(pad => {
    const area = pad.getBoundingClientRect()
    const scale = Math.min(area.width / 465, area.height / 200)
    return [
      'M18 105 C27 96 53 47 51 60 C46 91 15 145 22 133 C38 104 79 42 73 67 L51 128 C70 99 108 39 102 63 C96 91 57 157 89 123 C109 94 118 105 109 113 C95 96 75 158 110 113 L115 105 C103 131 107 139 126 107 C132 95 129 139 146 120',
      'M144 102 Q135 112 118 134',
      'M154 103 C186 75 203 13 194 51 C185 92 143 163 156 141 C181 98 226 27 219 59 L188 135 C211 92 264 21 255 50 C240 90 207 163 234 125',
      'M234 125 Q244 115 251 102 C230 142 250 133 267 100 C241 151 279 102 284 99 C267 99 289 128 267 131 C253 133 286 124 297 103 Q324 44 311 72 C298 99 270 152 307 115 C323 98 307 96 302 115 C295 142 322 113 327 100 L315 129 Q333 98 340 106 Q343 112 350 103 L337 127 C365 90 352 115 349 124 C378 87 354 133 368 119 C382 97 393 99 386 108 C376 96 355 153 390 103 Q371 149 405 101 L394 124 C429 80 385 149 424 99 L414 122 C446 81 410 139 456 98',
      'M279 96 Q298 92 330 89',
      'M130 165 C208 138 354 129 438 134',
    ].map(d => {
      const curve = document.createElementNS('http://www.w3.org/2000/svg','path')
      curve.setAttribute('d', d)
      const length = curve.getTotalLength()
      const count = Math.ceil(length/2)
      return Array.from({length:count+1}, (_,i) => {
        const p = curve.getPointAtLength(length*i/count)
        return [area.x+area.width/2+(p.x-232)*scale, area.y+area.height*.75+(p.y-145)*scale]
      })
    })
  })
  for (const [i, points] of strokes.entries()) {
    if (animate) await glide(page,...points[0],{duration:i ? 130 : 410})
    else await page.mouse.move(...points[0])
    // Deliver several samples per frame, like a pen. One browser round trip per
    // vertex would turn a quick flourish into several seconds of uniform motion.
    await page.locator('.signature-pad').evaluate(async (pad, { points, animate }) => {
      function sample(type, i) {
        const [clientX, clientY] = points[i]
        const downstroke = (points[i+1]?.[1] ?? clientY) - clientY
        const tip = Math.min(1, (i+1)/7, (points.length-i)/7)
        pad.dispatchEvent(new PointerEvent(type, {
          pointerType: 'pen', pointerId: 7, buttons: type === 'pointerup' ? 0 : 1,
          clientX, clientY, pressure: (.39 + .09*downstroke)*tip, bubbles: true,
        }))
      }
      sample('pointerdown', 0)
      const start = performance.now()
      const duration = Math.max(50, points.length*2.7)
      let next = 1
      while (next < points.length) {
        if (animate) await new Promise(requestAnimationFrame)
        const t = animate ? Math.min(1,(performance.now()-start)/duration) : 1
        const end = Math.floor((points.length-1) * (t - .075*Math.sin(2*Math.PI*t)))
        while (next <= end) sample('pointermove',next++)
      }
      sample('pointerup',points.length-1)
    }, {points, animate})
    positions.set(page,points.at(-1))
  }
}
