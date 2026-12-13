import { expect, it } from 'vitest'
import { hasEdits } from './persist'
import type { Page, Source } from './model/types'

const source: Source = {
  id: 'a', name: 'Mein.Bild.png', kind:'image', mime:'image/png',
  bytes: new Uint8Array(), pages: [{ width:400,height:300 }],
}
const page: Page = { id:'1', index:0, sourceId:'a', rotation:0 }

it('ignores a viewed file, including imported highlights and a reverted edit', () => {
  expect(hasEdits('Mein.Bild', [page], {a:source})).toBe(false)
  const annotated: Page = { ...page, annotations:[{ id:'x',type:'highlight',color:'#f00',rects:[] }] }
  const pdf: Source = { ...source,kind:'pdf',highlights:{0:annotated.annotations!} }
  expect(hasEdits('Mein.Bild', [structuredClone(annotated)], {a:pdf})).toBe(false)
  expect(hasEdits('Mein.Bild', [page], {a:pdf})).toBe(true)
})
it('recovers user edits and new documents even without undo history', () => {
  expect(hasEdits('Mein.Bild', [{...page,rotation:90}], {a:source})).toBe(true)
  expect(hasEdits('Mein.Bild', [page], {a:source}, {a:{name:'Beispiel'}})).toBe(true)
  expect(hasEdits('Mein.Bild', [page], {a:{...source,kind:'blank'}})).toBe(true)
  expect(hasEdits('Mein.Bild', [page,page], {a:source})).toBe(true)
  expect(hasEdits('Anderer Name', [page], {a:source})).toBe(true)
})
