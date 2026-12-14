import type { DesignResult } from './design'
import { embeddedPreviews, photoshopThumbnail } from './design-preview'
import { encodePng, fromRgba } from './png'

async function photoshop(bytes: Uint8Array): Promise<DesignResult> {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (header.getUint32(0) !== 0x38425053) throw Error()
  const pixels = header.getUint32(14) * header.getUint32(18)
  if (pixels > 0 && pixels <= 4096 * 4096) {
    try {
      const { readPsd, initializeCanvas } = await import('ag-psd')
      initializeCanvas(() => { throw Error() }, (w, h) => new ImageData(w, h))
      const psd = readPsd(bytes, {
        useImageData:true, skipLayerImageData:true, skipThumbnail:true, skipLinkedFilesData:true,
        imageResourcesWhitelist:['versionInfo'], totalMemoryLimit:192 * 1024 * 1024,
      })
      if (psd.imageData && psd.imageResources?.versionInfo?.hasRealMergedData !== false) {
        const { data, width, height } = psd.imageData
        const rgba = data instanceof Uint16Array ? Uint8ClampedArray.from(data, x => x / 257)
          : data instanceof Float32Array ? Uint8ClampedArray.from(data, x => x * 255) : data
        const preview = await encodePng(fromRgba(rgba, width, height))
        return { kind:'merged', previews:[preview] }
      }
    } catch { /* An unsupported color mode can still carry a Photoshop thumbnail. */ }
  }
  return { kind:'embedded', previews:photoshopThumbnail(bytes) }
}

self.onmessage = async ({ data:file }: MessageEvent<File>) => {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const ext = file.name.split('.').at(-1)!.toLowerCase()
    const result: DesignResult = /^(psd|psdt|psb)$/.test(ext)
      ? await photoshop(bytes) : { kind:'embedded', previews:embeddedPreviews(bytes, ext) }
    self.postMessage(result.previews.length ? result : null)
  } catch {
    self.postMessage(null)
  }
}
