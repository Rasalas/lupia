import { unzipSync } from 'fflate'

const limit = 32 * 1024 * 1024
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

// The thumbnail image resource remains usable even when the composite is
// too large to decode or was omitted when Photoshop saved the document.
export function photoshopThumbnail(bytes: Uint8Array) {
  const v = view(bytes)
  if (bytes.length < 34) return []
  let pos = 30 + v.getUint32(26)
  if (pos + 4 > bytes.length) return []
  const end = pos + 4 + v.getUint32(pos)
  if (end > bytes.length) return []
  for (pos += 4; pos + 12 <= end && v.getUint32(pos) === 0x3842494d;) {
    const id = v.getUint16(pos + 4)
    pos += 6 + ((bytes[pos + 6] + 2) & ~1) // even-padded Pascal string
    if (pos + 4 > end) break
    const size = v.getUint32(pos)
    pos += 4
    if (pos + size > end) break
    if (id === 1036 && size > 28 && size < limit && v.getUint32(pos) === 1) {
      return [bytes.slice(pos + 28, pos + size)]
    }
    pos += size + (size & 1)
  }
  return []
}

function affinity(bytes: Uint8Array) {
  const v = view(bytes)
  if (v.getUint32(0) !== 0x00ff4b41) return []
  // Affinity appends updated records on save. Prefer the last complete PNG.
  for (let i = bytes.lastIndexOf(0x89, bytes.length - 32); i > 0; i = bytes.lastIndexOf(0x89, i - 1)) {
    if (v.getUint32(i) !== 0x89504e47 || v.getUint32(i + 4) !== 0x0d0a1a0a ||
        v.getUint32(i + 12) !== 0x49484452) continue
    for (let p = i + 8; p + 12 <= bytes.length && p - i < limit;) {
      const length = v.getUint32(p)
      if (!length && v.getUint32(p + 4) === 0x49454e44) return [bytes.slice(i, p + 12)]
      p += 12 + length
    }
  }
  return []
}

// Read only explicitly tagged XMP previews. Arbitrary images found inside
// design files can be hidden assets or artwork from previous edits.
function xmp(bytes: Uint8Array) {
  const images: Uint8Array[] = []
  let budget = limit
  const decoder = new TextDecoder('latin1')
  // XMP can encode the same property as an element or as an RDF attribute.
  for (let pos = bytes.indexOf(120); pos >= 0 && images.length < 32; pos = bytes.indexOf(120, pos + 1)) {
    if (bytes[pos + 3] !== 71) continue
    const name = decoder.decode(bytes.subarray(pos, pos + 13))
    if (name !== 'xmpGImg:image' && name !== 'xapGImg:image') continue
    const element = bytes[pos-1] === 60 && bytes[pos+13] === 62
    const quote = bytes[pos+14]
    if (!element && !(bytes[pos+13] === 61 && (quote === 34 || quote === 39))) continue
    const start = pos + (element ? 14 : 15)
    const end = bytes.indexOf(element ? 60 : quote, start)
    if (end < 0 || (budget -= end - pos) < 0) break
    const data = decoder.decode(bytes.subarray(start, end)).replace(/&#(?:x0?[ad]|10|13);/gi, '')
    try {
      const decoded = atob(data)
      if (decoded) images.push(Uint8Array.from(decoded, c => c.charCodeAt(0)))
    } catch { /* Continue to the next page if an XMP record was truncated. */ }
    pos = end
  }
  return images
}

function archive(bytes: Uint8Array, ext: string) {
  const corel = ext === 'cdr' || ext === 'cdt'
  const candidates = corel ? ['previews/thumbnail.png','previews/thumbnail.bmp','previews/thumbnail.jpg','metadata/thumbnails/thumbnail.bmp']
    : ext === 'idml' ? ['meta-inf/thumbnail.jpg','meta-inf/thumbnail.png','meta-inf/metadata.xml']
    : ext === 'xd' ? ['preview.png','previews/preview.png','previews/thumbnail.png','thumbnail.png']
    : ['mergedimage.png','preview.png','thumbnails/thumbnail.png']
  const page = /^(?:previews|metadata\/thumbnails)\/page\d+\.(png|jpe?g|bmp)$/
  let budget = limit, count = 0, entries = 0
  const files = unzipSync(bytes, {filter: ({ name, originalSize }) => {
    if (++entries > 10000) throw Error()
    const key = name.toLowerCase()
    if (!candidates.includes(key) && !(corel && page.test(key))) return false
    if (!originalSize || originalSize > budget || count >= 36) return false
    budget -= originalSize
    count++
    return true
  }})
  const entriesByName = new Map(Object.entries(files).map(([name, data]) => [name.toLowerCase(), data]))
  const pages = [...entriesByName.keys()].filter(name => page.test(name))
    .sort((a,b) => a.localeCompare(b, 'en', { numeric:true }))
  if (pages.length) return pages.map(name => entriesByName.get(name)!)
  for (const name of candidates) {
    const data = entriesByName.get(name)
    if (data) return name.endsWith('.xml') ? xmp(data) : [data]
  }
  return []
}

function corelRiff(bytes: Uint8Array) {
  const v = view(bytes)
  if (v.getUint32(0) !== 0x52494646 || v.getUint32(8) >>> 8 !== 0x434452) return []
  for (let pos = 12; pos + 8 <= bytes.length;) {
    const size = v.getUint32(pos + 4, true)
    const end = pos + 8 + size
    if (end > bytes.length) break
    if (v.getUint32(pos) === 0x44495350 && size >= 44 && size <= limit && v.getUint32(pos + 8, true) === 8) {
      // DISP contains CF_DIB. Reconstruct the missing 14-byte BMP file header.
      const start = pos + 12
      const header = v.getUint32(start, true)
      const depth = v.getUint16(start + 14, true)
      const palette = v.getUint32(start + 32, true) || (depth <= 8 ? 2 ** depth : 0)
      const masks = header === 40 && v.getUint32(start + 16, true) === 3 ? 12 : 0
      const offset = 14 + header + masks + palette * 4
      const bmp = new Uint8Array(14 + end - start)
      if (header < 40 || offset >= bmp.length) return []
      bmp.set([66,77])
      view(bmp).setUint32(2, bmp.length, true)
      view(bmp).setUint32(10, offset, true)
      bmp.set(bytes.subarray(start, end), 14)
      return [bmp]
    }
    pos = end + (size & 1)
  }
  return []
}

export function embeddedPreviews(bytes: Uint8Array, ext: string): Uint8Array[] {
  if (bytes.length < 32) return []
  if (ext.startsWith('af')) return affinity(bytes)
  if (bytes[0] === 80 && bytes[1] === 75) return archive(bytes, ext)
  if (ext === 'cdr' || ext === 'cdt') return corelRiff(bytes)
  const v = view(bytes)
  // Binary EPS can contain a TIFF preview. Never evaluate PostScript.
  if (v.getUint32(0) === 0xc5d0d3c6) {
    const pos = v.getUint32(20, true), size = v.getUint32(24, true)
    if (pos >= 30 && size > 0 && size <= limit && pos + size <= bytes.length) return [bytes.slice(pos, pos + size)]
  }
  return xmp(bytes)
}
