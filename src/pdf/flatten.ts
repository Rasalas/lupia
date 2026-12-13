import { displayedSize } from '../model/crop'
import type { OcrPage } from '../model/ocr'
import { remainingOcr, remainingText } from './redacted-text'
import { pixelMask, textAllowed } from '../model/redactions'
import type { Page, Sources } from '../model/types'
import { loadPdfBytes } from './pdfjs'

/** Render the composed page, then overwrite pixels *after* widgets and all other PDF graphics.
 * Only pixels and filtered characters can leave here. Never copy a source object into the output. */
export async function pageImage(bytes: Uint8Array, page: Page, sources: Sources, compact: boolean, keepText = false, read?: OcrPage) {
  const size = sources[page.sourceId].pages[page.index]
  const { width, height } = displayedSize(size, page)
  const scale = Math.min((compact ? 144 : 216) / 72, Math.sqrt(12_000_000 / (width * height)), 8192 / Math.max(width, height))
  // PDF.js takes ownership of its input buffer.
  const ocr = read?.lines.length ? read : undefined
  const native = keepText && !ocr && (sources[page.sourceId].kind === 'pdf' || page.annotations?.some((a) => a.type === 'text' || a.type === 'page'))
  const doc = await loadPdfBytes(native ? bytes.slice() : bytes)
  const canvas = document.createElement('canvas')
  try {
    const pdfPage = await doc.getPage(1)
    const viewport = pdfPage.getViewport({ scale })
    if (Math.abs(viewport.width - width * scale) > 0.1 || Math.abs(viewport.height - height * scale) > 0.1) {
      throw new Error('Unexpected page geometry')
    }
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    await pdfPage.render({ canvas, viewport }).promise
    const ctx = canvas.getContext('2d')!
    const masks = []
    for (const a of page.annotations ?? []) {
      if (a.type !== 'redact') continue
      const { x, y, w, h } = pixelMask(a, size, page, scale)
      masks.push({ x, y, w, h })
      // putImageData ignores any clipping path, opacity or transformation left by the renderer.
      const left = Math.max(0, x)
      const top = Math.max(0, y)
      const right = Math.min(canvas.width, x + w)
      const bottom = Math.min(canvas.height, y + h)
      if (right <= left || bottom <= top) continue
      const mask = ctx.createImageData(right - left, bottom - top)
      for (let i = 3; i < mask.data.length; i += 4) mask.data[i] = 255
      ctx.putImageData(mask, left, top)
    }
    const allowed = textAllowed({ width, height }, masks, scale)
    let layers: OcrPage[] = []
    if (keepText && ocr) layers = [remainingOcr(ocr, page, size, allowed)]
    else if (native) layers = await remainingText(bytes, pdfPage.getViewport({ scale: 1 }), allowed)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, compact ? 'image/jpeg' : 'image/png', 0.86))
    if (!blob) throw new Error('Page encoding failed')
    return { data: new Uint8Array(await blob.arrayBuffer()), width, height, layers }
  } finally {
    canvas.width = canvas.height = 0
    await doc.loadingTask.destroy()
  }
}
