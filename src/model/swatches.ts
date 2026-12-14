export interface Swatch { name: string; hex: string; model: string }

// Screen approximations only. These palettes do not identify a press profile.
function rgb(model: string, [a,b,c,k]: number[]) {
  if (model === 'RGB') return [a,b,c]
  if (model === 'Gray') return [a,a,a]
  if (model === 'CMYK') return [a,b,c].map(ink => (1-ink)*(1-k))
  if (model === 'HSB') {
    const channel = (n:number) => c * (1-b*Math.max(0, Math.min(1, (n+6*a)%6, 4-(n+6*a)%6)))
    return [channel(5),channel(3),channel(1)]
  }
  if (model !== 'LAB') throw Error()
  // CIELAB (D50) to XYZ, then Bradford-adapted sRGB.
  const f = (v:number) => v > 6/29 ? v**3 : (v-4/29)*108/841
  const l = (a+16)/116, x = .96422*f(l+b/500), y = f(l), z = .82521*f(l-c/200)
  return [3.133856*x-1.616867*y-.490615*z, -.978768*x+1.916142*y+.033454*z,
    .071945*x-.228991*y+1.405243*z].map(v=>v <= .0031308 ? 12.92*v : 1.055*v**(1/2.4)-.055)
}

export async function readSwatches(file: File) {
  if (file.size > 4*1024*1024) throw Error()
  const buffer = await file.arrayBuffer()
  const v = new DataView(buffer)
  const text = new TextDecoder('utf-16be')
  const result: Swatch[] = []
  let pos = 0
  const word = () => v.getUint16((pos+=2)-2)
  const dword = () => v.getUint32((pos+=4)-4)
  function label(length:number) {
    if (length > 4096 || pos + length*2 > buffer.byteLength) throw Error()
    const name = text.decode(new Uint8Array(buffer,pos,length*2)).replace(/\0+$/, '')
    pos += length*2
    return name
  }
  function add(name:string, model:string, values:number[]) {
    if (!values.every(Number.isFinite) || result.length >= 4096) throw Error()
    const hex = rgb(model,values).map(x => Math.round(Math.max(0,Math.min(x,1))*255).toString(16).padStart(2,'0')).join('')
    result.push({name, model, hex:'#'+hex.toUpperCase()})
  }
  if (/\.ase$/i.test(file.name)) {
    if (dword() !== 0x41534546 || word() !== 1) throw Error()
    word()
    const blocks = dword()
    if (blocks > 16384) throw Error()
    for (let i=0; i<blocks; i++) {
      const type = word(), length = dword(), end = pos+length
      if (end > buffer.byteLength) throw Error()
      if (type === 1) {
        const name = label(word())
        const model = String.fromCharCode(...new Uint8Array(buffer,pos,4)).trim()
        pos += 4
        const values = Array.from({length:model==='Gray'?1:model==='CMYK'?4:3}, () => v.getFloat32((pos+=4)-4))
        if (pos+2 > end) throw Error()
        if (model === 'LAB') values[0] *= 100
        add(name,model,values)
      }
      pos = end
    }
  } else {
    let version = word(), count = word()
    // Photoshop often stores an unnamed v1 palette followed by a named v2 copy.
    if (version === 1 && 8+count*10 <= buffer.byteLength && v.getUint16(4+count*10) === 2) {
      pos = 4+count*10
      version = word()
      count = word()
    }
    if (version !== 1 && version !== 2) throw Error()
    for (let i=0; i<count; i++) {
      const space = word(), channels = [word(),word(),word(),word()]
      const name = version === 2 ? label(dword()) : ''
      if (space === 0 || space === 1) add(name,space===0?'RGB':'HSB',channels.map(n=>n/65535))
      else if (space === 2) add(name,'CMYK',channels.map(n=>1-n/65535))
      else if (space === 7) add(name,'LAB',channels.map(n=>(n>32767?n-65536:n)/100))
      else if (space === 8 || space === 9) add(name,space===8?'Gray':'CMYK',channels.map(n=>n/10000))
      else throw Error()
    }
  }
  if (!result.length) throw Error()
  return result
}
