import { tr, translateLabel, language } from '../locale'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronUp, ChevronDown, FileDown, Maximize, MoveHorizontal, Paperclip, Printer, RectangleHorizontal, RectangleVertical, RotateCw, Scan, Scaling, X, ZoomIn, ZoomOut } from 'lucide-react'
import { CopyNameTaken, download, printDirect, systemPrint } from '../desktop'
import { fileType } from '../model/folder'
import { marginPresets, papers, printLayout, printSize, type Paper, type PrintSettings } from '../model/print'
import { readPrintDefaults } from '../model/printDefaults'
import { pageRange } from '../model/ranges'
import { loadPdfBytes } from '../pdf/pdfjs'
import type { PrintSource } from '../pdf/print'
import { PrintMargins } from './PrintMargins'
import { PrintStack, goToSheet, type Proof } from './PrintStack'
import { useDestination } from './PrintDestination'

const orientations = [
  ['auto','Auto',RotateCw],['portrait','Hochformat',RectangleVertical],['landscape','Querformat',RectangleHorizontal],
] as const
const modes = [
  ['original','Originalgröße',Scan],['fit','Einpassen',Scaling],['fill','Füllen',Maximize],['width','Breite in cm',MoveHorizontal],
] as const
const format = (n:number) => n.toLocaleString(language(),{maximumFractionDigits:2})
const printable = (name:string) => fileType(name).startsWith('image/') || /\.(pdf|eml|msg|pptx|odp|ppt|key|txt|md|markdown|log|csv|tsv)$/i.test(name)
type PDF = Awaited<ReturnType<typeof loadPdfBytes>>

function useAttachments(source:PrintSource, checked:number[]):{document?:PrintSource;error?:string} {
  const [result,setResult]=useState<{checked:number[];document?:PrintSource;error?:string}>()
  useEffect(()=>{
    if (!checked.length) return
    let live=true
    void import('../pdf/print').then(({withAttachments})=>withAttachments(source,checked)).then(document=>{
      if (live) setResult({checked,document})
    }).catch(e=>{if (live) setResult({checked,error:e.message})})
    return ()=>{live=false}
  },[source,checked])
  if (!checked.length) return {document:source}
  return result?.checked===checked ? result : {}
}

// The proof, export and printer all use the same immutable output. A stale
// render must never enable a new job after a setting or attachment changes.
function useProof(source:PrintSource|undefined, settings:PrintSettings, original:boolean, numbers:number[]|null) {
  const request = useMemo(()=>({source,settings,original,numbers}),[source,settings,original,numbers])
  const [proof,setProof]=useState<Proof & {request:typeof request}>()
  const [failure,setFailure]=useState<{request:typeof request;message:string}>()
  useEffect(()=>{
    if (!source || !numbers?.length) return
    let cancelled=false
    let pdf:PDF|undefined
    const prepare=async()=>{
      const {composePrint}=await import('../pdf/print')
      const {bytes,sizes}=await composePrint(source,numbers,settings,original)
      if (cancelled) return
      pdf=await loadPdfBytes(bytes.slice())
      if (cancelled) await pdf.loadingTask.destroy()
      else setProof({request,pdf,bytes,sizes})
    }
    const timer=setTimeout(()=>void prepare().catch(e=>{
      if (!cancelled) setFailure({request,message:e instanceof Error && (e.message.startsWith(tr("„")) || e.message.startsWith(tr("Das Papier"))) ? e.message : tr("Die Vorschau konnte nicht erstellt werden.")})
    }),120)
    return ()=>{cancelled=true; clearTimeout(timer); void pdf?.loadingTask.destroy()}
  },[request,source,settings,original,numbers])
  return {proof:proof?.request===request ? proof : undefined,error:failure?.request===request ? failure.message : ''}
}

