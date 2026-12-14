import { tr } from '../locale'
import { useEffect, useRef, useState, type ReactNode, type PointerEvent } from 'react'
import { BookOpen, Box, Mail, FileText, Film, Image, Music2, Table2, MapPinned, Database, Package, FileArchive, FileQuestion, Type } from 'lucide-react'
import { thumbnailFile } from '../desktop'
import { fileType, type Folder, type FolderEntry } from '../model/folder'
import { importImage } from '../pdf/image-import'
import { loadPdfBytes } from '../pdf/pdfjs'
import { MediaPreview } from './MediaPreview'

async function thumbnail(file: File, type: string) {
  if (file.size > 24 * 1024 * 1024) return
  const canvas = document.createElement('canvas')
  const scale = (w: number, h: number) => Math.min(1, 112 / Math.max(w, h))
  if (type === 'application/pdf' || (/\.ait?$/i.test(file.name) && await file.slice(0,5).text() === '%PDF-')) {
    const doc = await loadPdfBytes(new Uint8Array(await file.arrayBuffer()))
    try {
      const page = await doc.getPage(1)
      const { width, height } = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: scale(width, height) })
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
    } finally {
      await doc.loadingTask.destroy()
    }
  } else {
    const bitmap = await createImageBitmap(file).catch(async () => {
      const [source] = await importImage(file, type)
      return createImageBitmap(new Blob([source.bytes! as BlobPart], { type: source.mime ?? undefined }))
    })
    try {
      const ratio = scale(bitmap.width, bitmap.height)
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    } finally {
      bitmap.close()
    }
  }
  return canvas.toDataURL()
}

// Limit simultaneous decodes, including when scrolling quickly through scans.
const lanes = [Promise.resolve(), Promise.resolve()]
function Thumbnail({ entry }: { entry: FolderEntry }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [data, setData] = useState<File | string>()
  const type = fileType(entry.name)
  const media = /^(video|audio)\//.test(type)
  const Icon = !type ? FileQuestion : type === 'application/octet-stream' ? Package
    : type.startsWith('font/') ? Type : /\.(gpx|kml|geojson)$/i.test(entry.name) ? MapPinned
    : /\.(db|sqlite3?)$/i.test(entry.name) ? Database : /\.(cbz|cbr|djvu?)$/i.test(entry.name) ? BookOpen
    : /\.(zip|7z|rar|tar|t?gz|t?xz|bz2|tbz2)$/i.test(entry.name) ? FileArchive
    : type.startsWith('model/') ? Box : /\.(eml|msg)$/i.test(entry.name) ? Mail
    : type === 'application/epub+zip' ? BookOpen : type.startsWith('image/') ? Image : type.startsWith('video/') ? Film
    : type.startsWith('audio/') ? Music2 : /\.(csv|tsv)$/i.test(entry.name) ? Table2 : FileText
  useEffect(() => {
    if (!media && !type.startsWith('image/') && type !== 'application/pdf') return
    let visible = false
    let generation = 0
    const observer = new IntersectionObserver(([item]) => {
      const request = ++generation
      visible = item.isIntersecting
      if (!visible) {
        if (media) setData(undefined)
        return
      }
      if (!media) observer.disconnect()
      const lane = lanes.shift()!
      lanes.push(lane.then(async () => {
        if (!visible || request !== generation) return
        const file = await thumbnailFile(entry)
        if (!visible || request !== generation) return
        const result = media ? file : await thumbnail(file, type)
        if (visible && request === generation) setData(result)
      }).catch(() => { /* Keep the type icon for locked, oversized or damaged files. */ }))
    }, { root: ref.current!.closest('.file-list'), rootMargin: '60px' })
    observer.observe(ref.current!)
    return () => { visible = false; observer.disconnect() }
  }, [entry, media, type])
  return <span className="file-thumb" ref={ref} aria-hidden="true">
    {!data ? <Icon size={22} /> : typeof data === 'string'
      ? <img src={data} alt="" draggable={false} /> : <MediaPreview file={data} />}
  </span>
}

interface Props {
  folder: Folder
  files: FolderEntry[]
  edited: Set<FolderEntry>
  disabled: boolean
  width: number
  compact: boolean
  onResize: (e: PointerEvent) => void
  onContext: (entry: FolderEntry, x: number, y: number) => void
  onChoose: (entry: FolderEntry) => void
  children: ReactNode
}

export function FileSidebar({ folder, files, edited, disabled, width, compact, onResize, onChoose, onContext, children }: Props) {
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => { current.current?.scrollIntoView({ block: 'nearest' }) }, [folder.current, folder.imagesOnly])
  return <aside className={compact ? 'pages-panel file-sidebar' : 'sidebar file-sidebar'}
    style={compact ? undefined : { width }} aria-label={tr("Dateien im Ordner")}>
    {children}
    <div className="file-list">
      {files.map((entry) => <button key={entry.path ?? entry.name} className="file-row"
        ref={entry === folder.current ? current : undefined} aria-current={entry === folder.current}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onContext(entry, e.clientX, e.clientY) }}
        disabled={disabled} title={entry.name} onClick={(e) => { e.currentTarget.blur(); onChoose(entry) }}>
        <Thumbnail entry={entry} />
        <span><strong>{entry.name}</strong><small>{entry.name.split('.').at(-1)?.toUpperCase()}{edited.has(entry) && tr(" · bearbeitet")}</small></span>
      </button>)}
    </div>
    {!compact && <div className="sidebar-resize" onPointerDown={onResize} role="separator" aria-orientation="vertical" aria-label={tr("Seitenleistenbreite")} />}
  </aside>
}
