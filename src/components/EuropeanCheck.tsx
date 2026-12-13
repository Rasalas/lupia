import { useState } from 'react'
import { Download, RefreshCw, ShieldCheck } from 'lucide-react'
import { download } from '../desktop'
import { language, tr } from '../locale'

type Lists = {sequence:number; loaded:string[]; missing:string[]; partial:string[]; cached:string[]; expires:string}
type Request = {url:string; ocsp:string|null}
type Proof = {kind:'OCSP'|'CRL'; body:string}
type Row = {
  outcome:'PASSED'|'FAILED'|'INDETERMINATE'
  code:string
  name?:string
  pseudonym?:boolean
  fingerprint?:string
  qualification?:{kind:'signature'|'seal'; qscd:boolean; service:string}
  timestamp?:string
  archive?:string
  previous?:boolean
  xml?:string
  pending:Request[]
}
type Report = {lists?:Lists; signatures?:Row[]; error?:string; sha256?:string; checkedAt?:string}

function verdict(row:Row) {
  if (row.outcome==='FAILED') return tr("Ungültig")
  if (row.outcome!=='PASSED') return tr("Nicht abschließend prüfbar")
  const q = row.qualification
  if (!q) return tr("Signatur gültig, Qualifikation offen")
  if (q.kind==='seal') return q.qscd ? tr("Qualifiziertes elektronisches Siegel") : tr("Siegel mit qualifiziertem Zertifikat")
  return q.qscd ? tr("Qualifizierte elektronische Signatur") : tr("Signatur mit qualifiziertem Zertifikat")
}

function explain(code:string) {
  if (code.includes('CHAIN') || code==='NO_SIGNING_CERTIFICATE_FOUND') return tr("Die Kette zu einem gelisteten Dienst konnte nicht bestätigt werden.")
  if (code.includes('NO_POE') || code.includes('OUT_OF_BOUNDS') || code==='EXPIRED') return tr("Es fehlt ein belastbarer Nachweis für den maßgeblichen Zeitpunkt.")
  if (code==='REVOKED') return tr("Zertifikat gesperrt")
  if (code==='HASH_FAILURE' || code==='SIG_CRYPTO_FAILURE') return tr("Signatur stimmt nicht mit den Daten überein.")
  if (code==='TRY_LATER') return tr("Es fehlt eine aktuelle Sperrauskunft.")
  if (code==='PDF_CONSTRAINTS') return tr("Die signierte Fassung oder spätere Änderungen konnten nicht bestätigt werden.")
  return tr("Prüfanforderungen nicht vollständig erfüllt.")
}

function date(value:string) {
  return new Date(value).toLocaleString(language(),{dateStyle:'medium',timeStyle:'short'})
}

