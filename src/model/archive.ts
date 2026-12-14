import { proxy, wrap } from 'comlink'
import ArchiveWorker from 'libarchive.js/dist/worker-bundle.js?worker'
import { tr } from '../locale'

type Entry = { type: string; path: string; size: number }
type Reader = new (ready: () => void) => {
  open(file: File, loaded: () => void): void
  listFiles(): Entry[]
}

// Ask libarchive's worker for flat metadata only. Never materialize paths
// as JS object keys and never unpack archive contents onto the filesystem.
export async function listArchive(file: File, signal?: AbortSignal) {
  const worker = new ArchiveWorker()
  const Reader = wrap<Reader>(worker)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const stopped = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error()), 15000)
      worker.onerror = () => reject(Error())
      signal?.throwIfAborted()
      signal?.addEventListener('abort', () => reject(signal.reason), {once:true})
    })
    function callback() {
      let resolve!: () => void
      const promise = new Promise<void>(done => { resolve = done })
      return { promise, resolve }
    }
    async function read() {
      const ready = callback()
      const reader = await new Reader(proxy(() => ready.resolve()))
      await ready.promise
      const loaded = callback()
      await reader.open(file, proxy(() => loaded.resolve()))
      await loaded.promise
      const files = await reader.listFiles()
      if (files.length > 3000) throw Error(tr("Die Datei ist für die Vorschau zu groß."))
      return files.filter(e => e.type === 'FILE').map(e => ({ name: e.path, size: e.size >>> 0 }))
    }
    return await Promise.race([read(), stopped])
  } finally {
    clearTimeout(timer)
    worker.terminate()
  }
}
