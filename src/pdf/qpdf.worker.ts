import wasmUrl from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url'
import { decrypt, encrypt, type DecryptResult } from './qpdf'

self.onmessage = async ({ data }: MessageEvent<{ bytes: Uint8Array; passwords: Uint8Array[] } | { bytes: Uint8Array; encrypt: Uint8Array }>) => {
  let result: DecryptResult
  try {
    result = 'encrypt' in data ? await encrypt(wasmUrl, data.bytes, data.encrypt) : await decrypt(wasmUrl, data.bytes, data.passwords)
  } catch {
    result = { error: 'failed' }
  }
  self.postMessage(result, { transfer: 'bytes' in result ? [result.bytes.buffer] : [] })
}
