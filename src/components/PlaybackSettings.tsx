import { tr, language } from '../locale'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Captions, Settings2 } from 'lucide-react'
import { webVtt } from '../model/subtitles'

// Some WebViews expose alternate soundtracks only for particular containers.
interface AudioTrack { label: string; language: string; enabled: boolean }
type Media = HTMLMediaElement & { audioTracks?: ArrayLike<AudioTrack> & EventTarget }
const speeds = [.5,.75,1,1.25,1.5,2]
const speedLabel = (rate:number) => rate.toLocaleString(language()) + '×'

export function PlaybackSettings({player,video}:{player:RefObject<HTMLMediaElement|null>;video:boolean}) {
  const [speed,setSpeed] = useState(1)
  const [audio,setAudio] = useState<AudioTrack[]>([])
  const [subtitles,setSubtitles] = useState<TextTrack[]>([])
  const [error,setError] = useState('')
  const anchor = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const pending = useRef(0)
  useEffect(()=>{
    const el = player.current as Media
    const refresh = () => {
      setSpeed(el.playbackRate)
      setAudio(Array.from(el.audioTracks ?? []))
      setSubtitles(Array.from(el.textTracks).filter(t=>t.kind==='subtitles'||t.kind==='captions'))
    }
    const lists = [el.textTracks,el.audioTracks]
    const events = ['addtrack','removetrack','change']
    refresh()
    el.addEventListener('loadedmetadata',refresh)
    el.addEventListener('ratechange',refresh)
    for (const list of lists) for (const event of events) list?.addEventListener(event,refresh)
    return ()=>{
      pending.current++
      el.removeEventListener('loadedmetadata',refresh)
      el.removeEventListener('ratechange',refresh)
      for (const list of lists) for (const event of events) list?.removeEventListener(event,refresh)
      for (const track of el.querySelectorAll<HTMLTrackElement>('track[data-local]')) {
        URL.revokeObjectURL(track.src)
        track.remove()
      }
    }
  },[player])

  const choose = (track?:TextTrack) => {
    for (const t of Array.from(player.current!.textTracks)) {
      if (t.kind==='captions' || t.kind==='subtitles') t.mode = t===track?'showing':'disabled'
    }
  }
  const load = async (file:File) => {
    const id = ++pending.current
    setError('')
    if (file.size>5*1024*1024) return setError(tr("Untertitel dürfen höchstens 5 MB groß sein."))
    try {
      const vtt = webVtt(await file.text())
      const el = player.current
      if (!el || id!==pending.current) return
      const track = document.createElement('track')
      track.kind = 'subtitles'
      track.label = file.name
      track.dataset.local = ''
      track.src = URL.createObjectURL(new Blob([vtt],{type:'text/vtt'}))
      const reject = () => {
        URL.revokeObjectURL(track.src)
        track.remove()
        if (id===pending.current) setError(tr("Keine lesbaren Untertitel in dieser Datei."))
      }
      track.onerror = reject
      track.onload = () => {
        if (!track.track.cues?.length || id!==pending.current) return reject()
        choose(track.track)
      }
      el.appendChild(track)
      track.track.mode = 'hidden'
    } catch { if(id===pending.current) setError(tr("Wähle eine SRT- oder VTT-Datei mit Zeitangaben.")) }
  }

  return <>
    <button className="tool playback-options" title={tr("Wiedergabeeinstellungen")} aria-label={tr("Wiedergabeeinstellungen")}
      ref={anchor} popoverTarget="playback-settings"><Settings2 size={16}/>{speed!==1 && speedLabel(speed)}</button>
    <div className="playback-settings" id="playback-settings" popover="auto" role="group" aria-label={tr("Wiedergabeoptionen")}
      onToggle={e=>{
        const el = e.currentTarget
        if (!el.matches(':popover-open')) return
        const bounds = anchor.current!.getBoundingClientRect()
        el.style.left = Math.max(8,bounds.right-el.offsetWidth)+'px'
        el.style.bottom = Math.max(8,innerHeight-bounds.top+6)+'px'
      }}>
      <strong>{tr("Geschwindigkeit")}</strong>
      <div>{speeds.map(rate=><button key={rate} aria-pressed={rate===speed}
        onClick={()=>{player.current!.playbackRate=rate}}>{speedLabel(rate)}</button>)}</div>
      {audio.length>1 && <label>{tr("Tonspur")}
        <select aria-label={tr("Tonspur")} value={audio.findIndex(t=>t.enabled)} onChange={e=>{
          const selected = audio[Number(e.target.value)]
          selected.enabled=true
          for (const t of audio) if(t!==selected) t.enabled=false
          setAudio([...audio])
        }}>{audio.map((t,i)=><option value={i} key={i}>{t.label || t.language || tr("Spur ")+(i+1)}</option>)}</select>
      </label>}
      {video && <>
        {!!subtitles.length && <label>{tr("Untertitel")}
          <select aria-label={tr("Untertitel")} value={subtitles.findIndex(t=>t.mode==='showing')} onChange={e=>choose(subtitles[Number(e.target.value)])}>
            <option value="-1">{tr("Aus")}</option>
            {subtitles.map((t,i)=><option value={i} key={i}>{t.label || t.language || tr("Spur ")+(i+1)}</option>)}
          </select>
        </label>}
        <button className="button" onClick={()=>picker.current?.click()}><Captions size={16}/>{tr("Untertitel laden …")}</button>
        <input hidden ref={picker} type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" onChange={e=>{
          const file = e.currentTarget.files?.[0]
          if(file) void load(file)
          e.currentTarget.value=''
        }}/>
        {error && <span role="alert">{error}</span>}
      </>}
    </div>
  </>
}
