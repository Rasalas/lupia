import { useCallback, useEffect, useState, type RefObject } from 'react'

export type Clip = [number, number]
interface Selection { a:number; b?:number; repeat:boolean }

export function useABLoop(player:RefObject<HTMLMediaElement|null>, duration:number) {
  const [selection,setSelection] = useState<Selection>()
  const mark = useCallback((key:'a'|'b')=>{
    const media=player.current
    if (!media || !duration) return
    const t=Math.min(duration,Math.round(media.currentTime*1000)/1000)
    setSelection(previous=>{
      if (key==='a') {
        if (previous?.b && t<previous.b) return {...previous,a:t}
        return {a:t,repeat:false}
      }
      const a=previous?.a ?? 0
      if (t===a) return previous
      return {a:Math.min(t,a),b:Math.max(t,a),repeat:true}
    })
  },[player,duration])

  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey ||
          document.querySelector('dialog[open],:popover-open') ||
          (e.target instanceof Element && e.target.closest('input:not([type=range]),textarea,select,[contenteditable],[role=menu]'))) return
      const k=e.key.toLowerCase()
      if (k!=='a' && k!=='b') return
      e.preventDefault()
      mark(k)
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[mark])

  const a=selection?.a, b=selection?.b, repeat=selection?.repeat
  useEffect(()=>{
    const media=player.current
    if (!media || a===undefined || b===undefined || !repeat) return
    let frame=0
    const check=()=>{
      if (!media.paused && !media.seeking && (media.currentTime>=b || media.currentTime<a-.001)) media.currentTime=a
    }
    // timeupdate alone can overshoot B by hundreds of milliseconds.
    const tick=()=>{
      frame=0
      if (media.paused) return
      check()
      frame=requestAnimationFrame(tick)
    }
    const play=()=>{ if (!frame) tick() }
    const pause=()=>{ cancelAnimationFrame(frame); frame=0 }
    const ended=()=>{
      if (!media.ended) return
      media.currentTime=a
      void media.play().catch(()=>{})
    }
    media.addEventListener('play',play)
    media.addEventListener('pause',pause)
    media.addEventListener('timeupdate',check)
    media.addEventListener('ended',ended)
    play()
    return ()=>{
      pause()
      media.removeEventListener('play',play)
      media.removeEventListener('pause',pause)
      media.removeEventListener('timeupdate',check)
      media.removeEventListener('ended',ended)
    }
  },[player,a,b,repeat])

  const clip:Clip|undefined = a!==undefined && b!==undefined ? [a,b] : undefined
  return {selection,clip,mark,
    toggle:()=>setSelection(s=>s && {...s,repeat:!s.repeat}),
    clear:()=>setSelection(undefined)}
}
