import { tr, language } from '../locale'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CodeTarget } from './CodeTarget'
import { paymentHandler, openPayment, type PaymentHandler } from '../desktop'
import { X, ExternalLink } from 'lucide-react'
import { CopyValue } from './ValueActions'
import { paymentCode } from '../model/payment'
import type { Invoice } from '../model/invoice'

const margin = 4, scale = 6

export function PaymentCode({data}:{data:Invoice}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [handler,setHandler] = useState<PaymentHandler>()
  const [status,setStatus] = useState<'idle'|'opening'|'failed'>('idle')
  const payment = useMemo(()=>paymentCode(data),[data])
  const [image,setImage] = useState<{payment:typeof payment;src:string}>()
  useEffect(()=>{
    if (!payment) return
    let live = true
    void import('qrcode').then(qr=>qr.toDataURL([{mode:'byte',data:payment.bytes}],{
      errorCorrectionLevel:'M',margin,scale,
    })).then(src=>{if (live) setImage({payment,src})}).catch(()=>{})
    return ()=>{live=false}
  },[payment])
  if (!payment) {
    if (data.type!=='380' || data.currency!=='EUR' || !(Number(data.due)>0)) return null
    return <p className="payment-hint">{!data.iban
      ? tr("Kein Zahlungs-QR-Code verfügbar. Die Rechnung enthält keine eindeutige IBAN für eine Überweisung.")
      : tr("Kein Zahlungs-QR-Code verfügbar. Die Angaben für eine SEPA-Überweisung sind unvollständig oder nicht eindeutig.")}</p>
  }
  if (!image || image.payment!==payment) return null
  const showDetails = () => {
    setStatus('idle')
    setHandler(undefined)
    dialog.current?.showModal()
    if (payment.payto) void paymentHandler().then(setHandler)
  }
  const open = async () => {
    if (!handler || !payment.payto || status!=='idle') return
    setStatus('opening')
    try {
      await openPayment(payment.payto,handler)
      dialog.current?.close()
    } catch { setStatus('failed') }
  }
  const account = payment.iban.replace(/(.{4})(?=.)/g,'$1 ')
  const amount = language()==='de' ? payment.amount.replace('.',',') : payment.amount
  const fields = [
    [tr("Empfänger"),payment.payee],
    ['IBAN',payment.iban,account],
    ['BIC',payment.bic],
    [tr("Betrag"),amount,amount+' EUR'],
    [payment.structured ? tr("Zahlungsreferenz") : tr("Verwendungszweck"),payment.reference],
  ]
  return <section className="payment-code" aria-label={tr("SEPA-Überweisung")}>
    <span className="payment-target">
      <img alt={tr("SEPA-QR-Code")} src={image.src} width={176} height={176}
        onLoad={({currentTarget:img})=>img.parentElement?.style.setProperty('--code-inset',100*margin*scale/img.naturalWidth+'%')}/>
      <CodeTarget hint={JSON.stringify(['payment',data.number,payment.bytes])} aria-haspopup="dialog" aria-label={tr("Zahlungsdaten anzeigen und kopieren")}
        title={tr("QR-Code vergrößern und Zahlungsdaten anzeigen")} onClick={showDetails}/>
    </span>
    <div>
      <strong>{tr("Mit der Banking-App scannen")}</strong>
      <p>{payment.payee}</p>
      <p>{account}</p>
      {payment.bic && <p>BIC {payment.bic}</p>}
      <p>{amount} EUR · {payment.reference}</p>
      <small>{tr("Vor der Freigabe Empfänger, IBAN und Betrag mit der Rechnung abgleichen.")}</small>
    </div>
    {createPortal(<dialog className="dialog payment-dialog" ref={dialog} aria-label={tr("Zahlungsdaten")} onClose={e=>e.stopPropagation()}>
      <header><h2>{tr("Zahlungsdaten")}</h2><button className="tool" aria-label={tr("Zahlungsdaten schließen")} onClick={()=>dialog.current?.close()}><X size={17}/></button></header>
      <div>
        <img alt={tr("SEPA-QR-Code zum Scannen")} src={image.src} width={256} height={256}/>
        <dl>{fields.map(([label,value,display])=>value && <div key={label}>
          <dt>{label}</dt><dd>{display || value}</dd>
          <CopyValue label={tr("{0} kopieren", label)} value={value}/>
        </div>)}</dl>
      </div>
      <p>{tr("Aus der Rechnungs-XML übernommen. Bitte vor der Freigabe in der Banking-App mit der Rechnung abgleichen.")}</p>
      {payment.payto && handler && <footer>
        {status==='failed' ? <span role="alert">{tr("Übergabe fehlgeschlagen. Bitte scanne den Code oder kopiere die Felder einzeln.")}</span> :
          <button className="button is-primary" disabled={status==='opening'} onClick={open}
            title={tr("Zahlungsdaten an diese App übergeben")}><ExternalLink size={16}/>{tr("In „")}{handler[1]}{tr("“ öffnen")}</button>}
      </footer>}
    </dialog>,document.body)}
  </section>
}
