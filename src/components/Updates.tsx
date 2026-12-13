import { useState } from 'react'
import { links, version } from '../config'
import { isDesktop, openExternal } from '../desktop'

function newer(tag: string) {
  const current = version.split('.').map(Number)
  const next = tag.replace(/^v/, '').split('.').map(Number)
  if (next.length !== 3 || !next.every(Number.isInteger)) throw new Error()
  const changed = next.findIndex((part, i) => part !== current[i])
  return changed >= 0 && next[changed] > current[changed]
}

export function Updates() {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [release, setRelease] = useState('')
  const [manual, setManual] = useState(false)
  const check = async (install?: string) => {
    setBusy(true)
    setMessage(install ? 'Update wird installiert …' : 'Suche nach Updates …')
    setManual(false)
    setRelease('')
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      const next = isDesktop ? await invoke<string | null>('signed_update', { install: install ?? null }) : null
      if (next === null) {
        const response = await fetch('https://api.github.com/repos/Rasalas/pdf-preview/releases/latest', { credentials: 'omit', referrerPolicy: 'no-referrer' })
        if (!response.ok) throw new Error()
        const { tag_name: tag } = await response.json()
        const available = newer(tag)
        setMessage(available ? 'Version ' + tag + ' ist verfügbar.' : 'Keine neuere Veröffentlichung gefunden.')
        setManual(available)
      } else if (install && next) setMessage('Installiert. Starte die App neu.')
      else {
        setMessage(next ? 'Version ' + next + ' ist verfügbar.' : 'Du verwendest die aktuelle Version.')
        setRelease(next)
      }
    } catch { setMessage('Update konnte nicht abgeschlossen werden.'); setManual(true) }
    finally { setBusy(false) }
  }
  return <section className="updates">
    <button className="button" disabled={busy} onClick={() => void check()}>Nach Updates suchen</button>
    {message && <p role="status">{message}</p>}
    {manual && <button className="button" onClick={() => isDesktop ? void openExternal(links.source + '/releases/latest') :
      window.open(links.source + '/releases/latest','_blank','noopener')}>Download auf GitHub öffnen</button>}
    {release && <button className="button is-primary" onClick={() => {
      if (window.confirm('Bitte sichere offene Dateien. Update jetzt installieren? Die App kann sich dabei schließen.')) void check(release)
    }}>Update installieren</button>}
  </section>
}
