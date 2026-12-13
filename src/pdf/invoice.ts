import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFString, type PDFDocument } from 'pdf-lib'
import { unzlibSync } from 'fflate'
import type { Invoice, InvoiceFile } from '../model/invoice'

// Walk only direct children. A line item can have the same elements as the
// document header. Namespace prefixes vary between invoice generators.
function child(node: Element | undefined, ...names: string[]) {
  return node && Array.from(node.children).find((el) => names.includes(el.localName))
}
const value = (node: Element | undefined) => node?.textContent?.trim() ?? ''
const field = (node: Element | undefined, name: string) => value(child(node, name))
const date = (node: Element | undefined) => field(node, 'DateTimeString').replace(/^(\d{4})(\d\d)(\d\d)$/, '$3.$2.$1')

// Only offer a transfer when the invoice specifies a single credit transfer
// account and the payable amount agrees with the declared currency.
function single(node: Element | undefined, name: string) {
  const values = Array.from(node?.children ?? []).filter(e=>e.localName===name)
  return values.length === 1 ? values[0] : undefined
}

function profile(id: string) {
  if (/xrechnung/i.test(id)) return 'XRechnung'
  const suffix = id.split(':').at(-1)?.toLowerCase()
  if (suffix === 'en16931') return 'EN 16931'
  if (suffix === 'basicwl' || suffix === 'basic-wl') return 'BASIC WL'
  if (suffix && ['minimum', 'basic', 'comfort', 'extended'].includes(suffix)) return suffix.toUpperCase()
  if (/^urn:cen.eu:en16931:2017$/i.test(id)) return 'EN 16931'
  return ''
}

function ubl(root: Element): Invoice | undefined {
  const credit = root.localName === 'CreditNote'
  if ((!credit && root.localName !== 'Invoice') ||
    root.namespaceURI !== 'urn:oasis:names:specification:ubl:schema:xsd:' + root.localName + '-2' || !field(root, 'ID')) return
  const guideline = field(root, 'CustomizationID')
  const money = child(root, 'LegalMonetaryTotal')
  const payment = single(root, 'PaymentMeans')
  const account = single(payment, 'PayeeFinancialAccount')
  const payee = child(root,'PayeeParty')
  const due = single(money,'PayableAmount')
  const iso = (s: string) => s.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$3.$2.$1')
  const party = (name: string) => {
    const node = child(child(root, name), 'Party')
    return field(child(node, 'PartyLegalEntity'), 'RegistrationName') || field(child(node, 'PartyName'), 'Name')
  }
  const lines = Array.from(root.children).filter((el) => el.localName === (credit ? 'CreditNoteLine' : 'InvoiceLine')).map((line) => {
    const qty = child(line, 'InvoicedQuantity', 'CreditedQuantity')
    return { name: field(child(line, 'Item'), 'Name'), quantity: value(qty), unit: qty?.getAttribute('unitCode') ?? '', total: field(line, 'LineExtensionAmount') }
  })
  const currency = field(root, 'DocumentCurrencyCode')
  const taxes = Array.from(root.children).filter((el) => el.localName === 'TaxTotal').map((el) => child(el, 'TaxAmount'))
  return {
    syntax: 'UBL', guideline, profile: profile(guideline), number: field(root, 'ID'), type: credit ? '381' : field(root, 'InvoiceTypeCode'),
    issued: iso(field(root, 'IssueDate')), dueDate: iso(field(root, 'DueDate') || field(payment, 'PaymentDueDate')),
    seller: party('AccountingSupplierParty'), buyer: party('AccountingCustomerParty'), buyerReference: field(root, 'BuyerReference'),
    paymentReference: field(payment, 'PaymentID'), iban: value(single(account,'ID')),
    transfer: account && due && single(root,'LegalMonetaryTotal') && single(root,'DocumentCurrencyCode') &&
      ['30','58'].includes(value(single(payment,'PaymentMeansCode'))) && !child(payment,'PaymentMandate') &&
      (due.getAttribute('currencyID') ?? currency) === currency ? {
        payee: field(account,'Name') || (payee ? field(child(payee,'PartyName'),'Name') : party('AccountingSupplierParty')),
        bic: field(child(account,'FinancialInstitutionBranch'),'ID'),
      } : undefined,
    currency, net: field(money, 'TaxExclusiveAmount'), tax: value(taxes.find((el) => el?.getAttribute('currencyID') === currency) ?? taxes[0]),
    gross: field(money, 'TaxInclusiveAmount'), due: field(money, 'PayableAmount'), lines,
  }
}

