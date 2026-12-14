import { describe, expect, it } from 'vitest'
import { zipSync } from 'fflate'
import { embeddedPreviews, photoshopThumbnail } from './design-preview'

describe('design previews', () => {
  const page = (n:number) => Uint8Array.of(n)
  it('uses numbered CorelDRAW pages in reading order and ignores unlisted artwork', () => {
    const bytes = zipSync({'previews/page10.png':page(10), 'previews/Page2.png':page(2),
      'previews/thumbnail.png':page(0), 'images/hidden.png':page(8)})
    expect(embeddedPreviews(bytes,'cdr')).toEqual([page(2),page(10)])
    expect(embeddedPreviews(zipSync({'metadata/thumbnails/page1.bmp':page(1)}),'cdt')).toEqual([page(1)])
    expect(embeddedPreviews(zipSync({'images/1.png':page(1)}),'cdr')).toEqual([])
  })
  it('restores a bitmap header on a RIFF DISP clipboard DIB', () => {
    const bytes = Buffer.alloc(68)
    bytes.write('RIFF'); bytes.writeUInt32LE(60,4); bytes.write('CDR9DISP',8)
    bytes.writeUInt32LE(48,16); bytes.writeUInt32LE(8,20); bytes.writeUInt32LE(40,24)
    bytes.writeUInt16LE(24,38)
    const [image] = embeddedPreviews(bytes,'cdr')
    expect(image.slice(0,2)).toEqual(Uint8Array.of(66,77))
    expect(image[10]).toBe(54)
    expect(image.length).toBe(58)
  })
  it('reads named XMP thumbnails only and preserves page order', () => {
    const bytes = Buffer.from('asset <xmpGImg:image>AQ&#xA;==</xmpGImg:image><xapGImg:image>Ag==</xapGImg:image>')
    expect(embeddedPreviews(bytes,'indd')).toEqual([page(1),page(2)])
    expect(embeddedPreviews(Buffer.from('<rdf:li xmpGImg:image="Aw==" other=""/>'),'indd')).toEqual([page(3)])
    expect(embeddedPreviews(Buffer.alloc(100),'indd')).toEqual([])
    expect(embeddedPreviews(Buffer.from('%!PS-Adobe-3.0\n'+ 'code'.repeat(50)),'eps')).toEqual([])
  })
  it('rejects truncated binary EPS and Affinity records', () => {
    const bytes = Buffer.alloc(64)
    bytes.writeUInt32BE(0xc5d0d3c6)
    bytes.writeUInt32LE(32,20); bytes.writeUInt32LE(33,24)
    expect(embeddedPreviews(bytes,'eps')).toEqual([])
    bytes.writeUInt32BE(0x00ff4b41); bytes.writeUInt32BE(0x89504e47,16)
    expect(embeddedPreviews(bytes,'af')).toEqual([])
  })
  it('can read a JPEG resource independently of the layer and composite size', () => {
    const bytes = Buffer.alloc(78)
    bytes.write('8BPS'); bytes.writeUInt32BE(44,30); bytes.write('8BIM',34)
    bytes.writeUInt16BE(1036,38); bytes.writeUInt32BE(32,42); bytes.writeUInt32BE(1,46)
    bytes.set([255,216,255,217],74)
    expect([...photoshopThumbnail(bytes)[0]]).toEqual([255,216,255,217])
    expect(photoshopThumbnail(bytes.subarray(0,77))).toEqual([])
  })
})
