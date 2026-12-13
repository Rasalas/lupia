import { PDFDocument, clip, endPath, popGraphicsState, pushGraphicsState, rectangle, rgb } from 'pdf-lib'
import { printLayout, type PrintSettings } from '../model/print'
import { printSize } from '../model/print'
import type { Page, Sources } from '../model/types'
import type { FieldValues } from '../model/forms'
import { exportImage } from './export'

export async function printSheets(pages: Page[], sources: Sources, fields: FieldValues, settings: PrintSettings, only?: number) {
  const layout = printLayout(pages.map((p) => printSize(p,sources[p.sourceId])), settings)
  const doc = await PDFDocument.create()
  const mm = 72/25.4
  let previous = -1
  for (const [i, { sheet, box, image }] of layout.slots.entries()) {
    if (only !== undefined && sheet !== only) continue
    if (previous !== sheet) doc.addPage([layout.width*mm,layout.height*mm])
    previous = sheet
    const out = doc.getPage(doc.getPageCount()-1)
    const page = pages[i]
    const source = sources[page.sourceId]
    const plain = source.kind === 'image' && !page.rotation && !page.crop && !page.annotations?.length
    const data = plain ? source.bytes! : (await exportImage(page,sources,{ fields })).data
    const picture = plain && source.mime === 'image/jpeg' ? await doc.embedJpg(data) : await doc.embedPng(data)
    out.pushOperators(pushGraphicsState(),rectangle(box.x*mm,(layout.height-box.y-box.h)*mm,box.w*mm,box.h*mm),clip(),endPath())
    out.drawImage(picture,{ x: image.x*mm, y: (layout.height-image.y-image.h)*mm, width: image.w*mm, height: image.h*mm })
    out.pushOperators(popGraphicsState())
    if (settings.marks) {
      const frame = settings.mode === 'fill' ? box : image
      for (const dx of [-1,1]) for (const dy of [-1,1]) {
        const x = frame.x+(dx > 0 ? frame.w : 0)
        const y = layout.height-frame.y-(dy < 0 ? frame.h : 0)
        for (const [u,v] of [[dx,0],[0,dy]]) out.drawLine({
          start: { x:(x+u)*mm, y:(y+v)*mm }, end: { x:(x+4*u)*mm, y:(y+4*v)*mm }, thickness: .4, color: rgb(0,0,0),
        })
      }
    }
  }
  return doc.save()
}
