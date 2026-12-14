import { Camera, Copy, Download } from 'lucide-react'
import { useId, useRef, useState, type RefObject } from 'react'
import { copyPng, CopyNameTaken, download } from '../desktop'
import { tr } from '../locale'

type Shot = { time:string; width:number; height:number }

export function FrameCapture({player,name,format}:{player:RefObject<HTMLMediaElement|null>;name:string;format:(seconds:number)=>string}) {
  const id=useId()
  const anchor=useRef<HTMLButtonElement>(null)
  const canvas=useRef<HTMLCanvasElement>(null)
  const [shot,setShot]=useState<Shot>()
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)

  // Freeze pixels on the first click, before the user chooses copy or save.
  const capture=()=>{
    const video=player.current
    const image=canvas.current!
    setMessage('')
    setShot(undefined)
    try {
      if (!(video instanceof HTMLVideoElement) || video.readyState<2 || video.seeking) throw new Error()
      image.width=video.videoWidth
      image.height=video.videoHeight
      image.getContext('2d')!.drawImage(video,0,0)
      setShot({time:format(video.currentTime),width:image.width,height:image.height})
    } catch { setMessage(tr("Dieses Videobild ist noch nicht verfügbar.")) }
  }
  const output=async (copy:boolean)=>{
    if (!shot || busy) return
    setBusy(true)
    setMessage('')
    try {
      const png=new Promise<Blob>((resolve,reject)=>canvas.current!.toBlob(blob=>blob ? resolve(blob) : reject(),'image/png'))
      if (copy) {
        await copyPng(png)
        setMessage(tr("Bild kopiert."))
      } else {
        const base=name.replace(/\.[^.]+$/,'')
        const filename=base+' – '+shot.time.replaceAll(':','-')+'.png'
        if (await download(new Uint8Array(await (await png).arrayBuffer()),filename,'image/png',true)) setMessage(tr("Standbild gesichert."))
      }
    } catch (error) {
      setMessage(error instanceof CopyNameTaken ? tr("Diese Datei gibt es schon. Wähle für die Kopie einen neuen Namen.") :
        copy ? tr("Das Bild konnte nicht in die Zwischenablage kopiert werden.") : tr("Das Standbild konnte nicht gesichert werden."))
    } finally {setBusy(false)}
  }
  const label=tr("Standbild aufnehmen")
  return <>
    <button className="tool" aria-label={label} title={label} ref={anchor} popoverTarget={id} disabled={busy} onClick={capture}><Camera/></button>
    <div id={id} popover="auto" role="group" aria-label={label} className="frame-capture" onToggle={e=>{
      const panel=e.currentTarget
      if (!panel.matches(':popover-open')) {
        canvas.current!.width=canvas.current!.height=0
        setShot(undefined)
        return
      }
      const rect=anchor.current!.getBoundingClientRect()
      panel.style.left=Math.max(8,rect.right-panel.offsetWidth)+'px'
      panel.style.bottom=Math.max(8,innerHeight-rect.top+8)+'px'
      panel.style.maxHeight=Math.max(100,rect.top-16)+'px'
    }}>
      <canvas hidden={!shot} ref={canvas}/>
      {shot && <>
        <div><time>{shot.time}</time><span>{shot.width} × {shot.height} px</span></div>
        <button disabled={busy} onClick={()=>void output(true)}><Copy/>{tr("Standbild kopieren")}</button>
        <button disabled={busy} onClick={()=>void output(false)}><Download/>{tr("Als PNG sichern …")}</button>
      </>}
      {message && <small role="status">{message}</small>}
    </div>
  </>
}
