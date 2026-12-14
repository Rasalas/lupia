import { Buffer } from 'buffer'
const limit = 64 * 1024 * 1024
async function expand(file: File) {
  if (file.size > limit) throw Error()
  const header = new Uint8Array(await file.slice(0, 6).arrayBuffer())
  if (header[0] === 66 && header[1] === 90 && header[2] === 104) {
    Object.assign(globalThis, { Buffer })
    const { default: bzip } = await import('seek-bzip')
    const data = new Uint8Array(limit)
    let pos = 0
    bzip.decode(
      new Uint8Array(await file.arrayBuffer()),
      {
        writeByte(b: number) {
          if (pos >= limit) throw Error()
          data[pos++] = b
        },
      },
      true,
    )
    return data.slice(0, pos)
  }
  const stream =
    header[0] === 253
      ? new (await import('xz-decompress')).XzReadableStream(file.stream())
      : file.stream().pipeThrough(new DecompressionStream('gzip'))
  const reader = stream.getReader()
  const chunks: BlobPart[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if ((total += value.length) > limit) throw Error()
    chunks.push(value as BlobPart)
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}
self.onmessage = ({ data }) =>
  void expand(data)
    .then((bytes) => self.postMessage(bytes))
    .catch(() => self.postMessage(null))
