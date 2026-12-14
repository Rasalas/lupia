import { decodeOffice, SizeLimit } from './binaryOffice'

// Keep compound-file traversal and decompression off the UI thread.
self.onmessage = async ({ data }: MessageEvent<File>) => {
  try {
    const ext = data.name.split('.').at(-1)!.toLowerCase()
    self.postMessage(await decodeOffice(new Uint8Array(await data.arrayBuffer()), ext))
  } catch (e) {
    self.postMessage(e instanceof SizeLimit ? 'limit' : null)
  }
}
