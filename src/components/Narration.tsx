import { tr } from '../locale'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Mic, Square } from 'lucide-react'

interface Props {
  player:RefObject<HTMLVideoElement|null>; play:()=>void; change:(audio:string)=>void
  busy:boolean; recording:boolean; setRecording:(v:boolean)=>void
}
export function Narration({player,play,change,busy,recording,setRecording}: Props) {
  const current = useRef<MediaRecorder|null>(null)
  const [message,setMessage] = useState('')
  const [audio,setAudio] = useState('')
  const [waiting,setWaiting] = useState(false)
  const live = useRef(false)
  useEffect(()=>{
    live.current=true
    const el = player.current!
    const stop = ()=>{ if (current.current?.state==='recording') current.current.stop() }
    el.addEventListener('pause',stop)
    return ()=>{ live.current=false; el.removeEventListener('pause',stop);stop();current.current?.stream.getTracks().forEach(t=>t.stop()) }
  },[player])
  const start = async () => {
    setMessage('')
    setWaiting(true)
    let stream:MediaStream|undefined
    try {
      stream=await navigator.mediaDevices.getUserMedia({audio:true})
      if(!live.current) {stream.getTracks().forEach(t=>t.stop());return}
      const recorder = new MediaRecorder(stream)
      current.current=recorder
      const chunks:Blob[]=[]
      let size=0
      recorder.ondataavailable=e=>{
        size+=e.data.size
        chunks.push(e.data)
        if(size>16*1024*1024 && recorder.state==='recording') recorder.stop()
      }
      recorder.onstop=()=>{
        recorder.stream.getTracks().forEach(t=>t.stop())
        if (!live.current) return
        setRecording(false)
        player.current?.pause()
        if (!size || size>16*1024*1024) return setMessage(tr("Keine Aufnahme oder Aufnahme größer als 16 MiB."))
        const reader=new FileReader()
        reader.onload=()=>{
          if (!live.current) return
          const data=String(reader.result)
          setAudio(data)
          change(data.split(',')[1])
        }
        reader.readAsDataURL(new Blob(chunks,{type:recorder.mimeType}))
      }
      player.current!.muted=true
      recorder.start(1000)
      setRecording(true)
      play()
    } catch {
      stream?.getTracks().forEach(t=>t.stop())
      setMessage(tr("Mikrofon nicht verfügbar. Prüfe die Berechtigung."))
    } finally {setWaiting(false)}
  }
  return <div className="narration">
    <button className="button" disabled={busy||waiting} onClick={()=>{
      if(recording) current.current?.stop()
      else void start()
    }}>{recording?<><Square size={13}/>{tr("Aufnahme stoppen")}</>:<><Mic size={14}/>{tr("Neu einsprechen")}</>}</button>
    {audio && !recording && <><audio controls src={audio}/><button className="button" disabled={busy} onClick={()=>{setAudio('');change('')}}>{tr("Aufnahme entfernen")}</button></>}
    <small role="status">{message || (recording?tr("Mikrofon aktiv"):audio?tr("Aufnahme ersetzt den Originalton ab Schnittbeginn."):'')}</small>
  </div>
}
