import { tr } from '../locale'
import { useEffect, useRef, type PointerEvent } from 'react'
import { timestamp } from './Playback'

type Segment = [number,number]
interface Props {
  url:string; duration:number; now:number; from:number; to:number; cuts:Segment[]
  startDrag:()=>void; dragTo:(t:number)=>void
  seek:(t:number)=>void; setFrom:(n:number)=>void; setTo:(n:number)=>void
}
export function Filmstrip({url,duration,now,from,to,cuts,seek,setFrom,setTo,startDrag,dragTo}:Props) {
  const film = useRef<HTMLCanvasElement>(null)
  const drag = useRef<'start'|'end'|'playhead'>('playhead')
  useEffect(()=>{
    if (!duration) return
    const canvas = film.current!
    const ctx = canvas.getContext('2d')!
    const video = document.createElement('video')
    video.muted=true
    video.preload='auto'
    video.playsInline=true
    const count = 12
    let i = 0
    const next = () => { video.currentTime = duration*(i+.5)/count }
    video.onloadedmetadata = next
    video.onseeked = () => {
      const w = canvas.width/count, h=canvas.height
      const scale = Math.max(w/video.videoWidth,h/video.videoHeight)
      const sw=w/scale, sh=h/scale
      ctx.drawImage(video,(video.videoWidth-sw)/2,(video.videoHeight-sh)/2,sw,sh,i*w,0,w,h)
      if (++i<count) next()
    }
    video.src=url
    return ()=>{video.onseeked=null;video.onloadedmetadata=null;video.removeAttribute('src');video.load()}
  },[url,duration])
  const pct = (n:number) => (duration ? n/duration*100 : 0)+'%'
  const move = (e:PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    let time = Math.max(0,Math.min(duration,duration*(e.clientX-rect.left)/rect.width))
    if (drag.current==='start') { time=Math.min(to-.01,time);setFrom(time) }
    if (drag.current==='end') { time=Math.max(from+.01,time);setTo(time) }
    dragTo(time)
  }
  return <section className="filmstrip">
    <div><time>{timestamp(0)}</time><strong>{timestamp(now,true)}</strong><time>{timestamp(duration,true)}</time></div>
    <div className="film-track" role="slider" aria-label={tr("Schnittposition")} tabIndex={0} aria-valuenow={now} aria-valuemin={0} aria-valuemax={duration}
      onKeyDown={e=>{if (['ArrowLeft','ArrowRight'].includes(e.key)) {e.preventDefault();seek(Math.min(duration,Math.max(0,now+(e.key==='ArrowRight'?.1:-.1))))}}}
      onPointerDown={e=>{
        if (!e.isPrimary || e.button!==0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        startDrag()
        const edge = (e.target as HTMLElement).dataset.edge
        drag.current = edge==='start'||edge==='end' ? edge : 'playhead'
        move(e)
      }} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)) move(e)}}>
      <canvas ref={film} width={1560} height={86}/>
      <i style={{left:0,width:pct(from)}}/><i style={{left:pct(to),right:0}}/>
      {cuts.map(([a,b],i)=><i key={i} className="cut" style={{left:pct(a),width:pct(b-a)}}/>)}
      <b data-edge="start" style={{left:pct(from)}}/><b data-edge="end" style={{left:pct(to)}}/>
      <em style={{left:pct(now)}}/>
    </div>
  </section>
}
