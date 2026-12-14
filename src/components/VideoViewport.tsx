import { useLayoutEffect, useRef, useState, type ReactNode, type PointerEvent } from 'react'
import { useVideoTracking, type Tracker } from './useVideoTracking'
import { Minimize, X } from 'lucide-react'
import { tr } from '../locale'
import { useMagnify } from '../useMagnify'

type View = { scale:number; x:number; y:number }
const fit:View = {scale:1,x:0,y:0}

// The video and its OCR layer share one transform. Playback controls and
// captured frames stay in their own coordinate spaces.
export function VideoViewport({children,tracker}:{children:ReactNode; tracker:Tracker}) {
  const viewport=useRef<HTMLDivElement>(null)
  const [view,setView]=useState(fit)
  const drag=useRef<{id:number;startX:number;startY:number;view:View;moved:boolean}|null>(null)
  const suppressClick=useRef(false)

  const dimensions=()=>{
    const host=viewport.current!
    const video=host.querySelector('video')!
    if (!video.videoWidth || !video.videoHeight) return {width:0,height:0}
    const ratio=Math.min(video.clientWidth/video.videoWidth,video.clientHeight/video.videoHeight)
    const size=getComputedStyle(video).objectFit==='scale-down' ? Math.min(1,ratio) : ratio
    return {width:video.videoWidth*size,height:video.videoHeight*size}
  }
  const bounded=({scale,x,y}:View):View=>{
    if (scale<=1) return fit
    const host=viewport.current!
    const {width,height}=dimensions()
    const dx=Math.max(0,(width*scale-host.clientWidth)/2)
    const dy=Math.max(0,(height*scale-host.clientHeight)/2)
    return {scale,x:Math.max(-dx,Math.min(dx,x)),y:Math.max(-dy,Math.min(dy,y))}
  }
  const {notice,select}=useVideoTracking(viewport,tracker,(point,start)=>{
    const {width,height}=dimensions()
    const host=viewport.current!
    const fill=Math.min(host.clientWidth/width,host.clientHeight/height)
    const scale=start ? Math.min(8,Math.max(view.scale,2,fill*1.5)) : view.scale
    // Damp small frame-to-frame changes without lagging behind fast movement.
    const blend=start ? 1 : .55
    const x=(.5-point.x)*width*scale
    const y=(.5-point.y)*height*scale
    setView(bounded({scale,x:view.x+(x-view.x)*blend,y:view.y+(y-view.y)*blend}))
  })
  useMagnify(viewport,(factor,x,y)=>{
    const rect=viewport.current!.getBoundingClientRect()
    const scale=Math.min(8,Math.max(1,view.scale*factor))
    if (scale===1 && tracker.mode==='active') tracker.change('off')
    const offset=1-scale/view.scale
    setView(bounded({
      scale,
      x:view.x+(x-rect.left-rect.width/2-view.x)*offset,
      y:view.y+(y-rect.top-rect.height/2-view.y)*offset,
    }))
  })
  useLayoutEffect(()=>{
    const host=viewport.current!
    const observer=new ResizeObserver(()=>setView(v=>v.scale===1?v:bounded(v)))
    observer.observe(host)
    observer.observe(host.querySelector('video')!)
    return ()=>observer.disconnect()
  },[])

  const move=(event:PointerEvent<HTMLDivElement>)=>{
    const d=drag.current
    if (!d || d.id!==event.pointerId) return
    const dx=event.clientX-d.startX, dy=event.clientY-d.startY
    if (!d.moved && Math.hypot(dx,dy)<4) return
    if (!d.moved) tracker.change('off')
    d.moved=true
    suppressClick.current=true
    setView(bounded({...d.view,x:d.view.x+dx,y:d.view.y+dy}))
  }
  const reset=tr("Video einpassen")
  return <div ref={viewport} className="video-viewport" data-zoomed={view.scale>1}
    onPointerDown={e=>{
      suppressClick.current=false
      if (tracker.mode==='select' || view.scale===1 || e.button!==0 || !e.isPrimary || !(e.target instanceof HTMLVideoElement)) return
      e.target.setPointerCapture(e.pointerId)
      drag.current={id:e.pointerId,startX:e.clientX,startY:e.clientY,view,moved:false}
    }}
    onPointerMove={move}
    onLostPointerCapture={()=>{drag.current=null}}
    onClickCapture={e=>{
      if (tracker.mode==='select' && (e.target as HTMLElement).closest('.video-surface')) {
        e.stopPropagation()
        const r=viewport.current!.getBoundingClientRect()
        const {width,height}=dimensions()
        const x=.5+(e.clientX-r.left-r.width/2-view.x)/(width*view.scale)
        const y=.5+(e.clientY-r.top-r.height/2-view.y)/(height*view.scale)
        if (x>=0 && x<=1 && y>=0 && y<=1) select({x,y})
        return
      }
      if (suppressClick.current && e.detail>0) {e.stopPropagation();suppressClick.current=false}
    }}>
    <div className="video-surface" data-selecting={tracker.mode==='select'} style={{transform:`translate(${view.x}px, ${view.y}px) scale(${view.scale})`}}>
      {children}
    </div>
    {(notice || tracker.mode==='select') && <div className="tracking-hint" role="status">
      {notice || tr("Klicke auf das Motiv, dem der Zoom folgen soll.")}
      {tracker.mode==='select' && <button aria-label={tr("Abbrechen")} onClick={()=>tracker.change('off')}><X size={15}/></button>}
    </div>}
    {view.scale>1 && tracker.mode!=='select' && <button className="video-fit" title={reset} aria-label={reset} onClick={()=>{tracker.change('off');setView(fit)}}>
      <Minimize size={14}/>{Math.round(view.scale*100)} %
    </button>}
  </div>
}
