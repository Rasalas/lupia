import { tr } from '../locale'
import { useMagnify } from '../useMagnify'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { mergeLineRects, toPageSpace } from '../model/annotations'
import { viewRect, cropRect, displayedSize, visibleRect } from '../model/crop'
import { newId } from '../model/ids'
import { rotatedSize } from '../model/pages'
import type { Annotation, Page, Point, Rect, Sources } from '../model/types'
import type { Entered, FieldValue } from '../model/forms'
import { AnnotationLayer, cancelStrokes, type Interaction, type MarkupStyle, type Signature, type Tool } from './AnnotationLayer'
import { CropBar, CropOverlay } from './Crop'
import { FormLayer } from './FormLayer'
import { pageForm, type PageForm } from '../pdf/forms'
import type { OcrPage, OcrResults } from '../model/ocr'
import { shimmerWhenVisible } from '../ocr/shimmer'
import { renderOcrLayer } from '../ocr/layer'
import { MAX_BITMAP_PIXELS, renderPage, renderTextLayer } from '../pdf/pdfjs'
import { matchPieces } from '../pdf/text'
import { SelectionActions } from './SelectionActions'
import { useAreaSelection, type AreaSelection } from './AreaCopy'
import { QrCodes } from './QrCodes'
import { lastPosition, rememberPosition } from '../model/reading'
import { PAGES_MIME } from './Sidebar'

/** Numbers are relative to the actual size; 'window' also enlarges small pictures. */
export type Zoom = 'fit' | 'page' | 'window' | number

/** The search hit to reveal; `nonce` changes on every jump so the same hit can be revealed again. */
export interface ActiveHit {
  pageId: string
  n: number
  nonce: number
}

function markerStyle(color: string) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28"><path d="M3 22L5 16L18 3L25 10L12 23L6 25Z" fill="white" stroke="#1b2639" stroke-width="1.5"/><path d="M4 23L6 17L11 22L5 25H2ZM10 13L18 5L23 10L15 18Z" fill="' + color + '"/></svg>'
  return { '--marker': color, '--marker-cursor': 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '") 3 24, text' } as React.CSSProperties
}

const PX_PER_PT = 96 / 72
const MIN_ZOOM = 0.25
const MAX_ZOOM = 4
/** Room kept for the crop bar below the page being cropped, in CSS pixels. */
const CROP_BAR = 72

interface Props {
  copyArea?: AreaSelection
  remember?: boolean
  readOnly?: boolean
  pages: Page[]
  sources: Sources
  zoom: Zoom
  current: string | null
  /** Incremented to scroll `current` into view. */
  scrollRequest: number
  onScrolledTo: (id: string) => void
  onScale: (scale: number) => void
  query: string
  activeHit: ActiveHit | null
  markup: Markup
  forms: Forms
  /** Text read from scans; it takes the place of a page's own text. */
  ocr: OcrResults
  /** Space around pages; small on phones so pages use the width. */
  padding?: number
  fillPreview?: boolean
  /** In fit mode, size every page to the width instead of the widest page (phones). */
  fitEach?: boolean
  crop?: CropRequest | null
  /** Applies the crop to the page being cropped, and to all `ids` if `all`; null removes it. */
  onCrop?: (crop: Rect | null, all: boolean) => void
  onCancelCrop?: () => void
  /** Pinching with two fingers while drawing sets the zoom. */
  onZoom?: (zoom: Zoom) => void
  onPageMenu?: (e: React.MouseEvent, id: string) => void
  /** A page dragged from the sidebar was dropped on page `target` at `at` (target's own space). */
  onPlace?: (target: string, at: Point, dragged: string, copy: boolean) => void
}

/** The page being cropped. It is shown whole, with the current crop selected, until the crop is applied or cancelled. */
export interface CropRequest {
  pageId: string
  /** The pages (this one included) a crop can apply to together. */
  ids: string[]
}

export interface Forms {
  /** Entered values by source id, then field name. */
  values: Record<string, Record<string, FieldValue>>
  /** A null value goes back to what the PDF stores. */
  onChange: (sourceId: string, name: string, value: FieldValue | null) => void
}

export interface Markup {
  tool: Tool
  /** Changes on every tap on the highlighter. */
  highlightRequest: number
  style: MarkupStyle
  highlightColor: string
  selected: { pageId: string; id: string } | null
  signature: Signature | null
  onSelect: (target: { pageId: string; id: string } | null) => void
  onMark: (marks: Map<string, Annotation[]>, note: boolean) => void
  onAdd: (pageId: string, a: Annotation) => void
  onUpdate: (pageId: string, a: Annotation) => void
  onRemove: (pageId: string, id: string) => void
}

