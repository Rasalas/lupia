import init from 'occt-import-js'
import wasm from 'occt-import-js/dist/occt-import-js.wasm?url'

self.onmessage = async ({ data }) => {
  try {
    const occt = await init({ locateFile: () => wasm })
    const result = occt.ReadStepFile(new Uint8Array(data), null)
    if (!result.success || !result.meshes.length) throw Error()
    self.postMessage(result.meshes)
  } catch {
    self.postMessage(null)
  }
}
