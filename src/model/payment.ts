import { isSEPACountry, isValidBIC, isValidIBAN } from 'ibantools'
import type { Invoice } from './invoice'

// EPC069-12 v3.1, SCT payload 002. BIC may be omitted within the EEA.
const eea = new Set('AT BE BG HR CY CZ DE DK EE ES FI FR GR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SI SK'.split(' '))

function validRF(ref: string) {
  let remainder = 0
  for (const c of ref.slice(4)+ref.slice(0,4)) {
    const n = parseInt(c,36)
    remainder = (remainder * (n<10 ? 10 : 100) + n) % 97
  }
  return remainder===1
}

export function paymentCode(data: Invoice) {
  if (!data.transfer || data.currency !== 'EUR' || data.type !== '380') return
  const {payee} = data.transfer
  const bic = data.transfer.bic.toUpperCase()
  const iban = data.iban.replace(/ /g,'').toUpperCase()
  const country = iban.slice(0,2)
  if (!isSEPACountry(country) || !isValidIBAN(iban,{allowQRIBAN:false})) return
  if (bic ? !isValidBIC(bic) : !eea.has(country)) return
  const parts = /^(\d{1,9})(?:\.(\d{1,2})0*)?$/.exec(data.due)
  if (!parts) return
  const amount = Number(parts[1])+'.'+(parts[2] || '').padEnd(2,'0')
  if (amount==='0.00') return
  const reference = data.paymentReference || data.number
  if (!payee || [...payee].length>70 || !reference || [...reference].length>140 ||
    /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(payee+reference)) return
  const rf = data.paymentReference.replace(/ /g,'').toUpperCase()
  const structured = /^RF\d{2}[A-Z0-9]{1,21}$/.test(rf)
  if (structured && !validRF(rf)) return
  const fields = ['BCD','002','1','SCT',bic,payee,iban,'EUR'+amount,'']
  if (structured) fields.push(rf)
  else fields.push('',reference)
  const bytes = new TextEncoder().encode(fields.join('\n'))
  if (bytes.length>331) return
  // RFC 8905 §7.3 maps message to unstructured remittance information.
  // Never downgrade a structured creditor reference to a free-text message.
  const path = bic ? bic+'/'+iban : iban
  const payto = structured ? undefined : 'payto://iban/'+path+'?amount=EUR:'+amount+
    '&receiver-name='+encodeURIComponent(payee)+'&message='+encodeURIComponent(reference)
  return {bytes,payee,iban,bic,reference:structured ? rf : reference,structured,amount,payto}
}
