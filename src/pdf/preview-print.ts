import { tr, language } from '../locale'
import pdfMake from 'pdfmake/build/pdfmake'
import fonts from 'pdfmake/build/vfs_fonts'
import type { Content, ContentText, TDocumentDefinitions } from 'pdfmake/interfaces'
import { headerRows, maskedTable, parseTable, printTables } from '../model/table'
import { embeddedImages, readMessage } from '../model/openMail'
import { staticHtml } from '../model/html'
import { previewType } from '../model/folder'

pdfMake.addVirtualFileSystem(fonts)
pdfMake.setUrlAccessPolicy(() => false)

function fail(message: string): never {
  const error = new Error(message)
  error.name = 'PreviewPrintError'
  throw error
}

function table(rows: string[][], heading: boolean): Content[] {
  const count = rows.reduce((max, row) => Math.max(max, row.length), 0)
  if (rows.length * count > 90000) fail(tr("Die Tabelle ist für den Druck zu groß. Bitte wähle einen kleineren Ausschnitt."))
  const blocks: Content[] = []
  // Split wide sheets into readable column bands, never omit the offscreen rows.
  for (let start = 0; start < count; start += 8) {
    const length = Math.min(8, count - start)
    if (count > 8) blocks.push({ text: tr("Spalten {0}–{1}", start + 1, start + length), bold: true, margin: [0, 5] })
    const body = rows.map((row, i) => Array.from({ length }, (_, j) => ({
      text: row[start+j] ?? '', bold: heading && !i, fillColor: heading && !i ? '#e5ebf4' : i % 2 ? '#f5f7fa' : '#ffffff',
    })))
    blocks.push({
      table: { body, widths: Array(length).fill('*'), headerRows: heading ? 1 : 0, dontBreakRows: true,
        keepWithHeaderRows: heading && rows.length > 1 ? 1 : 0 },
      fontSize: length > 5 ? 8 : 9.5, layout: 'lightHorizontalLines', margin: [0, 5, 0, 10],
      unbreakable: rows.length < 24 && body.every(row => row.every(cell => cell.text.length < 110 / length)),
    })
  }
  return blocks
}

async function picture(source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement | SVGSVGElement): Promise<Content> {
  if (source instanceof SVGSVGElement) {
    // Only the app's own projected geometry reaches this path.
    const image = new Image()
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(source))
    source = image
  }
  if (source instanceof HTMLImageElement) {
    if (!/^(blob:|data:image\/)/i.test(source.src)) return source.alt
    try { await source.decode() } catch { return source.alt || tr("Bild nicht verfügbar") }
  }
  const [w,h] = source instanceof HTMLVideoElement ? [source.videoWidth,source.videoHeight]
    : source instanceof HTMLImageElement ? [source.naturalWidth,source.naturalHeight] : [source.width,source.height]
  if (!w || !h) fail(tr("Das Bild ist noch nicht verfügbar."))
  const scale = Math.min(1, 2200 / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, w * scale)
  canvas.height = Math.max(1, h * scale)
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height)
  return { image: canvas.toDataURL(), fit: [Math.min(w * .75, 498), 660], alignment: 'center', margin: [0, 6, 0, 10] }
}

// Reflow rendered content into native PDF text. Only read an inert copy of
// the cleaned srcdoc, never import mail markup or styles into the workspace.
async function blocks(root: ParentNode): Promise<Content[]> {
  const result: Content[] = []
  let spans: ContentText[] = []
  const flush = () => {
    if (spans.some(s => String(s.text).trim())) result.push({ text: spans, margin: [0, 0, 0, 7] })
    spans = []
  }
  async function visit(node: Node, bold = false, italics = false): Promise<void> {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.replace(/\s+/g,' ')
      if (text && (text.trim() || spans.length)) spans.push({ text, bold, italics })
      return
    }
    const el = node as HTMLElement
    const tag = el.tagName
    if ((tag === 'DETAILS' && !el.hasAttribute('open')) || !tag || /^(STYLE|HEAD|BUTTON|INPUT|SELECT|SCRIPT|TEMPLATE|SVG)$/.test(tag)) return
    if (tag === 'BR') { spans.push({ text: '\n' }); return }
    const block = /^(H[1-6]|P|DIV|IMG|PRE|LI|TABLE|TR|TD|TH|SECTION|ARTICLE|BLOCKQUOTE|HR)$/.test(tag)
    if (block) flush()
    if (/^H[1-6]$/.test(tag)) {
      const level = Number(tag[1])
      result.push({ text: el.textContent ?? '', fontSize: [21,17,14,12,11,11][level-1], bold: true, margin: [0,9,0,6], headlineLevel: level })
    } else if (tag === 'IMG') {
      const image = new Image()
      image.alt = el.getAttribute('alt') ?? ''
      const src = el.getAttribute('src') ?? ''
      if (/^(?:blob:|data:image\/(?:png|jpeg|gif|webp|avif);base64,)/i.test(src)) image.src = src
      result.push(await picture(image))
    } else if (tag === 'PRE') {
      result.push({ text: el.textContent ?? '', fontSize: 10, preserveLeadingSpaces: true, margin: [0, 4, 0, 10] })
    } else if (tag === 'TABLE' && !el.querySelector('table,img') && el.getAttribute('role') !== 'presentation') {
      const rows = Array.from((el as HTMLTableElement).rows, row => Array.from(row.cells, cell => cell.textContent?.trim() || ''))
      result.push(...table(rows, !!el.querySelector('thead,th')))
    } else {
      if (tag === 'LI') {
        const list = el.parentElement!
        spans.push({ text: list.tagName === 'OL' ? (Array.from(list.children).indexOf(el) + 1) + '.  ' : '•  ' })
      }
      for (const child of Array.from(el.childNodes)) await visit(child, bold || /^(STRONG|B)$/.test(tag), italics || /^(EM|I)$/.test(tag))
    }
    if (block) flush()
  }
  for (const node of Array.from(root.childNodes)) await visit(node)
  flush()
  return result
}