export function Viewer({ copyArea, remember, readOnly, pages, sources, zoom, current, scrollRequest, onScrolledTo, onScale, query, activeHit, markup, forms, ocr, padding = 24, fillPreview = false, fitEach = false, crop = null, onCrop, onCancelCrop, onPlace, onZoom, onPageMenu }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const elements = useRef(new Map<string, HTMLDivElement>())
  const [width, setWidth] = useState(0)
  const [height, setHeight] = useState(0)
  // Tied to the request, so a new crop never starts from the last one's rectangle.
  const [edit, setEdit] = useState<{ request: CropRequest; draft: Rect } | null>(null)
  const cropPage = crop && pages.find((p) => p.id === crop.pageId)
  const draft = !cropPage ? null : edit?.request === crop ? edit.draft : cropRect(sources[cropPage.sourceId].pages[cropPage.index], cropPage.crop)
  const ignoreScrollUntil = useRef(0)
  const anchor = useRef<{ id: string; ratio: number } | null>(null)

  useLayoutEffect(() => {
    const el = scroller.current!
    const measure = () => {
      setWidth(el.clientWidth)
      setHeight(el.clientHeight)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const sizes = pages.map((p) => displayedSize(sources[p.sourceId].pages[p.index], p))
  const widest = Math.max(1, ...sizes.map((s) => s.width))
  // Finder fits the whole preview window. The editor caps automatic zoom at actual size.
  const firstSource = sources[pages[0]?.sourceId]
  const photo = pages.length===1 && firstSource?.kind==='image' && !crop
  // Page sizes cap pictures at A4. At 100% a photo shows one of its own pixels per CSS pixel.
  const unit = PX_PER_PT * (photo && firstSource.pixels ? firstSource.pixels.width / (firstSource.pages[0].width * PX_PER_PT) : 1)
  const wholeWidth = (width - 2 * padding) / (widest * unit)
  const wholeHeight = (height - 2 * padding) / (Math.max(1, ...sizes.map((s) => s.height)) * unit)
  const fitWidth = Math.max(photo ? .01 : .1, Math.min(fillPreview ? Infinity : 1, wholeWidth))
  const scale = typeof zoom === 'number' ? zoom : zoom === 'fit' ? fitWidth
    : Math.max(0.01, Math.min(zoom === 'window' ? wholeWidth : fitWidth, wholeHeight))
  // With per-page fitting, zoom steps should start from the page being read.
  const currentPage = pages.find((p) => p.id === current)
  const reported =
    fitEach && zoom === 'fit' && currentPage
      ? Math.max(0.1, (width - 2 * padding) / (displayedSize(sources[currentPage.sourceId].pages[currentPage.index], currentPage).width * unit))
      : scale
  useEffect(() => onScale(reported), [reported, onScale])

  // While pinching, the content under the fingers stays under them; otherwise the page under the reading line stays put.
  const fingerprint = remember && firstSource?.fingerprint && pages.length === firstSource.pages.length &&
    pages.every((p, i) => p.sourceId === firstSource.id && p.index === i) ? firstSource.fingerprint : undefined
  const opened = useRef<string | undefined>(undefined)
  const pending = useRef<{ key: string; index: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const flush = () => {
      const position = pending.current
      if (position) {
        rememberPosition(position.key, { index: position.index, top: position.top })
        pending.current = null
      }
    }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [fingerprint])
  // Large photos may fit well below 25%, tiny Finder previews above 400%.
  // The first pinch must continue from the fitted size in either direction.
  const fitted = photo ? Math.min(wholeWidth,wholeHeight) : 1
  const minZoom = photo ? Math.min(MIN_ZOOM,Math.max(.01,fitted)) : MIN_ZOOM
  const maxZoom = photo ? Math.max(MAX_ZOOM,fitted*2) : MAX_ZOOM
  const zoomPoint = useRef<{ target:HTMLElement; x:number; y:number; u:number; v:number } | null>(null)
  useMagnify(scroller,(factor,x,y) => {
    const target = document.elementFromPoint(x,y)?.closest<HTMLElement>('.viewer-page') ?? elements.current.get(current ?? '')
    if (!target || !onZoom || !scroller.current?.contains(target)) return
    const box = target.getBoundingClientRect()
    const value = Math.min(maxZoom,Math.max(minZoom,reported*factor))
    if (value === reported) return
    zoomPoint.current = {target,x,y,u:(x-box.left)/box.width,v:(y-box.top)/box.height}
    onZoom(value)
  })
  const pinchScroll = useRef<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const point = zoomPoint.current
    if (point) {
      zoomPoint.current=null
      const box = point.target.getBoundingClientRect()
      ignoreScrollUntil.current = performance.now()+100
      scroller.current!.scrollBy(box.left+point.u*box.width-point.x,box.top+point.v*box.height-point.y)
      return
    }
    const pinch = pinchScroll.current
    if (pinch) {
      pinchScroll.current = null
      ignoreScrollUntil.current = performance.now() + 100
      scroller.current!.scrollLeft = pinch.left
      scroller.current!.scrollTop = pinch.top
      return
    }
    const a = anchor.current
    const el = a && elements.current.get(a.id)
    if (!el) return
    ignoreScrollUntil.current = performance.now() + 100
    scroller.current!.scrollTop = el.offsetTop + a.ratio * el.offsetHeight - scroller.current!.clientHeight * 0.3
  }, [scale,zoom])

  useLayoutEffect(() => {
    if (fingerprint && opened.current !== firstSource.id && width > 0) {
      opened.current = firstSource.id
      const saved = lastPosition(fingerprint)
      const target = saved && pages[saved.index]
      const node = target && elements.current.get(target.id)
      if (node && saved) {
        ignoreScrollUntil.current = performance.now() + 100
        scroller.current!.scrollTop = node.offsetTop + saved.top * node.offsetHeight - 36
        onScrolledTo(target.id)
        return
      }
    }
    const el = current && elements.current.get(current)
    if (!el || !scrollRequest) return
    ignoreScrollUntil.current = performance.now() + 100
    scroller.current!.scrollTop = el.offsetTop - padding
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRequest])

  // Bring the page into view; the page itself centres the hit once its text layer exists.
  useLayoutEffect(() => {
    const el = activeHit && elements.current.get(activeHit.pageId)
    if (!el) return
    const box = scroller.current!
    if (el.offsetTop + el.offsetHeight < box.scrollTop || el.offsetTop > box.scrollTop + box.clientHeight) {
      box.scrollTop = el.offsetTop - padding
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeHit?.nonce])

  // Dragging moves a photo larger than the window. Alt or "copy area" still draws a rectangle.
  const movable = photo && markup.tool === 'select' && !copyArea?.pageId && scale > fitted * 1.001
  const onControl = (e: { target: EventTarget }) =>
    (e.target as Element).closest('button,input,textarea,select,a,[contenteditable],.textLayer span,[data-ann],.ann-handle')
  const startPan = (e: React.PointerEvent) => {
    const el = scroller.current!
    const box = el.getBoundingClientRect()
    if (!movable || e.button !== 0 || !e.isPrimary || e.altKey || e.pointerType === 'touch' || onControl(e) ||
      e.clientX >= box.left + el.clientWidth || e.clientY >= box.top + el.clientHeight) return // scroll bars
    e.preventDefault()
    el.focus({ preventScroll: true })
    getSelection()?.removeAllRanges()
    const from = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop }
    const stop = new AbortController()
    const end = (up: PointerEvent) => { if (up.pointerId === e.pointerId) stop.abort() }
    addEventListener('pointermove', (move) => {
      if (move.pointerId !== e.pointerId) return
      if (!move.buttons) return stop.abort()
      el.scrollTo({ left: from.x - move.clientX, top: from.y - move.clientY, behavior: 'instant' })
    }, { signal: stop.signal })
    addEventListener('pointerup', end, { signal: stop.signal })
    addEventListener('pointercancel', end, { signal: stop.signal })
  }
  /** Switches between the whole photo and its actual size around the pointer. */
  const toggleSize = (e: React.MouseEvent) => {
    const target = pages[0] && elements.current.get(pages[0].id)
    if (!photo || !target || !onZoom || markup.tool !== 'select' || copyArea?.pageId || onControl(e)) return
    getSelection()?.removeAllRanges()
    const whole = Math.abs(scale / fitted - 1) < .005
    if (!whole) return onZoom('window')
    const box = target.getBoundingClientRect()
    const inside = (n: number) => Math.min(1, Math.max(0, n))
    zoomPoint.current = { target, x: e.clientX, y: e.clientY, u: inside((e.clientX - box.left) / box.width), v: inside((e.clientY - box.top) / box.height) }
    // A photo that fits at its actual size is enlarged instead.
    onZoom(Math.abs(fitted - 1) < .005 ? 2 : 1)
  }

  const drawingTool = markup.tool !== 'select' && markup.tool !== 'highlight'
  const live = useRef({ scale: reported, onZoom })
  live.current = { scale: reported, onZoom }

  // Fingers while a drawing tool is on: one draws, two pan and zoom. Once a stylus has drawn,
  // one finger pans as well, so a hand resting on the screen does not draw.
  useEffect(() => {
    if (!drawingTool) return
    const el = scroller.current!
    const touches = new Map<number, Point>()
    let drawing = false
    let stylus = false
    let gesture: { mid: Point; spread: number; left: number; top: number; scale: number } | null = null
    let frame = 0
    const begin = () => {
      const points = [...touches.values()]
      gesture = { mid: midpoint(points), spread: spread(points), left: el.scrollLeft, top: el.scrollTop, scale: live.current.scale }
    }
    const apply = () => {
      if (!gesture) return
      const points = [...touches.values()]
      const mid = midpoint(points)
      const r = el.getBoundingClientRect()
      const pinch = points.length > 1 && gesture.spread > 0
      const scale = pinch ? Math.min(maxZoom, Math.max(minZoom, (gesture.scale * spread(points)) / gesture.spread)) : gesture.scale
      const k = scale / gesture.scale
      const left = (gesture.left + gesture.mid[0] - r.left) * k - (mid[0] - r.left)
      const top = (gesture.top + gesture.mid[1] - r.top) * k - (mid[1] - r.top)
      if (Math.abs(scale - live.current.scale) > 0.001) {
        pinchScroll.current = { left, top }
        live.current.onZoom?.(scale)
      } else {
        el.scrollLeft = left
        el.scrollTop = top
      }
    }
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'pen') stylus = true
      if (e.pointerType !== 'touch') return
      touches.set(e.pointerId, [e.clientX, e.clientY])
      const onPage = (e.target as Element).closest('.ann-layer.is-drawing')
      if (touches.size === 1 && onPage && !stylus) {
        drawing = true
        return
      }
      if (drawing) cancelStrokes()
      drawing = false
      e.stopPropagation()
      begin()
    }
    const move = (e: PointerEvent) => {
      if (!gesture || !touches.has(e.pointerId)) return
      touches.set(e.pointerId, [e.clientX, e.clientY])
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(apply)
    }
    const up = (e: PointerEvent) => {
      if (!touches.delete(e.pointerId)) return
      if (touches.size === 0) {
        gesture = null
        drawing = false
      } else if (gesture) {
        // Fewer fingers: carry on from where they are.
        begin()
      }
    }
    el.addEventListener('pointerdown', down, true)
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener('pointerdown', down, true)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
    }
  }, [drawingTool,minZoom,maxZoom])

  const frame = useRef(0)
  const onScroll = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      const box = scroller.current
      if (!box) return
      const line = box.scrollTop + box.clientHeight * 0.3
      let hit: Page | undefined
      let hitEl: HTMLDivElement | undefined
      for (const p of pages) {
        const el = elements.current.get(p.id)
        if (!el) continue
        if (el.offsetTop > line && hit) break
        hit = p
        hitEl = el
      }
      if (!hit || !hitEl) return
      anchor.current = { id: hit.id, ratio: (line - hitEl.offsetTop) / hitEl.offsetHeight }
      if (fingerprint) pending.current = { key: fingerprint, index: hit.index, top: (box.scrollTop - hitEl.offsetTop) / hitEl.offsetHeight }
      if (performance.now() > ignoreScrollUntil.current) onScrolledTo(hit.id)
    })
  }, [pages, onScrolledTo, fingerprint])

  // Toolbar actions also apply to a selection made before choosing the tool.
  useEffect(() => {
    if (markup.tool === 'highlight' || markup.tool === 'redact') {
      markSelection(markup.tool, pages, sources, elements.current, markup, crop?.pageId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markup.tool, markup.highlightRequest])

  const onMouseUp = () => {
    if (markup.tool === 'highlight') markSelection('highlight', pages, sources, elements.current, markup, crop?.pageId)
  }

  return (
    <div
      className={`viewer tool-${markup.tool}${drawingTool ? ' is-drawing-tool' : ''}`}
      style={markup.tool === 'highlight' ? markerStyle(markup.highlightColor) : undefined}
      ref={scroller}
      onScroll={onScroll}
      onMouseUp={onMouseUp}
      onPointerDownCapture={startPan}
      onDoubleClick={toggleSize}
      onPointerDown={(e) => {
        if (!(e.target as Element).closest('[data-ann], .ann-handle, .ann-text-editor')) markup.onSelect(null)
      }}
      onContextMenu={(e) => {
        // A long press on a touchscreen selects text or pans instead.
        if ((e.nativeEvent as PointerEvent).pointerType === 'touch') return
        const box = (e.target as Element).closest('.viewer-page')
        const page = pages.find((p) => elements.current.get(p.id) === box) ?? (photo ? pages[0] : undefined)
        if (page) onPageMenu?.(e, page.id)
      }}
      tabIndex={-1}
    >
      {!readOnly && markup.tool === 'select' && !crop ? (
        <SelectionActions onMark={(type) => markSelection(type, pages, sources, elements.current, markup)} />
      ) : null}
      <div className={`viewer-pages${photo ? ' is-photo' : ''}${movable ? ' is-movable' : ''}`} style={{ padding, gap: Math.min(16, padding) }}>
        {pages.map((page, i) => {
          const cropEdit = draft && crop?.pageId === page.id ? { draft, onChange: (rect: Rect) => setEdit({ request: crop, draft: rect }) } : null
          const size = displayedSize(sources[page.sourceId].pages[page.index], cropEdit ? { rotation: page.rotation } : page)
          // A single wide page (e.g. a photo) would otherwise shrink every A4 page on a phone.
          let pageScale = fitEach && zoom === 'fit' ? Math.max(0.1, (width - 2 * padding) / (size.width * unit)) : scale
          // The page being cropped is shown whole, and as large as fits, so all its handles are in reach.
          if (cropEdit && typeof zoom !== 'number') {
            const room = Math.min((width - 2 * padding) / size.width, (height - 2 * padding - CROP_BAR) / size.height)
            pageScale = Math.min(pageScale, Math.max(0.1, room / unit))
          }
          return (
            <ViewerPage
              key={page.id + ':' + page.sourceId}
              copyArea={!crop && !readOnly && markup.tool === 'select' && copyArea ? { ...copyArea, explicit: photo } : undefined}
              scanQr={page.id === current && !crop && !copyArea?.pageId && !page.crop && !page.annotations?.some(a => a.type === 'redact') && markup.tool === 'select'}
              page={page}
              sources={sources}
              number={i + 1}
              width={Math.round(size.width * pageScale * unit)}
              height={Math.round(size.height * pageScale * unit)}
              root={scroller}
              query={query}
              activeHit={activeHit?.pageId === page.id ? activeHit : null}
              scale={pageScale * unit}
              entered={forms.values[page.sourceId]}
              ocr={page.correctedText ?? ocr[page.sourceId]?.[page.index]}
              onField={(name, value) => forms.onChange(page.sourceId, name, value)}
              cropEdit={cropEdit}
              onPlace={onPlace}
              readOnly={readOnly}
              interaction={{
                tool: markup.tool,
                style: markup.style,
                highlightColor: markup.highlightColor,
                selectedId: markup.selected?.pageId === page.id ? markup.selected.id : null,
                signature: markup.signature,
                onSelect: (id) => markup.onSelect(id ? { pageId: page.id, id } : null),
                onAdd: (a) => markup.onAdd(page.id, a),
                onUpdate: (a) => {
                  if (a.type !== 'highlight' || page.annotations?.some(old=>old.id===a.id && old.type==='highlight' && old.rects===a.rects)) return markup.onUpdate(page.id, a)
                  const el = elements.current.get(page.id)
                  const size = sources[page.sourceId].pages[page.index]
                  const quote = el && quoteAt(el, a.rects.map(r => viewRect(r,size,page.rotation)),rotatedSize(size,page.rotation).width)
                  markup.onUpdate(page.id, { ...a, quote: quote || '' })
                },
                onRemove: (id) => markup.onRemove(page.id, id),
              }}
              ref={(el) => {
                if (el) elements.current.set(page.id, el)
                else elements.current.delete(page.id)
              }}
            />
          )
        })}
        {crop && cropPage && draft ? (
          <div className="crop-dock" style={{ width, margin: `0 ${-padding}px` }}>
            <CropBar
              key={crop.pageId}
              count={crop.ids.length}
              hasCrop={!!cropPage.crop}
              onApply={(all) => onCrop?.(draft, all)}
              onReset={(all) => onCrop?.(null, all)}
              onCancel={() => onCancelCrop?.()}
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}

interface PageProps {
  scanQr: boolean
  copyArea?: Props['copyArea']
  readOnly?: boolean
  page: Page
  sources: Sources
  number: number
  width: number
  height: number
  root: React.RefObject<HTMLDivElement | null>
  query: string
  activeHit: ActiveHit | null
  scale: number
  entered: Entered
  ocr: OcrPage | undefined
  onField: (name: string, value: FieldValue | null) => void
  interaction: Interaction
  /** Set while the page is being cropped: it is laid out whole and its content is inert. */
  cropEdit: { draft: Rect; onChange: (draft: Rect) => void } | null
  onPlace?: Props['onPlace']
  ref: (el: HTMLDivElement | null) => void
}

const NO_CANVASES = new Map<string, HTMLCanvasElement[]>()

function ViewerPage({ copyArea, scanQr, readOnly, page, sources, number, width, height, root, query, activeHit, scale, entered, ocr, onField, interaction, cropEdit, onPlace, ref }: PageProps) {
  const area = useAreaSelection(page.id, copyArea)
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [near, setNear] = useState(!!readOnly && number === 1)
  const [rendered, setRendered] = useState(false)
  useEffect(() => {
    if (!import.meta.env.VITE_FINDER_PREVIEW || !rendered || number !== 1) return
    // The next animation frame starts after the first canvas was submitted.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        void import('@tauri-apps/api/event').then(({emit}) => emit('preview-painted'))
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [rendered, number])
  const textBox = useRef<HTMLDivElement>(null)
  // Text items that read as one string for searching: one per pdf.js span, one per line of recognised words.
  const [spans, setSpans] = useState<HTMLElement[][]>([])
  const [form, setForm] = useState<PageForm | null>(null)
  const [canvases, setCanvases] = useState(NO_CANVASES)
  const revealed = useRef(0)
  const contentBox = useRef<HTMLDivElement>(null)
  const [dropTarget, setDropTarget] = useState(false)

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), {
      root: root.current,
      rootMargin: '150% 0px',
    })
    io.observe(box.current!)
    return () => io.disconnect()
  }, [root])

  const source = sources[page.sourceId]
  const hasOcr = !!ocr?.lines.length
  const shownOcr = useRef<OcrPage | null>(null)
  // Every layer is laid out for the whole page; the crop only moves and clips that box.
  const sourceSize = source.pages[page.index]
  const whole = rotatedSize(sourceSize, page.rotation)
  const visible = visibleRect(sourceSize, cropEdit ? { rotation: page.rotation } : page)
  const fullWidth = Math.round(whole.width * scale)
  const [left, top] = [-Math.round(visible.x * scale), -Math.round(visible.y * scale)]
  // Never smaller than the window it is seen through, so rounding leaves no gap at the far edges.
  const content = { left, top, width: Math.max(fullWidth, width - left), height: Math.max(Math.round(whole.height * scale), height - top) }

  useEffect(() => {
    const c = canvas.current!
    if (!near) {
      // Release the bitmap; full-size canvases for hundreds of pages would exhaust memory.
      c.width = c.height = 0
      textBox.current!.replaceChildren()
      setRendered(false)
      setSpans([])
      setForm(null)
      setCanvases(NO_CANVASES)
      return
    }
    const ctrl = new AbortController()
    // Debounced so that zooming with repeated key presses renders once.
    const t = setTimeout(() => {
      // Pages with fields are drawn without them; the form layer provides those.
      const fields = source.kind === 'pdf' && !source.previewOnly ? pageForm(source, page.index).catch(() => null) : Promise.resolve(null)
      fields
        .then((f) => {
          if (!ctrl.signal.aborted) setForm(f?.interactive ? f : null)
          return renderPage(c, source, page.index, page.rotation, fullWidth, ctrl.signal, f?.interactive ? { onCanvases: setCanvases } : undefined, MAX_BITMAP_PIXELS)
        })
        .then(() => !ctrl.signal.aborted && setRendered(true))
        .catch((e) => console.error(tr("Seite konnte nicht gezeichnet werden"), e))
      if (source.kind === 'pdf' && !hasOcr) {
        renderTextLayer(textBox.current!, source, page.index, page.rotation, fullWidth, ctrl.signal)
          .then((s) => !ctrl.signal.aborted && setSpans(s))
          .catch((e) => console.error(tr("Textebene fehlgeschlagen"), e))
      }
    }, rendered ? 120 : 0)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, source, page.index, page.rotation, fullWidth, hasOcr])

  // Recognised text is placed from the page's own data, so it needs no render task.
  useEffect(() => {
    if (!near || !ocr?.lines.length) return
    const lines = renderOcrLayer(textBox.current!, ocr, source.pages[page.index], page.rotation, fullWidth)
    setSpans(lines)
  }, [near, ocr, source, page.index, page.rotation, fullWidth])

  useEffect(() => {
    if (!near || !rendered || !ocr?.lines.length || shownOcr.current === ocr || !root.current) return
    return shimmerWhenVisible(root.current, box.current!, canvas.current!, ocr, sourceSize, page.rotation,
      () => { shownOcr.current = ocr })
  }, [near, rendered, ocr, root, sourceSize, page.rotation, width, height])

  useEffect(() => {
    let n = 0
    let active: HTMLElement | null = null
    for (const unit of spans) {
      const texts = unit.map((span) => span.textContent ?? '')
      const matches = matchPieces(texts, query)
      if (matches.length === 0 && !unit.some((span) => span.childElementCount)) continue
      for (const [item, span] of unit.entries()) {
        const text = texts[item]
        span.replaceChildren()
        let at = 0
        // A hit across several words marks a part of each of them.
        const own = matches.flatMap((pieces, k) => pieces.filter((p) => p.item === item).map((p) => ({ ...p, hit: n + k })))
        for (const { start, end, hit } of own) {
          const mark = document.createElement('mark')
          mark.className = 'hit'
          mark.textContent = text.slice(start, end)
          if (activeHit?.n === hit) {
            mark.classList.add('is-active')
            active ??= mark
          }
          span.append(text.slice(at, start), mark)
          at = end
        }
        span.append(text.slice(at))
      }
      n += matches.length
    }
    if (active && activeHit && revealed.current !== activeHit.nonce) {
      revealed.current = activeHit.nonce
      // Text outside the crop is hidden; the viewer has brought the page into view already.
      if (!page.crop || isWithin(active, box.current!)) active.scrollIntoView({ block: 'center', inline: 'nearest' })
    }
  }, [spans, query, activeHit])

  const acceptsPages = (e: React.DragEvent) => !!onPlace && !cropEdit && e.dataTransfer.types.includes(PAGES_MIME)

  return (
    <div
      ref={(el) => {
        box.current = el
        ref(el)
      }}
      {...area.handlers}
      className={`viewer-page${rendered ? '' : ' is-loading'}${page.crop && !cropEdit ? ' is-cropped' : ''}${dropTarget ? ' is-drop-target' : ''}`}
      style={{ width, height }}
      aria-label={tr("Seite {0}", number)}
      onDragOver={(e) => {
        if (!acceptsPages(e)) return
        e.preventDefault()
        e.stopPropagation()
        // ⌥ (Alt) lays a copy on the page, like copying in the Finder.
        e.dataTransfer.dropEffect = e.altKey ? 'copy' : 'move'
        setDropTarget(true)
      }}
      onDragLeave={(e) => {
        if (!box.current!.contains(e.relatedTarget as Node)) setDropTarget(false)
      }}
      onDrop={(e) => {
        if (!acceptsPages(e)) return
        e.preventDefault()
        e.stopPropagation()
        setDropTarget(false)
        const r = contentBox.current!.getBoundingClientRect()
        const at = toPageSpace([(e.clientX - r.left) / scale, (e.clientY - r.top) / scale], sourceSize, page.rotation)
        onPlace!(page.id, at, e.dataTransfer.getData(PAGES_MIME), e.altKey)
      }}
    >
      <div ref={contentBox} className="page-content" style={content} inert={!!cropEdit}>
        <canvas ref={canvas} />
        <div ref={textBox} className="text-box" />
        {form && rendered ? (
          <FormLayer
            form={form}
            canvases={canvases}
            scope={page.id}
            rotation={page.rotation}
            scale={scale}
            entered={entered}
            active={!readOnly && interaction.tool === 'select'}
            crop={page.crop}
            onChange={onField}
          />
        ) : null}
        <AnnotationLayer
          annotations={page.annotations ?? []}
          size={source.pages[page.index]}
          rotation={page.rotation}
          scale={scale}
          interaction={interaction}
        />
      </div>
      {scanQr && rendered && <QrCodes key={page.rotation} canvas={canvas} source={source} index={page.index} rotation={page.rotation} />}
      {area.overlay}
      {cropEdit ? <CropOverlay size={sourceSize} rotation={page.rotation} scale={scale} draft={cropEdit.draft} onChange={cropEdit.onChange} /> : null}
    </div>
  )
}

/** One undo step for the entire selection, even across pages. */
function markSelection(type: 'highlight' | 'redact' | 'note', pages: Page[], sources: Sources, elements: Map<string, HTMLDivElement>, markup: Markup, skip?: string) {
  const selection = getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return
  const range = selection.getRangeAt(0)
  const marks = new Map<string, Annotation[]>()
  for (const page of pages) {
    const el = elements.get(page.id)
    if (!el || page.id === skip) continue
    const layer = el.querySelector('.textLayer')
    if (!layer || !range.intersectsNode(layer)) continue
    // Range.getClientRects on a multi-line selection also includes containers and
    // the end-of-page spacer. Only use actual selected text, including search hits.
    const clientRects: DOMRect[] = []
    const quote: string[] = []
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!range.intersectsNode(node)) continue
      const part = document.createRange()
      part.selectNodeContents(node)
      if (node === range.startContainer) part.setStart(node, range.startOffset)
      if (node === range.endContainer) part.setEnd(node, range.endOffset)
      if (part.toString().trim()) {
        clientRects.push(...part.getClientRects())
        quote.push(part.toString().trim())
      }
    }
    // The box shows the visible part; the content inside spans the whole page, which the rects are measured on.
    const box = el.getBoundingClientRect()
    const whole = el.querySelector('.page-content')!.getBoundingClientRect()
    const size = sources[page.sourceId].pages[page.index]
    // Pages may be scaled individually, so derive the scale from this page's box.
    const scale = whole.width / rotatedSize(size, page.rotation).width
    const rects: Rect[] = []
    for (const c of clientRects) {
      const cx = c.left + c.width / 2
      const cy = c.top + c.height / 2
      if (cx < box.left || cx > box.right || cy < box.top || cy > box.bottom) continue
      const a = toPageSpace([(c.left - whole.left) / scale, (c.top - whole.top) / scale], size, page.rotation)
      const b = toPageSpace([(c.right - whole.left) / scale, (c.bottom - whole.top) / scale], size, page.rotation)
      rects.push(rectOf(a, b))
    }
    const merged = mergeLineRects(rects)
    if (!merged.length) continue
    if (type !== 'redact') {
      marks.set(page.id, [{ id: newId(), type: 'highlight', quote: quote.join(' '), color: markup.highlightColor, rects: merged }])
    } else {
      // Allow for glyph overhang and rounding at fractional zoom.
      marks.set(page.id, merged.map(({ x, y, w, h }) => ({
        id: newId(), type, x: Math.max(0, x - 1), y: Math.max(0, y - 1),
        w: Math.min(size.width, x + w + 1) - Math.max(0, x - 1),
        h: Math.min(size.height, y + h + 1) - Math.max(0, y - 1),
      })))
    }
  }
  if (marks.size) markup.onMark(marks, type === 'note')
  selection.removeAllRanges()
}

