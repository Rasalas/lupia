import { strFromU8, unzipSync, Zip, ZipPassThrough } from 'fflate'
import { download, inheritOrigin, isDesktop, openBytes, originOf, pathOf, protectedFiles, sizeLimit } from '../desktop'
import { tr } from '../locale'
import { ImportError } from '../pdf/errors'
import type { ImportOptions } from '../pdf/import'
import { extractAll, extractEntry, listEntries } from './archive'
import { decode } from './decoder'
import { baseName, fileType, isNativeArchive } from './folder'
import { recentPasswords, rememberPassword } from './passwords'

/** `index` is the position in the archive, since names need not be unique. */
export type ArchiveRow = { index: number; name: string; size: number | null }
export type Listing = { rows: ArchiveRow[]; clipped: boolean; excerpt?: string }

/** `done` closes the prompt once the password works. */
export type Access = Pick<ImportOptions, 'passwords' | 'askPassword'> & { done?: () => void }

const MiB = 1024 * 1024
const tooLarge = () => new ImportError(tr('Die Datei ist für die Vorschau zu groß.'))
const extension = (name: string) => name.split('.').at(-1)!.toLowerCase()
/** Mac metadata that Finder and tar store beside the actual files. */
const junk = (name: string) => name.startsWith('__MACOSX/') || /(^|\/)(\._[^/]*|\.DS_Store)$/.test(name)

// The desktop app reads from disk, without loading the archive into the web view.
const native = (file: File) => (isNativeArchive(file.name) ? pathOf(file) : undefined)

function failure(error: unknown) {
  if (error instanceof ImportError || (error instanceof DOMException && error.name === 'AbortError')) return error
  const messages: Record<string, string> = {
    encrypted: tr('Das Archiv ist mit einem Passwort geschützt.'),
    locked: tr('Diese Verschlüsselung kann Lupia hier nicht öffnen.'),
    unsupported: tr('Dieses Archiv verwendet ein nicht unterstütztes Verfahren.'),
    unsafe: tr('Das Archiv enthält unzulässige Pfade und wurde nicht entpackt.'),
    space: tr('Am Zielort ist nicht genug Speicherplatz frei.'),
    denied: tr('Auf den gewählten Ort kann nicht zugegriffen werden.'),
    empty: tr('Das Archiv enthält keine Dateien.'),
    large: tr('Die Datei ist für die Vorschau zu groß.'),
  }
  return new ImportError(
    typeof error === 'string' && Object.hasOwn(messages, error)
      ? messages[error]
      : tr('Das Archiv ist beschädigt oder kann nicht gelesen werden.'),
  )
}

/** Finder writes UTF-8 names without setting the matching flag, so fflate returns single bytes. */
export function zipName(name: string) {
  if (!/[\x80-\xff]/.test(name) || /[^\0-\xff]/.test(name)) return name
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(name, (c) => c.charCodeAt(0)))
  } catch {
    return name
  }
}

// One prompt per opened archive. Remembered passwords stay in the memory of this window.
const unlocked = new WeakMap<File, string>()

