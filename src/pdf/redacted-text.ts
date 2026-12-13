import { viewRect, visibleRect } from '../model/crop'
import type { OcrPage, OcrWord } from '../model/ocr'
import { normalizeRotation } from '../model/pages'
import type { Page, PageSize, Rect } from '../model/types'

type Allowed = (box: Rect) => boolean

/** App OCR is already positioned by word. Never split a partially covered word by guessing letter widths. */
export function remainingOcr(read: OcrPage, page: Page, size: PageSize, allowed: Allowed): OcrPage {
  const offset = visibleRect(size, page)
  const lines = read.lines.map(({ words }) => ({
    words: words.map((word) => {
      const r = viewRect(word, size, page.rotation)
      return { ...r, x: r.x - offset.x, y: r.y - offset.y, text: word.text }
    }).filter(allowed),
  })).filter((line) => line.words.length)
  return { rotation: normalizeRotation(read.rotation - page.rotation), lines }
}

/** PDF.js groups a whole line into a single string. Get real glyph bounds instead of
 * estimating character positions from the string length, especially for proportional type. */
async function start() {
  const [{ init }, { default: url }] = await Promise.all([import('@embedpdf/pdfium'), import('@embedpdf/pdfium/pdfium.wasm?url')])
  const binary = await fetch(url)
  if (!binary.ok) throw new Error('PDFium unavailable')
  const api = await init({ wasmBinary: await binary.arrayBuffer() })
  api.PDFiumExt_Init()
  return api
}

let library: ReturnType<typeof start> | undefined

export async function remainingText(bytes: Uint8Array, viewport: {
  rotation: number
  convertToViewportPoint: (x: number, y: number) => number[]
}, allowed: Allowed): Promise<OcrPage[]> {
  const api = await (library ??= start().catch((e) => { library = undefined; throw e }))
  const { malloc, free } = api.pdfium.wasmExports
  const buffer = malloc(bytes.length)
  const box = malloc(32)
  let doc = 0, page = 0, text = 0
  try {
    if (!buffer || !box) throw new Error('PDFium allocation failed')
    api.pdfium.HEAPU8.set(bytes, buffer)
    doc = api.FPDF_LoadMemDocument(buffer, bytes.length, '')
    if (doc) page = api.FPDF_LoadPage(doc, 0)
    if (page) text = api.FPDFText_LoadPage(page)
    if (!text) throw new Error('Cannot read PDF text')

    const layers: OcrPage[] = []
    let line: OcrWord[] = []
    let word: OcrWord | undefined
    const count = api.FPDFText_CountChars(text)
    for (let i = 0; i < count; i++) {
      const code = api.FPDFText_GetUnicode(text, i)
      const char = code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
      if (!char || /[\s\p{C}]/u.test(char) || api.FPDFText_IsGenerated(text, i)) {
        word = undefined
        if (char === '\r' || char === '\n') line = []
        continue
      }
      if (!api.FPDFText_GetCharBox(text, i, box, box + 8, box + 16, box + 24)) {
        word = undefined
        continue
      }
      let [left, right, bottom, top] = api.pdfium.HEAPF64.subarray(box / 8, box / 8 + 4)
      // Some OCR producers use a font with empty glyphs. In that case the
      // advance and font metrics can still give us a usable text cell.
      if ((left === right || bottom === top) && api.FPDFText_GetLooseCharBox(text, i, box)) {
        const cell = api.pdfium.HEAPF32.subarray(box / 4, box / 4 + 4)
        left = cell[0]
        top = cell[1]
        right = cell[2]
        bottom = cell[3]
      }
      const [x1, y1] = viewport.convertToViewportPoint(left, bottom)
      const [x2, y2] = viewport.convertToViewportPoint(right, top)
      const r = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x1 - x2), h: Math.abs(y1 - y2) }
      if (!allowed(r)) {
        word = undefined
        continue
      }
      const rotation = normalizeRotation(api.FPDFText_GetCharAngle(text, i) * 180 / Math.PI - viewport.rotation)
      let layer = layers.at(-1)
      if (!layer || layer.rotation !== rotation) {
        layer = { rotation, lines: [] }
        layers.push(layer)
        line = []
        word = undefined
      }
      if (!line.length) layer.lines.push({ words: line })
      if (!word) {
        word = { ...r, text: char }
        line.push(word)
      } else {
        const x = Math.min(word.x, r.x), y = Math.min(word.y, r.y)
        word.w = Math.max(word.x + word.w, r.x + r.w) - x
        word.h = Math.max(word.y + word.h, r.y + r.h) - y
        word.x = x
        word.y = y
        word.text += char
      }
    }
    return layers
  } finally {
    if (text) api.FPDFText_ClosePage(text)
    if (page) api.FPDF_ClosePage(page)
    if (doc) api.FPDF_CloseDocument(doc)
    free(box)
    free(buffer)
  }
}
