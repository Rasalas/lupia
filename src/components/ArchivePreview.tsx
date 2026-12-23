import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Icon } from './icons'
import { isDesktop } from '../desktop'
import { tr, language, useLanguage } from '../locale'
import { baseName, folderName } from '../model/folder'
import { listArchiveFile, type Access, type ArchiveRow, type Listing } from '../model/archiveFile'

export type ArchiveActions = {
  open: (row: ArchiveRow, rows: ArchiveRow[]) => void
  unpack: (file: File, row?: ArchiveRow) => void
  busy: boolean
  access: Access
}

// Going back from an opened entry continues at the same place in the list.
const views = new WeakMap<File, { data: Listing; query: string; top: number }>()

const size = (bytes: number) =>
  bytes.toLocaleString(language(), { style: 'unit', unit: 'byte', notation: 'compact' })

export default function ArchivePreview({ file, actions }: { file: File; actions?: ArchiveActions }) {
  useLanguage()
  const [data, setData] = useState(() => views.get(file)?.data)
  const [query, setQuery] = useState(() => views.get(file)?.query ?? '')
  const [error, setError] = useState('')
  const [skipped, setSkipped] = useState(false)
  const access = useRef(actions?.access ?? {})
  access.current = actions?.access ?? {}
  const scroller = useRef<HTMLElement>(null)
  useEffect(() => {
    if (views.has(file) || skipped) return
    const controller = new AbortController()
    listArchiveFile(file, access.current, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return
        views.set(file, { data, query: '', top: 0 })
        setData(data)
      },
      (e) => {
        if (controller.signal.aborted) return
        if (e.name === 'AbortError') setSkipped(true)
        else setError(e.message)
      },
    )
    return () => controller.abort()
  }, [file, skipped])
  useLayoutEffect(() => {
    if (data) scroller.current!.scrollTop = views.get(file)!.top
  }, [data, file])

  if (!data && skipped)
    return (
      <div className="preview-message">
        <p>{tr('Das Archiv ist mit einem Passwort geschützt.')}</p>
        <button className="button is-primary" onClick={() => setSkipped(false)}>
          {tr('Passwort eingeben')}
        </button>
      </div>
    )
  if (!data)
    return (
      <p className="preview-message" role="status">
        {error || tr('Wird geöffnet …')}
      </p>
    )
  const { rows, clipped, excerpt } = data
  const search = query.toLowerCase()
  const shown = rows.filter((row) => row.name.toLowerCase().includes(search))
  return (
    <div className="reading-area">
      <section
        className="text-preview"
        tabIndex={0}
        ref={scroller}
        onScroll={(e) => {
          views.get(file)!.top = e.currentTarget.scrollTop
        }}
      >
        <article>
          {isDesktop && actions && (
            <button className="button is-primary" disabled={actions.busy} onClick={() => actions.unpack(file)}>
              {tr('Entpacken nach …')}
            </button>
          )}
          <h1>{file.name}</h1>
          <p>
            {clipped
              ? tr('Die ersten {0} Dateien', rows.length.toLocaleString(language()))
              : rows.length === 1
                ? tr('1 Datei')
                : tr('{0} Dateien', rows.length)}
          </p>
          {rows.length > 1 && (
            <label className="search archive-filter">
              <Icon name="search" width={15} />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  views.get(file)!.query = e.target.value
                  setQuery(e.target.value)
                }}
                placeholder={tr('Dateien filtern')}
                aria-label={tr('Dateien filtern')}
              />
            </label>
          )}
          {shown.map((row) => {
            const name = baseName(row.name)
            const saving = isDesktop ? tr('„{0}“ entpacken nach …', name) : tr('{0} sichern', name)
            return (
              <div key={row.index} className="zip-entry">
                {actions && (
                  <button
                    className="zip-open"
                    aria-label={tr('{0} öffnen', row.name)}
                    disabled={actions.busy}
                    onClick={() => actions.open(row, rows)}
                  />
                )}
                <bdi>
                  <span>{folderName(row.name)}</span>
                  {name}
                </bdi>{' '}
                {row.size !== null && <small>{size(row.size)}</small>}
                {actions && (
                  <button
                    className="tool"
                    aria-label={saving}
                    title={saving}
                    disabled={actions.busy}
                    onClick={() => actions.unpack(file, row)}
                  >
                    <Download size={15} />
                  </button>
                )}
              </div>
            )
          })}
          {excerpt && <pre>{excerpt}</pre>}
        </article>
      </section>
    </div>
  )
}
