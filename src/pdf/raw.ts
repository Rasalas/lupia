import LibRaw from 'libraw-wasm-nothread'

function rgba(width: number, height: number, channels: number, data: Uint8Array | Uint8ClampedArray) {
  const count = width * height
  if (!(count > 0 && count <= 32_000_000) || ![1,3,4].includes(channels) || data.length !== count*channels) throw Error()
  const pixels = new Uint8ClampedArray(count * 4)
  for (let i=0, j=0; i<data.length; i+=channels, j+=4) {
    pixels[j] = data[i]
    pixels[j+1] = channels === 1 ? data[i] : data[i+1]
    pixels[j+2] = channels === 1 ? data[i] : data[i+2]
    pixels[j+3] = 255
  }
  return new ImageData(pixels, width, height)
}

// LibRaw runs in a dedicated worker and applies the camera orientation and
// white balance. A half-size demosaic keeps typical DSLR previews within budget.
export async function decodeRaw(bytes: Uint8Array<ArrayBuffer>) {
  const raw = new LibRaw()
  const timer = setTimeout(() => raw.dispose(), 30000)
  try {
    await raw.open(bytes, { halfSize:true, useCameraWb:true, outputBps:8, outputColor:1 })
    const info = await raw.metadata()
    const area = (info?.raw_width ?? 0) * (info?.raw_height ?? 0)
    const result = area > 0 && area <= 100_000_000 ? await raw.imageData().catch(()=>undefined) : undefined
    if (result && result.bits === 8 && result.data.BYTES_PER_ELEMENT === 1) {
      return rgba(result.width,result.height,result.colors,new Uint8Array(result.data.buffer,result.data.byteOffset,result.data.byteLength))
    }
    const preview = await raw.thumbnailData()
    if (!preview || preview.width * preview.height > 32_000_000) throw Error()
    if (preview.format === 'jpeg') return new Blob([preview.data as BlobPart],{ type:'image/jpeg' })
    if (preview.format === 'bitmap') return rgba(preview.width,preview.height,3,preview.data)
    throw Error()
  } finally {
    clearTimeout(timer)
    raw.dispose()
  }
}
