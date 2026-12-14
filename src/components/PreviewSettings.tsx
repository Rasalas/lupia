import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { tr } from '../locale'

type Status = {
  mode: 'mac' | 'windows' | 'linux'
  state: 'off' | 'starting' | 'on' | 'paused' | 'permission' | 'blocked' | 'missing' | 'conflict'
  login: 'off' | 'on' | 'approval' | 'unavailable'
  menu?: boolean
  zoomWindow?: boolean
}
type Action = 'status' | 'start' | 'stop' | 'login' | 'unlogin' | 'accessibility' | 'approval' | 'menu' | 'unmenu' | 'zoom-window' | 'zoom-content'

export function PreviewSettings() {
  const [status, setStatus] = useState<Status>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  async function update(action: Action = 'status') {
    if (pending.current) return
    pending.current = true
    if (action !== 'status') { setBusy(true); setError('') }
    try {
      setStatus(await invoke<Status>('preview_integration', { action }))
    } catch (reason) { setError(String(reason)) }
    finally { pending.current = false; setBusy(false) }
  }
  useEffect(() => {
    const refresh = () => { if (!document.hidden) void update() }
    refresh()
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(refresh, 2000)
    return () => { window.removeEventListener('focus', refresh); window.clearInterval(timer) }
  }, [])

  const issue = error && <p role="alert">{tr('Die Schnellansicht konnte nicht eingerichtet werden. Bitte prüfe die Installation und die Systemfreigaben.')} {error}</p>
  if (!status) return issue || <p>{tr('Status wird geprüft …')}</p>
  const { mode, state, login } = status
  const running = !['off', 'missing', 'conflict'].includes(state)
  const automatic = login === 'on' || login === 'approval'
  const label = mode === 'mac' ? tr('Leertaste im Finder') :
    mode === 'windows' ? tr('Leertaste im Explorer') : tr('Leertaste in GNOME Dateien')
  return <div className="preview-settings">
    <h3>{tr('Schnellansicht')}</h3>
    <p>{tr('Wähle eine Datei aus und drücke die Leertaste. Mit der Leertaste oder Esc schließt du die Vorschau.')}</p>
    <label>
      <input type="checkbox" role="switch" checked={running} disabled={busy || state === 'missing' || state === 'conflict'}
        onChange={event => void update(event.target.checked ? 'start' : 'stop')} />
      <strong>{label}</strong>
    </label>
    {mode === 'mac' && <p>{tr('Lupia braucht dafür Zugriff auf die Bedienungshilfen. Der Helfer reagiert nur im Finder. Die Freigabe bleibt beim Ausschalten erhalten.')}</p>}
    {mode === 'windows' && <p>{tr('Der Helfer reagiert in der Dateiliste des Explorers. Deaktiviere andere Vorschauprogramme, die dort die Leertaste belegen.')}</p>}
    {mode === 'linux' && <p>{tr('GNOME Dateien übergibt die Auswahl über D-Bus. Andere Dateimanager behalten ihre Tastenkürzel.')}</p>}
    <div role="status">
      {state === 'permission' && <><p>{tr('Erlaube „Lupia im Finder“ den Zugriff in den Systemeinstellungen.')}</p>
        <button className="button" onClick={()=>void update('accessibility')}>{tr('Bedienungshilfen öffnen …')}</button></>}
      {state === 'paused' && <p>{tr('Im Augenmenü pausiert. Wähle dort „Lupia aktivieren“.')}</p>}
      {state === 'blocked' && <p>{tr('Die Leertaste ist derzeit nicht verfügbar.')}</p>}
      {state === 'starting' && <p>{tr('Helfer startet …')}</p>}
      {state === 'conflict' && <p>{tr('Ein anderer Vorschaudienst ist aktiv. Beende ihn, um Lupia zu verwenden.')}</p>}
      {state === 'missing' && <p>{tr('Diese Installation enthält keinen kompatiblen Helfer.')}</p>}
    </div>
    <label>
      <input type="checkbox" role="switch" checked={automatic} disabled={busy || login === 'unavailable' || (!automatic && ['missing','conflict'].includes(state))}
        onChange={event => void update(event.target.checked ? 'login' : 'unlogin')} />
      <strong>{tr('Bei der Anmeldung starten')}</strong>
    </label>
    <p>{login === 'unavailable' && mode === 'mac' && state !== 'missing' ? tr('Autostart ist ab macOS 13 verfügbar.') :
      tr('Startet nur den Helfer, auch wenn Lupia geschlossen ist. Änderungen gelten sofort.')}</p>
    {login === 'approval' && <button className="button" onClick={()=>void update('approval')}>{tr('Autostart in den Systemeinstellungen erlauben …')}</button>}
    {mode === 'mac' && state !== 'missing' && <>
      <label>
        <input type="checkbox" role="switch" checked={!!status.zoomWindow} disabled={busy}
          onChange={event => void update(event.target.checked ? 'zoom-window' : 'zoom-content')} />
        <strong>{tr('Fenster beim Zoomen anpassen')}</strong>
      </label>
      <p>{tr('Bei Fotos und Videos vergrößerst und verkleinerst du mit zwei Fingern das Vorschaufenster. Sonst zoomst du im Fenster. Im Vollbild bleibt die Fenstergröße immer gleich.')}</p>
    </>}
    {mode === 'linux' && <><label>
      <input type="checkbox" role="switch" checked={status.menu === true} disabled={busy}
        onChange={event => void update(event.target.checked ? 'menu' : 'unmenu')} />
      <strong>{tr('Vorschau im Kontextmenü')}</strong>
    </label><p>{tr('Fügt Lupia zu den Skripten in GNOME Dateien und zum Menü von Dolphin hinzu. Dafür ist kein Autostart nötig.')}</p></>}
    {issue}
  </div>
}
