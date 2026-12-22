import { tr } from '../locale'
import { Copy } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { printSize } from '../model/print'
import type { Rect, Point, Page, Sources } from '../model/types'
import type { FieldValues } from '../model/forms'

export async function pagePng(page: Page, sources: Sources, fields: FieldValues, area?: Rect) {
  const source = sources[page.sourceId]
  // Keep the original pixel dimensions (including transparency) of photos that were at most turned.
  const photo = source.kind === 'image' && !page.annotations?.length && !page.crop
  const plain = photo && !page.rotation
  const turned = photo && !plain && await import('../pdf/image-copy')
    .then((m) => m.imageCopy(source.bytes!, source.mime!, 'png', printSize(page, source), page.rotation))
    .catch(() => undefined) // Beyond this browser's canvas limit.
  const bytes = plain ? source.bytes! : turned || (await (await import('../pdf/export')).exportImage(page, sources, { fields })).data
  const blob = new Blob([bytes as BlobPart], { type: plain ? source.mime! : 'image/png' })
  if (!area && blob.type === 'image/png') return blob
  const bitmap = await createImageBitmap(blob)
  try {
    const { width, height } = bitmap
    const box = area ?? { x: 0, y: 0, w: 1, h: 1 }
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * box.w))
    canvas.height = Math.max(1, Math.round(height * box.h))
    canvas.getContext('2d')!.drawImage(bitmap, Math.round(width * box.x), Math.round(height * box.y),
      canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(), 'image/png'))
  } finally { bitmap.close() }
}

export interface AreaSelection {
  pageId?: string
  /** Photos: a plain drag never starts an area, whether or not there is something to move. */
  explicit?: boolean
  activate: (pageId?: string) => void
  copy: (pageId: string, area: Rect) => void
}

export function useAreaSelection(id: string, selection?: AreaSelection) {
  const active = selection?.pageId === id
  const origin = useRef<{ pointer: number; point: Point } | null>(null)
  const [area, setArea] = useState<Rect>()
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    if (!active) {
      setArea(undefined)
      origin.current = null
      setDragging(false)
    }
  }, [active])
  const point = (e: PointerEvent): Point => {
    const bounds = e.currentTarget.getBoundingClientRect()
    const clamp = (n: number) => Math.min(1, Math.max(0, n))
    return [clamp((e.clientX - bounds.left) / bounds.width), clamp((e.clientY - bounds.top) / bounds.height)]
  }
  const handlers = selection && {
    onPointerDown(e: PointerEvent) {
      // The viewer already uses this press to move an enlarged photo.
      if (e.defaultPrevented || e.button !== 0 || !e.isPrimary || (e.pointerType === 'touch' && !active)) return
      const target = e.target as Element
      if (target.closest('button,input,textarea,select,a,[contenteditable],.form-layer') && !(e.altKey && target.matches('.qr-codes > button'))) return
      // Dragging a word still selects text. Option/Alt forces an image
      // rectangle, even when it starts on a word.
      if (!active && !e.altKey && (selection.explicit || target.closest('.textLayer span,.ann-layer'))) {
        if (selection.pageId) selection.activate()
        return
      }
      e.preventDefault()
      e.currentTarget.closest<HTMLElement>('.viewer')?.focus({preventScroll:true})
      e.currentTarget.setPointerCapture(e.pointerId)
      getSelection()?.removeAllRanges()
      origin.current = { pointer: e.pointerId, point: point(e) }
      setArea(undefined)
      setDragging(true)
    },
    onPointerMove(e: PointerEvent) {
      if (origin.current?.pointer !== e.pointerId) return
      const [x0, y0] = origin.current.point
      const [x, y] = point(e)
      const w = Math.abs(x-x0), h = Math.abs(y-y0)
      if (!active && (w*e.currentTarget.clientWidth < 3 || h*e.currentTarget.clientHeight < 3)) return
      if (!active) selection.activate(id)
      setArea({ x: Math.min(x0,x), y: Math.min(y0,y), w, h })
    },
    onPointerUp(e: PointerEvent) {
      if (origin.current?.pointer !== e.pointerId) return
      origin.current = null
      setDragging(false)
      if (!area?.w || !area.h) selection.activate()
    },
    onPointerCancel() {
      origin.current = null
      setDragging(false)
      selection.activate()
    },
  }
  const overlay = active && <div className="area-copy" aria-label={tr("Bereich zum Kopieren aufziehen")}>
    {area && area.w > 0 && area.h > 0 ?
      <div className="area-frame" style={{ left: area.x * 100 + '%', top: area.y * 100 + '%', width: area.w * 100 + '%', height: area.h * 100 + '%' }}>
        {!dragging && <button className="button is-primary" aria-label={tr("Kopieren")} title={tr("Kopieren")} onClick={() => selection.copy(id,area)}>
          <Copy size={15} aria-hidden="true"/><span>{tr("Kopieren")}</span>
        </button>}
      </div> : null}
  </div>
  return { handlers, overlay }
}
