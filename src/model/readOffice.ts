import { tr } from '../locale'
import type { OfficeContent } from './binaryOffice'

export async function readOffice(file: File, signal?: AbortSignal): Promise<OfficeContent> {
  if (file.size > 64*1024*1024) throw Error(tr("Die Datei ist für die Vorschau zu groß."))
  const worker = new Worker(new URL('./office.worker.ts', import.meta.url), { type: 'module' })
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await new Promise<OfficeContent>((resolve, reject) => {
      timeout = setTimeout(() => reject(Error()), 20000)
      signal?.throwIfAborted()
      signal?.addEventListener('abort', () => reject(signal.reason), {once:true})
      worker.onerror = () => reject(Error())
      worker.onmessage = ({ data }) => {
        if (!data) reject(Error())
        else if (data === 'limit') reject(Error(tr("Die Datei ist für die Vorschau zu groß.")))
        else resolve(data)
      }
      worker.postMessage(file)
    })
  } finally {
    clearTimeout(timeout)
    worker.terminate()
  }
}