const midpoint = (points: Point[]): Point => [
  points.reduce((sum, p) => sum + p[0], 0) / points.length,
  points.reduce((sum, p) => sum + p[1], 0) / points.length,
]

const spread = (points: Point[]) => (points.length < 2 ? 0 : Math.hypot(points[0][0] - points[1][0], points[0][1] - points[1][1]))

function isWithin(el: Element, box: Element): boolean {
  const r = el.getBoundingClientRect()
  const b = box.getBoundingClientRect()
  const [x, y] = [r.left + r.width / 2, r.top + r.height / 2]
  return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom
}

function rectOf(a: Point, b: Point): Rect {
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) }
}

// Read only the glyphs under the final rectangles, once on pointer-up.
// Browser ranges account for scaled PDF fonts, OCR spans and search wrappers.
function quoteAt(el: HTMLElement, rects: Rect[], pageWidth: number) {
  const layer = el.querySelector('.textLayer')
  if (!layer) return ''
  const page = el.querySelector('.page-content')!.getBoundingClientRect()
  const scale = page.width / pageWidth
  const boxes = rects.map(r => ({ left: page.left+r.x*scale, top: page.top+r.y*scale,
    right: page.left+(r.x+r.w)*scale, bottom: page.top+(r.y+r.h)*scale }))
  const walker = document.createTreeWalker(layer,NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  const parts: string[] = []
  for (let node=walker.nextNode(); node; node=walker.nextNode()) {
    range.selectNodeContents(node)
    const b = range.getBoundingClientRect()
    const nearby = boxes.filter(r => b.right>r.left && b.left<r.right && b.bottom>r.top && b.top<r.bottom)
    if (!nearby.length) continue
    let at = 0, text = ''
    for (const glyph of node.textContent ?? '') {
      range.setStart(node,at)
      at += glyph.length
      range.setEnd(node,at)
      const g = range.getBoundingClientRect()
      const x = g.left+g.width/2, y = g.top+g.height/2
      if (nearby.some(r => x>=r.left && x<=r.right && y>=r.top && y<=r.bottom)) text += glyph
    }
    if (text.trim()) parts.push(text.trim())
  }
  return parts.join(' ')
}
