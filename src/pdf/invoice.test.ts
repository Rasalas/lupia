import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { containsInvoice, originalInvoice } from '../model/invoice'
import type { Page, Sources } from '../model/types'
import { exportFiles } from './files'
import { readInvoice } from './invoice'

async function fixture() {
  const doc = await PDFDocument.create()
  doc.addPage().drawText('Document')
  doc.addPage().drawText('Page two')
  // An unreadable known attachment still needs to survive an untouched save.
  await doc.attach(new TextEncoder().encode('<bad/>'), 'factur-x.xml', { mimeType: 'text/xml' })
  await doc.flush()
  const af = doc.catalog.lookup(PDFName.of('AF'), PDFArray)
  doc.getPage(0).node.set(PDFName.of('AF'), af)
  const bytes = await doc.save()
  const invoice = readInvoice(await PDFDocument.load(bytes))
  const sources: Sources = { a: {
    id: 'a', name: 'Test.pdf', kind: 'pdf', mime: 'application/pdf', invoice,
    pages: doc.getPages().map((p) => p.getSize()), bytes,
  } }
  const pages = [0, 1].map((index): Page => ({ id: 'p' + index, index, sourceId: 'a', rotation: 0 }))
  return { sources, pages, bytes }
}

describe('invoice export', () => {
  it('preserves the input container only for an unmodified whole invoice', async () => {
    const { sources, pages, bytes } = await fixture()
    expect(sources.a.invoice?.kind).toBe('unreadable')
    expect(originalInvoice(pages, sources)).toBe(bytes)
    expect(originalInvoice(pages.slice(1), sources)).toBeUndefined()
    expect(originalInvoice([...pages].reverse(), sources)).toBeUndefined()
    expect(originalInvoice(pages, sources, { a: { text: 'change' } })).toBeUndefined()
    expect(originalInvoice([{ ...pages[0], bookmarks: ['new'] }, pages[1]], sources)).toBeUndefined()
    expect(originalInvoice([{ ...pages[0], crop: { x: 10, y: 10, w: 70, h: 40 } }, pages[1]], sources)).toBeUndefined()
    expect(containsInvoice(pages, sources)).toBe(true)
  })

  it('does not copy page-associated XML when editing or extracting a page', async () => {
    const { sources, pages, bytes } = await fixture()
    const save = async (numbers: number[]) => (await exportFiles(pages, sources, 'Test', { format: 'pdf', numbers, compress: false }, {}, () => {})).bytes
    expect(await save([1, 2])).toEqual(bytes)
    pages[0].rotation = 90
    for (const numbers of [[1], [1, 2]]) {
      const copy = await PDFDocument.load(await save(numbers))
      expect(copy.getPage(0).getRotation().angle).toBe(90)
      expect(readInvoice(copy)).toBeUndefined()
      for (const [, obj] of copy.context.enumerateIndirectObjects()) {
        if (obj instanceof PDFDict) expect(obj.has(PDFName.of('AF'))).toBe(false)
        if (obj instanceof PDFRawStream) expect(obj.dict.get(PDFName.of('Type'))).not.toBe(PDFName.of('EmbeddedFile'))
      }
    }
    pages[0].rotation = 0
    expect(await save([1, 2])).toEqual(bytes)
  })
})
