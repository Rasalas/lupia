import type { FieldValues } from './forms'
import type { Page, Sources } from './types'

export interface InvoiceLine {
  name: string
  quantity: string
  unit: string
  total: string
}

export interface Invoice {
  syntax?: 'UBL'
  profile: string
  guideline: string
  number: string
  type: string
  issued: string
  dueDate: string
  seller: string
  buyer: string
  buyerReference: string
  paymentReference: string
  iban: string
  transfer?: { payee: string; bic: string }
  currency: string
  net: string
  tax: string
  gross: string
  due: string
  lines: InvoiceLine[]
}

export type InvoiceFile =
  | { kind: 'invoice'; filename: string; xml: Uint8Array; data: Invoice }
  | { kind: 'unreadable' | 'ambiguous' }

export function containsInvoice(pages: Page[], sources: Sources): boolean {
  return pages.some((page) => sources[page.sourceId].invoice ||
    page.annotations?.some((a) => a.type === 'page' && containsInvoice([a.page], sources)))
}

/** Keeping the original container also preserves XMP, signatures, output intents and related files.
 * Never reattach stale invoice data to an edited page, a different document or a partial selection. */
export function originalInvoice(pages: Page[], sources: Sources, fields?: FieldValues) {
  if (sources[pages[0]?.sourceId]?.invoice) return originalPdf(pages, sources, fields)
}

export function originalPdf(pages: Page[], sources: Sources, fields?: FieldValues) {
  const source = sources[pages[0]?.sourceId]
  if (source?.kind !== 'pdf' || !source.bytes || pages.length !== source.pages.length || Object.keys(fields?.[source.id] ?? {}).length) return
  if (pages.every((page, index) => page.sourceId === source.id && page.index === index &&
    !page.correctedText && !page.rotation && !page.crop && !page.annotations?.length &&
    JSON.stringify(page.bookmarks ?? []) === JSON.stringify(source.bookmarks?.[index] ?? []))) return source.bytes
}