async function printContent(file: File): Promise<Content[]> {
  const workspace = document.querySelector('main.workspace')!
  const type = previewType(file.name)
  if (/\.(ase|aco)$/i.test(file.name)) {
    const colors = await (await import('../model/swatches')).readSwatches(file)
    return [{table:{widths:[80,'*',60,80],dontBreakRows:true,body:colors.map(({name,model,hex})=>
      [{text:' ',fillColor:hex},name,model,hex])},layout:'lightHorizontalLines'}]
  }
  if (/\.log$/i.test(file.name)) {
    const log = await (await import('../desktop')).openLog(file)
    if (log.size > 2 * 1024 * 1024) fail(tr("Der Text ist länger als die Vorschau. Damit nichts fehlt, ist der Druck auf 2 MiB begrenzt."))
    return [{text:await log.full()}]
  }
  if (type.startsWith('text/') && file.size > 2 * 1024 * 1024) fail(tr("Der Text ist länger als die Vorschau. Damit nichts fehlt, ist der Druck auf 2 MiB begrenzt."))
  const sample=workspace.querySelector<HTMLTextAreaElement>('.font-preview textarea')
  if(sample){
    const c=document.createElement('canvas')
    c.width=1500
    const ctx=c.getContext('2d')!
    const style=getComputedStyle(sample)
    const font=Math.min(100,parseFloat(style.fontSize))*1.6
    const lines=['']
    ctx.font=font+'px '+style.fontFamily
    for(const ch of sample.value){
      if(ch==='\n'||ctx.measureText(lines.at(-1)+ch).width>1460)lines.push('')
      if(ch!=='\n')lines[lines.length-1]+=ch
    }
    const count=Math.floor(1840/(font*1.35))
    const result:Content[]=[{text:file.name,bold:true}]
    for(let i=0;i<lines.length;i+=count){
      const section=lines.slice(i,i+count)
      c.height=Math.ceil(section.length*font*1.35+40)
      ctx.font=font+'px '+style.fontFamily
      section.forEach((line,j)=>ctx.fillText(line,20,(1+j*1.35)*font))
      result.push(await picture(c))
    }
    return result
  }
  const media = workspace.querySelector<HTMLVideoElement | HTMLCanvasElement | SVGSVGElement | HTMLImageElement>(
    '.page-art img, .page-art canvas, .map-preview canvas, .office-cover img, .video-surface > video, .media-preview > img, .model-stage canvas, .model-stage svg')
  if (media) return [{ text: file.name, bold: true, fontSize: 15 }, await picture(media)]
  if (type.startsWith('audio/')) return [{ text: workspace.querySelector('.track-info')?.textContent || file.name, fontSize: 16 }]
  const db=workspace.querySelector<HTMLTableElement>('.sql-grid table')
  if(db)return table(Array.from(db.rows,row=>Array.from(row.cells,cell=>cell.innerText)),true)
  const grid = workspace.querySelector<HTMLTableElement>('.table-preview table')
  if (grid) {
    const data = printTables.get(grid)!
    return [...(data.title ? [{ text:data.title, bold:true, fontSize:16 }] : []), ...table(data.rows,data.heading)]
  }
  const output: Content[] = []
  const mail = workspace.querySelector('.mail-preview header')
  if (mail) {
    output.push({ text: mail.querySelector('h1')!.textContent!, bold: true, fontSize: 18, margin: [0,0,0,10] })
    for (const row of mail.querySelectorAll('dl div')) output.push({
      columns: [{ text: row.querySelector('dt')!.textContent!, width: 58, color: '#52617b' }, { text: row.querySelector('dd')!.textContent! }],
      margin: [0,0,0,3],
    })
    const names = Array.from(mail.querySelectorAll('button span'), el => el.textContent)
    if (names.length) output.push({ text: tr("Anhänge · ") + names.join(', '), fontSize: 9, color: '#52617b' })
    output.push({ canvas: [{ type: 'line', x1: 0, x2: 498, y1: 0, y2: 0, lineWidth: 0.6, lineColor: '#c4ccd7' }], margin: [0,12] })
  }
  const frame = workspace.querySelector<HTMLIFrameElement>('iframe.html-preview')
  if (frame) {
    const template = document.createElement('template')
    template.innerHTML = frame.srcdoc
    output.push(...await blocks(template.content))
  } else if (mail) {
    output.push({ text: workspace.querySelector('.mail-preview pre')?.textContent ?? '' })
  } else if (workspace.querySelector('.schema-board')) {
    for (const node of workspace.querySelectorAll('.schema-node')) {
      output.push({ text: node.querySelector('strong')!.textContent!, bold: true, margin: [0, 8, 0, 4] })
      output.push(...table(Array.from(node.querySelectorAll<HTMLElement>(':scope > span'), span =>
        [span.querySelector('span')?.textContent || span.textContent || '', span.querySelector('small')?.textContent || '', span.title]), false))
    }
  } else {
    const article = workspace.querySelector('.text-preview article, .source-code, .book-content article, .source-preview .table-scroll')
    if (article) output.push(...await blocks(article))
  }
  return output
}

