import { Download, RefreshCw, X } from 'lucide-react'
import { tr } from '../locale'
import { isDesktop, openExternal } from '../desktop'
import { links } from '../config'
import { checkUpdates, dismissUpdate, downloadUpdate, planUpdate, useUpdates } from '../updater'

function message(state:ReturnType<typeof useUpdates>) {
  if (state.busy==='check') return tr("Suche nach Updates …")
  if (state.busy==='download') return tr("Update wird geladen und geprüft …")
  if (state.error==='install') return tr("Das Update konnte nicht installiert werden. Die bisherige Version bleibt verfügbar.")
  if (state.error) return tr("Update konnte nicht abgeschlossen werden.")
  if (state.planned) return tr("Version {0} wird beim nächsten Start ohne Datei installiert.",state.planned)
  if (state.ready) return tr("Version {0} ist bereit.",state.ready)
  if (state.available) return 'Version '+state.available+tr(" ist verfügbar.")
  if (state.checked) return tr("Du verwendest die aktuelle Version.")
}

export function UpdateNotice({open}:{open:()=>void}) {
  const state=useUpdates()
  if (!state.notice || state.busy) return null
  return <div className="toast is-note update-notice">
    <div>{message(state)}
      {state.ready && !state.error
        ? <button className="toast-action" onClick={planUpdate}>{tr("Beim nächsten Start installieren")}</button>
        : <button className="toast-action" onClick={()=>{dismissUpdate();open()}}>{tr("Details")}</button>}
    </div>
    <button aria-label={tr("Schließen")} onClick={dismissUpdate}><X size={15}/></button>
  </div>
}

export function Updates() {
  const state=useUpdates()
  const url=state.url||links.source+'/releases'
  return <section className="updates">
    {!state.planned && <button className="button" disabled={!!state.busy} onClick={()=>void checkUpdates()}>
      <RefreshCw size={15}/>{tr("Nach Updates suchen")}</button>}
    {message(state) && <p role="status">{message(state)}</p>}
    {(state.error || state.url) && <button className="button" onClick={()=>isDesktop ? void openExternal(url) :
      window.open(url,'_blank','noopener')}>{tr("Download auf GitHub öffnen")}</button>}
    {isDesktop && !state.busy && state.available && (state.ready
      ? <button className={state.planned?'button':'button is-primary'} onClick={planUpdate}>
          {!state.planned && <RefreshCw size={15}/>}{state.planned?tr("Installation zurücknehmen"):tr("Beim nächsten Start installieren")}</button>
      : <button className="button is-primary" onClick={()=>void downloadUpdate(state.available!)}>
          <Download size={15}/>{tr("Herunterladen")}</button>)}
  </section>
}
