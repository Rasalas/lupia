import { describe, expect, it } from 'vitest'
import { hexRows, inspectBinary } from './binary'
import { fileType, previewTypes } from './folder'
import { geometry } from './route'
import { readRtf } from './rtf'

const rtf = (value: string) => readRtf(new TextEncoder().encode(value))
describe('rich text', () => {
  it('restores nested formatting and decodes escapes and Unicode', () => {
    const runs = rtf(String.raw`{\rtf1\ansi{\fonttbl{\f0 Courier;}}{\b Gr\'fc\'dfe}{\i !}\par \u8364?}`)
    expect(runs.map((r) => r.text).join('')).toBe('Grüße!\n€')
    expect(runs.map((r) => r.style)).toEqual([{ bold: true }, { italic: true }, {}])
  })
  it('skips hidden text, object payloads and field instructions', () => {
    const runs = rtf(
      String.raw`{\rtf1 {\*\ignore omit}{\object skip}{\v secret}{\field{\*\fldinst instruction}{\fldrslt Hello}}}`,
    )
    expect(runs.map((r) => r.text).join('')).toBe('Hello')
    expect(() => rtf('This is not RTF')).toThrow()
  })
})

describe('route geometry', () => {
  it('measures separate track segments without connecting their endpoints', () => {
    const track = geometry({
      type: 'MultiLineString',
      coordinates: [
        [
          [0, 0, 10],
          [1, 0, 21],
        ],
        [
          [75, 0, 12],
          [76, 0, 17],
        ],
      ],
    })
    expect(track.km).toBeCloseTo(222.39, 2)
    expect(track.heights[1].km).toEqual(track.heights[2].km)
    expect(
      geometry({
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      }).km,
    ).toEqual(0)
    expect(() => geometry({ type: 'Point', coordinates: [NaN, 0] })).toThrow()
  })
})

describe('binary inspector', () => {
  const inspect = (bytes: Uint8Array) =>
    inspectBinary({ size: bytes.length, read: async (a, b) => bytes.slice(a, b) })
  it('does not register installer packages as document associations', () => {
    for (const ext of ['exe', 'apk', 'dmg']) {
      expect(fileType('test.' + ext)).toBe('application/octet-stream')
      expect(Object.hasOwn(previewTypes, ext)).toBe(false)
    }
  })
  it('limits reads to the first and last MiB and retains large offsets', async () => {
    const reads: number[][] = []
    const size = 2 ** 34
    await inspectBinary({
      size,
      read: async (a, b) => {
        reads.push([a, b])
        return new Uint8Array(b - a)
      },
    })
    expect(reads).toEqual([
      [0, 1048576],
      [size - 1048576, size],
    ])
    expect(hexRows(new Uint8Array([0, 65, 66]), 2 ** 32)).toMatch(/^100000000 +00 41 42 +·AB$/)
  })
  it('only reports a signature directory inside the DMG', async () => {
    const bytes = new Uint8Array(1024)
    const v = new DataView(bytes.buffer)
    v.setUint32(512, 0x6b6f6c79)
    v.setBigUint64(512 + 296, 300n)
    v.setBigUint64(512 + 304, 100n)
    expect(await inspect(bytes)).toMatchObject({ format: 'DMG · UDIF', signature: true })
    v.setBigUint64(512 + 304, 10000n)
    expect((await inspect(bytes)).signature).toBe(false)
  })
  it('recognises PE certificate directories independently of the extension', async () => {
    const bytes = new Uint8Array(768)
    const v = new DataView(bytes.buffer)
    v.setUint16(0, 0x4d5a)
    v.setUint32(60, 128, true)
    v.setUint32(128, 0x50450000)
    v.setUint16(148, 240, true)
    v.setUint16(152, 523, true)
    v.setUint32(296, 512, true)
    v.setUint32(300, 256, true)
    expect(await inspect(bytes)).toMatchObject({ format: 'Windows PE32+', signature: true })
    v.setUint32(300, 257, true)
    expect((await inspect(bytes)).signature).toBe(false)
  })
})

it('matches only immediate RTFD attachments and keeps surrounding text intact', () => {
  const runs = rtf(
    String.raw`{\rtf1 Links{{\NeXTGraphic Gr\'c3\'bcne Wiese.png \width24 \height24}\u-4?}{\NeXTGraphic ../private.jpg }Rechts}`,
  )
  expect(runs.map((r) => r.text).join('')).toBe('LinksRechts')
  expect(runs.filter((r) => r.attachment).map((r) => r.attachment)).toEqual(['Grüne Wiese.png'])
})
