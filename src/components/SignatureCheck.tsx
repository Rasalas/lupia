import { useEffect, useState } from 'react'
import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { tr } from '../locale'
import { compareCertificate, decisionsKey, readDecisions, type Certificate, type Decision, type Inspection } from '../model/certificates'

export function useSignatureCheck(bytes?: Uint8Array) {
  const [check,setCheck] = useState<{bytes:Uint8Array; results:Inspection[]}>()
  const [decisions,setDecisions] = useState(readDecisions)
  const [error,setError] = useState(false)
  useEffect(()=>{
    const refresh = (event:StorageEvent) => {
      if (!event.key || event.key===decisionsKey) setDecisions(readDecisions())
    }
    window.addEventListener('storage',refresh)
    return ()=>window.removeEventListener('storage',refresh)
  },[])
  useEffect(()=>{
    setCheck(undefined)
    if (!bytes) return
    let current = true
    void import('../pdf/certificate').then(({inspectSignatures})=>inspectSignatures(bytes))
      .then(results=>{ if (current) setCheck({bytes,results}) })
      .catch(()=>{ if (current) setCheck({bytes,results:[{status:'unsupported'}]}) })
    return ()=>{current=false}
  },[bytes])
  const decide = (cert:Certificate, choice?:Decision['choice'])=>{
    const next = readDecisions().filter(d=>d.fingerprint!==cert.fingerprint)
    if (choice) next.push({name:cert.name, fingerprint:cert.fingerprint, choice})
    try {
      if (next.length) localStorage.setItem(decisionsKey,JSON.stringify(next))
      else localStorage.removeItem(decisionsKey)
      setDecisions(next)
      setError(false)
    } catch { setError(true) }
  }
  return {results:check?.bytes === bytes ? check?.results : undefined, decisions, decide, error}
}

type Check = ReturnType<typeof useSignatureCheck>
function status(result:Inspection, decisions:Decision[]) {
  if (result.status!=='intact') return result.status
  return compareCertificate(result.certificate, decisions)
}

export function SignatureWarning({check, open}:{check:Check; open:()=>void}) {
  const statuses = check.results?.map(row=>status(row, check.decisions))
  if (!statuses) return null
  const message = statuses.includes('invalid') || statuses.includes('unsupported') || !statuses.length
    ? tr("Eine digitale Signatur ist ungültig oder konnte nicht geprüft werden.")
    : statuses.includes('rejected') ? tr("Diese PDF wurde mit einem von dir abgelehnten Zertifikat signiert.")
    : statuses.includes('changed') ? tr("Bekannter Name, anderes Zertifikat. Bitte prüfe den Fingerabdruck erneut.")
    : statuses.includes('earlier') ? tr("Nach der Signatur wurde die PDF geändert. Prüfe die Fassungen.")
    : undefined
  return message ? <div className="certificate-warning" role="alert">
    <ShieldAlert size={16}/><span>{message}</span><button className="button" onClick={open}>{tr("Details")}</button>
  </div> : null
}

function Fingerprint({value}:{value:string}) {
  return <code className="certificate-print" dir="ltr">SHA-256 · {value.match(/.{4}/g)?.join(' ')}</code>
}

function Signer({result,check}:{result:Inspection;check:Check}) {
  const [matching,setMatching] = useState(false)
  const comparison = status(result,check.decisions)
  if (!('certificate' in result)) return <p role="alert">{result.status==='invalid'
    ? tr("Signatur stimmt nicht mit den Daten überein.") : tr("Signatur ungültig oder Format nicht unterstützt.")}</p>
  const cert = result.certificate
  return <section className="certificate-item">
    <strong><bdi>{cert.name || tr("Zertifikat ohne Namen")}</bdi>{result.status==='intact'
      ? tr(" · Signierte Daten unverändert") : tr(" · Frühere Fassung signiert, spätere Änderungen vorhanden")}</strong>
    <Fingerprint value={cert.fingerprint}/>
    {comparison==='earlier' ? null : comparison==='confirmed' || comparison==='rejected' ? <>
      <p className={comparison==='confirmed'?'is-confirmed':'is-rejected'}>{comparison==='confirmed'
        ? tr("Du hast diesen Fingerabdruck bestätigt.") : tr("Du hast dieses Zertifikat abgelehnt.")}</p>
      <button className="button" onClick={()=>check.decide(cert)}>{tr("Entscheidung zurücknehmen")}</button>
      {comparison==='confirmed' && <button className="button" onClick={()=>check.decide(cert,'rejected')}>{tr("Zertifikat ablehnen")}</button>}
    </> : <>
      <p>{comparison==='changed' ? tr("Bekannter Name, anderes Zertifikat. Bitte prüfe den Fingerabdruck erneut.") : tr("Unbekanntes Zertifikat")}</p>
      <p>{tr("Vergleiche den vollständigen Fingerabdruck direkt mit der Person, etwa über eine bekannte Telefonnummer. Name und Schriftzug allein reichen nicht aus.")}</p>
      <label className="certificate-confirm"><input type="checkbox" checked={matching} onChange={e=>setMatching(e.target.checked)}/>
        {tr("Ich habe den Fingerabdruck unabhängig abgeglichen.")}</label>
      <button className="button is-primary" disabled={!matching} onClick={()=>{setMatching(false);check.decide(cert,'confirmed')}}>
        <ShieldCheck size={15}/>{tr("Fingerabdruck bestätigen")}</button>
      <button className="button" onClick={()=>{setMatching(false);check.decide(cert,'rejected')}}>{tr("Zertifikat ablehnen")}</button>
    </>}
  </section>
}

export function SignatureCheck({check,signed}:{check:Check;signed:boolean}) {
  return <>
    {signed && <>
      <p>{tr("Geöffnete Originaldatei")}</p>
      {!check.results ? <p>{tr("Signaturen werden geprüft …")}</p> : check.results.length
        ? check.results.map((result,i)=><Signer key={i} result={result} check={check}/>)
        : <p role="alert">{tr("Prüfung fehlgeschlagen.")}</p>}
      <p>{tr("Geprüft werden die signierten Daten. Identität, Vertrauenskette, Gültigkeitszeitraum und Sperrstatus des Zertifikats bleiben ungeprüft.")}</p>
    </>}
    <p>{tr("Eine gezeichnete Unterschrift allein lässt sich nicht digital prüfen. Lupia speichert nur deine ausdrücklichen Entscheidungen mit Namen und Fingerabdruck auf diesem Gerät.")}</p>
    {check.error && <p role="alert">{tr("Die Entscheidung konnte nicht gespeichert werden.")}</p>}
    {!!check.decisions.length && <details className="certificate-history">
      <summary>{tr("Gespeicherte Zertifikate")} ({check.decisions.length})</summary>
      {check.decisions.map(item=><div key={item.fingerprint} className="certificate-item">
        <bdi>{item.name || tr("Zertifikat ohne Namen")}</bdi> · {item.choice==='confirmed'?tr("Bestätigt"):tr("Abgelehnt")}
        <Fingerprint value={item.fingerprint}/>
        <button className="button" onClick={()=>check.decide(item)}>{tr("Entscheidung zurücknehmen")}</button>
        {item.choice==='confirmed' && <button className="button" onClick={()=>check.decide(item,'rejected')}>{tr("Zertifikat ablehnen")}</button>}
      </div>)}
    </details>}
  </>
}
