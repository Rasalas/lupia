import { expect, it } from 'vitest'
import { followPatch } from './motion'

function scene(x?:number,y=40) {
  const width=121,height=81,data=new Uint8ClampedArray(width*height*4)
  if (x!==undefined) for(let j=-7;j<=7;j++) for(let i=-7;i<=7;i++){
    data.set([215,110+i*10,150+j*10,255],((y+j)*width+x+i)*4)
  }
  return {width,height,data}
}

it('follows a selected detail across the frame and stops at an occlusion',()=>{
  const follow=followPatch(scene(30),{x:.25,y:.5})!
  for(let i=1;i<=16;i++) {
    expect(follow(scene(30+i*4,40+i))).toEqual({x:(30+i*4)/120,y:(40+i)/80})
  }
  expect(follow(scene())).toBeUndefined()
})

it('rejects flat regions, distant replacements and changes of frame size',()=>{
  const target={x:.25,y:.5}
  expect(followPatch(scene(),target)).toBeUndefined()
  expect(followPatch(scene(30),target)!(scene(90))).toBeUndefined()
  expect(followPatch(scene(30),target)!({...scene(30),width:120})).toBeUndefined()
})
