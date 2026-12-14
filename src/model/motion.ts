// Follow a small user-picked colour pattern, not an identity. Keep both the
// original pattern and a slowly adapting one so incremental errors cannot
// silently move the target to a different part of the frame.
type Frame = Pick<ImageData,'data'|'width'|'height'>
export type Target = { x:number; y:number } // normalised, origin at top left

export function followPatch(frame:Frame, target:Target) {
  const {width,height}=frame
  let x=Math.round(target.x*(width-1)), y=Math.round(target.y*(height-1))
  let vx=0,vy=0
  const offsets:number[]=[]
  const original:number[]=[]
  let radius=0,contrast=0
  // Expand a flat patch until it includes a distinguishable edge.
  for (const step of [2,3,5,8,11]) {
    radius=step*5
    if (x<radius || y<radius || x+radius>=width || y+radius>=height) return
    original.length=offsets.length=0
    const mean=[0,0,0]
    for (let j=-5;j<=5;j++) for(let i=-5;i<=5;i++) {
      const offset=4*step*(j*width+i)
      offsets.push(offset)
      for (let c=0;c<3;c++) {
        const sample=frame.data[4*(y*width+x)+offset+c]
        original.push(sample)
        mean[c]+=sample/121
      }
    }
    contrast=original.reduce((sum,n,i)=>sum+Math.abs(n-mean[i%3]),0)/original.length
    if (contrast>=14) break
  }
  if (contrast<14) return
  const recent=[...original]
  return (next:Frame):Target|undefined=>{
    if (next.width!==width || next.height!==height) return
    const {data}=next
    const px=x+Math.round(vx),py=y+Math.round(vy)
    let bx=x,by=y,best=Infinity
    const score=(cx:number,cy:number)=>{
      if (cx<radius || cy<radius || cx+radius>=width || cy+radius>=height) return Infinity
      const start=4*(cy*width+cx)
      let error=0
      for (let i=0;i<offsets.length;i++) {
        const offset=start+offsets[i]
        for (let c=0;c<3;c++) {
          const n=data[offset+c], j=i*3+c
          error+=.65*Math.abs(n-recent[j])+.35*Math.abs(n-original[j])
        }
      }
      return error/original.length
    }
    // Search near the predicted motion, then refine at pixel resolution.
    const candidates: number[]=[]
    const test=(cx:number,cy:number)=>{
      const cost=score(cx,cy)+.08*(Math.abs(cx-px)+Math.abs(cy-py))
      if (cost<best) {best=cost;bx=cx;by=cy}
      return cost
    }
    for (let j=-16;j<=16;j+=2) for (let i=-16;i<=16;i+=2) {
      candidates.push(test(px+i,py+j))
    }
    const coarseX=bx,coarseY=by
    for (let j=-1;j<=1;j++) for (let i=-1;i<=1;i++) test(coarseX+i,coarseY+j)
    if (best>Math.min(32,contrast*.54)) return
    // Stop on ambiguous matches rather than jumping between similar objects.
    if (candidates.some((cost,i)=>cost<best+1.6 &&
        Math.hypot(px+(i%17)*2-16-bx,py+Math.floor(i/17)*2-16-by)>9)) return
    const start=4*(by*width+bx)
    let drift=0
    for (let j=0;j<original.length;j++) {
      const n=data[start+offsets[Math.floor(j/3)]+j%3]
      drift+=Math.abs(n-original[j])
      recent[j]=recent[j]*.84+n*.16
    }
    if (drift/original.length>Math.min(46,contrast*.78)) return
    vx=.45*vx+.55*(bx-x)
    vy=.45*vy+.55*(by-y)
    x=bx
    y=by
    return {x:x/(width-1),y:y/(height-1)}
  }
}
