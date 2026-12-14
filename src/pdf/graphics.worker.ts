import { encodePng, fromRgba } from './png'

function dimensions(w: number, h: number) {
  if (!(w > 0 && h > 0 && w * h <= 32_000_000 && Math.max(w, h) <= 16384)) throw Error()
}
function icon(bytes: Uint8Array, mac: boolean) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (mac) {
    if (view.getUint32(0) !== 0x69636e73) throw Error()
    let best: Uint8Array | undefined,
      area = 0
    for (let i = 8; i + 8 <= bytes.length; ) {
      const n = view.getUint32(i + 4)
      if (n < 8 || n > bytes.length - i) break
      if (n >= 32 && view.getUint32(i + 8) === 0x89504e47) {
        const pixels = view.getUint32(i + 24) * view.getUint32(i + 28)
        if (pixels > area && pixels <= 16_777_216) {
          area = pixels
          best = bytes.slice(i + 8, i + n)
        }
      }
      i += n
    }
    if (!best) throw Error()
    return best
  }
  if (view.getUint32(0) !== 256) throw Error()
  const count = view.getUint16(4, true)
  let best = 0,
    score = 0
  for (let i = 6; i < 6 + 16 * count; i += 16) {
    const value = (bytes[i] || 256) * (bytes[i + 1] || 256) * 100 + view.getUint16(i + 6, true)
    if (value > score) {
      best = i
      score = value
    }
  }
  const pos = view.getUint32(best + 12, true),
    size = view.getUint32(best + 8, true)
  if (!best || pos + size > bytes.length || size < 40) throw Error()
  if (view.getUint32(pos) === 0x89504e47) return bytes.slice(pos, pos + size)
  // Older icons store a bottom-up DIB and a separate one-bit transparency mask.
  const w = view.getInt32(pos + 4, true),
    h = view.getInt32(pos + 8, true) / 2
  dimensions(w, h)
  const bpp = view.getUint16(pos + 14, true),
    palette = pos + view.getUint32(pos, true)
  if (![1, 4, 8, 24, 32].includes(bpp) || !Number.isInteger(h) || view.getUint32(pos + 16, true)) throw Error()
  const start = palette + (bpp <= 8 ? (view.getUint32(pos + 32, true) || 2 ** bpp) * 4 : 0)
  const stride = Math.ceil((w * bpp) / 32) * 4,
    mask = start + h * stride
  if (mask > pos + size) throw Error()
  const rgba = new Uint8ClampedArray(w * h * 4)
  let alpha = false
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let p = start + y * stride + Math.floor((x * bpp) / 8)
      if (bpp <= 8) p = palette + 4 * ((bytes[p] >> (8 - bpp - ((x * bpp) % 8))) & ((1 << bpp) - 1))
      const a = bpp === 32 ? bytes[p + 3] : 0
      if (a) alpha = true
      rgba.set([bytes[p + 2], bytes[p + 1], bytes[p], a], ((h - 1 - y) * w + x) * 4)
    }
  if (!alpha)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        rgba[((h - 1 - y) * w + x) * 4 + 3] =
          bytes[mask + y * Math.ceil(w / 32) * 4 + (x >> 3)] & (128 >> x % 8) ? 0 : 255
  return encodePng(fromRgba(rgba, w, h))
}

