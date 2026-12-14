/** A short-lived worker keeps a malformed drawing or codec off the UI thread. */
export function decode<T>(worker: Worker, input: unknown, signal?: AbortSignal, timeoutMs = 30000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      worker.terminate()
    }
    const cancel = () => {
      stop()
      reject(Error('Decoder unavailable'))
    }
    const timer = setTimeout(cancel, timeoutMs)
    if (signal?.aborted) return cancel()
    signal?.addEventListener('abort', cancel, { once: true })
    worker.onerror = worker.onmessageerror = cancel
    worker.onmessage = ({ data }) => {
      if (data == null) return cancel()
      stop()
      resolve(data)
    }
    worker.postMessage(input)
  })
}
