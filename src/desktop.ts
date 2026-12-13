import { type FolderEntry, fileType, imageTypes, makeFolder, previewTypes } from './model/folder'

// Native integration for the Tauri desktop app. The Tauri packages load on demand, so the web build stays lean.

export const isDesktop = '__TAURI_INTERNALS__' in window
export const combinedPicker = isDesktop && navigator.platform.startsWith('Mac')

// Keep paths out of the web File objects and the recovery database.
const pathsByFile = new WeakMap<File, string>()
export const pathOf = (file: File) => pathsByFile.get(file)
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
    return makeFolder('Auswahl', [...new Set(groups.flat())].map(entryForPath))
  }
  const { open } = await import('@tauri-apps/plugin-dialog')
  const paths = await open({
    multiple: true,
    filters: [{ name: insert ? 'PDFs und Bilder' : 'Unterstützte Dateien', extensions: ['pdf', ...Object.keys(imageTypes), ...(insert ? [] : Object.keys(previewTypes))] }],
  })
  return readFiles(paths ?? [])
}

async function readPath(path: string) {
  const { readFile } = await import('@tauri-apps/plugin-fs')
  const name = basename(path)
  const type = fileType(name)
  // Large videos stay on disk. mediaSource grants the player access to just this file.
  const stream = /^(video|audio)\//.test(type)
  const parts: BlobPart[] = []
  if (type.startsWith('text/')) {
    const { invoke } = await import('@tauri-apps/api/core')
    parts.push(await invoke<ArrayBuffer>('read_text_preview', { path }))
  } else if (type && !stream) parts.push(await readFile(path))
  const file = new File(parts, name, { type })
  pathsByFile.set(file, path)
  return file
}

function readFiles(paths: string[]) {
  return Promise.all(paths.map(readPath))
}

const entryForPath = (path: string) => ({ path, name: basename(path), load: () => readPath(path) })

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

/** Asks where to save; returns false if the user cancelled. */
export async function saveWithDialog(bytes: Uint8Array, name: string): Promise<boolean> {
  const { save } = await import('@tauri-apps/plugin-dialog')
  const { writeFile } = await import('@tauri-apps/plugin-fs')
  const ext = /\.([a-z0-9]{1,16})$/i.exec(name)?.[1].toLowerCase()
  const path = await save({ defaultPath: name, filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined })
  if (!path) return false
  await writeFile(path, bytes)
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

export async function download(bytes: Uint8Array, name: string, type = 'application/pdf') {
  if (isDesktop) {
    return saveWithDialog(bytes, name)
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