async function convert(file: File) {
  const ext = file.name.split('.').at(-1)!.toLowerCase()
  const buf = await file.arrayBuffer(),
    bytes = new Uint8Array(buf)
  if (ext === 'dxf' || ext === 'dwg') {
    const { DwgReader, DxfReader, SvgXmlWriter, SvgConfiguration, Polyline3D, Spline, LayerFlags } = await import(
      '@node-projects/acad-ts'
    )
    const doc = ext === 'dwg' ? DwgReader.readFromStream(buf) : DxfReader.readFromStream(bytes)
    class LayerWriter extends SvgXmlWriter {
      ids = new Map<string, number>()
      incomplete = false
      private draw = super.writeEntity
      protected override writeEntity(
        entity: import('@node-projects/acad-ts').Entity,
        transform?: Parameters<LayerWriter['draw']>[1],
      ) {
        const layer = entity.layer
        if (entity.isInvisible || !layer.isOn || layer.layerFlags & LayerFlags.Frozen) return
        if (!this.ids.has(layer.name)) this.ids.set(layer.name, this.ids.size)
        this.writeStartElement('g')
        this.writeAttributeString('data-layer', this.ids.get(layer.name)!)
        if (entity instanceof Spline) {
          try {
            const curve = new Polyline3D(entity.polygonalVertexes(128))
            curve.layer = layer
            curve.color = entity.color
            curve.lineWeight = entity.lineWeight
            this.draw(curve, transform)
          } catch {
            this.incomplete = true
          }
        } else this.draw(entity, transform)
        this.writeEndElement()
      }
    }
    const sheets: import('./cad').Drawing[] = []
    let remaining = 24 * 1024 * 1024
    function sheet(
      block: import('@node-projects/acad-ts').BlockRecord,
      layout?: import('@node-projects/acad-ts').Layout | null,
    ) {
      const writer = new LayerWriter(new ArrayBuffer(0), new SvgConfiguration())
      writer.onNotification = () => {
        writer.incomplete = true
      }
      if (layout && layout.paperWidth > 0 && layout.paperHeight > 0) writer.writeLayout(layout)
      else writer.writeBlock(block)
      let svg = writer.getOutput()
      if (!/<(path|line|polyline|polygon|rect|circle|ellipse|text)\b/i.test(svg)) return
      if (svg.length > remaining) throw Error()
      remaining -= svg.length
      // Give single straight lines a non-zero viewBox and preserve strokes at the edges.
      svg = svg
        .replace(/<svg\b[^>]*>/, (root) => {
          const box = root.match(/viewBox="([^"]+)"/)
          if (!box) return root
          const [x, y, w, h] = box[1].trim().split(/\s+/).map(Number)
          const pad = Math.max(w, h) * 0.015
          if (!Number.isFinite(x + y + w + h) || pad <= 0) throw Error()
          return root
            .replace(/ (width|height)="[^"]*"/g, '')
            .replace(box[0], 'viewBox="' + [x - pad, y - pad, w + 2 * pad, h + 2 * pad].join(' ') + '"')
        })
        .replaceAll('rgb(255,255,255)', 'rgb(27,36,49)')
      sheets.push({
        svg,
        layout: layout?.name ?? (block === doc.modelSpace ? '' : block.name.replace(/^\*/, '').replace('_', ' ')),
        layers: [...writer.ids.keys()],
        hidden: [],
        incomplete: writer.incomplete,
      })
    }
    let skipped = false
    try {
      if (doc.modelSpace) sheet(doc.modelSpace)
    } catch {
      skipped = true
    }
    // Some DXF writers omit the layout dictionary but still emit paper-space blocks.
    const paper = new Map<
      import('@node-projects/acad-ts').BlockRecord,
      import('@node-projects/acad-ts').Layout | null
    >()
    for (const layout of doc.layouts ?? []) {
      if (layout.associatedBlock && layout.associatedBlock !== doc.modelSpace)
        paper.set(layout.associatedBlock, layout)
    }
    for (const block of doc.blockRecords ?? []) {
      if (/^\*Paper_Space\d*$/i.test(block.name) && !paper.has(block)) paper.set(block, block.layout)
    }
    for (const [block, layout] of paper) {
      if (![...block.entities].some((e) => e.objectName !== 'VIEWPORT')) continue
      if (sheets.length >= 8) {
        skipped = true
        break
      }
      try {
        sheet(block, layout)
      } catch {
        skipped = true
      }
    }
    if (!sheets.length) throw Error()
    if (skipped) sheets[0].incomplete = true
    return sheets
  }
  if (ext === 'ico' || ext === 'icns') return icon(bytes, ext === 'icns')
  if (ext === 'jxl') {
    const { default: decode } = await import('@jsquash/jxl/decode.js')
    const { width, height, data } = await decode(buf)
    dimensions(width, height)
    return encodePng(fromRgba(data, width, height))
  }
  if (ext === 'tga') {
    const v = new DataView(buf)
    dimensions(v.getUint16(12, true), v.getUint16(14, true))
    const { TGALoader } = await import('three/addons/loaders/TGALoader.js')
    const { data, width, height } = new TGALoader().parse(buf)
    if (!width || !height || !(data instanceof Uint8Array || data instanceof Uint8ClampedArray)) throw Error()
    return encodePng(fromRgba(data, width, height))
  }
  const { EXRLoader } = await import('three/addons/loaders/EXRLoader.js')
  const { FloatType } = await import('three')
  const { data, width, height } = new EXRLoader().setDataType(FloatType).parse(buf)
  if (!width || !height || !data) throw Error()
  dimensions(width, height)
  const rgba = new Uint8ClampedArray(width * height * 4)
  // EXRLoader returns bottom-up linear RGB. Map highlights to the screen.
  for (let y = 0; y < height; y++)
    for (let i = 0; i < width * 4; i++) {
      const f = Math.max(0, data[(height - 1 - y) * width * 4 + i])
      rgba[y * width * 4 + i] = 255 * (i % 4 === 3 ? f : Math.pow(f / (1 + f), 1 / 2.2))
    }
  return encodePng(fromRgba(rgba, width, height))
}

self.onmessage = ({ data }) =>
  void convert(data)
    .then((result) => self.postMessage(result))
    .catch(() => self.postMessage(null))
