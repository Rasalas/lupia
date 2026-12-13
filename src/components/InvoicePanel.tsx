import { translateLabel, tr, language } from '../locale'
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
  const de = language() === 'de'
  return sign + whole.replace(/\B(?=(\d{3})+(?!\d))/g, de ? '.' : ',') + (fraction ? (de ? ',' : '.') + fraction : '')
}

function invoiceDate(date: string) {
  return language() === 'en' ? date.replace(/^(\d{2})\.(\d{2})\.(\d{4})$/, '$3-$2-$1') : date
}

const units: Record<string, string> = { H87: "Stück", C62: "Stück", HUR: "Std.", KGM: 'kg', LTR: 'l', DAY: "Tage", MTR: 'm', MTK: 'm²' }
const amount = (value: string, currency: string) => value && [decimal(value), currency].filter(Boolean).join(' ')
const title = (data: Invoice) => data.type === '381' ? tr("Gutschrift") : data.type === '384' ? tr("Rechnungskorrektur") : tr("Rechnung")

export function InvoiceBar({ file, open, onToggle }: { file: InvoiceFile; open: boolean; onToggle: () => void }) {
  if (file.kind !== 'invoice') return (
    <div className="invoice-bar" role="status">
      <Icon name="info" width={16} />
      {file.kind === 'ambiguous' ? tr("Mehrere Rechnungsdateien gefunden. Die Zuordnung ist unklar.") : tr("Die eingebettete Rechnungs-XML konnte nicht gelesen werden.")}
    </div>
  )
  const { data } = file
  return (
    <div className="invoice-bar">
      <Icon name="invoice" width={17} />
      <strong>{data.profile === 'XRechnung' ? 'XRechnung' : data.syntax ?? 'ZUGFeRD'}</strong>
      <span>{[data.seller, data.number, amount(data.gross, data.currency)].filter(Boolean).join(' · ')}</span>
      <button className="button" aria-expanded={open} onClick={onToggle}>{open ? tr("Daten ausblenden") : tr("Rechnungsdaten")}</button>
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
      <strong>{tr("Rechnungsdaten")}</strong>
      <button className="tool" aria-label={tr("Rechnungsdaten schließen")} onClick={onClose}><Icon name="close" /></button>
    </header>
    <div className="invoice-body">
      <div className="invoice-profile" title={data.guideline}>{data.syntax ?? (standalone ? 'CII' : 'ZUGFeRD / Factur-X')} {data.profile && ' · ' + data.profile}</div>
      <h2>{title(data)} {data.number}</h2>
      {fields([[tr("Ausgestellt"), invoiceDate(data.issued)], [tr("Von"), data.seller], [tr("An"), data.buyer], [tr("Käuferreferenz"), data.buyerReference]])}
      {data.lines.length > 0 && (
        <details>
          <summary>{data.lines.length} {data.lines.length === 1 ? tr("Position") : tr("Positionen")}</summary>
          <ol>{data.lines.map((line, i) => <li key={i}>
            <strong>{line.name || tr("Position ") + (i + 1)}</strong>
            <div><span>{decimal(line.quantity.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''))} {Object.hasOwn(units, line.unit) ? translateLabel(units[line.unit]) : line.unit}</span>
              <span>{money(line.total)}</span></div>
          </li>)}</ol>
        </details>
      )}
      {fields([[tr("Netto"), money(data.net)], [tr("Steuer"), money(data.tax)], [tr("Brutto"), money(data.gross)]])}
      {data.due && <div className="invoice-due">{tr("Zu zahlen")}<strong>{money(data.due)}</strong></div>}
      {fields([[tr("Fällig am"), invoiceDate(data.dueDate)], [tr("Verwendungszweck"), data.paymentReference], ['IBAN', data.iban]])}
      {!standalone && <PaymentCode data={data}/>}
      <p>{tr("Angaben aus der Original-XML.")} {!standalone && tr("Bitte mit der sichtbaren Rechnung vergleichen.")} {tr("Die App prüft weder die Übereinstimmung noch die Normkonformität.")}</p>
    </div>
    <footer>
      <span title={filename}>{filename}</span>
      <button className="button" onClick={onDownload}><Icon name="save" width={15} />{tr("XML sichern")}</button>
    </footer>
  </>
  return compact
    ? <dialog className="invoice-panel" aria-label={tr("Rechnungsdaten")} ref={dialog} onClose={onClose}>{content}</dialog>
    : <aside className="invoice-panel" aria-label={tr("Rechnungsdaten")}>{content}</aside>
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
  return <section className="source-preview" aria-label={tr("E-Rechnung")}>
    <div className="source-tabs" role="group" aria-label={tr("Darstellung")}>
      <button aria-pressed={!raw} onClick={()=>setRaw(false)}>{tr("Rechnung")}</button>
      <button aria-pressed={raw} onClick={()=>setRaw(true)}>{tr("XML-Quelltext")}</button>
      {notes.button}
    </div>
    {raw ? children : <div className="reading-area"><section ref={scroll} className="text-preview invoice-preview" tabIndex={0}>
      <article className="invoice-paper" ref={article} onClickCapture={notes.click}>
        <p className="invoice-kind">{[tr("E-Rechnung"),'XML',data.syntax || 'CII',data.profile].filter(Boolean).join(' · ')}</p>
        <h1>{title(data)} {data.number}</h1>
        <div className="invoice-parties">{field(tr("Von"),data.seller)}{field(tr("An"),data.buyer)}</div>
        {field(tr("Ausgestellt am"),invoiceDate(data.issued))}
        {field(tr("Käuferreferenz"),data.buyerReference)}
        {!!data.lines.length && <table>
          <thead><tr><th>{tr("Leistung")}</th><th>{tr("Menge")}</th><th>{tr("Betrag")}</th></tr></thead>
          <tbody>{data.lines.map((line,i)=><tr key={i}>
            <td>{line.name || tr("Position ")+(i+1)}</td>
            <td>{decimal(line.quantity)} {Object.hasOwn(units,line.unit) ? translateLabel(units[line.unit]) : line.unit}</td>
            <td>{money(line.total)}</td>
          </tr>)}</tbody>
        </table>}
        <div className="invoice-totals">
          {field(tr("Netto"),money(data.net))}{field(tr("Steuer"),money(data.tax))}{field(tr("Brutto"),money(data.gross))}
        </div>
        {data.due && <div className="invoice-payable">{field(tr("Zu zahlen"),money(data.due))}</div>}
        {field(tr("Fällig am"),invoiceDate(data.dueDate))}{field(tr("Verwendungszweck"),data.paymentReference)}{field('IBAN',data.iban)}
        <PaymentCode data={data}/>
        <p className="invoice-origin">{tr("Aus der Rechnungs-XML erstellt. Die Angaben wurden nicht geprüft.")}</p>
      </article>
      {notes.actions}
    </section>{notes.panel}</div>}
  </section>
}
