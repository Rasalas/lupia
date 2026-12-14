import {describe, expect, it} from 'vitest'
import {logReader, logTokens} from './log'

function source(bytes:Uint8Array) {
  return {size:bytes.length, read:async (start:number,end:number)=>bytes.slice(start,end)}
}

describe('log preview',()=>{
  it('finds timestamps and log levels without changing offsets',()=>{
    const text='[2026-12-14T11:01:05.321Z] WARN Example\r\n12:00:00 error <test>'
    expect(logTokens(text).map(({start,end,kind})=>[text.slice(start,end),kind])).toEqual([
      ['[2026-12-14T11:01:05.321Z]','time'],['WARN','warn'],['12:00:00','time'],['error','error'],
    ])
  })
  it.each(['','\n','\r\n'])('opens on the final 500 lines and pages backwards without gaps (%j)',async ending=>{
    const text=Array.from({length:1001},(_,i)=>'Zeile '+i).join('\r\n')+ending
    const reader=await logReader(source(new TextEncoder().encode(text)))
    const last=await reader.page()
    expect(last.text.startsWith('Zeile 501\r\n')).toBe(true)
    const previous=await reader.page(last.before)
    const first=await reader.page(previous.before)
    expect(first.before).toBe(0)
    expect(first.text+previous.text+last.text).toBe(text)
  })
  it.each(['utf8','utf16le','utf16be'])('handles long multibyte lines and BOMs in %s',async encoding=>{
    const text='📷'.repeat(65000)+'\nÄÖÜ\n'
    const bytes=Buffer.from('\uFEFF'+text,encoding==='utf8'?'utf8':'utf16le')
    if (encoding==='utf16be') bytes.swap16()
    const reader=await logReader(source(bytes))
    let complete='', before=reader.size
    while (before) {
      const part=await reader.page(before)
      expect(part.before).toBeLessThan(before)
      complete=part.text+complete
      before=part.before
    }
    expect(complete).toBe(text)
    expect(await reader.full()).toBe(text)
  })
  it('only reads the prefix and a bounded tail of a large file',async()=>{
    const size=5*1024**3
    const ranges:number[][]=[]
    const reader=await logReader({size,read:async(start,end)=>{
      ranges.push([start,end])
      return new Uint8Array(end-start).fill(65)
    }})
    expect((await reader.page()).before).toEqual(size-131072)
    expect(ranges).toEqual([[0,3],[size-131072,size]])
  })
  it('opens empty logs',async()=>{
    const reader=await logReader(source(new Uint8Array()))
    expect(await reader.page()).toEqual({text:'',before:0})
  })
})
