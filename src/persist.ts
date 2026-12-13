import type { FieldValues } from './model/forms'
import type { OcrResults } from './model/ocr'
import type { Page, Sources } from './model/types'

export interface Session {
  title: string
  pages: Page[]
  sources: Sources
  /** Missing in sessions stored before form support. */
  fields?: FieldValues
  /** Missing in sessions stored before text recognition. */
  ocr?: OcrResults
  savedAt: number
}

// Opening a file, scrolling or recognising text never creates a draft.
// Compare to the imported pages rather than counting undo steps (also works
// with sessions saved by older versions and after an undo or a restore).
export function hasEdits(title: string, pages: Page[], sources: Sources, fields: FieldValues = {}) {
  if (!pages.length) return false
  const source = sources[pages[0].sourceId]
  if (!source || source.kind === 'blank' || pages.length !== source.pages.length ||
    title !== source.name.replace(/\.[^.]+$/, '') || Object.keys(fields).length) return true
  return pages.some((page,i) => page.sourceId !== source.id || page.index !== i || !!page.rotation || !!page.crop ||
    (page.annotations !== source.highlights?.[i] && JSON.stringify(page.annotations ?? []) !== JSON.stringify(source.highlights?.[i] ?? [])) ||
    (page.bookmarks !== source.bookmarks?.[i] && JSON.stringify(page.bookmarks ?? []) !== JSON.stringify(source.bookmarks?.[i] ?? [])))
}

const DB = 'vorschau-web'
const STORE = 'session'
const KEY = 'current'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE))
      req.transaction!.oncomplete = () => resolve(req.result)
      req.transaction!.onabort = () => reject(req.transaction!.error)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

export async function loadSession() {
  const saved = await run<Session | undefined>('readonly', s => s.get(KEY)).catch(() => undefined)
  if (saved && hasEdits(saved.title, saved.pages, saved.sources, saved.fields)) return saved
  if (saved) await clearSession().catch(() => undefined)
}

/** Stores only the sources the current pages use; undo history does not survive a reload. */
export function saveSession(title: string, pages: Page[], sources: Sources, fields: FieldValues = {}, ocr: OcrResults = {}): Promise<unknown> {
  if (localStorage.getItem('recovery') === 'off') return Promise.resolve()
  if (pages.length === 0) return clearSession().catch(() => undefined)
  const used: Sources = {}
  const usedFields: FieldValues = {}
  const usedOcr: OcrResults = {}
  for (const p of withPlaced(pages)) {
    used[p.sourceId] = sources[p.sourceId]
    if (fields[p.sourceId]) usedFields[p.sourceId] = fields[p.sourceId]
    const read = ocr[p.sourceId]?.[p.index]
    if (read) (usedOcr[p.sourceId] ??= {})[p.index] = read
  }
  const session: Session = { title, pages, sources: used, fields: usedFields, ocr: usedOcr, savedAt: Date.now() }
  return run('readwrite', (s) => s.put(session, KEY)).catch(() => undefined)
}

/** The pages and every page laid onto them, however deep. */
function withPlaced(pages: Page[]): Page[] {
  return pages.flatMap((p) => [p, ...withPlaced((p.annotations ?? []).flatMap((a) => (a.type === 'page' ? [a.page] : [])))])
}

export const clearSession = () => run('readwrite', (s) => s.delete(KEY))