/** Binds a password to the archive itself, not to its name. The end of a ZIP or 7z describes its contents. */
async function fingerprint(file: File) {
  const source = await openBytes(file)
  const parts = [
    String(source.size),
    await source.read(0, Math.min(MiB, source.size)),
    await source.read(Math.max(0, source.size - MiB), source.size),
  ]
  const hash = await crypto.subtle.digest('SHA-256', await new Blob(parts as BlobPart[]).arrayBuffer())
  return 'archive:' + Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function withPassword<T>(
  file: File,
  { passwords, askPassword, done }: Access,
  run: (password?: string) => Promise<T>,
): Promise<T> {
  let password = unlocked.get(file)
  let key: string | undefined
  let remember = false
  let asked = false
  let candidates: string[] = []
  for (;;) {
    try {
      const result = await run(password)
      if (password !== undefined) unlocked.set(file, password)
      if (key && remember) rememberPassword(passwords, key, password!)
      if (asked) done?.()
      return result
    } catch (error) {
      if (error !== 'encrypted') {
        if (asked) done?.()
        throw error
      }
      if (key === undefined) {
        key = (passwords && (await fingerprint(file).catch(() => ''))) ?? ''
        const known = passwords?.get(key)
        candidates = [...new Set([...(known === undefined ? [] : [known]), ...recentPasswords(passwords)])].filter(
          (candidate) => candidate !== password,
        )
      }
      // Passwords remembered for other files come first, silently.
      if (candidates.length) {
        password = candidates.shift()
        remember = true
        continue
      }
      if (!askPassword) throw error
      passwords?.delete(key)
      const answer = await askPassword({ name: file.name, wrong: asked, canRemember: !!key })
      if (!answer) throw new DOMException('', 'AbortError')
      ;({ password, remember } = answer)
      asked = true
    }
  }
}

/** Positions of encrypted entries. fflate cannot tell and returns their raw bytes. */
function encryptedEntries(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const found = new Set<number>()
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) return found
  let at = view.getUint32(end + 16, true)
  for (let i = 0; at + 46 <= end && view.getUint32(at, true) === 0x02014b50; i++) {
    if (view.getUint16(at + 8, true) & 1) found.add(i)
    at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return found
}

async function zipBytes(file: File) {
  if (file.size > 64 * MiB) throw tooLarge()
  return new Uint8Array(await file.arrayBuffer())
}

export async function listZip(file: File): Promise<Listing> {
  const rows: ArchiveRow[] = []
  let index = 0
  let clipped = false
  unzipSync(await zipBytes(file), {
    filter: ({ name, originalSize }) => {
      const row = { index: index++, name: zipName(name), size: originalSize }
      if (/[\\/]$/.test(name) || junk(row.name)) return false
      if (rows.length < 3000) rows.push(row)
      else clipped = true
      return false
    },
  })
  return { rows, clipped }
}

// Expanding is the slow part, so keep the result while its archive is open.
const expanded = new WeakMap<File, Promise<File>>()
function expand(file: File) {
  let result = expanded.get(file)
  if (!result) {
    const name = file.name.replace(/\.t(gz|xz|bz2)$/i, '.tar.$1').replace(/\.[^.]+$/, '')
    const worker = new Worker(new URL('./compressed.worker.ts', import.meta.url), { type: 'module' })
    result = decode<Uint8Array>(worker, file).then((bytes) => {
      const tar = /\.tar$/i.test(name) || strFromU8(bytes.subarray(257, 262), true) === 'ustar'
      return new File([bytes as BlobPart], tar ? 'contents.tar' : name)
    })
    result.catch(() => expanded.delete(file))
    expanded.set(file, result)
  }
  return result
}
const isCompressed = (file: File) => /^(gz|tgz|xz|txz|bz2|tbz2)$/.test(extension(file.name))

async function list(file: File, signal?: AbortSignal, password?: string): Promise<Listing> {
  const path = native(file)
  if (path) {
    const { invoke } = await import('@tauri-apps/api/core')
    const [rows, clipped, excerpt] = await invoke<[[number, string, number | null][], boolean, string | null]>(
      'archive_list',
      { path, password },
    )
    return { rows: rows.map(([index, name, size]) => ({ index, name, size })), clipped, excerpt: excerpt ?? undefined }
  }
  if (extension(file.name) === 'zip') return listZip(file)
  if (file.size > 64 * MiB) throw tooLarge()
  let input = file
  if (isCompressed(file)) {
    input = await expand(file)
    if (input.name !== 'contents.tar') {
      const text = new TextDecoder().decode(await input.slice(0, 256 * 1024).arrayBuffer())
      return {
        rows: [{ index: 0, name: input.name, size: input.size }],
        clipped: false,
        excerpt: /[\0\uFFFD]/.test(text) ? undefined : text,
      }
    }
  }
  const rows = (await listEntries(input, signal))
    .map((entry, index) => ({ ...entry, index }))
    .filter((entry) => entry.type === 'FILE' && !junk(entry.path))
    .map(({ index, path, size }) => ({ index, name: path, size }))
  return { rows: rows.slice(0, 3000), clipped: rows.length > 3000 }
}

export const listArchiveFile = (file: File, access: Access, signal?: AbortSignal) =>
  withPassword(file, access, (password) => list(file, signal, password)).catch((error) => {
    throw failure(error)
  })

const isLocked = (error: unknown) => /passphrase|encrypt/i.test(String(error))

async function read(file: File, row: ArchiveRow, limit: number, password?: string): Promise<BlobPart> {
  if ((row.size ?? 0) > limit) throw tooLarge()
  const path = native(file)
  if (path) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<ArrayBuffer>('archive_entry', { path, index: row.index, password })
  }
  if (extension(file.name) === 'zip') {
    const data = await zipBytes(file)
    if (encryptedEntries(data).has(row.index)) {
      if (password === undefined) throw 'encrypted'
      return (await extractEntry(file, row.name, limit, undefined, password).catch((error) => {
        // A wrong password can also pass the quick check and fail the checksum.
        throw isLocked(error) || /crc|checksum|truncated|decompress|inflat/i.test(String(error)) ? 'encrypted' : error
      })) as BlobPart
    }
    let index = 0
    const [bytes] = Object.values(
      unzipSync(data, { filter: ({ originalSize }) => index++ === row.index && originalSize <= limit }),
    )
    if (!bytes) throw Error()
    return bytes as BlobPart
  }
  let input = file
  if (isCompressed(file)) {
    input = await expand(file)
    if (input.name !== 'contents.tar') return input
  }
  return (await extractEntry(input, row.name, limit).catch((error) => {
    // libarchive has no decryption for RAR and 7z.
    throw isLocked(error) ? 'locked' : error
  })) as BlobPart
}

