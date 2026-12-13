import type { OcrPage, OcrResults } from '../model/ocr'
import type { Page, Source, Sources } from '../model/types'
import type { Job } from './recognize'

// Keep only recognition results in this window. Neither the file nor its name
// belongs in the cache. A PDF's own fingerprint can survive an incremental edit.
const digests = new WeakMap<Source, Promise<string | undefined>>()
const reused = new WeakSet<OcrPage>()
export const fromCache = (page: OcrPage) => reused.has(page)

async function digest(source: Source) {
  if (!source.bytes || source.encrypted || !globalThis.crypto?.subtle) return
  let pending = digests.get(source)
  if (!pending) {
    pending = crypto.subtle.digest('SHA-256', source.bytes as BufferSource)
      .then(hash => Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join(''))
      .catch(() => undefined)
    digests.set(source, pending)
  }
  return pending
}

export class RecognitionCache {
  private entries = new Map<string, { page: OcrPage; cost: number; length: number }>()
  private total = 0

  private readonly limit: number
  private readonly budget: number

  constructor(limit = 128, budget = 12 * 1024 * 1024) {
    this.limit = limit
    this.budget = budget
  }

  clear() {
    this.entries.clear()
    this.total = 0
  }

  async key({ source, index, rotation }: Job) {
    const hash = await digest(source)
    const { width, height } = source.pages[index]
    return hash && [hash, source.kind, index, rotation, width, height].join(':')
  }

  private remove(key: string) {
    this.total -= this.entries.get(key)?.cost ?? 0
    this.entries.delete(key)
  }

  put(key: string, page: OcrPage, length: number) {
    // Budget for the boxes as well as the actual text on dense pages.
    let cost = 128
    for (const line of page.lines) {
      cost += 96
      for (const word of line.words) cost += 128 + word.text.length * 2
    }
    if (cost > this.budget) return
    this.remove(key)
    this.entries.set(key, { page, cost, length })
    this.total += cost
    while (this.entries.size > this.limit || this.total > this.budget) this.remove(this.entries.keys().next().value!)
  }

  async restore(pages: Page[], sources: Sources): Promise<OcrResults> {
    const results: OcrResults = {}
    if (!this.entries.size) return results
    const lengths = new Set(Array.from(this.entries.values(), entry => entry.length))
    for (const { sourceId, index, rotation } of pages) {
      const source = sources[sourceId]
      if (!source.bytes || !lengths.has(source.bytes.length) || results[sourceId]?.[index]) continue
      const key = await this.key({ source, index, rotation })
      if (!key) continue
      const hit = this.entries.get(key)
      if (!hit) continue
      this.entries.delete(key)
      this.entries.set(key, hit)
      const page = { ...hit.page }
      reused.add(page)
      const document = results[sourceId] ??= {}
      document[index] = page
    }
    return results
  }
}

export const recognitionCache = new RecognitionCache()
