import { describe,expect,it } from 'vitest'
import { centeredCrop,levelAngle,neutral,regionAt,transformPixels } from './photo'
import { dragCrop,fullRect } from './crop'
import { physicalSize } from '../pdf/density'
import { withPrintSize } from '../pdf/png'

describe('photo adjustments',()=>{
  it('levels either a vertical or horizontal edge regardless of drag direction',()=>{
    expect(levelAngle([0,0],[100,10])).toBe(-5.7)
    expect(levelAngle([100,10],[0,0])).toBe(-5.7)
    expect(levelAngle([0,0],[10,100])).toBe(5.7)
  })
  it('fits all visible corners into wide and tall originals with both perspective axes active',()=>{
    for(const size of [{width:800,height:2400},{width:4000,height:500}]){
      for(const angle of [-45,-20,0,15,45]){
        const {corners} = regionAt('pixel',fullRect(size),size,{...neutral,angle,vertical:-37,horizontal:40})
        for(const v of corners.flat()) expect(v).toBeGreaterThanOrEqual(-1e-10)
        for(const v of corners.flat()) expect(v).toBeLessThanOrEqual(1+1e-10)
      }
    }
  })
  it('keeps color and alpha intact at rest, and removes color at minimum saturation',()=>{
    const pixels = Uint8ClampedArray.from([20,100,50,128,255,255,255,255])
    const size = {width:2,height:1}
    expect(transformPixels(pixels,size,neutral)).toEqual(pixels)
    const [r,g,b,a] = transformPixels(pixels,size,{...neutral,saturation:-100})
    expect(r).toBe(g)
    expect(r).toBe(b)
    expect(a).toBe(128)
  })
  it('retains the chosen aspect on edge and corner drags without overflowing the image',()=>{
    const size={width:1200,height:800}
    const start=centeredCrop(size,16/9)
    for(const edge of ['s','n','e','w','ne','nw','se','sw'] as const) {
      for(const delta of [-2000,-10,30,2000]) {
        const {x,y,w,h} = dragCrop(start,edge,delta,delta,size,true)
        expect(w/h).toBeCloseTo(16/9)
        expect(Math.min(x,y)).toBeGreaterThanOrEqual(-1e-9)
        expect(x+w).toBeLessThanOrEqual(1200+1e-9)
        expect(y+h).toBeLessThanOrEqual(800+1e-9)
      }
    }
  })
  it('writes one replacement PNG resolution chunk and reads back the new physical size',()=>{
    const png = new Uint8Array(45)
    const v = new DataView(png.buffer)
    v.setUint32(0,0x89504e47)
    v.setUint32(8,13)
    v.setUint32(12,0x49484452)
    v.setUint32(16,1000)
    v.setUint32(20,600)
    v.setUint32(37,0x49444154)
    const first = withPrintSize(png,{width:720,height:432})
    const second = withPrintSize(first,{width:360,height:216})
    expect(first.length).toBe(second.length)
    expect(physicalSize(second,1000,600)?.width).toBeCloseTo(360,1)
    expect(physicalSize(second,1000,600)?.height).toBeCloseTo(216,1)
  })
})
