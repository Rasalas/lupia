import Papa from 'papaparse'
import { unzipSync } from 'fflate'
import type { Sheet } from './office'

export type OfficeContent =
  | { kind: 'document'; text: string }
  | { kind: 'sheets'; sheets: Sheet[] }
  | { kind: 'slides'; slides: string[][] }
  | { kind: 'cover'; jpeg: Uint8Array }

export class SizeLimit extends Error {}

// Expand only the used range. Check the rectangular size before creating cells,
// including gaps in sparsely populated workbooks.
export function workbook() {
  let remaining = 200_000
  let characters = 8_000_000
  const sheets: Sheet[] = []
  function add(name: string, cells: Iterable<[number, number, unknown]>) {
    if (sheets.length >= 256) throw new SizeLimit()
    const rows: string[][] = []
    let width = 0
    for (const [row, col, value] of cells) {
      if (value == null || value === '') continue
      if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0 || row >= 25000 || col >= 1024) throw new SizeLimit()
      const text = value instanceof Date ? value.toISOString() : typeof value === 'object' ? '#ERROR' : String(value)
      width = Math.max(width, col + 1)
      if ((characters -= text.length) < 0 || width * Math.max(row + 1, rows.length) > remaining) throw new SizeLimit()
      while (rows.length <= row) rows.push([])
      rows[row][col] = text
    }
    remaining -= rows.length * width
    for (const row of rows) row.length = width
    sheets.push({ name, text: Papa.unparse(rows, { delimiter: '\t' }) })
  }
  return { sheets, add }
}

function slides(texts: string[][]): OfficeContent {
  if (texts.length > 500 || texts.flat().join('').length > 1_000_000) throw new SizeLimit()
  if (!texts.some(page => page.some(t => t.trim()))) throw Error()
  return { kind: 'slides', slides: texts.map(page => page.map(t => t.replace(/\r\n?/g, '\n').trim()).filter(Boolean)) }
}

function documentText(text: string): OfficeContent {
  if (text.length > 4_000_000) throw new SizeLimit()
  if (!text.trim()) throw Error()
  return { kind: 'document', text }
}

export async function decodeOffice(bytes: Uint8Array, ext: string): Promise<OfficeContent> {
  const { sheets, add } = workbook()
  if (['doc', 'xls', 'ppt'].includes(ext)) {
    const { parseDoc, parseXls, parsePpt } = await import('@christophervr/ole2')
    if (ext === 'doc') {
      try { return documentText(parseDoc(bytes).paragraphs.map(p => p.text).join('\n\n')) }
      catch (error) {
        // macOS textutil writes Word 2000's 108 field pairs but labels the
        // header Word 97. Normalize only this combination in a private copy.
        const { CfbDocument, readDocFib, parseDocClx, decodePiecesText } = await import('@christophervr/ole2')
        const doc = new CfbDocument(bytes)
        const word = doc.getStream('WordDocument')?.slice()
        if (!word) throw error
        const header = new DataView(word.buffer,word.byteOffset,word.byteLength)
        if (header.getUint16(2,true) !== 0xc1 || header.getUint16(152,true) !== 108) throw error
        header.setUint16(2,0xd9,true)
        const fib = readDocFib(word)
        const table = doc.getStream(fib.tableStreamName)
        if (!table || fib.ccpOtherStories) throw error
        const { pieces } = parseDocClx(table,fib.clx,50000)
        return documentText(decodePiecesText(word,pieces,4_000_000).slice(0,fib.ccpText).replace(/\r/g,'\n'))
      }
    }
    if (ext === 'ppt') return slides(parsePpt(bytes).slides.map(s => s.texts.map(t => t.text)))
    for (const sheet of parseXls(bytes).sheets) {
      if (sheet.kind !== 'worksheet' || sheet.state !== 'visible') continue
      add(sheet.name, sheet.cells.map(cell => [cell.row, cell.col, cell.value]))
    }
  } else {
    // iWork files are ZIPs. Reject unrelated .key files and excessive package
    // sizes before passing the archive to the IWA parser.
    if (bytes[0] !== 80 || bytes[1] !== 75) throw Error()
    let budget = 160 * 1024 * 1024, count = 0
    const cover = unzipSync(bytes, {filter: ({name, originalSize}) => {
      if (++count > 5000 || (budget -= originalSize) < 0) throw new SizeLimit()
      return /^(preview\.jpg|QuickLook\/Thumbnail\.jpg)$/i.test(name) && originalSize < 12*1024*1024
    }})
    try {
      const { PagesDocument, NumbersDocument, KeynoteDocument } = await import('cupertino-files')
      if (ext === 'pages') return documentText(PagesDocument.load(bytes).bodyText)
      if (ext === 'key') {
        return slides(KeynoteDocument.load(bytes).slides().filter(s => !s.isSkipped)
          .map(s => s.textStorages().map(t => t.text)))
      }
      if (ext !== 'numbers') throw Error()
      for (const table of NumbersDocument.load(bytes).tables()) {
        if (!table.hasReadableCells) continue
        add(table.name || String(sheets.length + 1), table.cells().map(({row, column, value}) =>
          [row, column, value.type === 'empty' ? null : value.type === 'error' ? '#ERROR' :
            value.type === 'duration' ? value.seconds : value.value]))
      }
      if (!sheets.length) throw Error()
    } catch (error) {
      const jpeg = Object.values(cover)[0]
      if (!jpeg || error instanceof SizeLimit) throw error
      return { kind: 'cover', jpeg }
    }
  }
  if (!sheets.length) throw Error()
  return { kind: 'sheets', sheets }
}
