import { ImportError } from './pdf/errors'
import { tr } from './locale'
import { logReader, type LogSource } from './model/log'
import { type FolderEntry, fileType, imageTypes, isDesign, isNativeArchive, makeFolder, previewTypes, rawTypes } from './model/folder'

// Native integration for the Tauri desktop app. The Tauri packages load on demand, so the web build stays lean.

export const isDesktop = '__TAURI_INTERNALS__' in window
export const combinedPicker = isDesktop && navigator.platform.startsWith('Mac')

// Keep paths out of the web File objects and the recovery database.
const pathsByFile = new WeakMap<File, string>()
export const pathOf = (file: File) => pathsByFile.get(file)
// Files from inside others keep the download marks of the file on disk.
const origins = new WeakMap<File, string>()
export const originOf = (file: File) => pathOf(file) ?? origins.get(file)
export function inheritOrigin(file: File, from: File) {
  const path = originOf(from)
  if (path) origins.set(file, path)
  if (protectedFiles.has(from)) protectedFiles.add(file)
}
/** Decrypted from an archive. Their contents must not end up in drafts or notes. */
export const protectedFiles = new WeakSet<File>()
const basename = (path: string) => path.split(/[\\/]/).at(-1)!

/** Files the OS asked the app to open, as File objects ready for import. */
export async function takeOpenedFiles(): Promise<File[]> {
  const { invoke } = await import('@tauri-apps/api/core')
  return readFiles(await invoke<string[]>('take_opened_files'))
}

export async function chooseFiles(insert = false) {
  if (combinedPicker && !insert) {
    const { invoke } = await import('@tauri-apps/api/core')
    const items = await invoke<[string, boolean][]>('pick_items')
    if (!items.length) return null
    if (!items.some(([, directory]) => directory)) return readFiles(items.map(([path]) => path))
    if (items.length === 1) return folderAt(items[0][0])

    // A mixed selection is a gallery. Defer reads until an item is shown.
    const groups = await Promise.all(items.map(([path, directory]) => directory ? listFolder(path) : [path]))
    return makeFolder(tr("Auswahl"), [...new Set(groups.flat())].map(entryForPath))
  }
  const { open } = await import('@tauri-apps/plugin-dialog')
  const paths = await open({
    multiple: true,
    filters: [{ name: insert ? tr("PDFs und Bilder") : tr("Unterstützte Dateien"), extensions: ['pdf', ...Object.keys(imageTypes), ...(insert ? [] : Object.keys(previewTypes))] }, ...(insert ? [] : [{name:tr("Alle Dateien"),extensions:['*']}])],
  })
  return readFiles(paths ?? [])
}

/** Largest previewable file in MiB, or 0 without a specific limit. */
export function sizeLimit(name: string) {
  return /\.(ttf|otf|woff2?|gpx|kml|geojson|rtf|rtfd|dwg|dxf)$/i.test(name) ? 24
    : /\.(tar|t?gz|t?xz|bz2|tbz2|cbz|cbr|djvu|djv|step|stp|db|sqlite3?|ico|icns|tga|jxl|exr)$/i.test(name) ? 128
    : /\.(ase|aco)$/i.test(name) ? 4 : isDesign(name) || Object.hasOwn(rawTypes, name.split('.').at(-1)!.toLowerCase()) ? 160
    : /\.(doc|xls|ppt|pages|numbers|key|7z|rar|zip)$/i.test(name) ? 64 : 0
}

async function readPath(path: string) {
  path=path.replace(/(\.rtfd)[\\/]+$/i,'$1')
  const { readFile, stat } = await import('@tauri-apps/plugin-fs')
  const name = basename(path)
  const type = fileType(name)
  // Check before IPC copies a potentially huge file into the WebView.
  const limit = isNativeArchive(name) ? 0 : sizeLimit(name)
  if (limit && (await stat(path)).size > limit*1024*1024) throw new ImportError(tr("Die Datei ist für die Vorschau zu groß."))
  // Media, logs and archives stay on disk until their reader requests a part.
  const stream = isNativeArchive(name) || type === 'application/octet-stream' || /^(video|audio)\//.test(type) || /\.log$/i.test(name)
  const parts: BlobPart[] = []
  if (/\.rtfd$/i.test(name) && (await stat(path)).isDirectory) {
    const { invoke } = await import('@tauri-apps/api/core')
    parts.push(await invoke<ArrayBuffer>('read_rtfd',{path}))
  } else if (!stream && type.startsWith('text/')) {
    const { invoke } = await import('@tauri-apps/api/core')
    parts.push(await invoke<ArrayBuffer>('read_text_preview', { path }))
  } else if (type && !stream) parts.push(await readFile(path))
  const file = new File(parts, name, { type })
  pathsByFile.set(file, path)
  return file
}

