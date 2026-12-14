import { useEffect, useState } from 'react'
import { Download, Paperclip } from 'lucide-react'
import { readRtf } from '../model/rtf'
import { bundles } from '../model/rtfd'
import { fileType } from '../model/folder'
import { download, pathOf } from '../desktop'
import { tr, language } from '../locale'
import TextReader from './TextReader'
import BinaryPreview from './BinaryPreview'

type Attachment = { name: string; size: number; load: () => Promise<File> }
async function attachments(file: File): Promise<Attachment[]> {
  const path = pathOf(file)
  if (!path) return (bundles.get(file) ?? []).map((f) => ({ name: f.name, size: f.size, load: async () => f }))
  const { invoke } = await import('@tauri-apps/api/core')
  const entries = await invoke<[string, number][]>('rtfd_attachments', { path })
  return entries.map(([name, size]) => ({
    name,
    size,
    load: async () => {
      const data = await invoke<ArrayBuffer>('read_rtfd_attachment', { path, name })
      return new File([data], name, { type: fileType(name) })
    },
  }))
}

export default function RichPreview({
  file,
  remember,
  onAttachment,
}: {
  file: File
  remember: boolean
  onAttachment: (file: File) => void
}) {
  const [runs, setRuns] = useState<ReturnType<typeof readRtf> | null>()
  const [items, setItems] = useState<Attachment[]>([])
  const [images, setImages] = useState(new Map<string, string>())
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    const urls = new Map<string, string>()
    async function load() {
      if (file.size > 24 * 1024 * 1024) throw Error()
      const runs = readRtf(new Uint8Array(await file.arrayBuffer()))
      if (!live) return
      setRuns(runs)
      if (!/\.rtfd$/i.test(file.name)) return
      const files = await attachments(file).catch(() => {
        if (live) setError(tr('Anhang konnte nicht geöffnet werden.'))
        return []
      })
      if (!live) return
      setItems(files)
      const inline = new Set(runs.map((r) => r.attachment))
      let remaining = 16 * 1024 * 1024
      for (const item of files) {
        const name = item.name.normalize()
        if (!inline.has(name) || !/\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(name) || item.size > remaining) continue
        remaining -= item.size
        const image = await item.load().catch(() => null)
        if (!live) return
        if (image && image.size === item.size && !urls.has(name)) urls.set(name, URL.createObjectURL(image))
      }
      setImages(urls)
    }
    void load().catch(() => {
      if (live) setRuns(null)
    })
    return () => {
      live = false
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [file])
  async function open(item: Attachment, save = false) {
    setError('')
    try {
      if (item.size > 64 * 1024 * 1024) return setError(tr('Die Datei ist für die Vorschau zu groß.'))
      const data = await item.load()
      if (save) await download(new Uint8Array(await data.arrayBuffer()), item.name, 'application/octet-stream')
      else onAttachment(data)
    } catch {
      setError(save ? tr('Anhang konnte nicht gesichert werden.') : tr('Anhang konnte nicht geöffnet werden.'))
    }
  }
  if (runs === null) return <BinaryPreview file={file} />
  if (!runs) return <p className="preview-message">{tr('Wird geöffnet …')}</p>
  return (
    <section className="rich-document">
      {items.length > 0 && (
        <div className="mail-files" role="group" aria-label={tr('Anhänge')}>
          {items.map((item) => (
            <div key={item.name}>
              <button
                onClick={() => open(item)}
                aria-label={tr('{0} öffnen', item.name)}
                title={
                  item.name +
                  ' · ' +
                  (item.size / 1024).toLocaleString(language(), { maximumFractionDigits: 1 }) +
                  ' KiB'
                }
              >
                <Paperclip size={14} />
                <span>{item.name}</span>
              </button>
              <button
                title={tr('Anhang sichern …')}
                aria-label={tr('{0} sichern', item.name)}
                onClick={() => open(item, true)}
              >
                <Download size={15} />
              </button>
            </div>
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <TextReader text={runs.map((r) => r.text).join('')} markdown={false} clipped={false} remember={remember}>
        <div className="rich-text">
          {runs.map(({ text, style: s, attachment, width }, i) =>
            attachment ? (
              images.has(attachment) ? (
                <img key={i} width={width} src={images.get(attachment)} alt={attachment} />
              ) : null
            ) : (
              <span
                key={i}
                style={{
                  fontWeight: s.bold ? 700 : undefined,
                  fontStyle: s.italic ? 'italic' : undefined,
                  fontSize: s.size ? s.size + 'em' : undefined,
                  textDecoration:
                    [s.strike ? 'line-through' : '', s.under ? 'underline' : ''].join(' ').trim() || undefined,
                }}
              >
                {text}
              </span>
            ),
          )}
        </div>
      </TextReader>
    </section>
  )
}
