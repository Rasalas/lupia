import type { PageSize, Point, Rect, Rotation } from './types'

export interface Region {
  mode: 'blur' | 'pixel'
  corners: Point[]
}
export interface PhotoSettings {
  angle: number
  horizontal: number
  vertical: number
  brightness: number
  contrast: number
  saturation: number
  warmth: number
  regions: Region[]
}
export interface PhotoEdit {
  locked?: boolean
  original: { bytes: Uint8Array; mime: string; rotation: Rotation; size: PageSize; printSize: PageSize }
  settings: PhotoSettings
  crop: Rect
}

export const neutral: PhotoSettings = {
  angle: 0, horizontal: 0, vertical: 0, brightness: 0, contrast: 0, saturation: 0, warmth: 0, regions: [],
}

export function levelAngle([x,y]: Point, [u,v]: Point) {
  const angle = Math.atan2(v-y, u-x) * 180 / Math.PI
  return Math.round((90 * Math.round(angle / 90) - angle) * 10) / 10
}

export function centeredCrop({width, height}: PageSize, ratio: number): Rect {
  const w = Math.min(width, height * ratio)
  const h = Math.min(height, width / ratio)
  return {x:(width-w)/2, y:(height-h)/2, w, h}
}

// Inverse perspective transform from the visible rectangle to the original.
// The denominator at each corner must cover the rotated extents on both axes.
// This gives the smallest uniform zoom that leaves no blank corners.
export function projection({width, height}: PageSize, settings: PhotoSettings) {
  const r = settings.angle * Math.PI / 180
  const a = Math.cos(r), b = Math.sin(r) * height / width
  const c = -Math.sin(r) * width / height
  const p = settings.horizontal / 100, q = settings.vertical / 100
  let zoom = 1
  for (const x of [-1,1]) for (const y of [-1,1]) {
    zoom = Math.max(zoom, Math.max(Math.abs(a*x + b*y), Math.abs(c*x + a*y)) - p*x - q*y)
  }
  return {a, b, c, p, q, zoom}
}

// Regions stay on the same content when the horizon or perspective changes.
export function regionAt(mode: Region['mode'], box: Rect, size: PageSize, settings: PhotoSettings): Region {
  const {a,b,c,p,q,zoom} = projection(size, settings)
  const corners = [[0,0],[1,0],[1,1],[0,1]].map(([i,j]): Point => {
    const x = 2*(box.x+i*box.w)/size.width-1, y = 2*(box.y+j*box.h)/size.height-1
    const z = zoom + p*x + q*y
    return [(1+(a*x+b*y)/z)/2, (1+(c*x+a*y)/z)/2]
  })
  return {mode,corners}
}

export function transformPixels(input: Uint8ClampedArray, size: PageSize, settings: PhotoSettings) {
  const {width:w, height:h} = size
  const {a,b,c,p,q,zoom} = projection(size, settings)
  const contrast = 1 + settings.contrast / 100
  const saturation = 1 + settings.saturation / 100
  const offset = settings.brightness * 1.6 + 128*(1-contrast)
  const warmth = settings.warmth * .6
  const output = new Uint8ClampedArray(input.length)
  for (let y=0, i=0; y<h; y++) {
    const v = (2*y+1)/h - 1
    for (let x=0; x<w; x++, i+=4) {
      const u = (2*x+1)/w - 1
      const z = zoom + p*u + q*v
      const sx = Math.max(0, Math.min(w-1, (1+(a*u+b*v)/z)*w/2-.5))
      const sy = Math.max(0, Math.min(h-1, (1+(c*u+a*v)/z)*h/2-.5))
      const ix = Math.floor(sx), iy = Math.floor(sy)
      const fx = sx-ix, fy = sy-iy
      const tl = (iy*w+ix)*4, tr = ix+1<w ? tl+4 : tl, below = iy+1<h ? w*4 : 0
      const l = (1-fx)*(1-fy)*input[tl+3], r = fx*(1-fy)*input[tr+3]
      const bl = (1-fx)*fy*input[tl+below+3], br = fx*fy*input[tr+below+3]
      const alpha = l+r+bl+br
      if (!alpha) continue
      output[i+3] = alpha
      const red = (l*input[tl]+r*input[tr]+bl*input[tl+below]+br*input[tr+below])/alpha
      const green = (l*input[tl+1]+r*input[tr+1]+bl*input[tl+below+1]+br*input[tr+below+1])/alpha
      const blue = (l*input[tl+2]+r*input[tr+2]+bl*input[tl+below+2]+br*input[tr+below+2])/alpha
      const gray = (.2126*red+.7152*green+.0722*blue)*(1-saturation)
      output[i] = (gray+red*saturation)*contrast+offset+warmth
      output[i+1] = (gray+green*saturation)*contrast+offset
      output[i+2] = (gray+blue*saturation)*contrast+offset-warmth
    }
  }
  return output
}