export function parseInvoice(xml: Uint8Array): Invoice | undefined {
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(xml)
  if (/<!DOCTYPE|<!ENTITY/i.test(raw)) return
  const root = new DOMParser().parseFromString(raw, 'application/xml').documentElement
  if (root.localName === 'Invoice' || root.localName === 'CreditNote') return ubl(root)
  const legacy = root.localName === 'CrossIndustryDocument' && root.namespaceURI === 'urn:ferd:CrossIndustryDocument:invoice:1p0'
  if (!legacy && (root.localName !== 'CrossIndustryInvoice' || !/^urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:\d+$/.test(root.namespaceURI ?? ''))) return
  const context = child(root, 'ExchangedDocumentContext', 'SpecifiedExchangedDocumentContext')
  const guideline = field(child(context, 'GuidelineSpecifiedDocumentContextParameter'), 'ID')
  const header = child(root, 'ExchangedDocument', 'HeaderExchangedDocument')
  const transaction = child(root, 'SupplyChainTradeTransaction', 'SpecifiedSupplyChainTradeTransaction')
  if (!header || !transaction || !field(header, 'ID')) return
  const agreement = child(transaction, 'ApplicableHeaderTradeAgreement', 'ApplicableSupplyChainTradeAgreement')
  const settlement = child(transaction, 'ApplicableHeaderTradeSettlement', 'ApplicableSupplyChainTradeSettlement')
  const totals = child(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation', 'SpecifiedTradeSettlementMonetarySummation')
  const currency = field(settlement, 'InvoiceCurrencyCode')
  const taxes = Array.from(totals?.children ?? []).filter((el) => el.localName === 'TaxTotalAmount')
  const tax = taxes.find((el) => el.getAttribute('currencyID') === currency) ?? taxes.find((el) => !el.hasAttribute('currencyID'))
  const terms = child(settlement, 'SpecifiedTradePaymentTerms')
  const means = single(settlement, 'SpecifiedTradeSettlementPaymentMeans')
  const account = single(means,'PayeePartyCreditorFinancialAccount')
  const due = single(totals,'DuePayableAmount')
  const payee = child(settlement,'PayeeTradeParty')
  const lines = Array.from(transaction.children).filter((el) => el.localName === 'IncludedSupplyChainTradeLineItem').map((line) => {
    const quantity = child(child(line, 'SpecifiedLineTradeDelivery', 'SpecifiedSupplyChainTradeDelivery'), 'BilledQuantity')
    const amounts = child(line, 'SpecifiedLineTradeSettlement', 'SpecifiedSupplyChainTradeSettlement')
    const sum = child(amounts, 'SpecifiedTradeSettlementLineMonetarySummation', 'SpecifiedTradeSettlementMonetarySummation')
    return {
      name: field(child(line, 'SpecifiedTradeProduct'), 'Name'),
      quantity: value(quantity),
      unit: quantity?.getAttribute('unitCode') ?? '',
      total: field(sum, 'LineTotalAmount'),
    }
  })
  return {
    guideline, profile: profile(guideline), number: field(header, 'ID'), type: field(header, 'TypeCode'),
    issued: date(child(header, 'IssueDateTime')), dueDate: date(child(terms, 'DueDateDateTime')),
    seller: field(child(agreement, 'SellerTradeParty'), 'Name'), buyer: field(child(agreement, 'BuyerTradeParty'), 'Name'),
    buyerReference: field(agreement, 'BuyerReference'), paymentReference: field(settlement, 'PaymentReference'),
    iban: value(single(account,'IBANID')),
    transfer: account && due && single(settlement,'InvoiceCurrencyCode') &&
      single(transaction,settlement!.localName) && single(settlement,totals!.localName) &&
      ['30','58'].includes(value(single(means,'TypeCode'))) && !field(terms,'DirectDebitMandateID') &&
      (due.getAttribute('currencyID') ?? currency) === currency ? {
        payee: field(account,'AccountName') || field(payee ?? child(agreement,'SellerTradeParty'),'Name'),
        bic: field(child(means,'PayeeSpecifiedCreditorFinancialInstitution'),'BICID'),
      } : undefined,
    currency, net: field(totals, 'TaxBasisTotalAmount'), tax: value(tax),
    gross: field(totals, 'GrandTotalAmount'), due: field(totals, 'DuePayableAmount'), lines,
  }
}

const limit = 8 * 1024 * 1024
const name = PDFName.of
const decode = (obj: unknown) => obj instanceof PDFHexString || obj instanceof PDFString ? obj.decodeText() : ''

/** Collect catalog-associated files and the EmbeddedFiles name tree, deduplicating
 * the same stream referenced by both. Skip unrelated (possibly large) payloads. */
function attachments(doc: PDFDocument) {
  const files = new Map<PDFRawStream, string>()
  const add = (spec: unknown, fallback = '') => {
    if (!(spec instanceof PDFDict)) return
    const filename = (decode(spec.lookup(name('UF'))) || decode(spec.lookup(name('F'))) || fallback).split(/[\\/]/).at(-1)!
    if (!/\.xml$/i.test(filename)) return
    const ef = spec.lookupMaybe(name('EF'), PDFDict)
    const stream = ef?.lookup(name('UF')) ?? ef?.lookup(name('F'))
    if (stream instanceof PDFRawStream) files.set(stream, filename)
  }
  const associated = (dict: PDFDict) => {
    const af = dict.lookupMaybe(name('AF'), PDFArray)
    if (af) for (let i = 0; i < af.size(); i++) add(af.lookup(i))
  }
  associated(doc.catalog)
  for (const page of doc.getPages()) associated(page.node)
  const tree = doc.catalog.lookupMaybe(name('Names'), PDFDict)?.lookupMaybe(name('EmbeddedFiles'), PDFDict)
  const pending = [tree]
  const seen = new Set<PDFDict>()
  while (pending.length) {
    const node = pending.pop()
    if (!node || seen.has(node)) continue
    seen.add(node)
    const names = node.lookupMaybe(name('Names'), PDFArray)
    if (names) for (let i = 0; i + 1 < names.size(); i += 2) add(names.lookup(i + 1), decode(names.lookup(i)))
    const kids = node.lookupMaybe(name('Kids'), PDFArray)
    if (kids) for (let i = 0; i < kids.size(); i++) pending.push(kids.lookupMaybe(i, PDFDict))
  }
  return files
}

function payload(stream: PDFRawStream) {
  const filter = stream.dict.lookup(name('Filter'))
  const data = stream.getContents()
  if (!data.length || data.length > limit) return
  if (!filter) return data.slice()
  const codec = filter instanceof PDFArray && filter.size() === 1 ? filter.lookup(0) : filter
  if (codec !== name('FlateDecode')) return
  const xml = unzlibSync(data, { out: new Uint8Array(limit + 1) })
  if (xml.length <= limit) return xml.slice()
}

export function readInvoice(doc: PDFDocument): InvoiceFile | undefined {
  let found: InvoiceFile | undefined
  for (const [stream, filename] of attachments(doc)) {
    const expected = /^(factur-x|zugferd-invoice|xrechnung)\.xml$/i.test(filename)
    try {
      const xml = payload(stream)
      const data = xml && parseInvoice(xml)
      if (xml && data) {
        if (found) return { kind: 'ambiguous' }
        found = { kind: 'invoice', filename, xml, data }
        continue
      }
    } catch {
      // Invalid attachments never block the regular PDF viewer.
    }
    if (expected) {
      if (found) return { kind: 'ambiguous' }
      found = { kind: 'unreadable' }
    }
  }
  return found
}

/** copyPages normally leaves the catalog behind, but a page or file annotation
 * may reference the very same XML. Disconnect associated files on a private copy. */
export function removeInvoiceAttachments(doc: PDFDocument) {
  const streams = attachments(doc)
  const isAttachment = (obj: unknown) => obj instanceof PDFRawStream && streams.has(obj)
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue
    obj.delete(name('AF'))
    const ef = obj.lookupMaybe(name('EF'), PDFDict)
    if (ef && (isAttachment(ef.lookup(name('F'))) || isAttachment(ef.lookup(name('UF'))))) {
      obj.delete(name('EF'))
    }
  }
  for (const page of doc.getPages()) {
    const annots = page.node.Annots()
    if (!annots) continue
    for (let i = annots.size() - 1; i >= 0; i--) {
      if (annots.lookupMaybe(i, PDFDict)?.lookup(name('Subtype')) === name('FileAttachment')) annots.remove(i)
    }
  }
}
