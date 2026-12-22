import type { ImageFormat } from '../model/save'
import type { PageSize } from '../model/types'
import { withPrintSize } from './png'

// Canvas encoders use a default density. Keep the physical dimensions of
// the cropped label without copying camera metadata or an EXIF thumbnail.
function jpegDensity(bytes: Uint8Array, width: number, height: number, size: PageSize) {
  const hasJfif = bytes[2] === 255 && bytes[3] === 224 && String.fromCharCode(...bytes.slice(6,11)) === 'JFIF\0'
  const out = hasJfif ? bytes : new Uint8Array(bytes.length + 18)
  if (!hasJfif) {
    out.set([255,216,255,224,0,16,74,70,73,70,0,1,1])
    out.set(bytes.subarray(2),20)
  }
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
  out[13] = 1
  const dpi = (pixels: number, points: number) => Math.min(65535,Math.max(1,Math.round(pixels * 72 / points)))
  view.setUint16(14,dpi(width,size.width))
  view.setUint16(16,dpi(height,size.height))
  return out
}

export async function imageCopy(bytes: Uint8Array, type: string, format: ImageFormat, size: PageSize, rotation = 0, mirror?: 'horizontal' | 'vertical') {
  const mime = 'image/' + format
  if (type === mime && !rotation && !mirror) return bytes
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart],{ type }))
  const canvas = document.createElement('canvas')
  const [width,height] = rotation % 180 ? [bitmap.height,bitmap.width] : [bitmap.width,bitmap.height]
  try {
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    if (format === 'jpeg') {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0,0,width,height)
    }
    ctx.translate(width/2,height/2)
    if (mirror) ctx.scale(mirror === 'horizontal' ? -1 : 1, mirror === 'vertical' ? -1 : 1)
    ctx.rotate(rotation*Math.PI/180)
    ctx.drawImage(bitmap,-bitmap.width/2,-bitmap.height/2)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve,mime,.95))
    if (blob?.type !== mime) throw new Error('Unsupported image encoder')
    const data = new Uint8Array(await blob.arrayBuffer())
    if (format === 'jpeg') return jpegDensity(data,width,height,size)
    return format === 'png' ? withPrintSize(data,size) : data
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
}
