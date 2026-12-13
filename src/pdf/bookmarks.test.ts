import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import { describe, expect, it, vi } from 'vitest'
import type { Page, Source } from '../model/types'
import { buildPdf } from './export'
import { readBookmarks } from './bookmarks'

describe('bookmarks', () => {
  it('resolves named and nested destinations, skipping broken and non-page actions', async () => {
    const doc = {
      numPages: 3,
      getOutline: vi.fn().mockResolvedValue([
        { title: ' Start ', dest: [0], items: [
          { title: 'Extern', dest: null }, { title: 'Kaputt', dest: [42] }, { title: 'Anhang', dest: 'end' },
        ] },
        { title: 'Details', dest: [2] },
      ]),
      getDestination: vi.fn().mockResolvedValue([{ num: 13, gen: 0 }]),
      getPageIndex: vi.fn().mockResolvedValue(2),
    }
    expect(await readBookmarks(doc)).toEqual({ 0: ['Start'], 2: ['Anhang', 'Details'] })
    expect(doc.getPageIndex).toHaveBeenCalledWith({ num: 13, gen: 0 })
  })

  it('rebuilds the outline with correct links after reordering and extraction', async () => {
    const source: Source = { id: 's', name: '', bytes: null, kind: 'blank', mime: null, pages: Array(4).fill({ width: 100, height: 100 }) }
    const pages: Page[] = [3, 0].map((index) => ({ index, id: String(index), sourceId: 's', rotation: 0, bookmarks: [index ? 'Grüße' : '日本'] }))
    const doc = await PDFDocument.load(await buildPdf(pages, { s: source }, ''))
    const key = PDFName.of
    const root = doc.catalog.lookup(key('Outlines'), PDFDict)
    const first = root.lookup(key('First'), PDFDict)
    const last = root.lookup(key('Last'), PDFDict)
    expect(first.get(key('Next'))).toEqual(root.get(key('Last')))
    expect(last.get(key('Prev'))).toEqual(root.get(key('First')))
    expect(first.has(key('Prev'))).toBe(false)
    expect(last.has(key('Next'))).toBe(false)
    expect(first.lookup(key('Title'), PDFHexString).decodeText()).toBe('Grüße')
    expect(last.lookup(key('Title'), PDFHexString).decodeText()).toBe('日本')
    expect(first.lookup(key('Dest'), PDFArray).get(0)).toEqual(doc.getPage(0).ref)
    expect(last.lookup(key('Dest'), PDFArray).get(0)).toEqual(doc.getPage(1).ref)
  })
})
