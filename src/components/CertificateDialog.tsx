import { SignatureCheck, type useSignatureCheck } from './SignatureCheck'
import { tr } from '../locale'
import { FileSignature, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

interface Props {
  check: ReturnType<typeof useSignatureCheck>
  signed: boolean
  changed: boolean
  prepare: () => Promise<Uint8Array>
  save: (bytes: Uint8Array) => Promise<boolean>
  onClose: () => void
}

export function CertificateDialog({ check, signed, changed, prepare, save, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current!.showModal() }, [])
  return <dialog aria-labelledby="certificate-title" className="dialog certificate-dialog" ref={dialog} onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault() }}>
    <header><h2 id="certificate-title">{tr("Digitale Signaturen")}</h2>
      <button type="button" className="tool" aria-label={tr("Schließen")} disabled={busy} onClick={onClose}><X size={16}/></button>
    </header>
    <SignatureCheck check={check} signed={signed} />
    <form onSubmit={async (e) => {
      e.preventDefault()
      const form = e.currentTarget
      const data = new FormData(form)
      const file = data.get('certificate') as File
      if (!file?.size || busy) return
      setBusy(true)
      setError('')
      let key: Uint8Array | undefined
      try {
        key = new Uint8Array(await file.arrayBuffer())
        const { signPdf } = await import('../pdf/certificate')
        const bytes = await signPdf(await prepare(), key, String(data.get('password')))
        if (await save(bytes)) dialog.current?.close()
      } catch {
        setError(tr("Signieren fehlgeschlagen. Prüfe Zertifikat, privaten Schlüssel und Passwort."))
      } finally {
        key?.fill(0)
        form.reset()
        setBusy(false)
      }
    }}>
      <h3>{tr("Kopie mit Zertifikat signieren")}</h3>
      <p>{tr("Die PDF erhält eine eingebettete digitale Signatur. Schlüsseldatei und Passwort werden nur lokal zum Signieren verwendet.")}</p>
      {changed && <p>{tr("Die bearbeitete Kopie enthält keine bisherigen digitalen Signaturen oder Rechnungsanhänge.")}</p>}
      <label>{tr("Zertifikat mit privatem Schlüssel (.p12 oder .pfx)")}<input name="certificate" required type="file" accept=".p12,.pfx" /></label>
      <label>{tr("Passwort")}<input type="password" autoComplete="off" name="password" /></label>
      {error && <p role="alert">{error}</p>}
      <footer><button className="button" type="button" disabled={busy} onClick={onClose}>{tr("Abbrechen")}</button>
        <button className="button is-primary" disabled={busy}><FileSignature size={15}/>{busy ? tr("Signiert …") : tr("Signierte Kopie sichern …")}</button></footer>
    </form>
  </dialog>
}
