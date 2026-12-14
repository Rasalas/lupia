import { fileTypeFromBuffer } from 'file-type'
import type { LogSource } from './log'

export function hexRows(bytes: Uint8Array, start: number) {
  const rows: string[] = []
  for (let i = 0; i < bytes.length; i += 16) {
    const row = bytes.subarray(i, i + 16)
    const hex = Array.from(row, (b) => b.toString(16).padStart(2, '0'))
      .join(' ')
      .padEnd(47)
    const ascii = Array.from(row, (b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '·')).join('')
    rows.push((i + start).toString(16).padStart(8, '0') + '   ' + hex + '   ' + ascii)
  }
  return rows.join('\n')
}

function thumbnail(bytes: Uint8Array) {
  // Keep speculative thumbnail decoding limited to complete, modest PNG/JPEG images.
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = 0; i + 32 < bytes.length; i++) {
    if (
      bytes[i] === 137 &&
      v.getUint32(i) === 0x89504e47 &&
      v.getUint32(i + 4) === 0x0d0a1a0a &&
      v.getUint32(i + 16) * v.getUint32(i + 20) <= 4_000_000
    ) {
      for (let pos = i + 8; pos + 12 <= bytes.length; ) {
        const len = v.getUint32(pos)
        if (!len && v.getUint32(pos + 4) === 0x49454e44)
          return new Blob([bytes.slice(i, pos + 12)], { type: 'image/png' })
        pos += len + 12
      }
    }
    if (bytes[i] === 255 && bytes[i + 1] === 216 && bytes[i + 2] === 255) {
      let valid = false
      for (let p = i + 2; p + 10 < bytes.length && bytes[p] === 255; ) {
        if ([192, 193, 194].includes(bytes[p + 1])) {
          valid = v.getUint16(p + 5) * v.getUint16(p + 7) <= 4_000_000
          break
        }
        p += 2 + v.getUint16(p + 2)
      }
      if (valid)
        for (let j = i + 3; j < bytes.length; j++)
          if (bytes[j - 1] === 255 && bytes[j] === 217)
            return new Blob([bytes.slice(i, j + 1)], { type: 'image/jpeg' })
    }
  }
}

export async function inspectBinary(source: LogSource) {
  const { size, read } = source
  const head = await read(0, Math.min(size, 1024 * 1024))
  const end = size > head.length ? await read(Math.max(0, size - 1024 * 1024), size) : head
  const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const detected = await fileTypeFromBuffer(head).catch(() => undefined)
  let format = detected?.ext.toUpperCase(),
    signature: boolean | undefined
  const v = view(head),
    tail = view(end)
  if (head.length >= 64 && v.getUint16(0) === 0x4d5a) {
    const pe = v.getUint32(60, true)
    if (pe + 26 < head.length && v.getUint32(pe) === 0x50450000) {
      const magic = v.getUint16(pe + 24, true)
      const dir = pe + 24 + (magic === 523 ? 112 : 96) + 32
      format = magic === 523 ? 'Windows PE32+' : 'Windows PE32'
      if (dir + 8 <= head.length && dir + 8 <= pe + 24 + v.getUint16(pe + 20, true)) {
        const start = v.getUint32(dir, true),
          length = v.getUint32(dir + 4, true)
        signature = !!start && length >= 8 && start + length <= size
      }
    }
  } else if (end.length >= 512 && tail.getUint32(end.length - 512) === 0x6b6f6c79) {
    format = 'DMG · UDIF'
    const dir = end.length - 512 + 296
    const start = tail.getBigUint64(dir),
      length = tail.getBigUint64(dir + 8)
    signature = start > 0n && length > 0n && start + length <= BigInt(size)
  } else if (head.length >= 4 && v.getUint32(0) === 0x504b0304) {
    const directory = new TextDecoder('latin1').decode(end)
    if (directory.includes('AndroidManifest.xml')) {
      format = 'Android APK'
      signature = /META-INF\/.+?\.(RSA|DSA|EC)\b/i.test(directory) || directory.includes('APK Sig Block 42')
    }
  }
  return { format, signature, preview: thumbnail(head) ?? (head !== end ? thumbnail(end) : undefined) }
}
