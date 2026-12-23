import { tr } from '../locale'
import { lazy, Suspense, useEffect, useState, type RefObject } from 'react'
import { MediaPreview } from './MediaPreview'
import type { ArchiveActions } from './ArchivePreview'
import { codeLanguages, isArchive, previewType } from '../model/folder'

const ArchivePreview = lazy(() => import('./ArchivePreview'))
const BinaryPreview = lazy(() => import('./BinaryPreview'))
const MapPreview = lazy(() => import('./MapPreview'))
const DatabasePreview = lazy(() => import('./DatabasePreview'))
const RichPreview = lazy(() => import('./RichPreview'))
const PageBook = lazy(() => import('./PageBook'))
const FontPreview = lazy(() => import('./FontPreview'))
const SwatchPreview = lazy(() => import('./SwatchPreview'))
const OfficePreview = lazy(() => import('./OfficePreview'))
const MailPreview = lazy(() => import('./MailPreview'))
const ModelPreview = lazy(() => import('./ModelPreview'))
const BookPreview = lazy(() => import('./BookPreview'))
const SourcePreview = lazy(() => import('./SourcePreview'))
const TablePreview = lazy(() => import('./TablePreview'))
const TextReader = lazy(() => import('./TextReader'))
const LogPreview = lazy(() => import('./LogPreview'))

export function FilePreview({ file, paused, remember, onAttachment, archive }: { onAttachment:(file:File)=>void; archive?: ArchiveActions; file: File; paused: RefObject<boolean>; remember: boolean }) {
  const type = previewType(file.name)
  const special = !type || type==='application/octet-stream' ? <BinaryPreview file={file}/> :
    isArchive(file.name) ? <ArchivePreview file={file} actions={archive}/> :
    type.startsWith('font/') ? <FontPreview file={file}/> :
    /\.(gpx|kml|geojson)$/i.test(file.name) ? <MapPreview file={file}/> :
    /\.(sqlite3?|db)$/i.test(file.name) ? <DatabasePreview file={file}/> :
    /\.(djvu?|cbz|cbr)$/i.test(file.name) ? <PageBook file={file} remember={remember}/> :
    /\.rtfd?$/i.test(file.name) ? <RichPreview onAttachment={onAttachment} file={file} remember={remember}/> : null
  if(special)return <Suspense fallback={tr("Wird geöffnet …")}>{special}</Suspense>
  if (/\.(ase|aco)$/i.test(file.name)) return <Suspense fallback={tr("Wird geöffnet …")}><SwatchPreview file={file}/></Suspense>
  if (/\.log$/i.test(file.name)) return <Suspense fallback={tr("Wird geöffnet …")}><LogPreview file={file} remember={remember}/></Suspense>
  if (/\.(docx|xlsx|odt|ods|ics|vcf|doc|xls|pages|numbers)$/i.test(file.name)) return <Suspense fallback={tr("Wird geöffnet …")}><OfficePreview key={file.name} file={file} remember={remember}/></Suspense>
  if (type.startsWith('model/')) return <Suspense fallback={tr("Modell wird geöffnet …")}><ModelPreview file={file} /></Suspense>
  if (type === 'message/rfc822' || type === 'application/vnd.ms-outlook') {
    return <Suspense fallback={tr("Nachricht wird geöffnet …")}><MailPreview file={file} remember={remember} onAttachment={onAttachment} /></Suspense>
  }
  if (type === 'application/epub+zip') {
    return <Suspense fallback={tr("Buch wird geöffnet …")}><BookPreview file={file} remember={remember} /></Suspense>
  }
  return type.startsWith('text/') ? <TextPreview file={file} remember={remember} /> : <MediaPreview remember={remember} file={file} paused={paused} />
}

function TextPreview({ file, remember }: { file: File; remember:boolean }) {
  const type = previewType(file.name)
  const [data, setData] = useState<string>()
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    const read = async () => {
      const bytes = new Uint8Array(await file.slice(0, (/\.sql$/i.test(file.name) ? 16 : 2) * 1024 * 1024).arrayBuffer())
      const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8'
      if (live) setData(new TextDecoder(encoding).decode(bytes))
    }
    void read().catch(() => { if (live) setError(tr("Datei konnte nicht gelesen werden.")) })
    return () => { live = false }
  }, [file])

  if (error) return <p className="preview-message" role="alert">{error}</p>
  if (data === undefined) return <p className="preview-message">{tr("Wird geladen …")}</p>
  if (/\.(csv|tsv)$/i.test(file.name)) {
    return <Suspense fallback={tr("Wird formatiert …")}><TablePreview remember={remember} text={data} file={file} /></Suspense>
  }
  if (Object.hasOwn(codeLanguages, file.name.split('.').at(-1)!.toLowerCase())) {
    return <Suspense fallback={tr("Wird formatiert …")}><SourcePreview file={file} text={data} /></Suspense>
  }
  return <Suspense fallback={tr("Wird formatiert …")}><TextReader text={data} remember={remember}
    markdown={type === 'text/markdown'} clipped={file.size > 2 * 1024 * 1024} /></Suspense>
}
