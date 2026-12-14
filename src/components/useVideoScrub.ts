import { useEffect, useRef, useState, type RefObject } from 'react'

// Temporary pauses must not switch off autoplay for the next file.
const transientPauses = new WeakSet<HTMLMediaElement>()
export const consumeScrubPause = (el: HTMLMediaElement) => transientPauses.delete(el)

export function pauseForGesture(video:HTMLVideoElement) {
  if (!video.paused) {
    transientPauses.add(video)
    video.pause()
  }
}

interface Drag {
  begin(): void
  move(seconds: number): void
  end(): void
}

export function useVideoScrub(player: RefObject<HTMLMediaElement|null>, url: string, commit: (time:number)=>void, editor=false) {
  const [position,setPosition] = useState<number>()
  const drag = useRef<Drag | null>(null)
  useEffect(()=>{
    const video = player.current
    if (!(video instanceof HTMLVideoElement) || !url) return
    const parent = video.closest<HTMLElement>('.video-editor,.media-preview') ?? video.parentElement!
    let mode: 'wheel'|'drag'|undefined
    let target=0, resume=false, frame=0, timeout=0, lastSample=0
    let fingersDown=false, inertiaUntil=0, pending=false
    const begin = (source:'wheel'|'drag')=>{
      if (!mode) {
        target=video.currentTime
        resume=!video.paused && !editor
        if (editor) video.pause()
        else pauseForGesture(video)
      }
      mode=source
      clearTimeout(timeout)
    }
    // Keep the thumb on the requested time even if a previous frame arrives late.
    // While the decoder is busy, retain only the most recent request.
    const draw = ()=>{
      frame=0
      setPosition(target)
      pending=video.seeking
      if (!pending && Math.abs(video.currentTime-target)>.001) video.currentTime=target
    }
    const schedule = ()=>{ if (!frame) frame=requestAnimationFrame(draw) }
    const move = (time:number)=>{
      if (!mode || !Number.isFinite(video.duration)) return
      target=Math.min(video.duration,Math.max(0,time))
      schedule()
    }
    const decoded = ()=>{
      if (mode && pending) schedule()
    }
    const finish = ()=>{
      if (!mode) return
      mode=undefined
      clearTimeout(timeout)
      cancelAnimationFrame(frame)
      frame=0
      lastSample=0
      pending=false
      if (Math.abs(video.currentTime-target)>.001) video.currentTime=target
      commit(target)
      setPosition(undefined)
      if (resume && target<video.duration && video.isConnected) void video.play().catch(()=>{})
    }
    const endDrag = ()=>{ if (mode==='drag') finish() }
    drag.current={begin:()=>begin('drag'),move,end:endDrag}
    const wheel = (e:WheelEvent)=>{
      if (editor && (!(e.target instanceof Element) || !e.target.closest('.video-stage,.filmstrip'))) return
      if (mode==='drag' || e.defaultPrevented || e.ctrlKey || e.metaKey || !e.deltaX ||
          Math.abs(e.deltaY)>Math.abs(e.deltaX) || !Number.isFinite(video.duration) ||
          (e.target instanceof Element && e.target.closest('dialog,.playback-settings')!==parent.closest('dialog'))) return
      e.preventDefault()
      // AppKit identifies finger lift separately from momentum. Browsers without
      // gesture phases fall back to a short silence between wheel samples.
      if (performance.now()<inertiaUntil) return
      const dt=lastSample ? Math.max(4,Math.min(50,e.timeStamp-lastSample)) : 16
      lastSample=e.timeStamp
      // Natural scrolling reports negative horizontal deltas for a rightward
      // swipe. Use pixels per millisecond to stay consistent across refresh rates.
      const dx=-e.deltaX*(e.deltaMode===1 ? 16 : e.deltaMode===2 ? 300 : 1)
      const speed=Math.min(1,Math.abs(dx)/(dt*1.5))
      const fine=Math.min(.004,video.duration/1000)
      const coarse=Math.min(.032,video.duration/640)
      const gain=e.shiftKey ? fine/3 : fine+(coarse-fine)*speed*speed
      begin('wheel')
      move(target+dx*gain)
      // A stationary finger is still holding the playhead. Keep a safety
      // timeout in case the window loses the end event.
      timeout=window.setTimeout(finish,fingersDown ? 2200 : 140)
    }
    const startScroll=()=>{
      inertiaUntil=0
      fingersDown=true
      lastSample=0
    }
    const endScroll=()=>{
      fingersDown=false
      if (mode!=='wheel') return
      inertiaUntil=performance.now()+1500
      finish()
    }
    const stop=()=>{ resume=false; finish() }
    const interrupt=()=>{ if (!video.paused) stop() }
    const key=(e:KeyboardEvent)=>{
      if (!mode) return
      const key=e.key.toLowerCase()
      if (key===' ' || key==='k') {
        // A temporary pause is invisible to the play/pause shortcut.
        if (resume) { e.preventDefault(); stop() }
        else finish()
      } else if (['j','l',',','.','arrowleft','arrowright'].includes(key)) finish()
    }
    const interruptWheel=()=>{ if (mode==='wheel') finish() }
    parent.addEventListener('pointerdown',interruptWheel)
    parent.addEventListener('wheel',wheel,{passive:false})
    video.addEventListener('seeked',decoded)
    video.addEventListener('play',interrupt)
    window.addEventListener('lupia-scroll-start',startScroll)
    window.addEventListener('lupia-scroll-end',endScroll)
    window.addEventListener('blur',finish)
    window.addEventListener('keydown',key,true)
    window.addEventListener('pointerup',endDrag)
    window.addEventListener('pointercancel',endDrag)
    return ()=>{
      drag.current=null
      clearTimeout(timeout)
      cancelAnimationFrame(frame)
      parent.removeEventListener('pointerdown',interruptWheel)
      parent.removeEventListener('wheel',wheel)
      video.removeEventListener('seeked',decoded)
      video.removeEventListener('play',interrupt)
      window.removeEventListener('lupia-scroll-start',startScroll)
      window.removeEventListener('lupia-scroll-end',endScroll)
      window.removeEventListener('blur',finish)
      window.removeEventListener('keydown',key,true)
      window.removeEventListener('pointerup',endDrag)
      window.removeEventListener('pointercancel',endDrag)
    }
  },[player,url,commit,editor])
  return {position,drag}
}
