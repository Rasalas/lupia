import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import { followPatch, type Target } from '../model/motion'
import { tr } from '../locale'
import { pauseForGesture } from './useVideoScrub'

export type Tracking = 'off'|'select'|'active'
export interface Tracker {
  mode:Tracking
  change:(mode:Tracking)=>void
}

export function useVideoTracking(host:RefObject<HTMLDivElement|null>,{mode,change}:Tracker, move:(target:Target,start:boolean)=>void) {
  const follow=useEffectEvent(move)
  const [notice,setNotice]=useState('')
  const session=useRef<{read:()=>ImageData;match:NonNullable<ReturnType<typeof followPatch>>}|null>(null)
  const resume=useRef(false)

  useEffect(()=>{
    if (!notice) return
    const id=setTimeout(()=>setNotice(''),2800)
    return ()=>clearTimeout(id)
  },[notice])

  useEffect(()=>{
    const video=host.current!.querySelector('video')!
    if (mode==='off') {
      session.current=null
      if (resume.current && !video.closest('.media-preview')?.querySelector('.video-editor')) void video.play().catch(()=>{})
      resume.current=false
      return
    }
    const stop=()=>{resume.current=false;change('off')}
    video.addEventListener('seeking',stop)
    if (mode==='select') {
      setNotice('')
      resume.current=!video.paused
      pauseForGesture(video)
      video.addEventListener('play',stop)
      return ()=>{
        video.removeEventListener('seeking',stop)
        video.removeEventListener('play',stop)
      }
    }
    const current=session.current!
    if (resume.current) void video.play().catch(()=>{})
    resume.current=false
    let frame=0, last=-Infinity
    const decoded=typeof video.requestVideoFrameCallback==='function'
    const schedule=()=>{
      frame=decoded ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick)
    }
    const tick=()=>{
      if (!video.isConnected || video.seeking) return
      if (!video.paused && video.readyState>=2 && video.currentTime-last>=1/32) {
        last=video.currentTime
        let target:Target|undefined
        try {target=current.match(current.read())} catch { /* unreadable frame */ }
        if (!target) {
          stop()
          setNotice(tr("Motiv verloren. Verfolgung beendet."))
          return
        }
        follow(target,false)
      }
      schedule()
    }
    schedule()
    return ()=>{
      video.removeEventListener('seeking',stop)
      if (decoded) video.cancelVideoFrameCallback(frame)
      else cancelAnimationFrame(frame)
    }
  },[mode,change,host])

  const select=(point:Target)=>{
    const video=host.current!.querySelector('video')!
    const canvas=document.createElement('canvas')
    const ratio=Math.min(1,360/Math.max(video.videoWidth,video.videoHeight))
    canvas.width=Math.round(video.videoWidth*ratio)
    canvas.height=Math.round(video.videoHeight*ratio)
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    const read=()=>{
      if (!ctx || video.readyState<2 || video.seeking) throw new Error()
      ctx.drawImage(video,0,0,canvas.width,canvas.height)
      return ctx.getImageData(0,0,canvas.width,canvas.height)
    }
    try {
      const match=followPatch(read(),point)
      if (!match) {
        setNotice(tr("Wähle ein kontrastreiches Detail weiter innen im Bild."))
        return
      }
      session.current={read,match}
      move(point,true)
      setNotice('')
      change('active')
    } catch {
      setNotice(tr("Dieses Videobild ist noch nicht verfügbar."))
      change('off')
    }
  }
  return {notice,select}
}
