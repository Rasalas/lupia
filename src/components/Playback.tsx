import { tr } from '../locale'
import { useEffect, useState, type RefObject } from 'react'
import { usePointNotes } from './usePointNotes'
import { PlaybackSettings } from './PlaybackSettings'
import { BookmarkPlus, Maximize, Pause, Play, RotateCcw, RotateCw, StepBack, StepForward, Volume2, VolumeX } from 'lucide-react'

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
      if (previous>=0 && dt>1/480 && dt<.12 && !el.seeking) frameTimes.set(el,dt)
      previous=info.mediaTime
      if (!rateKnown) id=video!.requestVideoFrameCallback(sample)
    }
    if (video && typeof video.requestVideoFrameCallback==='function') id=video.requestVideoFrameCallback(sample)
    const wheel = (e:WheelEvent) => {
      if (e.ctrlKey || e.metaKey || !e.deltaX || Math.abs(e.deltaY)>Math.abs(e.deltaX)) return
      e.preventDefault()
      seek(el, e.deltaX*(e.deltaMode===1 ? .35 : .035))
    }
    parent.addEventListener('wheel',wheel,{passive:false})
    return () => { parent.removeEventListener('wheel',wheel); if(id) video?.cancelVideoFrameCallback(id) }
  },[player,path,url])
}

export function Playback({player,video,identity,remember}:{identity:string;remember:boolean;player:RefObject<HTMLMediaElement|null>;video:boolean}) {
  const notes = usePointNotes('time',identity,remember)
  const edit = (ms:string,el:HTMLElement)=>{
    const media = player.current!
    media.pause()
    media.currentTime = Number(ms)/1000
    notes.edit(ms,el,tr("Zeitmarke · ")+timestamp(Number(ms)/1000,true))
  }
  const [time,setTime] = useState(0)
  const [duration,setDuration] = useState(0)
  const [playing,setPlaying] = useState(false)
  const [volume,setVolume] = useState(1)
  useEffect(()=>{
    const el = player.current!
    const update = () => {
      const length = Number.isFinite(el.duration) ? el.duration : 0
      setTime(el.currentTime); setDuration(length); setPlaying(!el.paused); setVolume(el.muted?0:el.volume)
      el.parentElement?.classList.toggle('is-playing',!el.paused)
    }
    update()
    const events = ['loadedmetadata','durationchange','play','pause','timeupdate','volumechange','seeked']
    events.forEach(type=>el.addEventListener(type,update))
    return ()=>events.forEach(type=>el.removeEventListener(type,update))
  },[player])
  const action = (label:string, icon:React.ReactNode, run:(el:HTMLMediaElement)=>void) =>
    <button className="tool" aria-label={label} title={label} onClick={e=>{run(player.current!);e.currentTarget.blur()}}>{icon}</button>
  return <div className="playback" role="group" aria-label={tr("Wiedergabe")}>
    <div className="playback-track">
      <time>{timestamp(time)}</time>
      <div className="time-rail">
      <input type="range" min={0} step="any" value={time} max={duration || 1} aria-label={tr("Wiedergabeposition")}
        onChange={e=>{player.current!.currentTime=Number(e.target.value);setTime(Number(e.target.value))}}/>
      {duration>0 && [...notes.values].map(([ms,note])=>{
        const label = timestamp(+ms/1000,true)+(note ? ' · '+note : '')
        return <button className="time-mark" key={ms} title={label} aria-label={tr("Zeitmarke ")+label}
          style={{left:Math.min(100,+ms/(duration*10))+'%'}} onClick={e=>edit(ms,e.currentTarget)}/>
      })}
      </div>
      <time>{timestamp(duration)}</time>
      <PlaybackSettings player={player} video={video}/>
    </div>
    <div className="transport">
      <div>{action(volume?tr("Stummschalten"):tr("Ton einschalten"),volume?<Volume2/>:<VolumeX/>,el=>{
        el.muted=!!volume
        if(!el.volume) el.volume=1
      })}
      <input type="range" aria-label={tr("Lautstärke")} min="0" max="1" step=".01" value={volume} onChange={e=>{
        player.current!.muted=false;player.current!.volume=Number(e.target.value)
      }}/></div>
      <div>
        {action(tr("10 s zurück (J)"),<RotateCcw/>,el=>seek(el,-10))}
        {video && action(tr("Einzelbild zurück (,)"),<StepBack/>,el=>frame(el,-1))}
        {action(playing?tr("Pause (Leertaste)"):tr("Abspielen (Leertaste)"),playing?<Pause/>:<Play/>,toggle)}
        {video && action(tr("Einzelbild vor (.)"),<StepForward/>,el=>frame(el,1))}
        {action(tr("10 s vor (L)"),<RotateCw/>,el=>seek(el,10))}
      </div>
      <div>
        <button className="tool" title={tr("Zeitmarke setzen")} aria-label={tr("Zeitmarke setzen")} disabled={!duration}
          onClick={e=>edit(String(Math.round(player.current!.currentTime*1000)),e.currentTarget)}><BookmarkPlus/></button>
        {video && action(tr("Vollbild"),<Maximize/>,el=>{
        if(document.fullscreenElement) void document.exitFullscreen()
        else void el.parentElement?.requestFullscreen?.().catch(()=>{})
      })}</div>
    </div>
    {notes.dialog}
  </div>
}
