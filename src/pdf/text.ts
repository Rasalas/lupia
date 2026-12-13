import { ocrStrings, type OcrPage } from '../model/ocr'
import type { Source } from '../model/types'
import { textLines } from './lines'
import { openPdf } from './pdfjs'

const cache = new WeakMap<Source, Map<number, Promise<string[]>>>()

/**
 * The lines of a page in the order pdf.js's TextLayer renders them,
 * so match counts here line up with highlights in the text layer.
 * Recognised text, if there is any, replaces the page's own: one item per line.
 */
export function pageStrings(source: Source, index: number, ocr?: OcrPage): Promise<string[]> {
  if (ocr) return Promise.resolve(ocrStrings(ocr))
  if (source.kind !== 'pdf') return Promise.resolve([])
  let strings = cache.get(source)
  if (!strings) cache.set(source, strings = new Map())
  let result = strings.get(index)
  if (!result) {
    result = (async () => {
      const page = await (await openPdf(source)).getPage(index + 1)
      const { items } = await page.getTextContent()
      return textLines(items, (text) => text).map((line) => line.join(''))
    })()
    result.catch(() => strings.delete(index))
    strings.set(index, result)
  }
  return result
}

export const normalizeQuery = (q: string) => q.trim().toLocaleLowerCase('de')

/** Start/end offsets of case-insensitive matches. Offsets refer to the original line. */
export function matchRanges(text: string, query: string): [number, number][] {
  if (!query) return []
  const hay = text.toLocaleLowerCase('de')
  // Offsets only map back if lowercasing kept the length (true for nearly all scripts).
  if (hay.length !== text.length) return []
  const ranges: [number, number][] = []
  for (let i = hay.indexOf(query); i >= 0; i = hay.indexOf(query, i + query.length)) {
    ranges.push([i, i + query.length])
  }
  return ranges
}

export const countMatches = (items: string[], query: string) =>
  items.reduce((n, s) => n + matchRanges(s, query).length, 0)

export interface Piece {
  item: number
  start: number
  end: number
}

/**
 * Matches in a run of text items that read as one string when joined, each cut into the parts
 * inside the items. Words of recognised lines are items of their own, each with its trailing space.
 */
export function matchPieces(items: string[], query: string): Piece[][] {
  const starts: number[] = []
  let at = 0
  for (const item of items) {
    starts.push(at)
    at += item.length
  }
  return matchRanges(items.join(''), query).map(([from, to]) =>
    items.flatMap((item, i) => {
      const start = Math.max(from, starts[i]) - starts[i]
      const end = Math.min(to, starts[i] + item.length) - starts[i]
      return start < end ? [{ item: i, start, end }] : []
    }),
  )
}
