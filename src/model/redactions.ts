import { viewRect, visibleRect } from './crop'
import type { Page, PageSize, Rect } from './types'

export function hasRedactions(pages: Page[]): boolean {
  return pages.some((p) => p.annotations?.some((a) => a.type === 'redact' || (a.type === 'page' && hasRedactions([a.page]))))
}

/** Cover every pixel touched by the rectangle, even at fractional coordinates. */
export function pixelMask(rect: Rect, size: PageSize, page: Page, scale: number): Rect {
  const visible = visibleRect(size, page)
  const r = viewRect(rect, size, page.rotation)
  const x = Math.floor((r.x - visible.x) * scale)
  const y = Math.floor((r.y - visible.y) * scale)
  const w = Math.ceil((r.x + r.w - visible.x) * scale) - x
  const h = Math.ceil((r.y + r.h - visible.y) * scale) - y
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) throw new Error('Invalid redaction')
  return { x, y, w, h }
}

/** In output points, using the very same rounded pixel edges as the image. */
export function textAllowed(size: PageSize, masks: Rect[], scale: number) {
  return ({ x, y, w, h }: Rect) =>
    w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= size.width && y + h <= size.height &&
    masks.every((m) => x * scale > m.x + m.w || (x + w) * scale < m.x || y * scale > m.y + m.h || (y + h) * scale < m.y)
}
