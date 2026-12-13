import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, type PDFDocument, type PDFPage } from 'pdf-lib'
import { userSpaceMatrix } from '../model/annotations'
import { newId } from '../model/ids'
import type { Annotation } from '../model/types'

type Highlight = Extract<Annotation, { type: 'highlight' }>
const name = PDFName.of

export function writeHighlight(page: PDFPage, mark: Highlight) {
  const box = page.getCropBox()
  const rotation = page.getRotation().angle
  const height = rotation % 180 ? box.width : box.height
  const [a,b,c,d,e,f] = userSpaceMatrix(rotation, box)
  const point = (x: number, y: number) => [a*x+c*(height-y)+e, b*x+d*(height-y)+f]
  const quads = mark.rects.flatMap(({x,y,w,h}) => [
    ...point(x,y), ...point(x+w,y), ...point(x,y+h), ...point(x+w,y+h),
  ])
  const xs = quads.filter((_, i) => !(i % 2))
  const ys = quads.filter((_, i) => i % 2)
  const ctx = page.doc.context
  const data = ctx.obj({
    Type: 'Annot', Subtype: 'Highlight', F: 4, CA: 0.4,
    Rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    QuadPoints: quads, C: [1,3,5].map((i) => parseInt(mark.color.slice(i,i+2),16) / 255),
    Contents: PDFHexString.fromText(mark.note ?? ''), Subj: PDFHexString.fromText(mark.quote ?? ''),
    NM: PDFHexString.fromText('Lupia-' + mark.id),
  })
  page.node.addAnnot(ctx.register(data))
}

// Convert our own PDF annotations back to editable marks on a private working copy.
// Signed PDFs and invoice originals must stay byte-for-byte intact.
export function takeHighlights(doc: PDFDocument) {
  const marks: Record<number, Highlight[]> = {}
  doc.getPages().forEach((page, index) => {
    const list = page.node.Annots()
    if (!list) return
    const box = page.getCropBox()
    const rotation = page.getRotation().angle
    const height = rotation % 180 ? box.width : box.height
    const [a,b,c,d,e,f] = userSpaceMatrix(rotation, box)
    for (let i = list.size()-1; i >= 0; i--) {
      const obj = list.lookup(i)
      if (!(obj instanceof PDFDict) || obj.get(name('Subtype')) !== name('Highlight')) continue
      const string = (key: string) => {
        const val = obj.lookup(name(key))
        return val instanceof PDFHexString ? val.decodeText() : ''
      }
      if (!/^(?:Lupia|Vorschau)-/.test(string('NM'))) continue
      const numbers = (key: string) => {
        const val = obj.lookup(name(key))
        return val instanceof PDFArray ? val.asArray().map((n) => n instanceof PDFNumber ? n.asNumber() : NaN) : []
      }
      const q = numbers('QuadPoints')
      const rgb = numbers('C')
      if (!q.length || q.length % 8 || !q.every(Number.isFinite) || rgb.length !== 3 || !rgb.every((v) => v >= 0 && v <= 1)) continue
      const rects = []
      for (let j = 0; j < q.length; j += 8) {
        const x = [], y = []
        for (let k = j; k < j + 8; k += 2) {
          x.push(a*(q[k]-e)+b*(q[k+1]-f))
          y.push(height-c*(q[k]-e)-d*(q[k+1]-f))
        }
        rects.push({ x: Math.min(...x), y: Math.min(...y), w: Math.max(...x)-Math.min(...x), h: Math.max(...y)-Math.min(...y) })
      }
      const color = '#' + rgb.map((v) => Math.round(v*255).toString(16).padStart(2,'0')).join('')
      ;(marks[index] ??= []).unshift({ id: newId(), type: 'highlight', rects, color, note: string('Contents'), quote: string('Subj') })
      list.remove(i)
    }
  })
  return Object.keys(marks).length ? marks : undefined
}
