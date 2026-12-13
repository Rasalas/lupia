import { decodeCodes } from './decodeCodes'

self.onmessage = async ({ data }: MessageEvent<ImageData>) => {
  try { self.postMessage(await decodeCodes(data)) }
  catch { self.postMessage(null) }
}
