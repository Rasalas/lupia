import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react'
import type { Page, Sources } from '../model/types'
import type { FieldValues } from '../model/forms'
import { isDesktop } from '../desktop'
import { pagePng } from './AreaCopy'

interface Props { pages:Page[]; index:number; sources:Sources; fields:FieldValues; close:(index:number)=>void }

function Slide({page,number,sources,fields,active,onReady}: Omit<Props,'pages'|'index'|'close'> & {
  page: Page; number:number; active:boolean; onReady:(index:number)=>void
}) {
  const [url,setUrl] = useState('')
  const [failed,setFailed] = useState(false)
  useEffect(() => {
    let src = '', live = true
    void pagePng(page,sources,fields).then(data => {
      if (!live) return
      src = URL.createObjectURL(data)
      setUrl(src)
    }).catch(()=>{if (live) setFailed(true)})
    return () => { live=false; if (src) URL.revokeObjectURL(src) }
  },[page,sources,fields])
  const [loaded,setLoaded] = useState(false)
  useEffect(()=>{ if (active && loaded) onReady(number) },[active,loaded,number,onReady])
  if (failed) return active && <span>Folie nicht verfügbar</span>
  return url ? <img hidden={!active} src={url} alt={'Folie '+number} onLoad={()=>setLoaded(true)} onError={()=>setFailed(true)} /> :
    active && <span>Folie wird geladen …</span>
}

export function Presentation({ pages,index,sources,fields,close }:Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [slide,show] = useState(index)
  const [ready,setReady] = useState(0)
  const [seconds,setSeconds] = useState(10)
  const [playing,setPlaying] = useState(false)
  const last = pages.length-1
  const auto = playing && slide<last
  useEffect(() => {
    const el = dialog.current!
    const parent = el.parentElement!
    let live = true
    if (isDesktop) {
      el.showModal()
      const entered = import('@tauri-apps/api/window').then(async ({getCurrentWindow})=>{
        const win = getCurrentWindow()
        if (await win.isFullscreen() || !live) return
        await win.setFullscreen(true)
        return win
      }).catch(()=>undefined)
      return () => {
        live = false
        void entered.then(win=>win?.setFullscreen(false)).catch(()=>{})
      }
    }
    if (!document.fullscreenEnabled || document.fullscreenElement || !parent.requestFullscreen) {
      el.showModal()
      return
    }
    const onChange = () => { if (!document.fullscreenElement && el.open) el.close() }
    document.addEventListener('fullscreenchange',onChange)
    // WebKit can cover a modal if its ancestor enters fullscreen afterwards.
    void parent.requestFullscreen().catch(()=>{}).then(() => { if (live) el.showModal() })
    return () => {
      live = false
      document.removeEventListener('fullscreenchange',onChange)
      if (document.fullscreenElement === parent) void document.exitFullscreen().catch(()=>{})
    }
  },[])
  useEffect(()=>{
    if (!auto || ready!==slide+1) return
    const id = setTimeout(()=>show(slide+1),seconds*1000)
    return ()=>clearTimeout(id)
  },[auto,slide,ready,seconds])
  useEffect(()=>{
    const el = dialog.current!
    let timer:number
    const wake = () => {
      el.classList.remove('idle')
      clearTimeout(timer)
      timer = window.setTimeout(()=>el.classList.add('idle'),2400)
    }
    wake()
    el.addEventListener('pointermove',wake)
    el.addEventListener('keydown',wake)
    return ()=>{clearTimeout(timer); el.removeEventListener('pointermove',wake); el.removeEventListener('keydown',wake)}
  },[])
  const go = (n:number) => { setPlaying(false); show(Math.min(last,Math.max(0,n))) }
  const toggle = () => { if (slide===last) show(0); setPlaying(!auto) }
  return <dialog ref={dialog} className="presentation" aria-label="Präsentation" onClose={()=>close(slide)}
    onClick={e=>{ if (e.target instanceof HTMLImageElement) go(slide+(e.clientX<innerWidth*.3?-1:1)) }}
    onKeyDown={e=>{
      if (e.key==='Escape') dialog.current?.close()
      else if (e.target instanceof HTMLSelectElement) return
      else if (e.key===' ' && auto) setPlaying(false)
      else if (['ArrowRight','ArrowDown','PageDown',' '].includes(e.key)) go(slide+1)
      else if (['ArrowLeft','ArrowUp','PageUp','Backspace'].includes(e.key)) go(slide-1)
      else if (e.key==='Home') go(0)
      else if (e.key==='End') go(last)
      else return
      e.preventDefault()
    }}>
    {[slide,slide+1,slide-1].map(i=>pages[i] && <Slide key={pages[i].id} page={pages[i]} number={i+1}
      sources={sources} fields={fields} active={i===slide} onReady={setReady}/>)}
    <nav>
      <button className="tool" aria-label="Vorherige Folie" disabled={!slide} onClick={()=>go(slide-1)}><ChevronLeft size={18}/></button>
      <span aria-live="polite">{slide+1} / {pages.length}</span>
      <button className="tool" aria-label="Nächste Folie" disabled={slide===last} onClick={()=>go(slide+1)}><ChevronRight size={18}/></button>
      {last>0 && <>
        <button className="tool" aria-label={auto?'Wiedergabe pausieren':'Automatisch abspielen'} title={auto?'Wiedergabe pausieren':'Automatisch abspielen'}
          onClick={toggle}>{auto?<Pause size={16}/>:<Play size={16}/>}</button>
        <select aria-label="Sekunden pro Folie" value={seconds} onChange={e=>{setSeconds(Number(e.target.value));dialog.current?.focus()}}>
          {[5,10,15,30].map(n=><option key={n} value={n}>{n} s</option>)}
        </select>
      </>}
      <button className="tool" title="Präsentation beenden (Esc)" aria-label="Präsentation beenden" onClick={()=>dialog.current?.close()}><X size={18}/></button>
    </nav>
  </dialog>
}