export function EuropeanCheck({bytes}:{bytes:Uint8Array}) {
  const [report,setReport] = useState<Report>()
  const [busy,setBusy] = useState('')
  const [error,setError] = useState('')
  const [proofs,setProofs] = useState<Proof[]>([])
  const lists = report?.lists

  async function check(update=false,request?:Request) {
    if (busy) return
    setError('')
    setBusy(update ? tr("Vertrauenslisten werden geladen …") : request ? tr("Prüfung läuft …") : tr("Signaturen werden geprüft …"))
    try {
      const {invoke} = await import('@tauri-apps/api/core')
      let updatedLists:Lists|undefined
      if (update) {
        const response:Report = JSON.parse(await invoke<string>('eidas_update'))
        if (!response.lists?.loaded.length) throw Error()
        updatedLists=response.lists
        setBusy(tr("Signaturen werden geprüft …"))
      }
      let extra=proofs
      if (request) {
        const body = await invoke<string>('revocation_evidence', {...request})
        extra = [...proofs, {kind:request.ocsp?'OCSP':'CRL',body}]
      }
      const header = new TextEncoder().encode(JSON.stringify(extra)+'\n')
      if (header.length>12*1024*1024 || header.length+bytes.length>256*1024*1024) throw 'size'
      const input = new Uint8Array(header.length+bytes.length)
      input.set(header)
      input.set(bytes,header.length)
      const next:Report = JSON.parse(await invoke<string>('eidas',input))
      if (next.error && next.error!=='lists') throw Error()
      if (next.lists && updatedLists) next.lists.cached=updatedLists.cached
      setReport(next)
      setProofs(extra)
    } catch (e) {
      setError(e==='missing'?tr("Das EU-Prüfmodul fehlt in dieser Installation.")
        : e==='size'?tr("Die Datei oder die Prüfnachweise sind zu groß.")
        : request?tr("Kein neuer, überprüfbarer Nachweis verfügbar.")
        : update?tr("Die Vertrauenslisten konnten nicht aktualisiert werden.")
        : tr("Die EU-Prüfung konnte für diese Datei nicht abgeschlossen werden."))
    } finally { setBusy('') }
  }

  async function save(xml:string,index:number) {
    setError('')
    try {
      await download(new TextEncoder().encode(xml), 'ETSI-'+report?.sha256?.slice(0,12)+'-'+(index+1)+'.xml','application/xml')
    } catch { setError(tr("Prüfbericht konnte nicht gespeichert werden.")) }
  }

  return <section className="eu-check">
    <h3>{tr("EU-Signaturprüfung")}</h3>
    {!report && <p>{tr("Prüft Signaturen, Siegel und Zeitstempel lokal anhand der europäischen Vertrauenslisten.")}</p>}
    {report?.error==='lists' && <p>{tr("Für diese Prüfung fehlen aktuelle, verifizierte Vertrauenslisten.")}</p>}
    {report?.checkedAt && <p>{tr("Prüfzeitpunkt")} · {date(report.checkedAt)}</p>}
    {report?.signatures?.map((row,i)=><div className="eu-result" key={i}>
      <strong className={row.outcome==='FAILED'?'is-rejected':row.outcome==='PASSED'?'is-confirmed':''}>{verdict(row)}</strong>
      {row.name && <div>{row.pseudonym && tr("Pseudonym")+' · '}<bdi>{row.name}</bdi></div>}
      {row.previous && <div>{tr("Frühere Fassung signiert")}</div>}
      {row.outcome!=='PASSED' && <p>{row.pending.length?tr("Es fehlt eine aktuelle Sperrauskunft."):explain(row.code)} <code>{row.code}</code></p>}
      {row.qualification && <>
        <div><bdi>{row.qualification.service}</bdi></div>
        <div>{row.qualification.qscd?tr("Qualifizierte Signatur- oder Siegelerstellungseinheit bestätigt"):tr("QSCD nicht nachgewiesen")}</div>
      </>}
      {row.timestamp && <div>{tr("Geprüfter Signaturzeitstempel")} · {date(row.timestamp)}</div>}
      {row.archive && <div>{tr("Ältester bestätigter Dokumentzeitstempel")} · {date(row.archive)}</div>}
      {!row.timestamp && !row.archive && <div>{tr("Keine bestätigte frühere Signaturzeit.")}</div>}
      {row.fingerprint && <details>
        <summary>{tr("Fingerabdruck")}</summary><code className="certificate-print">{row.fingerprint.match(/.{4}/g)?.join(' ')}</code>
      </details>}
      {row.pending.length>0 && <details>
        <summary>{tr("Sperrstatus online prüfen")}</summary>
        {row.pending.map((request,index)=><div key={index}>
          <p>{request.ocsp?tr("Der Dienst erhält die Zertifikatsseriennummer und Prüfwerte des Ausstellers."):tr("Lädt die Sperrliste des Ausstellers ohne Seriennummer herunter.")}</p>
          <bdi dir="ltr">{request.url}</bdi>
          {request.url.startsWith('http:') && <p>{tr("Unverschlüsselte Verbindung. Die Antwort wird auf ihre Signatur geprüft.")}</p>}
          <button type="button" className="button" disabled={!!busy} onClick={()=>void check(false,request)}>{request.ocsp?tr("OCSP abfragen"):tr("Sperrliste abrufen")}</button>
        </div>)}
      </details>}
      {row.xml && <button className="button" type="button" onClick={()=>void save(row.xml!,i)}><Download size={15}/>{tr("ETSI-Prüfbericht sichern …")}</button>}
    </div>)}
    {lists && <details>
      <summary>{tr("Vertrauenslisten")} · {lists.loaded.length} {tr("geladen")} {lists.missing.length+lists.partial.length+lists.cached.length>0 && '· '+tr("mit Einschränkungen")}</summary>
      <p>EU #{lists.sequence} · {tr("Nächste Aktualisierung spätestens am {0}",date(lists.expires))}</p>
      {!!lists.loaded.length && <p>{lists.loaded.join(', ')}</p>}
      {!!lists.partial.length && <p>{tr("Teilweise ausgewertet")} · {lists.partial.join(', ')}</p>}
      {!!lists.missing.length && <p>{tr("Nicht verfügbar")} · {lists.missing.join(', ')}</p>}
      {!!lists.cached.length && <p>{tr("Zwischenspeicher")} · {lists.cached.join(', ')}</p>}
    </details>}
    {report && <p>{tr("Beim Aktualisieren werden die EU und die nationalen Listenanbieter kontaktiert. Die PDF bleibt auf diesem Gerät.")}</p>}
    <div className="eu-actions">
      {!report?.error && <button className="button" type="button" disabled={!!busy} onClick={()=>void check()}><ShieldCheck size={15}/>{report?tr("Erneut prüfen"):tr("Lokal prüfen")}</button>}
      {report && <button className="button" type="button" disabled={!!busy} onClick={()=>void check(true)}><RefreshCw size={15}/>{report.error?tr("Listen laden und prüfen"):tr("Listen aktualisieren")}</button>}
    </div>
    {busy && <p role="status">{busy}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}
