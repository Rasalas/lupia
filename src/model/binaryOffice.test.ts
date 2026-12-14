import { describe, expect, it } from 'vitest'
import { KeynoteDocument, NumbersDocument, PagesDocument } from 'cupertino-files'
import { zipSync } from 'fflate'
import { decodeOffice, SizeLimit, workbook } from './binaryOffice'

describe('offline office previews', () => {
  it('reads the main text of a Pages document',async()=>{
    const pages = PagesDocument.blank()
    pages.appendParagraph('Mondsee')
    expect(await decodeOffice(pages.save(),'pages')).toMatchObject({kind:'document',text:expect.stringContaining('Mondsee')})
  })
  it('shows Numbers cells including gaps, false and zero',async()=>{
    const numbers = NumbersDocument.blank()
    const table = numbers.tables()[0]
    table.setCell(0,0,'Temperature')
    table.setCell(1,0,0)
    table.setCell(1,1,false)
    table.setCell(3,0,'End')
    const result = await decodeOffice(numbers.save(),'numbers')
    expect(result.kind==='sheets' && result.sheets[0].text).toContain('0\tfalse\r\n\t\r\nEnd')
  })
  it('reads slide text without presenter notes',async()=>{
    const keynote = KeynoteDocument.blank()
    const slide = keynote.slides()[0]
    slide.title='Welcome'
    slide.notes='Private'
    expect(await decodeOffice(keynote.save(),'key')).toEqual({kind:'slides',slides:[['Welcome']]})
  })
  it('does not interpret private keys as slides',async()=>{
    await expect(decodeOffice(new TextEncoder().encode('-----BEGIN PRIVATE KEY-----'),'key')).rejects.toThrow()
  })
  it('distinguishes a cover-only file from a complete preview',async()=>{
    const jpeg = new Uint8Array([255,216,255])
    expect(await decodeOffice(zipSync({'preview.jpg':jpeg}),'pages')).toEqual({kind:'cover',jpeg})
  })
  it('bounds sparse sheet expansion',()=>{
    expect(()=>workbook().add('test',[[20000,100,'test']])).toThrow(SizeLimit)
  })
})
