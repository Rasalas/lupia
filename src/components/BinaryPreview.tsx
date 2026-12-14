import { useEffect, useState } from 'react'
import { Binary, ChevronLeft, ChevronRight, FileQuestion, Package, ShieldCheck } from 'lucide-react'
import { decode } from '../model/decoder'
import { decoderFile, openBytes, pathOf } from '../desktop'
import { tr, language } from '../locale'
import { hexRows, inspectBinary } from '../model/binary'
import type { LogSource } from '../model/log'

const chunk = 1024
export default function BinaryPreview({ file }: { file: File }) {
  const [info, setInfo] = useState<
    Awaited<ReturnType<typeof inspectBinary>> & { source: LogSource; image?: string; modified?: Date }
  >()
  const [list, setList] = useState<string[]>()
  const [showList, setShowList] = useState(false)
  const [hex, setHex] = useState(false)
  const [offset, setOffset] = useState(0)
  const [text, setText] = useState('')
  const [error, setError] = useState(false)
  const path = pathOf(file)
  const pkg = /\.(exe|apk|dmg)$/i.test(file.name)
  const Icon = pkg ? Package : FileQuestion
  useEffect(() => {
    let live = true,
      url = ''
    const load = async () => {
      const source = await openBytes(file)
      const data = await inspectBinary(source)
      const modified = path
        ? ((await (await import('@tauri-apps/plugin-fs')).stat(path)).mtime ?? undefined)
        : new Date(file.lastModified)
      if (!live) return
      if (data.preview) url = URL.createObjectURL(data.preview)
      setInfo({ ...data, source, image: url, modified })
    }
    void load().catch(() => {
      if (live) setError(true)
    })
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [file, path])
  useEffect(() => {
    if (!info || !showList || list) return
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      if (path && info.source.size > 128 * 1024 * 1024) {
        const { invoke } = await import('@tauri-apps/api/core')
        return invoke<string[]>('package_contents', { path })
      }
      const input = await decoderFile(file, 128, signal)
      if (/\.apk$/i.test(file.name) && input.size <= 64 * 1024 * 1024) {
        const doc = await (await import('../model/office'))
          .inspectDocument(new File([input], 'package.zip'), signal)
          .catch(() => undefined)
        if (doc?.kind === 'archive') return doc.entries.map((e) => e.name)
      }
      const entries = await decode<string[]>(
        new Worker(new URL('../model/package.worker.ts', import.meta.url), { type: 'module' }),
        input,
        signal,
        15000,
      ).catch(() => [])
      if (entries.length || !path || signal.aborted) return entries
      const { invoke } = await import('@tauri-apps/api/core')
      return invoke<string[]>('package_contents', { path })
    }
    void load()
      .catch(() => [])
      .then((entries) => {
        if (!signal.aborted) setList(entries)
      })
    return () => controller.abort()
  }, [info, showList, list, file, path])
  useEffect(() => {
    if (!hex || !info) return
    let live = true
    setText('')
    const src = info.source
    void src
      .read(offset, Math.min(offset + chunk, src.size))
      .then((bytes) => {
        if (live) setText(hexRows(bytes, offset))
      })
      .catch(() => {
        if (live) setError(true)
      })
    return () => {
      live = false
    }
  }, [hex, info, offset])
  if (error || !info)
    return (
      <p className="preview-message">{error ? tr('Datei konnte nicht gelesen werden.') : tr('Wird geöffnet …')}</p>
    )
  const size = info.source.size
  return (
    <section className="text-preview binary-info">
      <article>
        <div className="binary-heading">
          <Icon size={34} />
          <h1>{file.name}</h1>
        </div>
        <dl>
          <dt>{tr('Erkanntes Format')}</dt>
          <dd>{info.format ?? tr('Unbekannt')}</dd>
          <dt>{tr('Größe')}</dt>
          <dd>{size.toLocaleString(language())} Bytes</dd>
          {info.modified && (
            <>
              <dt>{tr('Geändert')}</dt>
              <dd>{info.modified.toLocaleString(language())}</dd>
            </>
          )}
          {pkg && (
            <>
              <dt>{tr('Signatur')}</dt>
              <dd>
                <Signature path={path} detected={!!info.signature} />
              </dd>
            </>
          )}
        </dl>
        {info.image && (
          <details>
            <summary>{tr('Eingebettetes Bild')}</summary>
            <img src={info.image} alt={tr('Eingebettetes Bild')} />
          </details>
        )}
        {pkg && (
          <details
            onToggle={(e) => {
              setShowList(e.currentTarget.open)
            }}
          >
            <summary>{tr('Paketinhalt')}</summary>
            {list?.length ? (
              list.map((name, i) => (
                <div key={i}>
                  <bdi>{name}</bdi>
                </div>
              ))
            ) : (
              <p>{list ? tr('Keine lesbare Dateiliste im Paket gefunden.') : tr('Wird geladen …')}</p>
            )}
          </details>
        )}
        {size > 0 && (
          <>
            <div className="binary-actions">
              <button className="button" aria-pressed={hex} onClick={() => setHex(!hex)}>
                <Binary size={16} />
                Hex
              </button>
              {hex && (
                <>
                  <button
                    className="tool"
                    aria-label={tr('Zurück')}
                    disabled={!offset}
                    onClick={() => setOffset(offset - chunk)}
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <span>
                    {offset + 1}–{Math.min(size, offset + chunk)}
                  </span>
                  <button
                    className="tool"
                    aria-label={tr('Weiter')}
                    disabled={offset + chunk >= size}
                    onClick={() => setOffset(offset + chunk)}
                  >
                    <ChevronRight size={17} />
                  </button>
                </>
              )}
            </div>
            {hex && <pre>{text}</pre>}
          </>
        )}
      </article>
    </section>
  )
}

type Report = [string, 'verified' | 'failed' | 'unavailable' | 'error']
function Signature({ path, detected }: { path?: string; detected: boolean }) {
  const [report, setReport] = useState<Report>()
  const [busy, setBusy] = useState(false)
  async function check() {
    setBusy(true)
    setReport(undefined)
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      setReport(await invoke<Report>('verify_package', { path }))
    } catch {
      setReport(['', 'error'])
    } finally {
      setBusy(false)
    }
  }
  const [tool, status] = report ?? []
  return (
    <div className="package-check">
      <span role="status">
        {busy ? (
          tr('Prüfung läuft …')
        ) : status === 'verified' ? (
          <>
            {tr('Signaturprüfung bestanden')} · {tool}
            <small>
              {tr('Dies bestätigt weder die Identität des Herausgebers noch die Sicherheit der Datei.')}
            </small>
          </>
        ) : status === 'failed' ? (
          tool + ' · ' + tr('Signatur konnte nicht bestätigt werden.')
        ) : status === 'unavailable' ? (
          tr('Prüfung erfordert {0}.', tool)
        ) : status === 'error' ? (
          tr('Prüfung nicht möglich.')
        ) : detected ? (
          tr('Signaturdaten gefunden · Gültigkeit ungeprüft')
        ) : (
          tr('Keine Signaturdaten erkannt')
        )}
      </span>
      {path && (
        <button className="button" disabled={busy} onClick={check}>
          <ShieldCheck size={16} />
          {tr('Signatur prüfen')}
        </button>
      )}
    </div>
  )
}
