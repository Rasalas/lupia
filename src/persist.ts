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
  /** Undo after a direct save can look identical to a pristine import. */
  editedSinceSave?: boolean
}

// Opening a file, scrolling or recognising text never creates a draft.
// Compare to the imported pages rather than counting undo steps (also works
// with sessions saved by older versions and after an undo or a restore).
export function hasEdits(title: string, pages: Page[], sources: Sources, fields: FieldValues = {}) {
  if (!pages.length) return false
  const source = sources[pages[0].sourceId]
  if (!source || source.photo || source.kind === 'blank' || pages.length !== source.pages.length ||
    title !== source.name.replace(/\.[^.]+$/, '') || Object.keys(fields).length) return true
  return pages.some((page,i) => page.sourceId !== source.id || page.index !== i || !!page.correctedText || !!page.rotation || !!page.crop ||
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

export async function loadSessions(): Promise<Session[]> {
  const saved = await run<(Session & {others?: Session[]}) | undefined>('readonly', s => s.get(KEY))
  if (!saved) return []
  const { others = [], ...first } = saved
  return [first,...others].filter(s => s.editedSinceSave || hasEdits(s.title,s.pages,s.sources,s.fields))
}

// Commit the entire set atomically. Keep the legacy first entry readable and
// serialize writes so a slow previous snapshot cannot undo a discard.
let writes: Promise<unknown> = Promise.resolve()
export function saveSessions(sessions: Session[]) {
  const [first,...others] = sessions
  writes = writes.catch(()=>undefined).then(()=> first
    ? run('readwrite', s => s.put({...first,others},KEY))
    : run('readwrite', s => s.delete(KEY)))
  return writes
}

/** Stores only the sources the current pages use; undo history does not survive a reload. */
export function snapshot(title: string, pages: Page[], sources: Sources, fields: FieldValues = {}, ocr: OcrResults = {}, editedSinceSave = false): Session {
  const used: Sources = {}
  const usedFields: FieldValues = {}
  const usedOcr: OcrResults = {}
  for (const p of withPlaced(pages)) {
    used[p.sourceId] = sources[p.sourceId]
    if (fields[p.sourceId]) usedFields[p.sourceId] = fields[p.sourceId]
    const read = ocr[p.sourceId]?.[p.index]
    if (read) (usedOcr[p.sourceId] ??= {})[p.index] = read
  }
  return { editedSinceSave, title, pages, sources: used, fields: usedFields, ocr: usedOcr, savedAt: Date.now() }
}

/** The pages and every page laid onto them, however deep. */
function withPlaced(pages: Page[]): Page[] {
  return pages.flatMap((p) => [p, ...withPlaced((p.annotations ?? []).flatMap((a) => (a.type === 'page' ? [a.page] : [])))])
}
