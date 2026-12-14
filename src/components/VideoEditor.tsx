import { tr } from '../locale'
import { FileVideo } from 'lucide-react'
import type { Clip } from './useABLoop'
import { useVideoScrub } from './useVideoScrub'
import { Filmstrip } from './Filmstrip'
import { Narration } from './Narration'
import { mediaKey, restoreVideoSound, usePlayback } from './Playback'
import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from 'react'
import type { Point } from '../model/types'

type Box = [number, number, number, number]
type Segment = [number, number]

export function VideoEditor({ url, path, clip, close }: { url: string; path: string; clip?:Clip; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const player = useRef<HTMLVideoElement>(null)
  usePlayback(player,url,path)
  const [now,setNow] = useState(0)
  const scrub = useVideoScrub(player,url,setNow,true)
  const [muted,setMuted] = useState(false)
  const [recording,setRecording] = useState(false)
  const [voice,setVoice] = useState('')
  const [duration, setDuration] = useState(0)
  const [from, setFrom] = useState(clip?.[0] ?? 0)
  const [to, setTo] = useState(clip?.[1] ?? 0)
  const [cuts, setCuts] = useState<Segment[]>([])
  const [drawing, setDrawing] = useState(false)
  const [boxes, setBoxes] = useState<Box[]>([])
  const [box, setBox] = useState<Box>()
  const start = useRef<Point | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const preview = useRef(false)
  useEffect(() => {
    if (player.current) restoreVideoSound(player.current)
    dialog.current?.showModal()
  }, [])
  const segments: Segment[] = []
  let cursor = from
  for (const [left, right] of [...cuts].sort((a,b) => a[0]-b[0])) {
    if (left > cursor && cursor < to) segments.push([cursor, Math.min(to, left)])
    cursor = Math.max(cursor, right)
  }
  if (cursor < to) segments.push([cursor, to])
  const valid = from >= 0 && to <= duration && to > from && cuts.every(([a,b]) => a >= 0 && a < b && b <= duration) && segments.length > 0
  const seconds = segments.reduce((n,[a,b]) => n+b-a, 0)
  // WebKit can throttle animation frames and timeupdate. Also wake up at the
  // next cut, but always check the media clock in case playback stalled.
  const updatePreview = useEffectEvent((el:HTMLVideoElement) => {
    const time = el.currentTime
    setNow(time)
    if (!preview.current || el.seeking || (el.paused && !el.ended)) return
    const next = segments.find(([,b]) => b > time)
    if (!next) {
      preview.current = false
      el.pause()
      const end = segments.at(-1)?.[1]
      if (end !== undefined && time > end) el.currentTime = end
    } else if (time < next[0]-.001) {
      el.currentTime = next[0]
    } else if (el.playbackRate > 0) {
      return (next[1]-time)*1000/el.playbackRate
    }
  })
  useEffect(() => {
    const video = player.current!
    let frame = 0, timer = 0
    const update = () => {
      clearTimeout(timer)
      const delay = updatePreview(video)
      if (delay !== undefined) timer = window.setTimeout(update, Math.max(8, delay))
    }
    const tick = () => {
      updatePreview(video)
      if (!video.paused) frame = requestAnimationFrame(tick)
    }
    const play = () => { cancelAnimationFrame(frame); update(); frame = requestAnimationFrame(tick) }
    const events = ['timeupdate','seeked','ratechange','pause','ended']
    for (const event of events) video.addEventListener(event,update)
    video.addEventListener('playing',play)
    return () => {
      for (const event of events) video.removeEventListener(event,update)
      video.removeEventListener('playing',play)
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  },[])
  const play = () => {
    preview.current = true
    player.current!.currentTime = segments[0][0]
    void player.current!.play().catch(() => setMessage(tr("Die Wiedergabe konnte nicht gestartet werden.")))
  }
  const time = (label: string, value: number, set: (n: number) => void) => <label>{label}
    <input type="number" step="0.001" min="0" max={duration} value={value}
      onChange={(e) => {
        const n = Number(e.target.value)
        preview.current = false
        set(n)
        player.current!.currentTime = Math.max(0, Math.min(duration,n))
      }} />
    <button className="button" title={tr("{0} auf aktuelle Position setzen", label)} onClick={() => set(Number(player.current!.currentTime.toFixed(3)))}>{tr("Hier")}</button>
  </label>
  const point = (e: PointerEvent): Point => {
    const r = e.currentTarget.getBoundingClientRect()
    const clamp = (n: number) => Math.min(1, Math.max(0,n))
    return [clamp((e.clientX-r.left)/r.width), clamp((e.clientY-r.top)/r.height)]
  }
  return <dialog className="dialog video-editor" onKeyDown={e=>{
    if (!(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLAudioElement)) mediaKey(player.current!,e.nativeEvent)
  }} ref={dialog} onClose={close} onCancel={(e) => { if (busy) e.preventDefault() }}>
    <h2>{tr("Video bearbeiten")}</h2>
    <div className="video-stage">
      <video playsInline muted={muted||recording||!!voice} controls={!drawing} onSeeked={e=>setNow(e.currentTarget.currentTime)} src={url} ref={player}
        onLoadedMetadata={({ currentTarget: el }) => {
          setDuration(el.duration)
          setTo(Math.min(clip?.[1] ?? el.duration,el.duration))
          if (clip) el.currentTime=clip[0]
        }} />
      <div className={drawing ? 'masks drawing' : 'masks'} onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = point(e)
      }} onPointerMove={(e) => {
        if (!start.current) return
        const [x,y] = point(e)
        const [a,b] = start.current
        setBox([Math.min(x,a), Math.min(y,b), Math.abs(x-a), Math.abs(y-b)])
      }} onPointerUp={() => {
        if (box && box[2] && box[3]) setBoxes([...boxes,box])
        setBox(undefined)
        start.current = null
        setDrawing(false)
      }}>
        {(box ? [...boxes,box] : boxes).map(([x,y,w,h],i) =>
          <span key={i} style={{ left: x*100+'%', top: y*100+'%', width: w*100+'%', height: h*100+'%' }} />)}
      </div>
    </div>
    <Filmstrip url={url} now={scrub.position ?? now} duration={duration} from={from} to={to} cuts={cuts} setFrom={setFrom} setTo={setTo}
      startDrag={()=>{preview.current=false;scrub.drag.current?.begin()}}
      dragTo={n=>scrub.drag.current?.move(n)}
      seek={n=>{preview.current=false;player.current!.pause();player.current!.currentTime=n;setNow(n)}}/>
    <div>{time(tr("Anfang (s)"),from,setFrom)}{time(tr("Ende (s)"),to,setTo)}</div>
    {cuts.map(([a,b],i) => {
      const change = (range: Segment) => setCuts(cuts.map((v,j) => i === j ? range : v))
      return <div key={i}>{time(tr("Entfernen von"),a,(v) => change([v,b]))}{time(tr('bis'),b,(v) => change([a,v]))}
        <button className="button" onClick={() => setCuts(cuts.filter((_,j) => j !== i))}>{tr("Schnitt aufheben")}</button></div>
    })}
    <div>
      <button className="button" disabled={cuts.length >= 10} onClick={() => {
        const now = Math.max(from, player.current!.currentTime)
        setCuts([...cuts, [now, Math.min(now+1,to)]])
      }}>{tr("Teil entfernen")}</button>
      <button className="button" disabled={boxes.length >= 12} onClick={() => { player.current!.pause(); setDrawing(!drawing) }}>
        {drawing ? tr("Zeichnen abbrechen") : tr("Bereich verdecken")}</button>
      {boxes.length > 0 && <button className="button" onClick={() => setBoxes(boxes.slice(0,-1))}>{tr("Letzte Abdeckung entfernen")}</button>}
    </div>
    <div><button className="button" aria-pressed={muted} disabled={recording || !!voice} onClick={()=>setMuted(!muted)}>{muted?tr("Originalton einschalten"):tr("Originalton entfernen")}</button>
      <Narration player={player} play={play} change={setVoice} busy={busy||!valid} recording={recording} setRecording={setRecording}/></div>
    <p>{drawing ? tr("Ziehe über dem Video ein Rechteck auf.") : tr("Schwarze Flächen bleiben im gesamten Video an derselben Stelle.")}</p>
    <div>
      <button className="button" disabled={busy} onClick={close}>{tr("Abbrechen")}</button>
      <button className="button" disabled={!valid || drawing || recording} onClick={play}>{tr("Vorschau ·")} {seconds.toFixed(2)} s</button>
      <button className="button is-primary" disabled={!valid || busy || drawing || recording} onClick={async () => {
        player.current!.pause()
        setBusy(true)
        setMessage('')
        try {
          const { invoke } = await import('@tauri-apps/api/core')
          if (await invoke<boolean>('export_video', { path, segments, masks: boxes, muted, voice:voice || null })) setMessage(tr("MP4-Kopie gesichert."))
        } catch (e) { setMessage(String(e)) } finally { setBusy(false) }
      }}><FileVideo size={15}/>{busy ? tr("Export läuft …") : tr("MP4-Kopie sichern …")}</button>
    </div>
    <p role="status">{valid ? message : tr("Bitte prüfe Anfang, Ende und Schnittbereiche.")}</p>
  </dialog>
}
