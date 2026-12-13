import { fromCache } from './cache'
import { toReadingRect, type OcrPage } from '../model/ocr'
import { rotatedSize } from '../model/pages'
import type { PageSize, Rotation } from '../model/types'

// Use the scan's ink, not the invisible selection spans. Those include trailing
// spaces and the full height of the line, and need to stay easy to select.
export function inkMask(source: HTMLCanvasElement, page: OcrPage, size: PageSize, rotation: Rotation) {
  const layer = document.createElement('canvas')
  layer.className = 'ocr-shimmer'
  layer.setAttribute('aria-hidden', 'true')
  const scale = Math.min(1, 2000 / Math.max(source.width, source.height))
  const width = layer.width = Math.max(1, Math.round(source.width * scale))
  const height = layer.height = Math.max(1, Math.round(source.height * scale))
  const ctx = layer.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, width, height)
  const pixels = ctx.getImageData(0, 0, width, height).data
  const ink = ctx.createImageData(width, height)
  const whole = rotatedSize(size, rotation)
  const sx = width / whole.width, sy = height / whole.height
  const light = (i: number) => (pixels[i] + 2 * pixels[i+1] + pixels[i+2]) / 4
  for (const line of page.lines) {
    for (const word of line.words) {
      const r = toReadingRect(word, size, rotation)
      const x0 = Math.max(0, Math.floor(r.x * sx)), x1 = Math.min(width, Math.ceil((r.x + r.w) * sx))
      const y0 = Math.max(0, Math.floor(r.y * sy)), y1 = Math.min(height, Math.ceil((r.y + r.h) * sy))
      if (x1 <= x0 || y1 <= y0) continue
      // Estimate the paper colour at the top and bottom of each word. This
      // also handles light lettering on a dark background.
      let paper = 0
      for (let x = x0; x < x1; x++) paper += light(4*(y0*width+x)) + light(4*((y1-1)*width+x))
      paper /= 2 * (x1 - x0)
      for (let y = y0; y < y1; y++) {
        for (let i = 4*(y*width+x0); i < 4*(y*width+x1); i += 4) {
          const contrast = paper > 127 ? paper - light(i) : light(i) - paper
          if (contrast <= 12) continue
          ink.data[i] = 45
          ink.data[i+1] = 143
          ink.data[i+2] = 255
          ink.data[i+3] = Math.max(ink.data[i+3], (contrast - 12) * .64)
        }
      }
    }
  }
  ctx.putImageData(ink, 0, 0)
  return layer
}

export function shimmerWhenVisible(root: HTMLElement, box: HTMLElement, source: HTMLCanvasElement,
  page: OcrPage, size: PageSize, rotation: Rotation, seen: () => void) {
  if (fromCache(page) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    seen()
    return
  }
  let layer: HTMLCanvasElement | undefined
  let timer: number | undefined
  const clear = () => {
    window.clearTimeout(timer)
    layer?.remove()
    layer = undefined
  }
  // An oversized or highly zoomed page may never be completely visible.
  const threshold = .3 * Math.min(1, root.clientHeight / box.clientHeight) * Math.min(1, root.clientWidth / box.clientWidth)
  const observer = new IntersectionObserver(([entry]) => {
    clear()
    if (!entry.isIntersecting || entry.intersectionRatio < threshold) return
    timer = window.setTimeout(() => {
      observer.disconnect()
      seen()
      try {
        layer = inkMask(source, page, size, rotation)
        source.after(layer)
        layer.addEventListener('animationend', clear, { once: true })
        timer = window.setTimeout(clear, 1400)
      } catch {
        // A canvas that cannot be sampled still has a usable text layer.
        clear()
      }
    }, 100)
  }, { root, threshold })
  observer.observe(box)
  return () => { observer.disconnect(); clear() }
}
