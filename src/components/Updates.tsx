import { tr } from '../locale'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { links, version } from '../config'
import { isDesktop, openExternal } from '../desktop'
import { newestRelease } from '../model/updates'

const beta=version.includes('-')

export function Updates() {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [release, setRelease] = useState('')
  const [manual, setManual] = useState(false)
  const [url,setUrl]=useState(links.source+'/releases')
  const check = async (install?: string) => {
    setBusy(true)
    setMessage(install ? tr("Update wird installiert …") : tr("Suche nach Updates …"))
    setUrl(links.source+'/releases')
    setManual(false)
    setRelease('')
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      const next = isDesktop && !beta ? await invoke<string | null>('signed_update', { install: install ?? null }) : null
      if (next === null) {
        const response = await fetch('https://api.github.com/repos/Rasalas/pdf-preview/releases'+(beta?'':'/latest'), { credentials: 'omit', referrerPolicy: 'no-referrer' })
        if (!response.ok) throw new Error()
        const data=await response.json()
        const tag=newestRelease(version,Array.isArray(data)?data:[data])
        const available=!!tag
        if (tag) setUrl(links.source+'/releases/tag/'+encodeURIComponent(tag))
        setMessage(available ? 'Version ' + tag + tr(" ist verfügbar.") : tr("Keine neuere Veröffentlichung gefunden."))
        setManual(available)
      } else if (install && next) setMessage(tr("Installiert. Starte die App neu."))
      else {
        setMessage(next ? 'Version ' + next + tr(" ist verfügbar.") : tr("Du verwendest die aktuelle Version."))
        setRelease(next)
      }
    } catch { setMessage(tr("Update konnte nicht abgeschlossen werden.")); setManual(true) }
    finally { setBusy(false) }
  }
  return <section className="updates">
    <button className="button" disabled={busy} onClick={() => void check()}>{tr("Nach Updates suchen")}</button>
    {message && <p role="status">{message}</p>}
    {manual && <button className="button" onClick={() => isDesktop ? void openExternal(url) :
      window.open(url,'_blank','noopener')}>{tr("Download auf GitHub öffnen")}</button>}
    {release && <button className="button is-primary" onClick={() => {
      if (window.confirm(tr("Bitte sichere offene Dateien. Update jetzt installieren? Die App kann sich dabei schließen."))) void check(release)
    }}><Download size={15}/>{tr("Update installieren")}</button>}
  </section>
}