export async function openLog(file: File) {
  return logReader(await openBytes(file))
}

export async function openBytes(file: File): Promise<LogSource> {
  const path = pathOf(file)
  if (!path) return {
    size:file.size, read:async (start,end)=>new Uint8Array(await file.slice(start,end).arrayBuffer()),
  }
  const { stat } = await import('@tauri-apps/plugin-fs')
  const { invoke } = await import('@tauri-apps/api/core')
  return {
    size:(await stat(path)).size,
    read:async (offset,end)=>new Uint8Array(await invoke<ArrayBuffer>('read_text_preview', {
      path, offset, length:end-offset,
    })),
  }
}

function readFiles(paths: string[]) {
  return Promise.all(paths.map(readPath))
}

export const entryForPath = (path: string) => ({ path, name: basename(path), load: () => readPath(path) })

async function listFolder(path: string) {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<string[]>('list_folder', { path })
}

async function folderAt(path: string, selected?: string) {
  const paths = await listFolder(path)
  const folderName = basename(selected ? path.slice(0, -selected.length - 1) : path)
  const folder = makeFolder(folderName, paths.map(entryForPath), selected)
  if (folder && !selected) folder.directoryPath = path
  return folder
}

export async function folderFor(file: File) {
  const path = pathsByFile.get(file)
  if (path) return folderAt(path, file.name)
}

export async function chooseFolder() {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const path = await open({ directory: true, multiple: false })
  return path ? folderAt(path) : null
}

/** Calls `handler` whenever the OS hands the running app more files (macOS "Open with"). */
export async function onFilesOpened(handler: () => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event')
  return listen('files-opened', handler)
}

export class CopyNameTaken extends Error {}

/** Asks where to save; returns false if the user cancelled. */
export async function saveWithDialog(bytes: Uint8Array, name: string, newFile = false): Promise<boolean> {
  const { save } = await import('@tauri-apps/plugin-dialog')
  const { writeFile } = await import('@tauri-apps/plugin-fs')
  const ext = /\.([a-z0-9]{1,16})$/i.exec(name)?.[1].toLowerCase()
  const path = await save({ defaultPath: name, filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined })
  if (!path) return false
  // Exclusive creation protects the input even through aliases and hard links.
  try {
    await writeFile(path, bytes, { createNew: newFile })
  } catch (error) {
    if (newFile && /os error (17|80|183)\b|already exists|file exists/i.test(String(error))) throw new CopyNameTaken()
    throw error
  }
  return true
}