/** One entry as a file, held in memory. */
export async function readArchiveEntry(file: File, row: ArchiveRow, access: Access = {}) {
  const name = baseName(row.name)
  const limit = (sizeLimit(name) || 256) * MiB
  const data = await withPassword(file, access, (password) => read(file, row, limit, password)).catch((error) => {
    throw failure(error)
  })
  const result = new File([data], name, { type: fileType(name) })
  if (result.size > limit) throw tooLarge()
  if (unlocked.has(file)) protectedFiles.add(result)
  inheritOrigin(result, file)
  return result
}

/** RAR has no safe native decoder. Its sandboxed contents travel as an uncompressed ZIP. */
async function repack(file: File, row: ArchiveRow | undefined, signal: AbortSignal) {
  const { entries, skipped } = await extractAll(file, 512 * MiB, row?.name, signal).catch((error) => {
    throw isLocked(error) ? 'locked' : error
  })
  const chunks: BlobPart[] = []
  const zip = new Zip((error, data) => {
    if (error) throw error
    chunks.push(data as BlobPart)
  })
  for (const { path, data } of entries) {
    const entry = new ZipPassThrough(path)
    zip.add(entry)
    entry.push(data, true)
  }
  zip.end()
  return { bytes: new Uint8Array(await new Blob(chunks).arrayBuffer()), skipped }
}

/** Unpack everything or one entry. Resolves to nothing if cancelled or handed to the browser. */
export async function unpackArchive(
  file: File,
  row: ArchiveRow | undefined,
  access: Access,
  signal: AbortSignal,
  onProgress: (part: number) => void,
) {
  if (!isDesktop) {
    if (!row) return
    const entry = await readArchiveEntry(file, row, access)
    await download(new Uint8Array(await entry.arrayBuffer()), entry.name, 'application/octet-stream')
    return
  }
  const { invoke } = await import('@tauri-apps/api/core')
  const { listen } = await import('@tauri-apps/api/event')
  const cancel = () => void invoke('cancel_unpacking')
  const stop = await listen<number>('unpack-progress', ({ payload }) => onProgress(payload))
  try {
    let bytes = new Uint8Array()
    let name = file.name
    let index = row?.index
    let skipped = 0
    if (extension(name) === 'rar') {
      ;({ bytes, skipped } = await repack(file, row, signal))
      name = name.replace(/\.rar$/i, '.zip')
      if (row) index = 0
    } else if (!native(file)) bytes = new Uint8Array(await file.arrayBuffer())
    signal.throwIfAborted()
    signal.addEventListener('abort', cancel, { once: true })
    const headers: Record<string, string> = { name: encodeURIComponent(name) }
    const origin = originOf(file)
    if (origin) headers.path = encodeURIComponent(origin)
    if (index !== undefined) headers.index = String(index)
    // Check first, so that the prompt comes before the choice of a folder.
    await withPassword(file, access, async (password) => {
      if (password !== undefined) headers.password = encodeURIComponent(password)
      await invoke('unpack_archive', bytes, { headers: { ...headers, check: '1' } })
    })
    signal.throwIfAborted()
    const result = await invoke<[string, number] | null>('unpack_archive', bytes, { headers })
    return result ? { path: result[0], skipped: result[1] + skipped } : undefined
  } catch (error) {
    if (signal.aborted || error === 'cancelled') return
    if (error instanceof DOMException && error.name === 'AbortError') return
    throw failure(error)
  } finally {
    stop()
    signal.removeEventListener('abort', cancel)
  }
}
