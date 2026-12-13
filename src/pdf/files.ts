import { tr } from '../locale'
import { printSize } from '../model/print'
import type { SaveFormat } from '../model/save'
import { imageCopy } from './image-copy'
import { originalInvoice, originalPdf } from '../model/invoice'
import type { Page, Sources } from '../model/types'
import { encryptPdf } from './decrypt'
import { buildPdf, exportImage, type BuildOptions } from './export'

export interface ExportRequest {
  format: SaveFormat
  numbers: number[]
  compress: boolean
  keepText?: boolean
  password?: string
}

interface Output {
  bytes: Uint8Array
  suffix: string
  mime: string
}

export async function exportFiles(
  pages: Page[], sources: Sources, title: string, request: ExportRequest, options: BuildOptions,
  progress: (done: number, total: number) => void,
): Promise<Output> {
  const { numbers, format, password } = request
  if (format !== 'pdf' && format !== 'split' && password !== undefined) throw new Error('Image export does not support password protection')
  if (format === 'pdf' && password === undefined && !request.compress && !options.compress && !options.withoutJbig2 && !options.flatten) {
    const original = (sources[pages[numbers[0] - 1]?.sourceId]?.signed ? originalPdf : originalInvoice)(numbers.map((n) => pages[n - 1]), sources, options.fields)
    if (original) return { bytes: original, suffix: '.pdf', mime: 'application/pdf' }
  }
  const pdf = async (list: Page[], report?: typeof progress) => {
    const data = await buildPdf(list, sources, title, report, { ...options, keepText: request.keepText ?? true })
    return password !== undefined ? encryptPdf(data, password) : data
  }
  if (format === 'pdf') {
    const bytes = await pdf(numbers.map((n) => pages[n - 1]), progress)
    return { bytes, suffix: '.pdf', mime: 'application/pdf' }
  }
  const files: Record<string, Uint8Array> = {}
  for (const [i, n] of numbers.entries()) {
    progress(i, numbers.length)
    const page = pages[n - 1]
    const name = tr("Seite {0}", String(n).padStart(String(pages.length).length, '0'))
    if (format !== 'split') {
      const source = sources[page.sourceId]
      const single = source.kind === 'image' && pages.length === 1
      const direct = single && !page.crop && !page.annotations?.length
      const bytes = direct ? source.bytes! : (await exportImage(page, sources, { ...options, compress: false })).data
      const data = await imageCopy(bytes, direct ? source.mime! : 'image/png', format, printSize(page,source), direct ? page.rotation : 0)
      const ext = format === 'jpeg' ? (/\.(jpe?g|jfif|jpe)$/i.exec(source.name)?.[1] ?? 'jpg') : format
      if (numbers.length === 1) {
        const label = single ? (source.photo ? tr(" – bearbeitet") : '') : ` – ${name}`
        return { bytes: data, suffix: `${label}.${ext}`, mime: 'image/' + format }
      }
      files[`${name}.${ext}`] = data
    } else {
      files[`${name}.pdf`] = await pdf([page])
    }
  }
  progress(numbers.length, numbers.length)
  const { zipSync } = await import('fflate')
  return { bytes: zipSync(files, { level: 0 }), suffix: '.zip', mime: 'application/zip' }
}
