import { tr } from '../locale'
import {useEffect,useRef,useState} from 'react'
import {ChevronLeft, ChevronRight, X, FilePlus2} from 'lucide-react'
import type {Page,Sources} from '../model/types'
import type {FieldValues} from '../model/forms'
import {loadPdfBytes} from '../pdf/pdfjs'
import {pagePng} from './AreaCopy'

type PDF=Awaited<ReturnType<typeof loadPdfBytes>>
type Props={pages:Page[];sources:Sources;fields:FieldValues;start:number;title:string;close:()=>void}

function RightPage({pdf,number}:{pdf:PDF;number:number}) {
  const box=useRef<HTMLDivElement>(null)
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    let live=true
    const canvas=document.createElement('canvas')
    let cancel:(()=>void)|undefined
    void pdf.getPage(number).then(async page=>{
      if(!live) return
      const {width,height}=page.getViewport({scale:1})
      const viewport=page.getViewport({scale:Math.min(3,2400/Math.max(width,height))})
      canvas.width=Math.ceil(viewport.width)
      canvas.height=Math.ceil(viewport.height)
      const task=page.render({canvas,viewport})
      cancel=()=>task.cancel()
      await task.promise
      if(live) box.current!.replaceChildren(canvas)
    }).catch(()=>{if(live)setFailed(true)})
    return ()=>{live=false;cancel?.();canvas.remove()}
  },[pdf,number])
  return <div ref={box}>{failed?tr("Seite nicht lesbar"):null}</div>
}

function LeftPage({page,sources,fields}:{page:Page;sources:Sources;fields:FieldValues}) {
  const [image,setImage]=useState('')
  useEffect(()=>{
    let live=true,url=''
    void pagePng(page,sources,fields).then(blob=>{
      if(live) setImage(url=URL.createObjectURL(blob))
    }).catch(()=>{if(live)setImage('error')})
    return ()=>{live=false;if(url)URL.revokeObjectURL(url)}
  },[page,sources,fields])
  return <div>{image==='error'?tr("Seite nicht lesbar"):image && <img src={image} alt={tr("Aktuelle Seite")}/>}</div>
}

export function CompareDialog({pages,sources,fields,start,title,close}:Props) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [file,setFile]=useState<File>()
  const [pdf,setPdf]=useState<PDF>()
  const [error,setError]=useState(false)
  const [index,setIndex]=useState(Math.max(0,start))
  const [overlay,setOverlay]=useState(false)
  useEffect(()=>dialog.current!.showModal(),[])
  useEffect(()=>{
    if(!file) return
    let live=true,doc:PDF|undefined
    void file.arrayBuffer().then(data=>loadPdfBytes(new Uint8Array(data))).then(result=>{
      doc=result
      if(live) setPdf(result)
      else void result.loadingTask.destroy()
    }).catch(()=>{if(live)setError(true)})
    return ()=>{live=false;void doc?.loadingTask.destroy()}
  },[file])
  const count=Math.max(pages.length,pdf?.numPages||0)
  const both=!!pdf && index<pdf.numPages && index<pages.length
  return <dialog className="dialog compare" ref={dialog} onClose={close} aria-label={tr("Dokumente vergleichen")}
    onKeyDown={e=>{
      if(e.key==='ArrowRight') setIndex(Math.min(count-1,index+1))
      if(e.key==='ArrowLeft') setIndex(Math.max(0,index-1))
    }}>
    <header>
      <label className="button"><FilePlus2 size={16}/>{tr("Vergleichs-PDF wählen")}
        <input type="file" accept=".pdf,application/pdf" onChange={e=>{
          const next=e.target.files?.[0]
          if(next){setFile(next);setPdf(undefined);setError(false);setIndex(Math.min(index,pages.length-1))}
          e.target.value=''
        }}/>
      </label>
      <label><input type="checkbox" checked={overlay && both} disabled={!both} onChange={e=>setOverlay(e.target.checked)}/> {tr("Unterschiede hervorheben")}</label>
      <button className="tool" aria-label={tr("Schließen")} onClick={close}><X size={17}/></button>
    </header>
    <div className="compare-titles"><span>{title}</span><span>{file?.name}</span></div>
    <section className={overlay && both?'difference':''}>
      {pages[index]?<LeftPage key={pages[index].id} page={pages[index]} sources={sources} fields={fields}/>:<div>{tr("Keine Seite")}</div>}
      {pdf && index<pdf.numPages?<RightPage key={index} pdf={pdf} number={index+1}/>:
        <div role="status">{error?tr("PDF nicht lesbar oder passwortgeschützt."):pdf?tr("Keine Seite"):file?tr("Wird geladen …"):tr("Wähle eine zweite PDF.")}</div>}
    </section>
    <footer><button className="tool" aria-label={tr("Vorherige Seite")} onClick={()=>setIndex(index-1)} disabled={!index}><ChevronLeft/></button>
      {tr("Seite")} {index+1} {tr("von")} {count}
      <button className="tool" aria-label={tr("Nächste Seite")} onClick={()=>setIndex(index+1)} disabled={index+1>=count}><ChevronRight/></button></footer>
  </dialog>
}
