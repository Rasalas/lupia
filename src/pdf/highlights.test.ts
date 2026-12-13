import { PDFDict, PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import { expect, it } from 'vitest'
import { takeHighlights, writeHighlight } from './highlights'

it('reopens notes from PDF Preview and Lupia without consuming third-party highlights', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200,300])
  const nm = PDFName.of('NM')
  for (const [i, prefix] of ['Lupia-', 'Vorschau-', 'Other-'].entries()) {
    writeHighlight(page, {
      type: 'highlight', id: String(i), rects: [{x: 2, y: 30*i, w: 50, h: 12}],
      color: '#ffcb00', note: 'note ' + i,
    })
    const entry = page.node.Annots()!.lookup(i, PDFDict)
    expect(entry.lookup(nm, PDFHexString).decodeText()).toBe('Lupia-' + i)
    if (i > 0) entry.set(nm, PDFHexString.fromText(prefix + i))
  }
  const reopened = await PDFDocument.load(await doc.save())
  expect(takeHighlights(reopened)?.[0].map(mark => mark.note)).toEqual(['note 0','note 1'])
  expect(reopened.getPage(0).node.Annots()!.size()).toBe(1)
})
