import { tr } from '../locale'
import { parseFromTokenizer, selectCover } from 'music-metadata'
import { AbstractRandomAccessTokenizer, EndOfStreamError, type INormalizedReadChunkOptions } from 'strtok3/core'
import { pathOf } from '../desktop'

// Tags may be at either end of the track. Read small ranges on demand and
// reuse them across the many short reads required to parse a single tag.
class TrackReader extends AbstractRandomAccessTokenizer {
  fileInfo: { size: number; path: string; mimeType: string }
  private file: File
  private start = 0
  private cache = new Uint8Array()
  private budget = 16 * 1024 * 1024
  private signal: AbortSignal

  constructor(file: File, size: number, signal: AbortSignal) {
    super({ abortSignal: signal })
    this.file = file
    this.fileInfo = { path: file.name, size, mimeType: file.type }
    this.signal = signal
  }

  protected async readAt(target: Uint8Array, { position, length, mayBeLess }: INormalizedReadChunkOptions) {
    const { size } = this.fileInfo
    const path = pathOf(this.file)
    const count = Math.max(0, Math.min(size - position, length))
    if (count < length && !mayBeLess) throw new EndOfStreamError()
    for (let done = 0; done < count;) {
      this.signal.throwIfAborted()
      const offset = position + done
      if (offset < this.start || offset >= this.start + this.cache.length) {
        const length = Math.min(1024 * 1024, size - offset, Math.max(65536, count - done))
        if (length > this.budget) throw new Error(tr("Metadaten zu groß"))
        this.budget -= length
        const bytes = path
          ? await (await import('@tauri-apps/api/core')).invoke<ArrayBuffer>('read_media_range', { path, offset, length })
          : await new Response(this.file.slice(offset, offset + length).stream()).arrayBuffer()
        this.cache = new Uint8Array(bytes)
        if (!this.cache.length) throw new EndOfStreamError()
        this.start = offset
      }
      const index = offset - this.start
      const part = this.cache.subarray(index, index + count - done)
      target.set(part, done)
      done += part.length
    }
    return count
  }
}

// The browser uses the same File for both the player and its sidebar row.
// Share one bounded read across mounts, without tying it to either element's lifetime.
const metadata = new WeakMap<File, ReturnType<typeof readMetadata>>()
export function audioInfo(file: File, size: number, signal: AbortSignal) {
  signal.throwIfAborted()
  if (pathOf(file)) return readMetadata(file, size, signal)
  const pending = metadata.get(file) ?? readMetadata(file, size, new AbortController().signal)
  metadata.set(file, pending)
  return pending
}

async function readMetadata(file: File, size: number, signal: AbortSignal) {
  signal.throwIfAborted()
  const reader = new TrackReader(file, size, signal)
  try {
    const { common } = await parseFromTokenizer(reader, { skipPostHeaders: true })
    const cover = selectCover(common.picture)
    const art = cover && /^image\/(jpeg|jpg|png|webp|gif|avif)$/i.test(cover.format)
      ? new Blob([cover.data as BlobPart], { type: cover.format }) : undefined
    return { art, title: common.title, artist: common.artist }
  } finally {
    await reader.close()
  }
}
