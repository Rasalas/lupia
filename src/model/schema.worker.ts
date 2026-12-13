import { sqlSchema } from './schema'

self.onmessage = ({ data }: MessageEvent<string>) => {
  try { self.postMessage(sqlSchema(data)) } catch { self.postMessage([]) }
}
