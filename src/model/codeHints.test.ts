import { afterEach, expect, it, vi } from 'vitest'
import { codeHintId, firstCodeHint } from './codeHints'

afterEach(()=>vi.unstubAllGlobals())

it('zeigt den Hinweis pro Code einmal am lokalen Kalendertag',async()=>{
  const qr = await codeHintId('Rechnung.pdf / https://example.org')
  const barcode = await codeHintId('Rechnung.pdf / 123456')
  const write = vi.fn()
  vi.stubGlobal('localStorage',{getItem:()=>null,setItem:write})
  expect(firstCodeHint(qr,true,'Montag')).toBe(true)
  expect(firstCodeHint(barcode,true,'Montag')).toBe(true)
  expect(firstCodeHint(qr,true,'Montag')).toBe(false)
  expect(firstCodeHint(qr,true,'Dienstag')).toBe(true)
  expect(JSON.stringify(write.mock.calls)).not.toMatch(/Rechnung|example.org/)
  expect(JSON.parse(write.mock.calls.at(-1)![1])).toEqual({day:'Dienstag',ids:[qr]})
})

it('bleibt ohne Verlauf oder bei blockiertem Speicher für die Sitzung ruhig',()=>{
  const getItem = vi.fn(()=>{ throw new Error('unavailable') })
  vi.stubGlobal('localStorage',{getItem})
  expect(firstCodeHint('quick',false)).toBe(true)
  expect(firstCodeHint('quick',false)).toBe(false)
  expect(getItem).not.toHaveBeenCalled()
  expect(firstCodeHint('normal',true)).toBe(true)
  expect(firstCodeHint('normal',true)).toBe(false)
})
