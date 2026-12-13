import { FileSignature } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

interface Props {
  original?: Uint8Array
  changed: boolean
  prepare: () => Promise<Uint8Array>
  save: (bytes: Uint8Array) => Promise<boolean>
  onClose: () => void
}

export function CertificateDialog({ original, changed, prepare, save, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [results, setResults] = useState<string[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current!.showModal() }, [])
  useEffect(() => {
    if (!original) return
    void import('../pdf/certificate').then(({ inspectSignatures }) => inspectSignatures(original))
      .then(setResults).catch(() => setResults(['Prüfung fehlgeschlagen.']))
  }, [original])
  return <dialog className="dialog certificate-dialog" ref={dialog} onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault() }}>
    <h2>Digitale Signaturen</h2>
    {original && <>
      <p>Geöffnete Originaldatei</p>
      {results ? results.map((text, i) => <p key={i}><strong>{text}</strong></p>) : <p>Signaturen werden geprüft …</p>}
      <p>Geprüft werden die signierten Daten. Identität, Vertrauenskette, Gültigkeitszeitraum und Sperrstatus des Zertifikats bleiben ungeprüft.</p>
    </>}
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
        setError('Signieren fehlgeschlagen. Prüfe Zertifikat, privaten Schlüssel und Passwort.')
      } finally {
        key?.fill(0)
        form.reset()
        setBusy(false)
      }
    }}>
      <h3>Kopie mit Zertifikat signieren</h3>
      <p>Die PDF erhält eine eingebettete digitale Signatur. Schlüsseldatei und Passwort werden nur lokal zum Signieren verwendet.</p>
      {changed && <p>Die bearbeitete Kopie enthält keine bisherigen digitalen Signaturen oder Rechnungsanhänge.</p>}
      <label>Zertifikat mit privatem Schlüssel (.p12 oder .pfx)<input name="certificate" required type="file" accept=".p12,.pfx" /></label>
      <label>Passwort<input type="password" autoComplete="off" name="password" /></label>
      {error && <p role="alert">{error}</p>}
      <footer><button className="button" type="button" disabled={busy} onClick={onClose}>Schließen</button>
        <button className="button is-primary" disabled={busy}><FileSignature size={15}/>{busy ? 'Signiert …' : 'Signierte Kopie sichern …'}</button></footer>
    </form>
  </dialog>
}