export function PrintDialog({source,onClose}:{source:PrintSource;onClose:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const stage=useRef<HTMLDivElement>(null)
  const [page,setPage]=useState(1)
  const [zoom,setZoom]=useState(false)
  const [defaults]=useState(readPrintDefaults)
  const [showMargin,setShowMargin]=useState(defaults.guides)
  const [range,setRange]=useState('all')
  const [custom,setCustom]=useState('')
  const [checked,setChecked]=useState<number[]>([])
  const [original,setOriginal]=useState(!!source.invoice)
  const [busy,setBusy]=useState(false)
  const [outputError,setOutputError]=useState('')
  const attachmentsResult=useAttachments(source,checked)
  const input=attachmentsResult.document
  const total=input ? (input.photos ? input.pages.length : input.document.getPageCount()) : 0
  const chooseAttachments=(items:number[])=>{
    setChecked(items)
    setRange('all')
    setCustom('')
    setPage(1)
  }
  const [settings,setSettings]=useState<PrintSettings>({
    paper:defaults.paper,orientation:defaults.orientation,perSheet:source.photos?Math.min(9,total):1,
    margins:marginPresets[source.photos?defaults.photos:defaults.documents].values,mode:'original',width:10,marks:false,
  })
  const {paper,orientation,mode,width}=settings
  const destination=useDestination(original?undefined:paper,defaults.system)
  const numbers=useMemo(()=>{
    if (range==='custom') return pageRange(custom,total)
    if (range==='current') return [source.current]
    if (range==='selected') return source.selected
    return Array.from({length:total},(_,i)=>i+1)
  },[range,custom,total,source])
  const patch=(change:Partial<PrintSettings>)=>{
    setSettings(s=>({...s,...change}))
    if (change.perSheet) setPage(1)
  }
  const perSheet=Math.min(settings.perSheet,numbers?.length || 1)
  const mirror=settings.mirror ?? destination.duplex
  const layout=useMemo(()=>({...settings,perSheet,mirror}),[settings,perSheet,mirror])
  const {proof,error}=useProof(input,layout,original,numbers)
  const [rendered,setRendered]=useState<PDF>()
  const [failed,setFailed]=useState<PDF>()
  const pdf=proof?.pdf
  const count=pdf?.numPages ?? 1
  const size=proof?.sizes[page-1]
  const ready=!!pdf && rendered===pdf && failed!==pdf && !busy
  const move=(step:number)=>goToSheet(stage.current,Math.min(count,Math.max(1,page+step)))
  const photoLayout=useMemo(()=>{
    if (!source.photos || !numbers?.length) return
    const chosen=perSheet===1 ? numbers.slice(page-1,page) : numbers
    return printLayout(chosen.map(i=>{
      const p=source.pages[i-1]
      return printSize(p,source.sources[p.sourceId])
    }),layout,perSheet===1?page-1:0)
  },[numbers,source,layout,page,perSheet])
  const slot=photoLayout?.slots[perSheet===1 ? 0 : (page-1)*perSheet]
  const image=mode==='fill'?slot?.box:slot?.image
  const estimate=source.photos && numbers?.some(i=>!source.sources[source.pages[i-1].sourceId].printSize)
  useEffect(()=>{dialog.current?.showModal(); dialog.current?.focus()},[])
  const submit=async(save:boolean)=>{
    if (!proof || !ready || (!save && destination.disabled)) return
    setBusy(true)
    setOutputError('')
    try {
      if (save) {
        if (!await download(proof.bytes,source.title+tr(" – Druck.pdf"),'application/pdf',true)) return
      } else if (destination.job) await printDirect(proof.bytes,destination.job)
      else await systemPrint(proof.bytes,source.title)
      dialog.current?.close()
    } catch (error) {
      setOutputError(error instanceof CopyNameTaken?tr("Bitte wähle für die Druckkopie einen neuen Namen."):save?tr("PDF konnte nicht gesichert werden."):tr("Druck fehlgeschlagen. Prüfe den Drucker oder wähle eine andere Ausgabe."))
    } finally {setBusy(false)}
  }
  const attachments=source.photos ? [] : source.attachments
  const available=attachments.flatMap((item,i)=>printable(item.name)?[i]:[])
  const problem=attachmentsResult.error || (!input?tr("Anhänge werden vorbereitet …"):'')
    || (!numbers?.length?tr("Bitte gültige Seiten angeben."):'') || error || (pdf && failed===pdf?tr("Die Seite konnte nicht angezeigt werden."):'')
  return <dialog ref={dialog} className={'dialog print-layout'+(source.photos?'':' document-proof')} aria-label={tr("Druckvorschau")}
    onClose={onClose} onCancel={e=>{if(busy)e.preventDefault()}}
    onKeyDown={e=>{
      if ((e.target as Element).closest('input,select,textarea') || busy) return
      if (e.key==='ArrowLeft' || e.key==='PageUp') {e.preventDefault();move(-1)}
      if (e.key==='ArrowRight' || e.key==='PageDown') {e.preventDefault();move(1)}
    }}>
    <header>
      <h2>{tr("Druckvorschau")}</h2><span title={source.title}>{source.title}</span>
      <button className="tool" aria-label={tr("Druckvorschau schließen")} disabled={busy} onClick={()=>dialog.current?.close()}><X size={17}/></button>
    </header>
    <div className="print-grid">
      <div className="print-proof">
        {proof && !problem ?
          <PrintStack stage={stage} proof={proof} page={page} setPage={setPage} zoom={zoom}
            guides={showMargin && !original ? layout : undefined}
            grayscale={destination.grayscale} onReady={setRendered} onFailure={setFailed}/>
          : <div className="print-status" role="status">{problem || tr("Vorschau wird erstellt …")}</div>}
        <div className="print-pager">
          <small>{image ? (perSheet>1?tr("Erstes Bild"):tr("Druckmaß"))+' · '+format(image.w/10)+' × '+format(image.h/10)+' cm'
            : size && Math.round(size.width*25.4/72)+' × '+Math.round(size.height*25.4/72)+' mm'}</small>
          {count>1 && <div>
            <button className="tool" aria-label={tr("Vorherige Druckseite")} disabled={page<=1} onClick={()=>move(-1)}><ChevronUp size={16}/></button>
            <span aria-live="polite">{tr("Seite")} {page} {tr("von")} {count}</span>
            <button className="tool" aria-label={tr("Nächste Druckseite")} disabled={page>=count} onClick={()=>move(1)}><ChevronDown size={16}/></button>
          </div>}
          <button className="tool" aria-label={zoom?tr("Ganze Druckseite"):tr("Druckvorschau vergrößern")} disabled={!proof} onClick={()=>setZoom(!zoom)}>{zoom?<ZoomOut size={16}/>:<ZoomIn size={16}/>}</button>
        </div>
      </div>
      <fieldset className="print-controls" disabled={busy}>
        {destination.controls}
        {(total>1 || available.length>0) && <>
          <label className="print-row"><span>{source.photos?tr("Bilder"):tr("Seiten")}</span><select disabled={total<=1} value={range} onChange={e=>{setRange(e.target.value);setPage(1)}}>
            <option value="all">{input?tr("Alle (")+total+')':tr("Alle")}</option>
            <option value="current">{source.photos?tr("Aktuelles Bild"):tr("Aktuelle Seite")} ({source.current})</option>
            {!!source.selected.length && source.selected.length<total && <option value="selected">{tr("Auswahl (")}{source.selected.length})</option>}
            <option value="custom">{tr("Eigener Bereich")}</option>
          </select></label>
          {range==='custom' && <input className="print-range" aria-label={tr("Seitenbereich")} value={custom} aria-invalid={!numbers}
            placeholder={tr("z. B. 1–3, 5")} onChange={e=>{setCustom(e.target.value);setPage(1)}}/>}
        </>}
        {!!attachments.length && <section className="print-files">
          <div><Paperclip size={14}/><strong>{tr("Anhänge")}</strong>
            <button disabled={!available.length} onClick={()=>{chooseAttachments(checked.length===available.length?[]:available)}}>{checked.length===available.length?tr("Keine"):tr("Alle")}</button>
          </div>
          {attachments.map(({name},i)=><label className="print-check" key={i} title={name}>
            <input type="checkbox" disabled={!printable(name)} checked={checked.includes(i)} onChange={e=>{
              chooseAttachments(e.target.checked?[...checked,i]:checked.filter(k=>k!==i))
            }}/><span>{name}</span>{!printable(name) && <small>{tr("Nicht druckbar")}</small>}
          </label>)}
        </section>}
        <section>
          <h3>{tr("Seitenlayout")}</h3>
          <label className="print-row"><span>{tr("Papier")}</span><select value={original?'document':paper} onChange={e=>{
            setOriginal(e.target.value==='document')
            patch(e.target.value==='document'?{}:{paper:e.target.value as Paper})
          }}>
            {!source.photos && <option value="document">{tr("Wie im Dokument")}</option>}
            {(Object.keys(papers) as Paper[]).map(name=><option key={name} value={name}>{translateLabel(name)} · {papers[name].map(format).join(' × ')} mm</option>)}
          </select></label>
          {!original && <>
            <div className="print-segments" role="group" aria-label={tr("Ausrichtung")}>
              {orientations.map(([value,label,Icon])=><button key={value} aria-pressed={orientation===value} onClick={()=>patch({orientation:value})}><Icon size={15}/>{translateLabel(label)}</button>)}
            </div>
            <h3>{source.photos?tr("Bildgröße"):tr("Skalierung")}</h3>
            <div className="print-modes">
              {modes.filter(([value])=>source.photos || value==='original' || value==='fit').map(([value,label,Icon])=>
                <button key={value} aria-pressed={mode===value} onClick={()=>patch({mode:value})}><Icon size={15}/>{translateLabel(label)}</button>)}
            </div>
            {mode==='width' && <label className="print-row"><span>{tr("Breite (cm)")}</span><input type="number" step=".1" min=".1" max="120" value={width}
              onChange={e=>patch({width:Math.min(120,Math.max(.1,Number(e.target.value)))})}/></label>}
            {mode==='original' && estimate && <small>{tr("Maßangabe fehlt. Lange Seite auf bis zu 14,8 cm geschätzt.")}</small>}
            {photoLayout?.limited && <small>{tr("Auf den verfügbaren Platz verkleinert.")}</small>}
            {!!numbers && numbers.length>1 && <label className="print-row"><span>{source.photos?tr("Bilder"):tr("Seiten")} {tr("pro Blatt")}</span>
              <select className="print-count" value={perSheet} onChange={e=>patch({perSheet:Number(e.target.value)})}>
                {Array.from({length:Math.min(16,numbers.length)},(_,i)=><option key={i}>{i+1}</option>)}
              </select>
            </label>}
            <PrintMargins layout={layout} patch={patch} showMargin={showMargin} setShowMargin={setShowMargin}
              multiple={(numbers?.length ?? 0)>perSheet}/>
          </>}
        </section>
        {destination.extra}
      </fieldset>
    </div>
    {source.invoice && proof && <p className="print-invoice-note">{!source.photos && proof && proof.bytes===source.bytes && source.originalInvoice
      ? tr("Die PDF-Kopie enthält die eingebettete Rechnungs-XML.")
      : tr("Geänderte Druckkopien enthalten keine Rechnungs-XML. Das Original bleibt erhalten.")}</p>}
    {outputError && <p role="alert">{outputError}</p>}
    <footer>
      <button className="button is-quiet" title={tr("Als PDF sichern …")} disabled={!ready} onClick={()=>void submit(true)}><FileDown size={16}/>{tr("Als PDF sichern …")}</button>
      <button className="button" disabled={busy} onClick={()=>dialog.current?.close()}>{tr("Abbrechen")}</button>
      <button className="button is-primary" disabled={!ready || destination.disabled} onClick={()=>void submit(false)}><Printer size={16}/>{busy?tr("Bitte warten …"):destination.label}</button>
    </footer>
  </dialog>
}
