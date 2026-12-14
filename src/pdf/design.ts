export type DesignResult = { kind: 'merged' | 'embedded'; previews: Uint8Array[] }

// Each import owns its worker, including the decoder's allocations. Limit
// concurrent thumbnail decodes as well as the time spent on a single file.
let queue = Promise.resolve()
export function decodeDesign(file: File): Promise<DesignResult> {
  const result = queue.then(async () => {
    const worker = new Worker(new URL('./design.worker.ts', import.meta.url), { type: 'module' })
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await new Promise<DesignResult>((resolve, reject) => {
        timer = setTimeout(() => reject(Error('Preview timeout')), 20000)
        worker.onerror = worker.onmessageerror = () => reject(Error('Preview worker failed'))
        worker.onmessage = ({ data }) => data ? resolve(data) : reject(Error('No preview'))
        worker.postMessage(file)
      })
    } finally {
      clearTimeout(timer)
      worker.terminate()
    }
  })
  queue = result.then(() => {}, () => {})
  return result
}