export async function printDocument(bytes: Uint8Array, name: string) {
  if (navigator.platform.startsWith('Mac')) {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('print_pdf', bytes)
    return
  }
  // Other desktops still delegate the confirmed PDF to the system viewer.
  const { tempDir, join } = await import('@tauri-apps/api/path')
  const { writeFile } = await import('@tauri-apps/plugin-fs')
  const { openPath } = await import('@tauri-apps/plugin-opener')
  const path = await join(await tempDir(), crypto.randomUUID() + '-' + name.replace(/[\\/:*?"<>|]/g, '_'))
  await writeFile(path, bytes)
  await openPath(path)
}

export async function openExternal(url: string) {
  const { openUrl } = await import('@tauri-apps/plugin-opener')
  await openUrl(url)
}

export type PaymentHandler = [id:string, name:string]

export async function paymentHandler(): Promise<PaymentHandler | undefined> {
  if (!isDesktop) return
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    return await invoke<PaymentHandler | null>('payto_handler') ?? undefined
  } catch { return undefined }
}

export async function openPayment(url:string, handler:PaymentHandler) {
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke<void>('open_payto',{url,handler})
}

export async function thumbnailFile(entry: FolderEntry) {
  const type = fileType(entry.name)
  if (!entry.path || !/^(application|image)\//.test(type)) return entry.load()
  const { invoke } = await import('@tauri-apps/api/core')
  const bytes = await invoke<ArrayBuffer>('thumbnail_bytes', { path: entry.path })
  return new File([bytes], entry.name, { type })
}

export async function mediaSource(file: File) {
  const path = pathsByFile.get(file)
  if (!path) return { url: URL.createObjectURL(file), size: file.size }
  const { convertFileSrc, invoke } = await import('@tauri-apps/api/core')
  const size = await invoke<number>('allow_media', { path })
  return { url: convertFileSrc(path), size }
}

export async function dismissPreview() {
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('dismiss_preview')
}

export async function copyPng(png:Promise<Blob>) {
  if (isDesktop && navigator.platform.startsWith('Mac')) {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('copy_png',new Uint8Array(await (await png).arrayBuffer()))
  } else {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png':png })])
  }
}

export async function download(bytes: Uint8Array, name: string, type = 'application/pdf', newFile = false) {
  if (isDesktop) {
    return saveWithDialog(bytes, name, newFile)
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return true
}

export type RecentItem = [path:string,directory:boolean]

export async function pinnedItems(toggle?:string) {
  const {invoke}=await import('@tauri-apps/api/core')
  return invoke<RecentItem[]>('pinned_items',{toggle:toggle??null})
}

export async function recentItems() {
  const {invoke} = await import('@tauri-apps/api/core')
  return invoke<RecentItem[]>('recent_items')
}

export async function rememberRecent(path:string) {
  const {invoke} = await import('@tauri-apps/api/core')
  return invoke<void>('remember_recent',{path})
}

export async function forgetRecent(path?:string) {
  const {invoke} = await import('@tauri-apps/api/core')
  return invoke<RecentItem[]>('forget_recent',{path:path ?? null})
}

export async function reopenRecent([path,directory]:RecentItem) {
  const {invoke} = await import('@tauri-apps/api/core')
  await invoke('reopen_recent',{path,directory})
  return directory ? folderAt(path) : readPath(path)
}

export async function fileDigest(file: File) {
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function replaceDocument(path: string, digest: string, bytes: Uint8Array) {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<string>('replace_document', bytes, {headers: {path: encodeURIComponent(path), digest}})
}

export async function printQueues(): Promise<string[]> {
  if (!isDesktop || !/Mac|Linux/.test(navigator.platform)) return []
  const {invoke} = await import('@tauri-apps/api/core')
  return invoke<string[]>('print_queues')
}

export async function printerOptions(printer: string) {
  const {invoke} = await import('@tauri-apps/api/core')
  return invoke<import('./model/printers').Capabilities>('printer_options', { printer })
}

export async function printDirect(bytes: Uint8Array, job: import('./model/printers').DirectJob) {
  const {invoke} = await import('@tauri-apps/api/core')
  await invoke('print_direct',bytes,{headers:{
    printer:encodeURIComponent(job.printer), copies:String(job.copies), options:JSON.stringify(job.options),
  }})
}

// Called directly from the confirmation click, including Safari's window.open.
export async function systemPrint(bytes: Uint8Array, title: string) {
  if (isDesktop) return printDocument(bytes, title + '.pdf')
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type:'application/pdf' }))
  if (/^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent)) {
    if (!open(url,'_blank')) { URL.revokeObjectURL(url); throw new Error('popup') }
    setTimeout(()=>URL.revokeObjectURL(url),60_000)
    return
  }
  const frame = document.createElement('iframe')
  frame.className='print-frame'
  frame.src=url
  frame.onload=()=>{
    try { frame.contentWindow!.focus(); frame.contentWindow!.print() }
    catch { open(url,'_blank') }
    setTimeout(()=>{frame.remove();URL.revokeObjectURL(url)},60_000)
  }
  document.body.append(frame)
}

/** Materialize only bounded inputs required by a local decoder. */
export async function decoderFile(file:File, maxMiB:number, signal:AbortSignal) {
  const source=await openBytes(file)
  if(source.size>maxMiB*1024*1024)throw new ImportError(tr("Die Datei ist für die Vorschau zu groß."))
  if(!pathOf(file))return file
  const parts:BlobPart[]=[]
  for(let offset=0;offset<source.size;offset+=2*1024*1024){
    signal.throwIfAborted()
    const end=Math.min(source.size,offset+2*1024*1024)
    const bytes=await source.read(offset,end)
    if(bytes.length!==end-offset)throw Error()
    parts.push(bytes as BlobPart)
  }
  return new File(parts,file.name,{type:file.type})
}

let asking = false
/** On desktop the dialog plugin replaces `window.confirm` with a promise, which always counts as a yes. */
export async function confirmed(question: string): Promise<boolean> {
  if (!isDesktop) return window.confirm(question)
  if (asking) return false
  asking = true
  try {
    const { confirm } = await import('@tauri-apps/plugin-dialog')
    return await confirm(question, { title: 'Lupia', kind: 'warning', okLabel: 'OK', cancelLabel: tr('Abbrechen') })
  } catch {
    return false
  } finally {
    asking = false
  }
}
