import { proxy, wrap, type Remote } from 'comlink'
import ArchiveWorker from 'libarchive.js/dist/worker-bundle.js?worker'
import { tr } from '../locale'

type Entry = { type: string; path: string; size: number }
type Reader = new (ready: () => void) => {
  open(file: File, loaded: () => void): void
  listFiles(): Entry[]
  extractSingleFile(name:string): {fileData:Uint8Array}
  usePassword(password:string): void
  extractFiles(): (Entry & {fileData?:Uint8Array})[]
}

// Ask libarchive's worker for flat metadata only. Never materialize paths
// as JS object keys and never unpack archive contents onto the filesystem.
async function withArchive<T>(file:File, action:(reader:Remote<InstanceType<Reader>>)=>Promise<T>, signal?:AbortSignal, timeoutMs=15000, password?:string) {
  const worker = new ArchiveWorker()
  const Reader = wrap<Reader>(worker)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const stopped = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error()), timeoutMs)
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
      if(password!==undefined)await reader.usePassword(password)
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

/** Every entry in archive order, including folders and links. */
export function listEntries(file:File,signal?:AbortSignal){
  return withArchive(file,async reader=>(await reader.listFiles()).map(({type,path,size})=>({type,path,size})),signal)
}

// Extract just the requested entry, directly into memory.
export function extractEntry(file:File,name:string,limit:number,signal?:AbortSignal,password?:string){
  return withArchive(file,async reader=>{
    const matches=(await reader.listFiles()).filter(e=>e.path===name)
    if(matches.length!==1||matches[0].type!=='FILE'||matches[0].size>limit)throw Error()
    if(!matches[0].size)return new Uint8Array()
    const {fileData}=await reader.extractSingleFile(name)
    if(fileData.length!==matches[0].size)throw Error()
    return fileData
  },signal,undefined,password)
}

export async function comicPage(file:File,name:string,signal:AbortSignal){
  const page=await extractEntry(file,name,24*1024*1024,signal)
  if(!page.length)throw Error()
  return page
}

/** All files up to a total size, or just one. Links and special files are only counted. */
export function extractAll(file:File,limit:number,name:string|undefined,signal:AbortSignal){
  return withArchive(file,async reader=>{
    const list=await reader.listFiles()
    if(list.reduce((sum,e)=>sum+e.size,0)>limit)throw 'large'
    const all=name===undefined
      ? await reader.extractFiles()
      : [{...list.find(e=>e.path===name)!,fileData:(await reader.extractSingleFile(name)).fileData}]
    const entries:{path:string;data:Uint8Array}[]=[]
    let skipped=0
    for(const {type,path,size,fileData} of all){
      if(type==='DIR')entries.push({path:path.replace(/\/?$/,'/'),data:new Uint8Array()})
      else if(type!=='FILE')skipped++
      else if(!fileData||fileData.length!==size)throw Error()
      else entries.push({path,data:fileData})
    }
    return {entries,skipped}
  },signal,120000)
}
