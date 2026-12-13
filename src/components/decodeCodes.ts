import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import wasm from 'zxing-wasm/reader/zxing_reader.wasm?url'

prepareZXingModule({ overrides: { locateFile: () => new URL(wasm, import.meta.url).href } })

export async function decodeCodes(data: ImageData) {
  const results = await readBarcodes(data, {tryHarder:true, tryRotate:true, tryInvert:true, maxNumberOfSymbols:12})
  return results.filter(r=>r.isValid && r.text).map(({text,format,position})=>{
    const corners = [position.topLeft,position.topRight,position.bottomLeft,position.bottomRight]
    function bounds(axis:'x'|'y', size:number) {
      const points = corners.map(p=>p[axis]/size)
      const min = Math.min(...points), max = Math.max(...points)
      const pad = Math.max(0.005, (0.04 - (max-min))/2)
      const start = Math.max(0,min-pad)
      const end = Math.min(1,max+pad)
      const length = end-start
      // Keep the padded hit zone, but tint only the detected symbol.
      const inset = (delta:number) => (max>min ? 100*delta/length : 0)+'%'
      return {offset:start*100+'%',size:length*100+'%',before:inset(min-start),after:inset(end-max)}
    }
    const x = bounds('x',data.width)
    const y = bounds('y',data.height)
    return {text,format,style:{
      left:x.offset,width:x.size,top:y.offset,height:y.size,
      '--code-inset':[y.before,x.after,y.after,x.before].join(' '),
    }}
  })
}
