import { tr } from '../locale'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { useVideoScrub } from './useVideoScrub'
import type { Tracker } from './useVideoTracking'
import { FrameCapture } from './FrameCapture'
import { useABLoop, type Clip } from './useABLoop'
import { usePointNotes } from './usePointNotes'
import { PlaybackSettings } from './PlaybackSettings'
import { BookmarkPlus, Crosshair, Repeat, Scissors, X, Maximize, Pause, Play, RotateCcw, RotateCw, StepBack, StepForward, Volume2, VolumeX } from 'lucide-react'

const volumeKey = 'lupia-video-volume'
let videoSound: {volume:number; muted:boolean} | undefined

// Only player controls change the preference. Muted thumbnails and the
// editor's "Remove original audio" option must never affect other videos.
function rememberVolume(el:HTMLMediaElement) {
  videoSound = {volume:el.volume,muted:el.muted}
  try { localStorage.setItem(volumeKey,JSON.stringify(videoSound)) } catch { /* session only */ }
}

export function restoreVideoSound(el:HTMLMediaElement) {
  let sound = videoSound
  try {
    const saved = localStorage.getItem(volumeKey)
    if (saved) sound = JSON.parse(saved)
  } catch { /* keep the session value */ }
  if (!sound || typeof sound.muted !== 'boolean' || !Number.isFinite(sound.volume) ||
      sound.volume < 0 || sound.volume > 1) return
  el.volume = sound.volume
  el.muted = sound.muted
}

const frameTimes = new WeakMap<HTMLMediaElement,number>()
export function timestamp(seconds: number, precision = false) {
  const min = Math.floor(seconds/60)
  return min+':'+String(Math.floor(seconds%60)).padStart(2,'0')+(precision ? '.'+String(Math.floor(seconds*1000)%1000).padStart(3,'0') : '')
}
export function seek(el: HTMLMediaElement, delta:number) {
  if (Number.isFinite(el.duration)) el.currentTime = Math.max(0,Math.min(el.duration,el.currentTime+delta))
}
export function frame(el: HTMLMediaElement, direction: number) {
  el.pause()
  seek(el, direction*(frameTimes.get(el) || 1/30))
}
export function toggle(el: HTMLMediaElement) {
  if (el.paused) void el.play().catch(()=>{})
  else el.pause()
}
export function mediaKey(el: HTMLMediaElement,e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.isComposing || e.defaultPrevented) return
  const key = e.key.toLowerCase()
  const arrow = key==='arrowright' ? 1 : key==='arrowleft' ? -1 : 0
  if (key===' ' || key==='k') { if (!e.repeat) toggle(el) }
  else if (arrow && (e.shiftKey || e.altKey)) seek(el,arrow*(e.altKey ? 10 : 5))
  else if (key==='j' || key==='l') seek(el,key==='j' ? -10 : 10)
  else if ((key===',' || key==='.') && el instanceof HTMLVideoElement) frame(el,key==='.'?1:-1)
  else return
  e.preventDefault()
  e.stopPropagation()
}

export function usePlayback(player: RefObject<HTMLMediaElement|null>, url:string, path?:string) {
  useEffect(() => {
    const el = player.current
    if (!el || !url) return
    const parent = el.parentElement!
    let previous = -1, id = 0, rateKnown = false
    const video = el instanceof HTMLVideoElement ? el : null
    if (video && path) void import('@tauri-apps/api/core').then(m=>m.invoke<number>('video_rate',{path})).then(rate => {
      if (rate>0 && rate<=480) {frameTimes.set(el,1/rate);rateKnown=true}
    }).catch(()=>{})
    const sample: VideoFrameRequestCallback = (_,info) => {
      const dt = info.mediaTime-previous
      if (!rateKnown && !el.paused && previous>=0 && dt>1/480 && dt<.12 && !el.seeking) frameTimes.set(el,dt)
      previous=el.paused || el.seeking ? -1 : info.mediaTime
      if (!rateKnown) id=video!.requestVideoFrameCallback(sample)
    }
    if (video && typeof video.requestVideoFrameCallback==='function') id=video.requestVideoFrameCallback(sample)
    const wheel = (e:WheelEvent) => {
      if (e.ctrlKey || e.metaKey || !e.deltaX || Math.abs(e.deltaY)>Math.abs(e.deltaX)) return
      e.preventDefault()
      seek(el, e.deltaX*(e.deltaMode===1 ? .35 : .035))
    }
    if (!video) parent.addEventListener('wheel',wheel,{passive:false})
    return () => { parent.removeEventListener('wheel',wheel); if(id) video?.cancelVideoFrameCallback(id) }
  },[player,path,url])
}

