import { describe, expect, it } from 'vitest'
import { hasRedactions, pixelMask } from './redactions'
import type { Page, Rotation } from './types'

const page: Page = { id: 'a', sourceId: 's', index: 0, rotation: 0, crop: { x: 10, y: 20, w: 100, h: 200 } }
const mark = { type: 'redact' as const, id: 'r', x: 20.25, y: 40.25, w: 30, h: 10 }

describe('redactions', () => {
  it('detects marks on pages placed on another sheet', () => {
    expect(hasRedactions([page])).toBe(false)
    expect(hasRedactions([{ ...page, annotations: [{ id: 'p', type: 'page', x: 0, y: 0, w: 40, h: 80, page: { ...page, annotations: [mark] } }] }])).toBe(true)
  })

  it.each([
    [0, 20, 40, 61, 21],
    [90, 339, 20, 21, 61],
    [180, 119, 339, 61, 21],
    [270, 40, 119, 21, 61],
  ])('rounds outwards after crop and %d° rotation', (rotation, x, y, w, h) => {
    expect(pixelMask(mark, { width: 300, height: 400 }, { ...page, rotation: rotation as Rotation }, 2)).toEqual({ x, y, w, h })
  })
})
