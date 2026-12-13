import { tiffOrientation } from './exif'

export function physicalSize(bytes: Uint8Array, width: number, height: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const size = (x: number, y: number) => x >= 10 && y >= 10 && x <= 30000 && y <= 30000
    ? { width: width * 72 / x, height: height * 72 / y } : undefined
  let jfif
  try {
    if (view.getUint32(0) === 0x89504e47) {
      for (let p = 8; p+12 <= bytes.length; p += view.getUint32(p)+12) {
        const tag = view.getUint32(p+4)
        if (tag === 0x49444154) break
        if (tag === 0x70485973 && view.getUint32(p) === 9 && bytes[p+16] === 1)
          return size(view.getUint32(p+8)*.0254, view.getUint32(p+12)*.0254)
      }
    }
    if (view.getUint16(0) !== 0xffd8) return
    for (let p = 2; p+4 <= bytes.length && bytes[p] === 255; p += 2+view.getUint16(p+2)) {
      if (bytes[p+1] === 0xda) break
      if (bytes[p+1] === 0xe0 && view.getUint32(p+4) === 0x4a464946) {
        const unit = bytes[p+11] === 2 ? 2.54 : bytes[p+11] === 1 ? 1 : 0
        jfif = size(unit*view.getUint16(p+12),unit*view.getUint16(p+14))
      }
      if (bytes[p+1] !== 0xe1 || view.getUint32(p+4) !== 0x45786966) continue
      const start = p+10
      const little = bytes[start] === 73
      const u16 = (i: number) => view.getUint16(i,little)
      const u32 = (i: number) => view.getUint32(i,little)
      const dir = start+u32(start+4)
      let x = 0, y = 0, unit = 2
      for (let i=0; i<u16(dir); i++) {
        const field = dir+2+12*i
        const tag = u16(field)
        if (tag === 296) unit = u16(field+8)
        if (tag === 282 || tag === 283) {
          const pos = start+u32(field+8)
          const res = u32(pos)/u32(pos+4)
          if (tag === 282) x = res
          else y = res
        }
      }
      if (tiffOrientation(bytes,start) >= 5) [x,y] = [y,x]
      const factor = unit === 3 ? 2.54 : unit === 2 ? 1 : 0
      const exif = size(x*factor,y*factor)
      if (exif) return exif
    }
  } catch { /* An incomplete metadata block must not break image import. */ }
  return jfif
}
