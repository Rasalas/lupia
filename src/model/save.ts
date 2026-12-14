import { tr } from '../locale'
import { fileType } from './folder'
import type { State } from '../state'
import type { Page, Source } from './types'

export type ImageFormat = 'jpeg' | 'png' | 'webp'
export type SaveFormat = ImageFormat | 'pdf' | 'split'

let supportsWebp: boolean | undefined
export function originalFormat(source: Source): SaveFormat | undefined {
  if (source.designPreview) return
  if (source.kind === 'pdf' && !source.slideFormat) return 'pdf'
  if (source.kind !== 'image') return
  // The working copy is usually PNG, even if the user opened a JPEG.
  switch (fileType(source.name)) {
    case 'image/png': return 'png'
    case 'image/jpeg': return 'jpeg'
    case 'image/webp': {
      if (supportsWebp === undefined) {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 1
        supportsWebp = canvas.toDataURL('image/webp').startsWith('data:image/webp;')
      }
      return supportsWebp ? 'webp' : undefined
    }
  }
}

export function saveName(title: string, suffix: string, extension: string) {
  if (suffix || !/^\.[a-z]+$/i.test(extension)) return title + suffix + extension
  return title + tr(" – Kopie") + extension
}

/** A session-only link to the bytes actually opened. Never persist the path. */
export interface DiskVersion {
  path: string
  digest: string
  sourceId: string
  pageId: string
  title: string
  pages: Page[]
  fields: State['fields']
  saved?: boolean
}

export function diskMatches(state: State) {
  const { disk, title, history, fields } = state
  return disk && disk.title === title && disk.pages === history.present &&
    (disk.fields === fields || JSON.stringify(disk.fields) === JSON.stringify(fields))
}

export function directFormat(state: State, path: string | undefined, redacted: boolean) {
  const { disk, sources, history: { present: pages } } = state
  if (!disk || disk.path !== path || !pages.length || state.title !== disk.title || redacted) return
  const source = sources[disk.sourceId]
  if (!source || source.signed || source.encrypted || source.copyOnly || source.invoice) return
  const format = originalFormat(source)
  if (format === 'pdf') return pages.every(p => p.sourceId === source.id) ? format : undefined
  // A photo adjustment creates a new source but retains the original page.
  const page = pages[0]
  if (pages.length !== 1 || page.correctedText || page.id !== disk.pageId || sources[page.sourceId]?.copyOnly ||
      page.annotations?.some(a => a.type === 'highlight' && a.note)) return
  return format
}
