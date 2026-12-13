import { useEffect, useRef, useState } from 'react'
import type { ExportRequest } from '../pdf/files'
import { isDesktop } from '../desktop'
import { originalFormat, type SaveFormat } from '../model/save'
import type { Source } from '../model/types'
import { pageRange } from '../model/ranges'
import { Icon } from './icons'

export type ExportMode = 'pdf' | 'split' | 'selection' | 'protect'

interface Props {
  notice?: string
  source?: Source
  mode: ExportMode
  count: number
  selected: number[]
  redacted: boolean
  invoiceStatus: (numbers: number[]) => 'original' | 'edited' | undefined
  onSave: (request: ExportRequest) => void
  onClose: () => void
}

export function ExportDialog({ mode, notice, source, count, selected, redacted, invoiceStatus, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current!.showModal(), [])
  const image = source?.kind === 'image' && count === 1 && mode === 'pdf'
  const original = source && originalFormat(source)
  const formats: SaveFormat[] = image ? (original === 'webp' ? ['webp','png','pdf'] : ['jpeg','png','pdf']) : ['pdf','split','png']
  const [format, setFormat] = useState<SaveFormat>(mode === 'split' ? mode : image && !redacted ? original ?? 'png' : 'pdf')
  const raster = format !== 'pdf' && format !== 'split'
  const [range, setRange] = useState(mode === 'selection' ? 'selected' : 'all')
  const [custom, setCustom] = useState('')
  const [compress, setCompress] = useState(false)
  const [keepText, setKeepText] = useState(true)
  const [protect, setProtect] = useState(mode === 'protect')
  const [password, setPassword] = useState('')
  const passwordInput = useRef<HTMLInputElement>(null)
  const [visible, setVisible] = useState(false)
  const [repeat, setRepeat] = useState('')
  const generate = () => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    const generated = Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) => alphabet[n % 64]).join('')
    setPassword(generated)
    setRepeat('')
    setVisible(true)
    requestAnimationFrame(() => passwordInput.current?.select())
  }
  const numbers = range === 'all' ? Array.from({ length: count }, (_, i) => i + 1)
    : range === 'selected' ? selected : pageRange(custom, count)
  const invoice = numbers && invoiceStatus(numbers)
  const keepInvoice = invoice === 'original' && format === 'pdf' && !protect && !compress
  const long = new TextEncoder().encode(password).length > 127
  const mismatch = password !== repeat
  const ready = numbers?.length && (!protect || (password.trim() && !long && !mismatch))
  const zip = format === 'split' || (raster && numbers && numbers.length > 1)
  const labels = { pdf: 'Eine PDF', split: 'Einzel-PDFs', png: image ? 'PNG' : 'PNG-Bilder', jpeg: 'JPEG', webp: 'WebP' }
  return (
    <dialog className="dialog export-dialog" ref={dialog} onClose={onClose} aria-labelledby="export-heading">
      <form onSubmit={(e) => {
        e.preventDefault()
        if (ready && numbers) onSave({ format, numbers, keepText, compress: !raster && compress, password: protect ? password : undefined })
      }}>
        <h2 id="export-heading">{isDesktop ? 'Kopie sichern' : 'Herunterladen'}</h2>
        {notice && <p role="alert">{notice}</p>}
        <div className="formats">
          {formats.map((id) => (
            <button type="button" key={id} aria-pressed={format === id} disabled={protect && id !== 'pdf' && id !== 'split'}
              onClick={() => { setFormat(id); if (id !== 'pdf' && id !== 'split') setCompress(false) }}>
              <Icon name={id === 'pdf' ? 'blank' : id === 'split' ? 'split' : 'images'} width={20} />
              {labels[id]}
              {image && <small>{id === original ? 'Originalformat' : id === 'png' ? 'Verlustfrei' : id === 'pdf' ? 'Dokument' : 'Foto'}</small>}
            </button>
          ))}
        </div>
        {image && !original && <p>Das ursprüngliche Bildformat lässt sich hier nicht speichern. PNG erhält die bearbeiteten Pixel verlustfrei.</p>}
        {image && format === 'jpeg' && original !== 'jpeg' && <p>JPEG ersetzt transparente Flächen durch Weiß.</p>}
        {!image && <label className="export-row">Seiten
          <select value={range} onChange={(e) => { setRange(e.target.value) }}>
            <option value="all">Alle ({count})</option>
            <option value="selected" disabled={!selected.length}>Auswahl ({selected.length})</option>
            <option value="custom">Eigener Bereich</option>
          </select>
        </label>}
        {range === 'custom' ? <>
          <input type="text" autoFocus aria-label="Seitenbereich" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="z. B. 1–3, 5, 8" />
          {custom && !numbers ? <p role="alert">Gib Seiten von 1 bis {count} ohne Wiederholungen an.</p> : null}
        </> : null}
        {!raster ? <>
          {redacted ? <label className="export-row"><input type="checkbox" checked={keepText} onChange={(e) => setKeepText(e.target.checked)} /> Text außerhalb der Schwärzungen behalten</label> : null}
          <label className="export-row"><input type="checkbox" checked={compress} onChange={(e) => { setCompress(e.target.checked) }} /> Bilder komprimieren</label>
          <label className="export-row"><input type="checkbox" checked={protect} onChange={(e) => {
            setProtect(e.target.checked)
            setVisible(false)
          }} /> Mit Passwort schützen <small>AES-256</small></label>
          {protect ? <>
            <div className="password-tools">
              <button type="button" className="button" onClick={generate}>Passwort erzeugen</button>
              <button type="button" className="button is-quiet" onClick={() => setVisible(!visible)}>{visible ? 'Ausblenden' : 'Anzeigen'}</button>
            </div>
            <input ref={passwordInput} autoFocus type={visible ? 'text' : 'password'} autoComplete="new-password" spellCheck={false}
              autoCorrect="off" autoCapitalize="off" aria-label="Passwort" placeholder="Passwort" value={password} onChange={(e) => setPassword(e.target.value)} />
            <input type="password" autoComplete="new-password" aria-label="Passwort wiederholen" placeholder="Passwort wiederholen" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
            {long || (repeat && mismatch) ? <p role="alert">{long ? 'Das Passwort ist zu lang (maximal 127 Byte).' : 'Die Passwörter stimmen nicht überein.'}</p> : null}
            {/[^ -~]/.test(password) ? <p role="status">Apple Vorschau kann Passwörter mit Umlauten oder anderen Nicht-ASCII-Zeichen ablehnen. Für macOS ein Passwort erzeugen oder nur A–Z, a–z, Ziffern und ASCII-Sonderzeichen verwenden.</p> : null}
            <p>Das Passwort gilt nur für die exportierten PDFs. Die Arbeitskopie bleibt unverschlüsselt.</p>
          </> : null}
        </> : null}
        {invoice ? <p role="status">{keepInvoice
          ? 'Die PDF wird unverändert mit eingebetteter Rechnungs-XML gesichert.'
          : 'Diese Kopie enthält keine Rechnungs-XML mehr. Bewahre die ursprüngliche E-Rechnung auf.'}</p> : null}
        {redacted ? <p>Die Kopie enthält neu erzeugte Seitenbilder. {!raster && keepText ? 'Bei versetzter OCR kann vertraulicher Text übrig bleiben. Prüfe die Kopie oder schalte die Textebene aus.' : 'Es wird kein durchsuchbarer Text übernommen.'}</p> : null}
        <div className="dialog-actions">
          <span>{image ? '' : numbers ? `${numbers.length} ${numbers.length === 1 ? 'Seite' : 'Seiten'}` : ''}</span>
          <button type="button" className="button" onClick={onClose}>Abbrechen</button>
          <button type="submit" className="button is-primary" disabled={!ready}><Icon name={isDesktop ? "export" : "save"} width={15}/>{isDesktop ? (zip ? 'ZIP sichern …' : 'Kopie sichern …') : zip ? 'ZIP laden' : 'Herunterladen'}</button>
        </div>
      </form>
    </dialog>
  )
}
