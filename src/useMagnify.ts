import { useLayoutEffect, useRef, type RefObject } from 'react'
import { flushSync } from 'react-dom'

type Change = (scale: number,x: number,y: number) => void

// AppKit sends increments, WebKit sends absolute scales and Chromium
// represents trackpad pinches as Ctrl+wheel. Accumulate every sample, but
// commit only once per frame so the next one uses the updated scroll anchor.
export function useMagnify(ref: RefObject<HTMLElement|null>, change: Change) {
  const latest = useRef(change)
  latest.current = change
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let previous = 1, factor = 1, frame = 0, x = 0, y = 0, lastGesture = -Infinity
    const update = (k: number, cx:number, cy:number) => {
      if (!Number.isFinite(k) || k<=0 || k===1) return
      x = cx
      y = cy
      factor *= k
      if (!frame) frame = requestAnimationFrame(() => {
        const delta = factor
        factor=1
        frame=0
        if (delta!==1) flushSync(()=>latest.current(delta,x,y))
      })
    }
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY || (!event.ctrlKey && !event.metaKey)) return
      event.preventDefault()
      // OrbitControls also has a wheel listener.
      event.stopImmediatePropagation()
      if (performance.now()-lastGesture < 80) return
      const delta = event.deltaY * (event.deltaMode===1 ? 18 : event.deltaMode===2 ? 300 : 1)
      update(Math.exp(Math.min(.45,Math.max(-.45,-delta*(Math.abs(delta)<12 ? .009 : .0025)))),event.clientX,event.clientY)
    }
    const native = (event: Event) => {
      const [k,u,v] = (event as CustomEvent<number[]>).detail
      const cx = innerWidth*u, cy = innerHeight*v
      if (!el.contains(document.elementFromPoint(cx,cy))) return
      update(k,cx,cy)
    }
    const gesture = (event: Event) => {
      event.preventDefault()
      if (event.type==='gestureend' || event.type==='gesturecancel') { previous=1; return }
      const e = event as MouseEvent & { scale:number }
      if (!Number.isFinite(e.scale) || e.scale<=0) return
      const box = el.getBoundingClientRect()
      const now = performance.now()
      // WebKit can deliver a change before a start, or omit the end.
      if (event.type==='gesturestart' || now-lastGesture>750) previous=1
      update(e.scale/previous,e.clientX || box.left+box.width/2,e.clientY || box.top+box.height/2)
      previous=e.scale
      lastGesture=now
    }
    const events = ['gesturestart','gesturechange','gestureend','gesturecancel']
    window.addEventListener('preview-magnify',native)
    el.addEventListener('wheel',wheel,{passive:false,capture:true})
    for (const type of events) el.addEventListener(type,gesture,{passive:false,capture:true})
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('preview-magnify',native)
      el.removeEventListener('wheel',wheel,true)
      for (const type of events) el.removeEventListener(type,gesture,true)
    }
  },[ref])
}
