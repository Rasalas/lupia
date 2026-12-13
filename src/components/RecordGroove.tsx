import { useEffect, useRef, type RefObject } from 'react'

const pivot = {x: 340, y: 30}
const armLength = 192
const dx = 170-pivot.x, dy = 170-pivot.y
const distance = Math.hypot(dx,dy)

// A fixed pivot and a rigid arm. Only the stylus' distance to the spindle
// depends on playback progress. The platter spins independently beneath it.
export function armAngle(progress:number, runout=0) {
  // The label starts at radius 64.6. Reach its edge as the music ends,
  // then carry the stylus onto the artwork while the platter slows down.
  const radius = 155-90*Math.max(0,Math.min(1,progress))-15*runout
  const angle = Math.acos((distance**2+armLength**2-radius**2)/(2*distance*armLength))
  return (Math.atan2(dy,dx)-angle)*180/Math.PI-90
}

const degreesPerSecond = 150
const brakeSeconds = 2.5

// Integrate a smoothstep drop in speed. Both ends have zero acceleration,
// so there is no kick at the end of the audio or just before the disc stops.
export function coastDistance(t:number) {
  return 2*t-2*t**3+t**4
}

export function RecordGroove({player}:{player:RefObject<HTMLMediaElement|null>}) {
  const arm = useRef<SVGGElement>(null)
  const disc = useRef<HTMLSpanElement>(null)
  useEffect(()=>{
    const audio = player.current!
    const surface = disc.current!
    const marker = arm.current!
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0, start = 0, position = 0
    let angle = 0, lastTick = 0, played = false
    let coast: { start:number; angle:number; speed:number } | undefined
    const paint = (progress:number, runout=0) => {
      marker.setAttribute('transform','rotate('+armAngle(progress,runout)+')')
      surface.style.transform = 'rotate('+angle+'deg)'
    }
    const render = (now:number) => {
      frame = 0
      if (coast) {
        const t = Math.max(0,Math.min(1,(now-coast.start)/(brakeSeconds*1000)))
        const travel = coastDistance(t)
        angle = coast.angle + coast.speed * brakeSeconds/2 * travel
        paint(1,travel)
        if (t<1) frame = requestAnimationFrame(render)
        return
      }
      const running = !audio.paused && !audio.ended && !audio.seeking && audio.readyState>=3
      // Interpolate between WebKit's clock samples for the stylus. The disc
      // retains its orientation on seek, replay and interruption of the brake.
      let elapsed = position + (now-start)*audio.playbackRate/1000
      if (!running || Math.abs(elapsed-audio.currentTime)>.25) {
        position = elapsed = audio.currentTime
        start = now
      }
      if (running && !reduced.matches) {
        played = true
        angle += Math.max(0,now-lastTick)*audio.playbackRate*degreesPerSecond/1000
        lastTick = now
        frame = requestAnimationFrame(render)
      }
      const progress = Number.isFinite(audio.duration) && audio.duration>0 ? elapsed/audio.duration : 0
      if (reduced.matches && audio.ended) paint(1,1)
      else paint(progress)
    }
    const sync = (event?:Event)=>{
      // Browsers also emit pause/timeupdate at EOF. Only ended starts a
      // single silent coast, never a manual pause or dragging to the end.
      if (event?.type==='seeking' || event?.type==='play' || reduced.matches) {
        coast = undefined
        played = false
      }
      const now = performance.now()
      if (event?.type==='ended' && played && audio.ended && !reduced.matches) {
        coast = {start:now,angle,speed:audio.playbackRate*degreesPerSecond}
        played = false
      }
      cancelAnimationFrame(frame)
      position = audio.currentTime
      lastTick = start = now
      render(now)
    }
    const events = ['play','playing','pause','seeking','seeked','waiting','ratechange','ended','canplay','durationchange']
    // A late WebKit timeupdate must not nudge the arm after a pause.
    const sample=()=>{if (!frame && !coast && !audio.paused) sync()}
    events.forEach(event=>audio.addEventListener(event,sync))
    reduced.addEventListener('change',sync)
    audio.addEventListener('timeupdate',sample)
    sync()
    return ()=>{
      events.forEach(event=>audio.removeEventListener(event,sync))
      reduced.removeEventListener('change',sync)
      audio.removeEventListener('timeupdate',sample)
      cancelAnimationFrame(frame)
    }
  },[player])
  return <span className="record" aria-hidden="true">
    <span ref={disc} className="platter"><i/></span>
    <svg className="tonearm" viewBox="0 0 340 340" fill="none">
      <defs>
        <linearGradient id="arm-metal"><stop stopColor="#697383"/><stop offset=".25" stopColor="#f1f5fb"/><stop offset=".6" stopColor="#b6c3d3"/><stop offset="1" stopColor="#566177"/></linearGradient>
        <radialGradient id="arm-base" cx=".28" cy=".2" r=".84"><stop stopColor="#7f8a9d"/><stop offset="1" stopColor="#202632"/></radialGradient>
      </defs>
      <g transform={`translate(${pivot.x} ${pivot.y})`}>
        <circle r="23" fill="url(#arm-base)" stroke="#0a111c" strokeWidth="2"/>
        <circle r="19" fill="#171c26" stroke="#828c9a" strokeWidth=".8"/>
        <g ref={arm} className="arm-assembly">
          <rect x="-4.2" y="-25" width="8.4" height="197" rx="3" fill="url(#arm-metal)" stroke="#172133" strokeWidth=".8"/>
          <rect x="-10" y="-32" width="20" height="16" rx="2" fill="url(#arm-metal)"/>
          <rect x="-5.5" y="20" width="11" height="8" fill="#1e2734"/>
          <g transform="translate(0 192) rotate(13)">
            <path d="M-3 -18 L-2 -33 H8 V-16" fill="url(#arm-metal)"/>
            <rect x="-8" y="-23" width="16" height="23" rx="3" fill="#202734" stroke="#8892a4"/>
            <path d="M7 -14 H17" stroke="#ced6de" strokeWidth="2.5" strokeLinecap="round"/>
            <circle cy="-17" r="1.5" fill="#c6d1de"/>
            <rect x="-6" y="-9" width="12" height="9" rx="1" fill="#f3b26d"/>
            <path d="M-2 -3 H2 L0 1 Z" fill="#192033"/>
          </g>
        </g>
        <circle r="13" fill="url(#arm-base)" stroke="#c3cfda"/>
        <circle r="6" fill="#272f3e" stroke="#131926"/>
      </g>
    </svg>
  </span>
}
