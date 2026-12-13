import { describe, expect, it } from 'vitest'
import { displayedSize } from '../model/crop'
import { ocrStrings, type OcrPage } from '../model/ocr'
import { pixelMask, textAllowed } from '../model/redactions'
import type { Page, Rotation } from '../model/types'
import { remainingOcr } from './redacted-text'

const size = { width: 400, height: 600 }
const read: OcrPage = {
  rotation: 0,
  lines: [{ words: [
    { text: 'Beschnitten', x: 10, y: 120, w: 42, h: 12 },
    { text: 'Ärztin', x: 68, y: 120, w: 30, h: 12 },
    { text: 'Vertraulich', x: 120, y: 120, w: 65, h: 12 },
    { text: 'Gebühr', x: 190, y: 120, w: 36, h: 12 },
  ] }],
}

describe('filtering OCR for redacted output', () => {
  it.each([0, 90, 180, 270] as Rotation[])('removes partial words and crops before a %d degree turn', (rotation) => {
    const page: Page = { id: 'p', sourceId: 's', index: 0, rotation, crop: { x: 30, y: 100, w: 230, h: 250 } }
    const mask = pixelMask({ x: 181.5, y: 110, w: 4, h: 30 }, size, page, 2.5)
    const result = remainingOcr(read, page, size, textAllowed(displayedSize(size, page), [mask], 2.5))
    expect(ocrStrings(result)).toEqual(['Ärztin Gebühr'])
    expect(result.rotation).toBe((360 - rotation) % 360)
    expect(ocrStrings(read)).toEqual(['Beschnitten Ärztin Vertraulich Gebühr'])
  })

  it('rejects invalid boxes and the rounded edges of each mask', () => {
    const allowed = textAllowed(size, [{ x: 30, y: 40, w: 80, h: 12 }, { x: 350, y: 20, w: 50, h: 16 }], 2)
    expect(allowed({ x: 10, y: 15, w: 5, h: 6 })).toBe(false)
    expect(allowed({ x: 175, y: 12, w: 1, h: 4 })).toBe(false)
    expect(allowed({ x: NaN, y: 12, w: 2, h: 4 })).toBe(false)
    expect(allowed({ x: 5, y: 100, w: 10, h: 0 })).toBe(false)
  })
})
