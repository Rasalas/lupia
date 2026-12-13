import { expect, it } from 'vitest'
import type { Page, Source } from '../model/types'
import type { OcrPage } from '../model/ocr'
import { RecognitionCache, fromCache } from './cache'

const source: Source = {
  id: 'initial', name: 'scan.pdf', kind: 'pdf', mime: 'application/pdf',
  bytes: new Uint8Array([0, 1, 2]), pages: Array(3).fill({width: 200, height: 300}),
}
const result: OcrPage = {rotation: 0, lines: [{words: [{text: 'Lake', x: 1, y: 1, w: 5, h: 2}]}]}
const store = async (cache: RecognitionCache, index: number, page = result) => {
  const key = await cache.key({source, index, rotation: page.rotation})
  cache.put(key!, page, source.bytes!.length)
}
const reopen = async (cache: RecognitionCache, changes: Partial<Source> = {}, rotation: Page['rotation'] = 0) => {
  const next = {...source, ...changes, id:'reopened'}
  const pages = next.pages.map((_, index) => ({id:String(index), sourceId:next.id, index, rotation}))
  return (await cache.restore(pages, {reopened:next})).reopened
}

it('reuses unchanged bytes across file names, including pages without words', async () => {
  const cache = new RecognitionCache()
  await store(cache,0)
  await store(cache,2,{rotation:0, lines:[]})
  const restored = await reopen(cache,{name:'another.pdf', bytes:source.bytes!.slice()})
  expect(restored).toEqual({0:result,2:{rotation:0,lines:[]}})
  expect(fromCache(restored[0])).toBe(true)
  expect(fromCache(result)).toBe(false)
})

it('rejects changed bytes of identical length, rotations, dimensions and encrypted sources', async () => {
  const cache = new RecognitionCache()
  await store(cache,0)
  expect(await reopen(cache,{bytes:new Uint8Array([1,0,2])})).toBeUndefined()
  expect(await reopen(cache,{},90)).toBeUndefined()
  expect(await reopen(cache,{pages:[{width:205,height:300}]})).toBeUndefined()
  expect(await reopen(cache,{encrypted:true})).toBeUndefined()
})

it('bounds retained pages and text, and allows clearing the session', async () => {
  const cache = new RecognitionCache(2)
  await store(cache,0)
  await store(cache,1)
  await reopen(cache,{pages:[source.pages[0]]})
  await store(cache,2)
  expect(await reopen(cache)).toEqual({0:result,2:result})
  cache.clear()
  expect(await reopen(cache)).toBeUndefined()
  const tiny = new RecognitionCache(5,128)
  await store(tiny,0)
  expect(await reopen(tiny)).toBeUndefined()
})
