import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Check, ExternalLink } from 'lucide-react'
import { tr } from '../locale'

type Association = { extensions: string[]; active: boolean; current: string }
type Result = { mode: 'types'; list: Association[] } | { mode: 'manual' | 'windows' }

export function DefaultApps() {
  const [data, setData] = useState<Result>()
  const [filter, setFilter] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    const refresh = () => {
      void invoke<Result>('default_apps').then(result => {
        if (live) setData(result)
      }, () => { if (live) setData({ mode: 'manual' }) })
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => { live = false; window.removeEventListener('focus', refresh) }
  }, [])

  async function change(extension: string) {
    setPending(extension)
    setError('')
    try {
      if (data?.mode === 'windows') {
        await invoke('open_default_apps')
      } else {
        await invoke('make_default', {extension})
        const refreshed = await invoke<Result>('default_apps')
        setData(refreshed)
        if (refreshed.mode !== 'types' || !refreshed.list.some(row => row.extensions[0] === extension && row.active)) {
          setError(tr('Die Zuordnung für .{0} wurde nicht geändert.', extension))
        }
      }
    } catch {
      setError(data?.mode === 'windows' ? tr('Öffne die Windows-Einstellungen manuell.') :
        tr('Die Zuordnung für .{0} wurde nicht geändert.', extension))
    } finally { setPending('') }
  }

  const query = filter.trim().replace(/^\./, '').toLowerCase()
  const rows = data?.mode === 'types' ? data.list.filter(row => row.extensions.some(ext => ext.includes(query))) : []
  return <>
    <h3>{tr('Standard-App für Dateien')}</h3>
    {error && <p role="alert">{error}</p>}
    {!data ? <p>{tr('Wird geladen …')}</p> : data.mode === 'windows' ? <>
      <p>{tr('Suche unter „Standard-Apps“ nach einer Dateiendung wie .pdf oder .jpg und wähle Lupia aus. Windows bestätigt jede Zuordnung einzeln.')}</p>
      <button className="button" disabled={!!pending} onClick={() => void change('windows')}>
        <ExternalLink size={16}/>{tr('Standard-Apps öffnen')}
      </button>
    </> : data.mode === 'manual' ? <p>{navigator.platform.startsWith('Mac')
      ? tr('Wähle im Finder eine Datei aus. Öffne mit ⌘I die Informationen und wähle unter „Öffnen mit“ Lupia und dann „Alle ändern“ aus.')
      : tr('Wähle im Dateimanager unter „Öffnen mit“ Lupia als Standard für diesen Dateityp aus.')}</p> : <>
      <p>{tr('Wähle, welche Dateien bei einem Doppelklick in Lupia geöffnet werden. Änderungen gelten sofort für den jeweiligen Dateityp.')}</p>
      <input type="search" className="type-search" value={filter} placeholder={tr('Dateiendung suchen …')}
        aria-label={tr('Dateiendung suchen …')} onChange={event => setFilter(event.target.value)} />
      {!rows.length && <p>{tr('Keine passenden Dateitypen.')}</p>}
      {rows.map(({extensions, current, active}) => {
        const ext = extensions[0]
        const label = extensions.map(x => '.'+x).join(', ')
        return <div key={ext} className="type-row">
          <div><strong>{label}</strong><small>{current || tr('Keine Standard-App')}</small></div>
          {active ? <span><Check size={16}/>{tr('Standard')}</span> :
            <button className="button" aria-label={tr('Lupia als Standard für {0} verwenden', label)}
              disabled={!!pending} onClick={() => void change(ext)}>{pending===ext ? '…' : tr('Lupia verwenden')}</button>}
        </div>
      })}
    </>}
  </>
}
