import { useNoteKey } from './useNoteKey'
import { useReaderMarks } from './useReaderMarks'
import { PaymentCode } from './PaymentCode'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Invoice, InvoiceFile } from '../model/invoice'
import { Icon } from './icons'

// Keep decimal strings exact, including currencies with more than two fraction digits.
function decimal(value: string) {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(value)
  if (!match || value.length > 50) return value
  const [, sign, whole, fraction] = match
  return sign + whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (fraction ? ',' + fraction : '')
}

const units: Record<string, string> = { H87: 'Stück', C62: 'Stück', HUR: 'Std.', KGM: 'kg', LTR: 'l', DAY: 'Tage', MTR: 'm', MTK: 'm²' }
const amount = (value: string, currency: string) => value && [decimal(value), currency].filter(Boolean).join(' ')
const title = (data: Invoice) => data.type === '381' ? 'Gutschrift' : data.type === '384' ? 'Rechnungskorrektur' : 'Rechnung'

export function InvoiceBar({ file, open, onToggle }: { file: InvoiceFile; open: boolean; onToggle: () => void }) {
  if (file.kind !== 'invoice') return (
    <div className="invoice-bar" role="status">
      <Icon name="info" width={16} />
      {file.kind === 'ambiguous' ? 'Mehrere Rechnungsdateien gefunden. Die Zuordnung ist unklar.' : 'Die eingebettete Rechnungs-XML konnte nicht gelesen werden.'}
    </div>
  )
  const { data } = file
  return (
    <div className="invoice-bar">
      <Icon name="invoice" width={17} />
      <strong>{data.profile === 'XRechnung' ? 'XRechnung' : data.syntax ?? 'ZUGFeRD'}</strong>
      <span>{[data.seller, data.number, amount(data.gross, data.currency)].filter(Boolean).join(' · ')}</span>
      <button className="button" aria-expanded={open} onClick={onToggle}>{open ? 'Daten ausblenden' : 'Rechnungsdaten'}</button>
    </div>
  )
}

interface Props {
  file: Extract<InvoiceFile, { kind: 'invoice' }>
  compact: boolean
  onClose: () => void
  standalone?: boolean
  onDownload: () => void
}

export function InvoicePanel({ file, compact, standalone, onClose, onDownload }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (compact) dialog.current!.showModal() }, [compact])
  const { data, filename } = file
  const money = (s: string) => amount(s, data.currency)
  const fields = (pairs: [string, string][]) => (
    <dl>{pairs.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  )
  const content = <>
    <header>
      <strong>Rechnungsdaten</strong>
      <button className="tool" aria-label="Rechnungsdaten schließen" onClick={onClose}><Icon name="close" /></button>
    </header>
    <div className="invoice-body">
      <div className="invoice-profile" title={data.guideline}>{data.syntax ?? (standalone ? 'CII' : 'ZUGFeRD / Factur-X')} {data.profile && ' · ' + data.profile}</div>
      <h2>{title(data)} {data.number}</h2>
      {fields([['Ausgestellt', data.issued], ['Von', data.seller], ['An', data.buyer], ['Käuferreferenz', data.buyerReference]])}
      {data.lines.length > 0 && (
        <details>
          <summary>{data.lines.length} {data.lines.length === 1 ? 'Position' : 'Positionen'}</summary>
          <ol>{data.lines.map((line, i) => <li key={i}>
            <strong>{line.name || 'Position ' + (i + 1)}</strong>
            <div><span>{decimal(line.quantity.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''))} {Object.hasOwn(units, line.unit) ? units[line.unit] : line.unit}</span>
              <span>{money(line.total)}</span></div>
          </li>)}</ol>
        </details>
      )}
      {fields([['Netto', money(data.net)], ['Steuer', money(data.tax)], ['Brutto', money(data.gross)]])}
      {data.due && <div className="invoice-due">Zu zahlen<strong>{money(data.due)}</strong></div>}
      {fields([['Fällig am', data.dueDate], ['Verwendungszweck', data.paymentReference], ['IBAN', data.iban]])}
      {!standalone && <PaymentCode data={data}/>}
      <p>Angaben aus der Original-XML. {!standalone && 'Bitte mit der sichtbaren Rechnung vergleichen.'} Die App prüft weder die Übereinstimmung noch die Normkonformität.</p>
    </div>
    <footer>
      <span title={filename}>{filename}</span>
      <button className="button" onClick={onDownload}><Icon name="save" width={15} />XML sichern</button>
    </footer>
  </>
  return compact
    ? <dialog className="invoice-panel" aria-label="Rechnungsdaten" ref={dialog} onClose={onClose}>{content}</dialog>
    : <aside className="invoice-panel" aria-label="Rechnungsdaten">{content}</aside>
}

export function InvoicePreview({data,children,remember}:{data?:Invoice; children:ReactNode; remember:boolean}) {
  if (!data) return children
  return <InvoiceReader data={data} remember={remember}>{children}</InvoiceReader>
}

function InvoiceReader({data,children,remember}:{data:Invoice;children:ReactNode;remember:boolean}) {
  const [raw,setRaw] = useState(false)
  const scroll = useRef<HTMLElement>(null)
  const article = useRef<HTMLElement>(null)
  const storageKey = useNoteKey(remember,'invoice',JSON.stringify(data))
  const notes = useReaderMarks({article,scroll,content:data.number,storageKey,disabled:raw})
  const money = (s:string) => amount(s,data.currency)
  const field = (label:string,value:string) => value && <p><span>{label}</span> <strong>{value}</strong></p>
  return <section className="source-preview" aria-label="E-Rechnung">
    <div className="source-tabs" role="group" aria-label="Darstellung">
      <button aria-pressed={!raw} onClick={()=>setRaw(false)}>Rechnung</button>
      <button aria-pressed={raw} onClick={()=>setRaw(true)}>XML-Quelltext</button>
      {notes.button}
    </div>
    {raw ? children : <div className="reading-area"><section ref={scroll} className="text-preview invoice-preview" tabIndex={0}>
      <article className="invoice-paper" ref={article} onClickCapture={notes.click}>
        <p className="invoice-kind">{['E-Rechnung','XML',data.syntax || 'CII',data.profile].filter(Boolean).join(' · ')}</p>
        <h1>{title(data)} {data.number}</h1>
        <div className="invoice-parties">{field('Von',data.seller)}{field('An',data.buyer)}</div>
        {field('Ausgestellt am',data.issued)}
        {field('Käuferreferenz',data.buyerReference)}
        {!!data.lines.length && <table>
          <thead><tr><th>Leistung</th><th>Menge</th><th>Betrag</th></tr></thead>
          <tbody>{data.lines.map((line,i)=><tr key={i}>
            <td>{line.name || 'Position '+(i+1)}</td>
            <td>{decimal(line.quantity)} {Object.hasOwn(units,line.unit) ? units[line.unit] : line.unit}</td>
            <td>{money(line.total)}</td>
          </tr>)}</tbody>
        </table>}
        <div className="invoice-totals">
          {field('Netto',money(data.net))}{field('Steuer',money(data.tax))}{field('Brutto',money(data.gross))}
        </div>
        {data.due && <div className="invoice-payable">{field('Zu zahlen',money(data.due))}</div>}
        {field('Fällig am',data.dueDate)}{field('Verwendungszweck',data.paymentReference)}{field('IBAN',data.iban)}
        <PaymentCode data={data}/>
        <p className="invoice-origin">Aus der Rechnungs-XML erstellt. Die Angaben wurden nicht geprüft.</p>
      </article>
      {notes.actions}
    </section>{notes.panel}</div>}
  </section>
}
