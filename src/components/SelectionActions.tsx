import { tr } from '../locale'
import { useEffect, useState } from 'react'
import { Icon } from './icons'

type Action = 'highlight' | 'redact' | 'note'

export function SelectionActions({ onMark, reader = false }: { onMark: (type: Action) => void; reader?: boolean }) {
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  useEffect(() => {
    let dragging = false
    const hide = () => setPosition(null)
    const update = () => {
      const selection = getSelection()
      if (dragging || !selection?.rangeCount || selection.isCollapsed || !selection.toString().trim()) return hide()
      const range = selection.getRangeAt(0)
      const node = range.startContainer
      const start = node instanceof Element ? node : node.parentElement
      const viewer = reader ? start?.closest('.text-preview article, [data-book-text]') : start?.closest('.textLayer')?.closest('.viewer')
      if (!viewer || !viewer.contains(range.endContainer)) return hide()
      const bounds = (reader ? viewer.closest('.text-preview,.book-content')! : viewer).getBoundingClientRect()
      const limit = bounds.top + (reader ? (viewer.closest('.reading-area')?.querySelector('.reading-tools')?.clientHeight ?? 0) : 0)
      const rect = [...range.getClientRects()].find((r) => r.width && r.height && r.bottom > limit && r.top < bounds.bottom)
      if (!rect) return hide()
      const half = Math.min(reader ? 135 : 194, bounds.width / 2)
      const left = Math.max(bounds.left + half, Math.min(rect.left + rect.width / 2, bounds.right - half))
      const top = rect.top - 50 > limit ? rect.top - 50 : Math.min(bounds.bottom - 44, rect.bottom + 8)
      setPosition({ left, top })
    }
    const start = () => { dragging = true; hide() }
    const end = () => { dragging = false; update() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') hide() }
    document.addEventListener('pointerdown', start)
    document.addEventListener('pointerup', end)
    document.addEventListener('pointercancel', end)
    document.addEventListener('selectionchange', update)
    document.addEventListener('keydown', key)
    document.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      document.removeEventListener('pointerdown', start)
      document.removeEventListener('pointerup', end)
      document.removeEventListener('pointercancel', end)
      document.removeEventListener('selectionchange', update)
      document.removeEventListener('keydown', key)
      document.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [reader])

  if (!position) return null
  return (
    <div className="selection-actions" role="group" aria-label={tr("Textauswahl")} style={position}
      onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()}>
      <button aria-label={tr("Text kopieren")} title={tr("Text kopieren")} onClick={() => {
        const text = getSelection()?.toString()
        if (text) void navigator.clipboard.writeText(text).then(() => setPosition(null)).catch(() => document.execCommand('copy'))
      }}><Icon name="duplicate" width={16} /></button>
      <button onClick={() => onMark('highlight')}><Icon name="marker" width={16} />{tr("Hervorheben")}</button>
      <button data-note onClick={() => onMark('note')}><Icon name="bookmark" width={16} />{tr("Notiz")}</button>
      {!reader && <button onClick={() => onMark('redact')}><Icon name="redact" width={16} />{tr("Schwärzen")}</button>}
    </div>
  )
}
