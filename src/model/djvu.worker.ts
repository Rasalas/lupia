import init, { WasmDocument } from 'djvu-rs'

let doc: WasmDocument | undefined
self.onmessage = async ({ data }) => {
  try {
    if (data.file) {
      await init()
      doc = WasmDocument.from_bytes(new Uint8Array(await data.file.arrayBuffer()))
      self.postMessage({ count: doc.page_count() })
      return
    }
    const page = doc!.page(data.index)
    try {
      const dpi = Math.max(
        1,
        Math.min(180, Math.floor((2400 * 100) / Math.max(page.width_at(100), page.height_at(100)))),
      )
      const w = page.width_at(dpi),
        h = page.height_at(dpi)
      if (!w || !h || w * h > 12_000_000) throw Error()
      const pixels = page.render(dpi)
      self.postMessage({ index: data.index, w, h, pixels, text: page.text() })
    } finally {
      page.free()
    }
  } catch {
    self.postMessage(null)
  }
}
