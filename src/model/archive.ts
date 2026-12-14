import { proxy, wrap, type Remote } from 'comlink'
import ArchiveWorker from 'libarchive.js/dist/worker-bundle.js?worker'
import { tr } from '../locale'

type Entry = { type: string; path: string; size: number }
type Reader = new (ready: () => void) => {
  open(file: File, loaded: () => void): void
  listFiles(): Entry[]
  extractSingleFile(name:string): {fileData:Uint8Array}
}

// Ask libarchive's worker for flat metadata only. Never materialize paths
// as JS object keys and never unpack archive contents onto the filesystem.
async function withArchive<T>(file:File, action:(reader:Remote<InstanceType<Reader>>)=>Promise<T>, signal?:AbortSignal) {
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
      return action(reader)
    }
    return await Promise.race([read(), stopped])
  } finally {
    clearTimeout(timer)
    worker.terminate()
  }
}

export function listArchive(file:File,signal?:AbortSignal){
  return withArchive(file,async reader=>{
    const files=await reader.listFiles()
    if(files.length>3000)throw Error(tr("Die Datei ist für die Vorschau zu groß."))
    return files.filter(e=>e.type==='FILE').map(e=>({name:e.path,size:e.size}))
  },signal)
}

// Extract just the requested comic page, directly into memory.
export function comicPage(file:File,name:string,signal:AbortSignal){
  return withArchive(file,async reader=>{
    const matches=(await reader.listFiles()).filter(e=>e.path===name)
    if(matches.length!==1||matches[0].type!=='FILE'||!(matches[0].size>0&&matches[0].size<=24*1024*1024))throw Error()
    const {fileData}=await reader.extractSingleFile(name)
    if(fileData.length!==matches[0].size)throw Error()
    return fileData
  },signal)
}