// Only the timeline needs to repaint at display frequency.
function Timeline({player,video,url,duration,children}:{
  player:RefObject<HTMLMediaElement|null>;video:boolean;url:string;duration:number;children:React.ReactNode
}) {
  const [time,setTime] = useState(0)
  const scrub = useVideoScrub(player,url,setTime)
  const shown = scrub.position ?? time
  const pointer = useRef<{id:number;x:number;y:number;time:number;width:number}|null>(null)
  const radius=7 // Half the CSS thumb width. Both ends of the rail must be reachable.
  const start = (e:PointerEvent<HTMLInputElement>)=>{
    if (!video || !duration || !e.isPrimary || e.button!==0) return
    e.preventDefault()
    const rail=e.currentTarget
    rail.setPointerCapture(e.pointerId)
    const box=rail.getBoundingClientRect()
    const width=Math.max(1,box.width-2*radius)
    const x=e.clientX-box.left-radius
    const onThumb=Math.abs(x-width*shown/duration)<=radius
    const at=onThumb ? shown : Math.min(duration,Math.max(0,duration*x/width))
    pointer.current={id:e.pointerId,x:e.clientX,y:e.clientY,time:at,width}
    scrub.drag.current?.begin()
    scrub.drag.current?.move(at)
  }
  const move = (e:PointerEvent<HTMLInputElement>)=>{
    const p=pointer.current
    if (!p || e.pointerId!==p.id || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const distance=Math.abs(e.clientY-p.y)
    const gain=e.shiftKey ? .1 : 36/Math.max(36,distance)
    p.time=Math.min(duration,Math.max(0,p.time+(e.clientX-p.x)*duration/p.width*gain))
    p.x=e.clientX
    scrub.drag.current?.move(p.time)
  }
  useEffect(()=>{
    const el=player.current!
    const update=()=>setTime(el.currentTime)
    update()
    let animation=0
    const tick=()=>{
      if (!el.paused && !el.ended) {
        setTime(el.currentTime)
        animation=requestAnimationFrame(tick)
      }
    }
    const play=()=>{ cancelAnimationFrame(animation); tick() }
    if (video) { el.addEventListener('playing',play); play() }
    const events=['loadedmetadata','pause','timeupdate','seeked']
    events.forEach(type=>el.addEventListener(type,update))
    return ()=>{
      events.forEach(type=>el.removeEventListener(type,update))
      el.removeEventListener('playing',play)
      cancelAnimationFrame(animation)
    }
  },[player,video,url])
  const percent=duration ? shown/duration*100 : 0
  return <>
      <time style={{minWidth:Math.max(4,timestamp(duration).length)+'ch'}}>{timestamp(shown)}</time>
      <div className="time-rail">
      {scrub.position!==undefined && <span className="scrub-time" aria-hidden="true"
        style={{left:`clamp(38px, ${percent}%, 100% - 38px)`}}>{timestamp(shown,true)}</span>}
      <input type="range" className="media-seek" min={0} step="any" value={shown}
        style={{backgroundSize:percent+'% 4px, 100% 4px'}}
        onPointerDown={start} onPointerMove={move}
        onLostPointerCapture={()=>{pointer.current=null;scrub.drag.current?.end()}}
        max={duration || 1} aria-label={tr("Wiedergabeposition")}
        onChange={e=>{
          if (pointer.current) return
          player.current!.currentTime=Number(e.target.value)
          setTime(Number(e.target.value))
        }}/>
      {children}
      </div>
      <time>{timestamp(duration)}</time>
  </>
}

interface PlaybackProps {
  tracker:Tracker
  player:RefObject<HTMLMediaElement|null>
  video:boolean
  url:string
  identity:string
  name:string
  remember:boolean
  editVideo?:(clip?:Clip)=>void
}

export function Playback({player,video,identity,remember,url,name,editVideo,tracker}:PlaybackProps) {
  const notes = usePointNotes('time',identity,remember)
  const edit = (ms:string,el:HTMLElement)=>{
    const media = player.current!
    media.pause()
    media.currentTime = Number(ms)/1000
    notes.edit(ms,el,tr("Zeitmarke · ")+timestamp(Number(ms)/1000,true))
  }
  const [duration,setDuration] = useState(0)
  const {selection,clip,mark,toggle:toggleRepeat,clear}=useABLoop(player,duration)
  const labelA=tr("Schleifenanfang setzen (A)")
  const labelB=tr("Schleifenende setzen (B)")
  const trackLabel=tracker.mode==='off' ? tr("Motiv verfolgen") : tr("Verfolgung beenden")
  const loopLabel=clip ? tr("Abschnitt wiederholen") : selection ? labelB : labelA
  const [playing,setPlaying] = useState(false)
  const [volume,setVolume] = useState(1)
  useLayoutEffect(()=>{
    if (video && player.current) restoreVideoSound(player.current)
  },[player,video,url])
  useEffect(()=>{
    const el = player.current!
    const update = () => {
      const length = Number.isFinite(el.duration) ? el.duration : 0
      setDuration(length); setPlaying(!el.paused); setVolume(el.muted?0:el.volume)
      el.closest('.media-preview')?.classList.toggle('is-playing',!el.paused)
    }
    update()
    const events = ['loadedmetadata','durationchange','play','pause','volumechange']
    events.forEach(type=>el.addEventListener(type,update))
    return ()=>events.forEach(type=>el.removeEventListener(type,update))
  },[player])
  const action = (label:string, icon:React.ReactNode, run:(el:HTMLMediaElement)=>void) =>
    <button className="tool" aria-label={label} title={label} onClick={e=>{run(player.current!);e.currentTarget.blur()}}>{icon}</button>
  return <>
    {editVideo && !clip && <button className="button edit-video" onClick={()=>editVideo()}>{tr("Video bearbeiten")}</button>}
    <div className="playback" role="group" aria-label={tr("Wiedergabe")}>
    {selection && <div className="loop-bar">
      <button title={labelA} aria-label={labelA} onClick={()=>mark('a')}><b>A</b>{timestamp(selection.a,true)}</button>
      <button title={labelB} aria-label={labelB} onClick={()=>mark('b')}><b>B</b>{clip ? timestamp(clip[1],true) : '–:––.–––'}</button>
      {clip && editVideo && <button className="export-clip" title={tr("Ausschnitt exportieren …")} aria-label={tr("Ausschnitt exportieren …")}
        onClick={()=>editVideo(clip)}><Scissors size={15}/><span>{tr("Ausschnitt exportieren …")}</span></button>}
      <button title={tr("Auswahl aufheben")} aria-label={tr("Auswahl aufheben")} onClick={clear}><X size={15}/></button>
    </div>}
    <div className="playback-track">
      <Timeline player={player} video={video} url={url} duration={duration}>
      {selection && duration>0 && <span className="loop-range" data-active={selection.repeat} style={{
        left:selection.a/duration*100+'%',width:clip ? (clip[1]-clip[0])/duration*100+'%' : 0
      }}/>}
      {duration>0 && [...notes.values].map(([ms,note])=>{
        const label = timestamp(+ms/1000,true)+(note ? ' · '+note : '')
        return <button className="time-mark" key={ms} title={label} aria-label={tr("Zeitmarke ")+label}
          style={{left:Math.min(100,+ms/(duration*10))+'%'}} onClick={e=>edit(ms,e.currentTarget)}/>
      })}
      </Timeline>
      {video && <button className="tool track-subject" aria-pressed={tracker.mode!=='off'} title={trackLabel} aria-label={trackLabel}
        disabled={!duration} onClick={e=>{tracker.change(tracker.mode==='off'?'select':'off');e.currentTarget.blur()}}>
        <Crosshair size={16}/>
      </button>}
      <PlaybackSettings player={player} video={video}/>
    </div>
    <div className="transport">
      <div>{action(volume?tr("Stummschalten"):tr("Ton einschalten"),volume?<Volume2/>:<VolumeX/>,el=>{
        el.muted=!!volume
        if(!el.volume) el.volume=1
        if(video) rememberVolume(el)
      })}
      <input type="range" aria-label={tr("Lautstärke")} min="0" max="1" step=".01" value={volume} onChange={e=>{
        const el=player.current!
        el.volume=Number(e.target.value)
        el.muted=false
        if(video) rememberVolume(el)
      }}/>
        <button className="tool loop-toggle" disabled={!duration} title={loopLabel} aria-label={loopLabel}
          aria-pressed={clip ? selection?.repeat : undefined}
          onClick={e=>{if(clip) toggleRepeat(); else mark(selection?'b':'a');e.currentTarget.blur()}}>
          {clip ? <Repeat/> : selection ? 'B' : 'A–B'}
        </button>
      </div>
      <div>
        {action(tr("10 s zurück (J)"),<RotateCcw/>,el=>seek(el,-10))}
        {video && action(tr("Einzelbild zurück (,)"),<StepBack/>,el=>frame(el,-1))}
        {action(playing?tr("Pause (Leertaste)"):tr("Abspielen (Leertaste)"),playing?<Pause/>:<Play/>,toggle)}
        {video && action(tr("Einzelbild vor (.)"),<StepForward/>,el=>frame(el,1))}
        {action(tr("10 s vor (L)"),<RotateCw/>,el=>seek(el,10))}
      </div>
      <div>
        {video && <FrameCapture player={player} name={name} format={seconds=>timestamp(seconds,true)}/>}
        <button className="tool" title={tr("Zeitmarke setzen")} aria-label={tr("Zeitmarke setzen")} disabled={!duration}
          onClick={e=>edit(String(Math.round(player.current!.currentTime*1000)),e.currentTarget)}><BookmarkPlus/></button>
        {video && action(tr("Vollbild"),<Maximize/>,el=>{
        if(document.fullscreenElement) void document.exitFullscreen()
        else void el.closest('.media-preview')?.requestFullscreen?.().catch(()=>{})
      })}</div>
    </div>
    {notes.dialog}
    </div>
  </>
}
