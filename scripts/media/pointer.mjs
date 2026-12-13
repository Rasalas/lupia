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
  // A dialog in the top layer takes the cursor with it when it closes.
  new MutationObserver(() => {
    const layer = document.querySelector('dialog[open]') ?? document.body
    if (layer && pointer.parentNode && pointer.parentNode !== layer) layer.append(pointer)
  }).observe(document, {subtree:true, attributes:true, attributeFilter:['open'], childList:true})
  addEventListener('pointermove', place, true)
  addEventListener('dragover', e => { if (e.isTrusted) place(e) }, true)
}

// Playwright encodes 25 frames/s. Stretch the actual gestures during capture
// so each of the 60 frames/s in the finished clip has its own pointer sample.
export const speed = 60 / 25
export const rest = (page, ms) => page.waitForTimeout(ms * speed)

// Reproducible takes, without a repeated cadence or identical click targets.
const hands = new WeakMap()
function hand(page) {
  if (!hands.has(page)) hands.set(page, {seed: 3927})
  return hands.get(page)
}
function between(page, a, b) {
  const state = hand(page)
  state.seed = state.seed * 16807 % 2147483647
  return a + (b-a)*state.seed/2147483647
}

const ease = t => t*t*t*(10 + t*(6*t-15))
export async function glide(page, x, y, { straight = false, duration } = {}) {
  const state = hand(page)
  const [sx,sy] = state.at ?? [x,y]
  const dx = x-sx, dy = y-sy
  const distance = Math.hypot(dx,dy)
  if (distance > 1) {
    // A quick reach, then a smaller aiming movement for far-away controls.
    // Keep an active selection or drag on a much straighter course.
    const ms = duration ?? (105 + 18*Math.sqrt(distance)) * between(page,.88,1.12)
    const adjust = !straight && distance>240 && between(page,0,1)<.72
    const reach = adjust ? between(page,.68,.82) : 1
    const stop = adjust ? between(page,.947,1.018) : 1
    const side = adjust ? between(page,-10,10) : 0
    const arc = straight ? between(page,-1,1) : between(page,-.105,.085)*Math.min(distance,850)
    const skew = between(page,-.65,.65)
    const start = performance.now()
    for (;;) {
      const t = (performance.now()-start)/(ms*speed)
      if (t >= 1) break
      const u = Math.min(1,t/reach)
      const settle = adjust ? ease(Math.max(0,(t-reach*.76)/(1-reach*.76))) : 0
      const f = stop*ease(u + .28*u*(1-u)) + (1-stop)*settle
      const offset = (arc*4*f*(1-f)*(1+skew*(2*f-1)) + side*(u-settle))/distance
      await page.mouse.move(sx + dx*f - dy*offset, sy + dy*f + dx*offset)
      await page.waitForTimeout(5)
    }
  }
  await page.mouse.move(x, y)
  state.at = [x,y]
}

export async function pointAt(page, el) {
  await el.waitFor({state:'visible'})
  const b = await el.boundingBox()
  const x = b.x + b.width/2 + Math.min(b.width*.21,19)*between(page,-1,1)
  const y = b.y + b.height/2 + Math.min(b.height*.16,8)*between(page,-1,1)
  await glide(page, x, y)
  await rest(page,between(page,43,142))
}

export async function click(page, el, animate = true) {
  if (!animate) return el.click()
  await pointAt(page, el)
  // Locator.click would move the pointer back to the exact centre.
  await page.mouse.down()
  await rest(page,between(page,52,98))
  await page.mouse.up()
}

export async function typeText(page, text) {
  await rest(page,between(page,140,270))
  for (const ch of text) {
    await page.keyboard.type(ch)
    await rest(page,ch===' ' ? between(page,92,190) : between(page,38,103))
  }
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
    if (animate) await glide(page,...points[0],{duration:[470,95,157,0,135,174][i]})
    else await page.mouse.move(...points[0])
    // Deliver several samples per frame, like a pen. One browser round trip per
    // vertex would turn a quick flourish into several seconds of uniform motion.
    await page.locator('.signature-pad').evaluate(async (pad, { points, animate, duration }) => {
      // Accumulate writing time along the curve. Tight turns need more time
      // than long downstrokes. The final underline is one quick sweep.
      let elapsed = 0
      const times = points.map(([x,y], i) => {
        const [ax,ay] = points[Math.max(0,i-3)]
        const [bx,by] = points[Math.min(points.length-1,i+3)]
        const cosine = ((x-ax)*(bx-x)+(y-ay)*(by-y)) /
          (Math.hypot(x-ax,y-ay)*Math.hypot(bx-x,by-y) || 1)
        elapsed += 1 + 1.8*Math.sqrt(Math.max(0,1-cosine)) + .15*Math.sin(i/9)
        return elapsed
      })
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
      let next = 1
      while (next < points.length) {
        if (animate) await new Promise(requestAnimationFrame)
        const t = animate ? Math.min(1,(performance.now()-start)/duration) : 1
        const end = elapsed * (t - .055*Math.sin(2*Math.PI*t))
        while (next < points.length && times[next] <= end) sample('pointermove',next++)
      }
      sample('pointerup',points.length-1)
    }, {points, animate, duration: speed * [660,85,470,1130,96,226][i]})
    hand(page).at = points.at(-1)
  }
}
