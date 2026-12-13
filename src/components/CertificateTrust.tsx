import { useState } from 'react'
import { Globe } from 'lucide-react'
import { language, tr } from '../locale'
import { isDesktop } from '../desktop'
import type { Root, Trust } from '../pdf/trust'
import type { Member, Point } from '../pdf/revocation'

function date(value: number, time = false) {
  return new Date(value).toLocaleString(language(), {dateStyle:'medium',timeStyle:time?'short':undefined})
}

function CheckOnline({row, refresh}:{row:Member; refresh:()=>void}) {
  const [busy,setBusy] = useState(false)
  const [failed,setFailed] = useState(false)
  async function lookup(point:Point) {
    setBusy(true)
    setFailed(false)
    try {
      if (await row.lookup(point)) refresh()
      else setFailed(true)
    } catch { setFailed(true) }
    finally { setBusy(false) }
  }
  return <details className="certificate-online">
    <summary><Globe size={13}/> {tr("Sperrstatus online prüfen")}</summary>
    {row.points.map(point=><div key={point.kind+point.url}>
      <p>{point.kind==='OCSP'
        ? tr("Der Dienst erhält die Zertifikatsseriennummer und Prüfwerte des Ausstellers.")
        : tr("Lädt die Sperrliste des Ausstellers ohne Seriennummer herunter.")} {tr("Die PDF bleibt auf diesem Gerät.")}</p>
      <bdi dir="ltr">{point.url}</bdi>
      {point.url.startsWith('http:') && <p>{tr("Unverschlüsselte Verbindung. Die Antwort wird auf ihre Signatur geprüft.")}</p>}
      <button className="button" type="button" disabled={busy} onClick={()=>void lookup(point)}>
        {point.kind==='OCSP'?tr("OCSP abfragen"):tr("Sperrliste abrufen")}</button>
    </div>)}
    <span role="status">{busy?tr("Prüfung läuft …"):failed?tr("Kein neuer, überprüfbarer Nachweis verfügbar.") : ''}</span>
  </details>
}

export function revoked(trust: Trust) {
  return trust.members.some(row=>row.finding?.status==='revoked')
}

export function CertificateTrust({trust,refresh}:{trust:Trust; refresh:()=>void}) {
  const chain = {
    self:tr("Selbst signiert"),
    unknown:tr("Keine vollständige Kette gefunden"),
    invalid:tr("Kette oder Zertifikat derzeit nicht gültig"),
    system:tr("Kette bis zum Systemstamm geprüft"),
    local:tr("Kette bis zum gewählten Stamm geprüft"),
    untrusted:tr("Kette geprüft, Stamm nicht bestätigt"),
  }
  const now = Date.now()
  return <div className="certificate-trust">
    <dl>
      <dt>{tr("Aussteller")}</dt><dd><bdi>{trust.issuer || '—'}</bdi></dd>
      <dt>{tr("Gültigkeit")}</dt><dd className={trust.from>now || trust.until<now ? 'is-rejected':''}>
        {date(trust.from)} – {date(trust.until)}</dd>
      <dt>{tr("Zertifikatskette")}</dt><dd>{chain[trust.chain]}
        {trust.root && trust.root!==trust.issuer && <> · <bdi>{trust.root}</bdi></>}</dd>
    </dl>
    {!trust.members.length && <span>{tr("Sperrstatus unbekannt")}</span>}
    {trust.members.map(({finding,name},i)=><div className="certificate-status" key={i}>
      {i>0 && <span>{tr("Zwischenzertifikat")} · <bdi>{name}</bdi></span>}
      <strong className={finding?.status==='revoked'?'is-rejected':''}>
        {!finding ? tr("Sperrstatus unbekannt") : finding.status==='revoked' ? tr("Zertifikat gesperrt") : tr("Keine Sperrung gemeldet")}
      </strong>
      {finding && <small>{finding.kind} · {finding.source==='embedded'?tr("In der PDF"):finding.source==='cache'
        ? tr("Zwischenspeicher"):tr("Online")} · {date(finding.time,true)}</small>}
      {trust.members[i].points.length>0 && <CheckOnline row={trust.members[i]} refresh={refresh}/>}
    </div>)}
    {trust.chain==='self' && <small>{tr("Ohne unabhängigen Aussteller gibt es keine externe Sperrauskunft.")}</small>}
    {(trust.chain==='system' || trust.chain==='local') && isDesktop && trust.members.every(m=>!m.points.length) &&
      <small>{tr("Das Zertifikat enthält keine unterstützte Adresse für eine Sperrauskunft.")}</small>}
    {(trust.chain==='untrusted' || trust.chain==='unknown') && isDesktop &&
      <small>{tr("Online-Abfragen sind erst nach erfolgreicher Prüfung bis zu einem bekannten Stamm möglich.")}</small>}
    {trust.members.length>0 && !isDesktop && <small>{tr("Die Online-Prüfung ist in der Desktop-App verfügbar.")}</small>}
  </div>
}

export function LocalRoot({root,setRoot}:{root?:Root;setRoot:(root?:Root)=>void}) {
  const [reading,setReading] = useState(false)
  const [candidate,setCandidate] = useState<Root>()
  const [error,setError] = useState(false)
  const shown = root ?? candidate
  return <details className="certificate-history">
    <summary>{tr("Eigenes Stammzertifikat")} {root && <>· <bdi>{root.name}</bdi></>}</summary>
    <p>{tr("Nur für dieses Fenster. Verwende ausschließlich ein öffentliches Stammzertifikat aus einer unabhängig geprüften Quelle.")}</p>
    {!root && <label>{tr("Stammzertifikat (.cer, .crt, .der, .pem)")}
      <input disabled={reading} type="file" accept=".cer,.crt,.der,.pem" onChange={async event=>{
        const file=event.target.files?.[0]
        setCandidate(undefined)
        setError(false)
        if (!file) return
        setReading(true)
        try { const { readRoot } = await import('../pdf/trust'); setCandidate(await readRoot(file)) }
        catch { setError(true) }
        finally { setReading(false) }
      }}/>
    </label>}
    {error && <p role="alert">{tr("Kein gültiges, selbst signiertes Stammzertifikat.")}</p>}
    {shown && <div>
      <bdi>{shown.name}</bdi>
      <code className="certificate-print" dir="ltr">SHA-256 · {shown.fingerprint.match(/.{4}/g)?.join(' ')}</code>
      <button type="button" className="button" onClick={()=>{setRoot(root?undefined:candidate);setCandidate(undefined)}}>
        {root?tr("Stammzertifikat entfernen"):tr("Diesem Stamm für dieses Fenster vertrauen")}</button>
    </div>}
  </details>
}
