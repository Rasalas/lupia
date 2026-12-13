import { expect, it } from 'vitest'
import type { Invoice } from './invoice'
import { paymentCode } from './payment'

const invoice:Invoice = {
  profile:'',guideline:'',issued:'',dueDate:'',seller:'Muster',buyer:'',buyerReference:'',
  type:'380',number:'TEST-1',currency:'EUR',iban:'DE36 0000 0000 0000 0000 00',paymentReference:'',
  transfer:{payee:'Müller & Sohn',bic:''},net:'',tax:'',gross:'1000.00',due:'9.7',lines:[],
}
const decode = (data:Invoice)=>new TextDecoder().decode(paymentCode(data)?.bytes)
it('encodes only the outstanding amount, in UTF-8, with no trailing newline',()=>{
  expect(decode(invoice)).toBe('BCD\n002\n1\nSCT\n\nMüller & Sohn\nDE36000000000000000000\nEUR9.70\n\n\nTEST-1')
  expect(decode({...invoice,paymentReference:'RF18 5390 0754 7034'})).toMatch(/\n\nRF18539007547034$/)
})
it('skips ambiguous, unpaid-by-transfer, unsafe or unrepresentable payments',()=>{
  for(const change of [{transfer:undefined},{type:'381'},{due:'0.00'},{due:'-1'},{due:'3.001'},{due:'1000000000'},
    {currency:'USD'},{iban:'DE37000000000000000000'},{paymentReference:'a\nb'},{paymentReference:'RF00539007547034'},
    {paymentReference:'😀'.repeat(140)},{transfer:{payee:'',bic:''}},{transfer:{payee:'x'.repeat(71),bic:''}}]) {
    expect(paymentCode({...invoice,...change})).toBeUndefined()
  }
})

it('encodes payto options separately and preserves structured RF references only in EPC',()=>{
  const data = paymentCode({...invoice,transfer:{payee:'Müller & Sohn',bic:'MARKDEF1100'},paymentReference:'A+B #1 &amount=EUR:42'})
  const url = new URL(data!.payto!)
  expect(url.protocol).toBe('payto:')
  expect(url.host).toBe('iban')
  expect(url.pathname).toBe('/MARKDEF1100/DE36000000000000000000')
  expect(url.searchParams.getAll('amount')).toEqual(['EUR:9.70'])
  expect(url.searchParams.get('receiver-name')).toBe('Müller & Sohn')
  expect(url.searchParams.get('message')).toBe('A+B #1 &amount=EUR:42')
  const structured = paymentCode({...invoice,paymentReference:'RF18 5390 0754 7034'})
  expect(structured?.reference).toBe('RF18539007547034')
  expect(structured?.payto).toBeUndefined()
})
