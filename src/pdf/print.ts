import { tr } from '../locale'
import { translate, PDFDict, PDFDocument, PDFName, clip, endPath, popGraphicsState, pushGraphicsState, rectangle, rgb, type PDFPage } from 'pdf-lib'
import { marginPresets, printLayout, printSize, type PrintSettings } from '../model/print'
import type { Page, Sources, PageSize, Rect } from '../model/types'
import type { FieldValues } from '../model/forms'
import type { Attachment } from '../model/openMail'
import { fileType } from '../model/folder'
import { embedImage, drawImage } from './images'
import { drawPlaced, exportImage } from './export'

export type PrintSource = {
  title:string
  current:number
  selected:number[]
  invoice?:boolean
  originalInvoice?:boolean
} & ({ photos:true; pages:Page[]; sources:Sources; fields:FieldValues } |
     { photos:false; bytes:Uint8Array; document:PDFDocument; attachments:Attachment[] })

const mm=72/25.4
async function sheets(sizes:PageSize[], settings:PrintSettings, draw:(doc:PDFDocument, out:PDFPage, i:number, box:Rect)=>Promise<void>) {
  const doc = await PDFDocument.create()
  // Auto-orient each single page independently. A landscape plan appended
  // to a portrait letter should use the whole width of its own sheet.
  const grid = settings.perSheet>1 ? printLayout(sizes,settings) : undefined
  for (const [i,size] of sizes.entries()) {
    const layout = settings.perSheet>1 ? grid : printLayout([size],settings,i)
    if (!layout) throw new Error(tr("Das Papier ist für diese Ränder zu klein."))
    const {box,image}=layout.slots[grid?i:0]
    if (i%settings.perSheet===0) doc.addPage([layout.width*mm,layout.height*mm])
    const out = doc.getPage(doc.getPageCount()-1)
    out.pushOperators(pushGraphicsState(),rectangle(box.x*mm,(layout.height-box.y-box.h)*mm,box.w*mm,box.h*mm),clip(),endPath())
    await draw(doc,out,i,{x:image.x*mm,y:(layout.height-image.y-image.h)*mm,w:image.w*mm,h:image.h*mm})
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
  return doc
}

async function printSheets(pages: Page[], sources: Sources, fields: FieldValues, settings: PrintSettings) {
  return sheets(pages.map(p=>printSize(p,sources[p.sourceId])),settings,async(doc,out,i,{x,y,w,h})=>{
    const page = pages[i]
    const source = sources[page.sourceId]
    const plain = source.kind === 'image' && !page.rotation && !page.crop && !page.annotations?.length
    if (plain) {
      out.pushOperators(pushGraphicsState(),translate(x,y))
      drawImage(out,await embedImage(doc,source),w,h)
      out.pushOperators(popGraphicsState())
    } else {
      const {data}=await exportImage(page,sources,{fields})
      out.drawImage(await doc.embedPng(data),{x,y,width:w,height:h})
    }
  })
}

const attachments = new WeakMap<Attachment, Promise<PDFDocument>>()
async function attachmentDocument(item:Attachment) {
  const {name,bytes}=item
  const type=fileType(name)
  const file=new File([new Uint8Array(bytes)],name,{type})
  if (type==='application/pdf') return PDFDocument.load(bytes)
  if (type.startsWith('image/')) {
    const images=await (await import('./image-import')).importImage(file,type)
    const sources=Object.fromEntries(images.map(image=>[image.id,image]))
    const pages=images.map((image):Page=>({id:image.id,sourceId:image.id,index:0,rotation:0}))
    return printSheets(pages,sources,{},{
      paper:'A4',orientation:'auto',mode:'original',perSheet:1,margins:marginPresets.narrow.values,width:10,marks:false,
    })
  }
  if (/\.(pptx|odp|ppt|key)$/i.test(name)) {
    const slides=await (await import('./slides')).slidesPdf(file)
    return PDFDocument.load(await slides.arrayBuffer())
  }
  return PDFDocument.load(await (await import('./preview-print')).attachmentPdf(file))
}

function pageSize(page:PDFPage) {
  const {width,height}=page.getCropBox()
  return page.getRotation().angle%180 ? {width:height,height:width} : {width,height}
}

// Merge before applying ranges so page numbers always include the selected attachments.
export async function withAttachments(source:PrintSource, checked:number[]):Promise<PrintSource> {
  if (source.photos || !checked.length) return source
  const document=await PDFDocument.create()
  for (const page of await document.copyPages(source.document,source.document.getPageIndices())) document.addPage(page)
  for (const [index,item] of source.attachments.entries()) {
    if (!checked.includes(index)) continue
    try {
      if (!attachments.has(item)) attachments.set(item,attachmentDocument(item))
      const doc=await attachments.get(item)!
      if (!doc.getPageCount()) throw new Error('Empty attachment')
      for (const page of await document.copyPages(doc,doc.getPageIndices())) document.addPage(page)
    } catch {
      attachments.delete(item)
      throw new Error(tr("„")+item.name+tr("“ konnte nicht gedruckt werden. Bitte wähle den Anhang ab oder öffne ihn separat."))
    }
  }
  return {...source,document,bytes:await document.save()}
}

async function composeDocument(source:PrintSource, numbers:number[], settings:PrintSettings, originalPaper:boolean) {
  if (source.photos) return printSheets(numbers.map(n=>source.pages[n-1]),source.sources,source.fields,settings)
  const pages=numbers.map(n=>source.document.getPage(n-1))
  const sizes=pages.map(pageSize)
  // Preserve page annotations and original streams whenever no transformation is needed.
  if (originalPaper || (!settings.marks && settings.perSheet===1 && !Object.values(settings.margins).some(Boolean) && sizes.every(size=>{
    const layout=printLayout([size],settings)
    return Math.abs(size.width-layout.width*mm)<0.1 && Math.abs(size.height-layout.height*mm)<0.1
  }))) {
    if (numbers.length===source.document.getPageCount() && numbers.every((n,i)=>n===i+1)) return source.document
    const out=await PDFDocument.create()
    for (const page of await out.copyPages(source.document,numbers.map(n=>n-1))) out.addPage(page)
    return out
  }
  return sheets(sizes,settings,async(doc,out,i,box)=>{
    const page=pages[i]
    // embedPage copies the content stream but omits separate widget and
    // annotation appearances. Preserve them on sheets that need resizing.
    const annotated=page.node.Annots()?.asArray().some(ref=>{
      const annotation=page.doc.context.lookup(ref)
      return annotation instanceof PDFDict && String(annotation.get(PDFName.of('Subtype')))!=='/Link'
    })
    if (annotated) {
      const single=await PDFDocument.create()
      single.addPage((await single.copyPages(source.document,[numbers[i]-1]))[0])
      const {loadPdfBytes}=await import('./pdfjs')
      const pdf=await loadPdfBytes(await single.save())
      const canvas=document.createElement('canvas')
      try {
        const original=await pdf.getPage(1)
        const {width,height}=original.getViewport({scale:1})
        const viewport=original.getViewport({scale:Math.min(3,Math.sqrt(12e6/(width*height)),8192/Math.max(width,height))})
        canvas.width=Math.ceil(viewport.width)
        canvas.height=Math.ceil(viewport.height)
        await original.render({canvas,viewport,intent:'print'}).promise
        const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve))
        if (!blob) throw new Error('Page encoding failed')
        out.drawImage(await doc.embedPng(await blob.arrayBuffer()),{x:box.x,y:box.y,width:box.w,height:box.h})
      } finally {
        canvas.width=canvas.height=0
        await pdf.loadingTask.destroy()
      }
      return
    }
    if (!page.node.Contents()) return
    const {x,y,width,height}=page.getCropBox()
    const embedded=await doc.embedPage(page,{left:x,bottom:y,right:x+width,top:y+height})
    drawPlaced(out,embedded,((page.getRotation().angle%360)+360)%360,box)
  })
}

// Reserve the exact sheet sizes before drawing, including mixed orientations.
export async function composePrint(source:PrintSource, numbers:number[], settings:PrintSettings, originalPaper:boolean) {
  const document=await composeDocument(source,numbers,settings,originalPaper)
  const bytes=!source.photos && document===source.document ? source.bytes : await document.save()
  return {bytes,sizes:document.getPages().map(pageSize)}
}