function sheetContent(data: string[][]): Content[] {
  const head = headerRows(data)
  const rows = maskedTable(data, head)
  const title = head === 2 ? [{text:rows.shift()!.join(' ').trim(),bold:true}] : []
  return [...title, ...table(rows, !!head)]
}

async function workbookContent(file: File) {
  const book = await (await import('../model/office')).inspectDocument(file)
  const content: Content[] = []
  if (book.kind !== 'sheets') return content
  let cells = 0
  for (const sheet of book.sheets) {
    const { data, columns } = parseTable(sheet.text, true)
    if (!columns) continue
    cells += data.length * columns
    if (cells > 90000) fail(tr("Die Tabelle ist für den Druck zu groß. Bitte wähle einen kleineren Ausschnitt."))
    content.push({text:sheet.name, bold:true, fontSize:16, margin:[0,0,0,10],
      pageBreak:content.length ? 'before' : undefined}, ...sheetContent(data))
  }
  return content
}

export async function previewPdf(file: File, allSheets = false) {
  const content = allSheets ? await workbookContent(file) : await printContent(file)
  if (!content.length) fail(tr("Noch kein druckbarer Inhalt verfügbar."))
  return contentPdf(file.name,content)
}

export async function attachmentPdf(file: File) {
  if (/\.(eml|msg)$/i.test(file.name)) {
    const mail = await readMessage(file)
    const content: Content[] = [{text:mail.subject || file.name, bold:true, fontSize:18,margin:[0,0,0,10]}]
    const date=Date.parse(mail.date ?? '')
    const fields = {[tr("Von")]:mail.from, [tr("An")]:mail.to, Cc:mail.cc, Bcc:mail.bcc, [tr("Antwort an")]:mail.replyTo, [tr("Datum")]:isNaN(date)?mail.date:new Date(date).toLocaleString(language())}
    for (const [label,text] of Object.entries(fields)) if (text) content.push({
      columns:[{text:label,width:58,color:'#52617b'},{text}],margin:[0,0,0,3],
    })
    if (mail.attachments.length) content.push({text:tr("Anhänge · ")+mail.attachments.map(a=>a.name).join(', '),fontSize:9,color:'#52617b'})
    content.push({canvas:[{type:'line',x1:0,x2:498,y1:0,y2:0,lineWidth:0.6,lineColor:'#c4ccd7'}],margin:[0,12]})
    if (mail.html) {
      const template=document.createElement('template')
      template.innerHTML=staticHtml(mail.html,embeddedImages(mail),true)
      content.push(...await blocks(template.content))
    } else content.push({text:mail.text ?? ''})
    return contentPdf(file.name,content)
  }
  if (file.size>2*1024*1024) fail(tr("Der Text ist zu lang."))
  const text=await file.text()
  const heading:Content={text:file.name,bold:true,fontSize:15,margin:[0,0,0,10]}
  if (/\.(csv|tsv)$/i.test(file.name)) {
    const {data}=parseTable(text,/\.tsv$/i.test(file.name))
    return contentPdf(file.name,[heading,...sheetContent(data)])
  }
  return contentPdf(file.name,[heading,{text}])
}

async function contentPdf(title:string, content:Content[]) {
  const doc: TDocumentDefinitions = {
    info: { title }, pageSize: 'A4', pageMargins: [48, 48, 48, 52],
    defaultStyle: { fontSize: 11, lineHeight: 1.24, color: '#162338' },
    content,
    pageBreakBefore: (node, query) => !!node.headlineLevel && !query.getFollowingNodesOnPage().length &&
      !!query.getNodesOnNextPage().length && !!query.getPreviousNodesOnPage().length,
    footer: (n, total) => total < 2 ? '' : { text: n + ' / ' + total, alignment: 'right', fontSize: 9, color: '#52617b', margin: [0, 12, 48, 0] },
  }
  return new Uint8Array(await pdfMake.createPdf(doc).getBuffer())
}
