import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Check, ExternalLink, RotateCcw } from 'lucide-react'
import { tr } from '../locale'

type Association = { extensions: string[]; active: boolean; current: string; imageOrPdf?: boolean; preview?: boolean; previous?: string }
type Result = { mode: 'types'; list: Association[] } | { mode: 'manual' | 'windows' }
type Selection = { rows: Association[]; restore: boolean; checked: Set<string> }
const extension = (row: Association) => row.extensions[0]
const mac = navigator.platform.startsWith('Mac')
const appName = (row: Association) => row.preview ? tr('Vorschau') : row.current || tr('Keine Standard-App')
const previousName = (row: Association) => row.previous === 'Preview' ? tr('Vorschau') : row.previous

export function DefaultApps() {
  const [data, setData] = useState<Result>()
  const [filter, setFilter] = useState('')
  const [selection, setSelection] = useState<Selection>()
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const running = useRef(false)
  const revision = useRef(0)
  useEffect(() => {
    const refresh = () => {
      if (running.current) return
      const id = ++revision.current
      void invoke<Result>('default_apps').then(result => {
        if (revision.current === id) setData(result)
      }, () => { if (revision.current === id) setData({ mode: 'manual' }) })
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      running.current = false
      revision.current++
      window.removeEventListener('focus', refresh)
    }
  }, [])

  function select(rows: Association[], restore = false) {
    setError('')
    setFilter('')
    setSelection({ rows, restore, checked: new Set(rows.map(extension)) })
  }

  async function change(rows: Association[], restore = false) {
    if (running.current) return
    running.current = true
    ++revision.current
    setError('')
    try {
      if (data?.mode === 'windows') {
        setPending('windows')
        await invoke('open_default_apps')
        return
      }
      // macOS may ask for confirmation. Never queue another prompt after a
      // refusal, cancellation or leaving this settings panel.
      let failed = ''
      for (const row of rows) {
        if (!running.current) break
        const ext = extension(row)
        setPending(ext)
        try { await invoke('make_default', {extension:ext, restore, expected:row.current}) }
        catch { failed = ext; break }
      }
      const refreshed = await invoke<Result>('default_apps')
      setData(refreshed)
      setSelection(undefined)
      if (refreshed.mode !== 'types') throw new Error()
      const unchanged = rows.find(row => !refreshed.list.some(next =>
        extension(next) === extension(row) && (restore ? !next.active && next.current === row.previous : next.active)))
      if (!failed && running.current && unchanged) failed = extension(unchanged)
      if (failed) setError(tr('Die Zuordnung für .{0} wurde nicht geändert.', failed))
    } catch {
      setError(data?.mode === 'windows' ? tr('Öffne die Windows-Einstellungen manuell.') :
        tr('Die Zuordnungen konnten nicht überprüft werden.'))
    } finally { running.current = false; setPending('') }
  }

  const query = filter.trim().replace(/^\./, '').toLowerCase()
  const all = data?.mode === 'types' ? data.list : []
  const rows = all.filter(row => row.extensions.some(ext => ext.includes(query)))
  const available = all.filter(row => !row.active)
  const preview = available.filter(row => row.preview)
  const images = available.filter(row => row.imageOrPdf)
  const previous = all.filter(row => row.active && row.previous)
  const chosen = selection?.rows.filter(row => selection.checked.has(extension(row))) ?? []
  return <>
    <h3>{tr('Standard-App für Dateien')}</h3>
    {error && <p role="alert">{error}</p>}
    {!data ? <p>{tr('Wird geladen …')}</p> : data.mode === 'windows' ? <>
      <p>{tr('Suche unter „Standard-Apps“ nach einer Dateiendung wie .pdf oder .jpg und wähle Lupia aus. Windows bestätigt jede Zuordnung einzeln.')}</p>
      <button className="button" disabled={!!pending} onClick={() => void change([])}>
        <ExternalLink size={16}/>{tr('Standard-Apps öffnen')}
      </button>
    </> : data.mode === 'manual' ? <p>{mac
      ? tr('Wähle im Finder eine Datei aus. Öffne mit ⌘I die Informationen und wähle unter „Öffnen mit“ Lupia und dann „Alle ändern“ aus.')
      : tr('Wähle im Dateimanager unter „Öffnen mit“ Lupia als Standard für diesen Dateityp aus.')}</p> : selection ? <>
      <p>{selection.restore ? tr('Diese Dateitypen wieder mit der vorherigen App öffnen?') :
        tr('Diese Dateitypen künftig mit Lupia öffnen? Entferne das Häkchen bei Ausnahmen.')}</p>
      {mac && <p className="type-note">{tr('macOS kann für einzelne Dateitypen eine Bestätigung verlangen.')}</p>}
      <div className="type-list">
        {selection.rows.map(row => {
          const ext = extension(row)
          return <label key={ext} className="type-row type-choice">
            <input type="checkbox" checked={selection.checked.has(ext)} disabled={!!pending} onChange={event => {
              const checked = new Set(selection.checked)
              if (event.target.checked) checked.add(ext)
              else checked.delete(ext)
              setSelection({...selection, checked})
            }}/>
            <strong>{row.extensions.map(x => '.'+x).join(', ')}</strong>
            <small>{appName(row)} → {selection.restore ? previousName(row) : 'Lupia'}</small>
          </label>
        })}
      </div>
      <div className="type-actions">
        <span role="status">{pending ? tr('Ändere .{0} …', pending) : tr('{0} ausgewählt', chosen.length)}</span>
        <button className="button" onClick={() => {
          if (pending) running.current = false
          else setSelection(undefined)
        }}>{pending ? tr('Stoppen') : tr('Abbrechen')}</button>
        <button className="button is-primary" disabled={!!pending || !chosen.length}
          onClick={() => void change(chosen, selection.restore)}>
          <Check size={16}/>{selection.restore ? tr('Wiederherstellen') : tr('Lupia verwenden')}
        </button>
      </div>
    </> : <>
      <p>{tr('Wähle eine Gruppe zur Prüfung oder ändere einzelne Dateitypen direkt.')}</p>
      <div className="type-groups">
        {!!preview.length && <button className="button" disabled={!!pending} onClick={() => select(preview)}>
          {tr('Aktuell in Vorschau')} <small>{preview.length}</small></button>}
        {!!images.length && <button className="button" disabled={!!pending} onClick={() => select(images)}>
          {tr('PDFs und Bilder')} <small>{images.length}</small></button>}
        {!!available.length && <button className="button" disabled={!!pending} onClick={() => select(available)}>
          {tr('Alle Dateitypen')} <small>{available.length}</small></button>}
        {!!previous.length && <button className="button" disabled={!!pending} onClick={() => select(previous, true)}>
          <RotateCcw size={14}/>{tr('Vorherige Apps')} <small>{previous.length}</small></button>}
      </div>
      <input type="search" className="type-search" value={filter} placeholder={tr('Dateiendung suchen …')}
        aria-label={tr('Dateiendung suchen …')} onChange={event => setFilter(event.target.value)} />
      {!rows.length && <p>{tr('Keine passenden Dateitypen.')}</p>}
      <div className="type-list">
        {rows.map(row => {
          const ext = extension(row)
          const label = row.extensions.map(x => '.'+x).join(', ')
          return <div key={ext} className="type-row">
            <div><strong>{label}</strong><small>{appName(row)}</small></div>
            {row.active ? <span><Check size={16}/>{tr('Standard')}
              {row.previous && <button className="button" disabled={!!pending} onClick={() => void change([row], true)}
                aria-label={tr('Für {0} wieder {1} verwenden', label, previousName(row))}><RotateCcw size={14}/>{previousName(row)}</button>}
            </span> :
              <button className="button" aria-label={tr('Lupia als Standard für {0} verwenden', label)}
                disabled={!!pending} onClick={() => void change([row])}>{pending===ext ? '…' : tr('Lupia verwenden')}</button>}
          </div>
        })}
      </div>
    </>}
  </>
}
