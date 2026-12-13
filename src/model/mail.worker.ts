import { parseMessage } from './mail'

self.onmessage = async ({ data }: MessageEvent<Parameters<typeof parseMessage>[0]>) => {
  try { self.postMessage(await parseMessage(data)) }
  catch { self.postMessage(null) }
}
