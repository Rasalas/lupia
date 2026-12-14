import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ArrowDownToLine, ChevronDown, ChevronUp, RefreshCw, WrapText } from 'lucide-react'
import { openLog, pathOf } from '../desktop'
import { tr } from '../locale'
import TextReader from './TextReader'
import { watchFile } from './FileChanges'

type Reader = Awaited<ReturnType<typeof openLog>>
type Page = Awaited<ReturnType<Reader['page']>> & { reader:Reader; ends:number[]; bottom:boolean }

export default function LogPreview({file,remember}:{file:File;remember:boolean}) {
  const path = pathOf(file)
  const host = useRef<HTMLDivElement>(null)
  const [page,setPage] = useState<Page>()
  const [error,setError] = useState(false)
  const [pending,setPending] = useState(false)
  const [busy,setBusy] = useState(false)
  const [wrap,setWrap] = useState(false)
  const [follow,setFollow] = useState(true)
  const request = useRef(0)
  const atEnd = ()=>{
    const el = host.current?.querySelector('.text-preview')
    return el && el.scrollHeight-el.scrollTop-el.clientHeight < 3
  }
  const reading = ()=> !atEnd() || !window.getSelection()?.isCollapsed ||
    host.current?.querySelector('.reader-notes,mark[data-mark],textarea')

  async function load(ends?:number[],bottom=true,auto=false) {
    const id=++request.current
    if (!auto) setBusy(true)
    try {
      // Reopen the path after rotation or truncation. Never use an old cursor
      // with the replacement file.
      const reader=ends && page ? page.reader : await openLog(file)
      const next=await reader.page(ends?.at(-1))
      if (id!==request.current) return
      if (auto && reading()) {setPending(true);return}
      setPage({...next,reader,ends:ends ?? [reader.size],bottom})
      setError(false)
      setPending(false)
    } catch { if (id===request.current) setError(true) }
    finally { if (id===request.current) setBusy(false) }
  }
  const start = useEffectEvent(()=>{void load()})
  const changed = useEffectEvent(()=>{
    if (!follow || busy || page?.ends.length!==1 || reading()) setPending(true)
    else void load(undefined,true,true)
  })
  useEffect(()=>{
    start()
    const stop=path && watchFile(path,1500,()=>changed())
    return ()=>{request.current++;if (stop) stop()}
  },[file,path])

  if (!page) return <p className="preview-message" role="status">{error ? tr("Datei konnte nicht gelesen werden.") : tr("Wird geladen …")}</p>
  const {ends,before,text} = page
  const paged=before>0 || ends.length>1
  return <div ref={host} className="log-preview" data-wrap={wrap}>
    <TextReader key={ends.length} text={text} remember={remember} clipped={false} markdown={false} logStart={page.bottom?'bottom':'top'}/>
    <nav aria-label={tr("Protokollabschnitte")}>
      {paged && <button className="tool" disabled={busy || !before || pending} onClick={()=>load([...ends,before])}>
        <ChevronUp size={15}/>{tr("Ältere Zeilen")}</button>}
      {error && <span role="alert">{tr("Datei konnte nicht gelesen werden.")}</span>}
      {pending || error ? <button className="tool log-refresh" disabled={busy} onClick={()=>load()}>
        <RefreshCw size={14}/>{tr("Änderungen anzeigen")}</button> :
        paged && <span role="status">{ends.length===1 ? tr("Dateiende") : tr("Abschnitt {0} vom Ende",ends.length)}</span>}
      {paged && <button className="tool" disabled={busy || ends.length===1 || pending} onClick={()=>load(ends.slice(0,-1),false)}>
        {tr("Neuere Zeilen")}<ChevronDown size={15}/></button>}
      {ends.length>1 && <button className="tool" disabled={busy} title={tr("Zum Dateiende")} aria-label={tr("Zum Dateiende")}
        onClick={()=>load()}><ArrowDownToLine size={15}/></button>}
      {path && <button className="tool log-live" aria-label={tr("Dateiende folgen")} title={tr("Dateiende folgen")}
        aria-pressed={follow && !pending && ends.length===1} onClick={()=>{
          if (!follow || pending || ends.length>1) { setFollow(true);void load() }
          else { setFollow(false);request.current++;setBusy(false) }
        }}>{tr("Live")}</button>}
      <button className="tool" aria-label={tr("Zeilenumbruch")} title={tr("Zeilenumbruch")}
        aria-pressed={wrap} onClick={()=>{
          const bottom=atEnd()
          setWrap(!wrap)
          if (bottom) requestAnimationFrame(()=>{
            const el=host.current?.querySelector('.text-preview')
            if (el) el.scrollTop=el.scrollHeight
          })
        }}><WrapText size={16}/></button>
    </nav>
  </div>
}
