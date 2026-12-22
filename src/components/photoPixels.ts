import { neutral, transformPixels, type PhotoEdit, type PhotoSettings, type Region } from '../model/photo'
import { newId } from '../model/ids'
import { withPrintSize } from '../pdf/png'
import { imageCopy } from '../pdf/image-copy'
import { displayedSize, fullRect } from '../model/crop'
import { printSize } from '../model/print'
import type { FieldValues } from '../model/forms'
import type { Page, Source, Sources, Rect, PageSize } from '../model/types'
import { pagePng } from './AreaCopy'

function canvas(width:number, height:number) {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c
}

export function dimensions(image: ImageBitmap, rotation: number, maxEdge: number) {
  const w = rotation % 180 ? image.height : image.width
  const h = rotation % 180 ? image.width : image.height
  const scale = Math.min(1, maxEdge / Math.max(w,h), Math.sqrt(4096**2 / (w*h)))
  return {width:Math.max(1, Math.round(w*scale)),height:Math.max(1, Math.round(h*scale))}
}

// Small separable Gaussian on the downsampled patch for WebKit builds
// without canvas filters. Replicate edge pixels so the mask stays opaque.
function soften(ctx: CanvasRenderingContext2D) {
  const {width:w, height:h} = ctx.canvas
  const patch = ctx.getImageData(0,0,w,h)
  const temp = new Uint8ClampedArray(patch.data.length)
  const kernel = [1,8,28,56,70,56,28,8,1]
  for (const horizontal of [true,false]) {
    const input = horizontal ? patch.data : temp
    const output = horizontal ? temp : patch.data
    const stride = horizontal ? 4 : 4*w
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const i = 4*(y*w+x)
      const pos = horizontal ? x : y
      const limit = (horizontal ? w : h)-1-pos
      for (let channel=0;channel<4;channel++) {
        let value=0
        for (let k=-4;k<=4;k++) value+=input[i+channel+stride*Math.max(-pos,Math.min(limit,k))]*kernel[k+4]
        output[i+channel] = value/256
      }
    }
  }
  ctx.putImageData(patch,0,0)
}

function mask(ctx: CanvasRenderingContext2D, region: Region) {
  const {width, height} = ctx.canvas
  const points = region.corners.map(([x,y])=>[x*width,y*height])
  const xs = points.map(p=>p[0]), ys = points.map(p=>p[1])
  const x = Math.floor(Math.min(...xs)), y = Math.floor(Math.min(...ys))
  const w = Math.ceil(Math.max(...xs))-x, h = Math.ceil(Math.max(...ys))-y
  const step = Math.max(2, Math.max(width,height)/(region.mode==='blur'?240:80))
  const small = canvas(Math.max(1,Math.round(w/step)),Math.max(1,Math.round(h/step)))
  const low = small.getContext('2d')!
  low.imageSmoothingQuality = 'high'
  low.drawImage(ctx.canvas,x,y,w,h,0,0,small.width,small.height)
  if (region.mode==='blur') soften(low)
  ctx.save()
  ctx.beginPath()
  for (const [px,py] of points) ctx.lineTo(px,py)
  ctx.closePath()
  ctx.clip()
  ctx.clearRect(x,y,w,h)
  ctx.imageSmoothingEnabled = region.mode === 'blur'
  ctx.drawImage(small,x,y,w,h)
  ctx.restore()
  small.width = small.height = 0
}

export function drawPhoto(out: HTMLCanvasElement, image: ImageBitmap, rotation: number, settings: PhotoSettings, size: PageSize) {
  const {width,height} = size
  out.width = width
  out.height = height
  const ctx = out.getContext('2d',{willReadFrequently:true})!
  ctx.translate(width/2,height/2)
  ctx.rotate(rotation*Math.PI/180)
  const [w,h] = rotation % 180 ? [height,width] : [width,height]
  ctx.drawImage(image,-w/2,-h/2,w,h)
  ctx.resetTransform()
  for (const region of settings.regions) mask(ctx,region)
  if (settings.angle || settings.vertical || settings.horizontal || settings.brightness || settings.contrast || settings.saturation || settings.warmth) {
    const data = ctx.getImageData(0,0,width,height)
    ctx.putImageData(new ImageData(transformPixels(data.data, size, settings),width,height),0,0)
  }
}

export function pixelCrop(box: Rect, size: PageSize) {
  const x = Math.min(size.width-1, Math.round(box.x)), y = Math.min(size.height-1, Math.round(box.y))
  return { x, y, w:Math.max(1,Math.min(size.width-x,Math.round(box.w))), h:Math.max(1,Math.min(size.height-y,Math.round(box.h))) }
}

export async function adjustedImage(name:string, image:ImageBitmap, edit:PhotoEdit):Promise<Source> {
  const {original,settings} = edit
  const size = dimensions(image,original.rotation,8192)
  const {x,y,w,h} = pixelCrop(edit.crop,size)
  const full = canvas(1,1)
  const result = canvas(w,h)
  try {
    drawPhoto(full,image,original.rotation,settings,size)
    result.getContext('2d')!.drawImage(full,x,y,w,h,0,0,w,h)
    full.width = full.height = 0
    const blob = await new Promise<Blob>((resolve,reject)=>result.toBlob(b=>b ? resolve(b) : reject(), 'image/png'))
    const scaled = (s:PageSize) => ({width:s.width*w/size.width,height:s.height*h/size.height})
    const printSize = scaled(original.printSize)
    return { id:newId(), kind:'image', name, mime:'image/png', bytes:withPrintSize(new Uint8Array(await blob.arrayBuffer()),printSize),
      pages:[scaled(original.size)], printSize, pixels:{width:w,height:h}, photo:edit,
      copyOnly:size.width*size.height < image.width*image.height }
  } finally {
    result.width = result.height = full.width = full.height = 0
  }
}

/** Mirrors the photo as shown, at full resolution. Markup becomes part of the picture, as in the photo editor. */
export async function mirroredImage(page: Page, sources: Sources, fields: FieldValues, mirror: 'horizontal' | 'vertical'): Promise<Source> {
  const source = sources[page.sourceId]
  const print = printSize(page, source)
  const plain = !page.annotations?.length && !page.crop
  const input = plain ? source.bytes! : new Uint8Array(await (await pagePng(page, sources, fields)).arrayBuffer())
  const bytes = await imageCopy(input, plain ? source.mime! : 'image/png', 'png', print, plain ? page.rotation : 0, mirror)
  const image = await createImageBitmap(new Blob([bytes as BlobPart], { type:'image/png' }))
  const pixels = { width:image.width, height:image.height }
  const crop = fullRect(dimensions(image, 0, 8192))
  image.close()
  const size = displayedSize(source.pages[page.index], page)
  // Further adjustments start from the mirrored picture.
  return { id:newId(), kind:'image', name:source.name, mime:'image/png', bytes, pages:[size], printSize:print, pixels,
    photo:{ original:{ bytes, mime:'image/png', rotation:0, size, printSize:print }, settings:neutral, crop } }
}
