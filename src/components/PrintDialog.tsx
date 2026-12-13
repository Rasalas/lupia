import { useEffect, useRef, useState } from 'react'
import { papers, printLayout, type PrintSettings } from '../model/print'
import { printSize } from '../model/print'
import { loadPdfBytes } from '../pdf/pdfjs'
import type { Page, Sources } from '../model/types'
import type { FieldValues } from '../model/forms'

interface Props {
  pages: Page[]
  sources: Sources
  fields: FieldValues
  onClose: () => void
  onPrint: (settings: PrintSettings, save: boolean) => void
}

export function PrintDialog({ pages, sources, fields, onClose, onPrint }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [showMargin, setShowMargin] = useState(true)
  const [sheet, setSheet] = useState(0)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState(false)
  const [settings, setSettings] = useState<PrintSettings>({
    paper: 'A4', orientation: 'auto', perSheet: Math.min(9,pages.length), margin: 8, mode: 'original', width: 10, marks: false,
  })
  const { paper, orientation, perSheet, margin, mode, width, marks } = settings
  const patch = (change: Partial<PrintSettings>) => { setSettings({ ...settings, ...change }); setSheet(0) }
  const count = Math.ceil(pages.length/perSheet)
  const layout = printLayout(pages.map((p) => printSize(p,sources[p.sourceId])), settings)
  const slot = layout.slots[sheet*perSheet]
  const image = mode === 'fill' ? slot.box : slot.image
  const estimate = pages.slice(sheet*perSheet,(sheet+1)*perSheet).some(p => sources[p.sourceId].kind === 'image' && !sources[p.sourceId].printSize)
  const cm = (n: number) => (n/10).toLocaleString('de-DE',{maximumFractionDigits:2})
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let live = true
    setReady(false)
    setError(false)
    const render = async () => {
      const { printSheets } = await import('../pdf/print')
      const data = await printSheets(pages,sources,fields,settings,sheet)
      if (!live) return
      const pdf = await loadPdfBytes(data)
      try {
        const page = await pdf.getPage(1)
        const viewport = page.getViewport({ scale: 1.15 })
        const buffer = document.createElement('canvas')
        buffer.width = Math.ceil(viewport.width)
        buffer.height = Math.ceil(viewport.height)
        await page.render({ canvas: buffer, viewport }).promise
        if (!live) return
        const target = canvas.current!
        target.width = buffer.width
        target.height = buffer.height
        const proof = target.getContext('2d')!
        proof.drawImage(buffer,0,0)
        if (showMargin && layout.margin) {
          const inset = layout.margin * target.width/layout.width
          proof.strokeStyle = '#2675cfaa'
          proof.setLineDash([6,5])
          proof.lineWidth = 1.5
          proof.strokeRect(inset,inset,target.width-2*inset,target.height-2*inset)
        }
        setReady(true)
      } finally { await pdf.loadingTask.destroy() }
    }
    const timer = setTimeout(() => void render().catch(() => { if (live) setError(true) }), 160)
    return () => { live = false; clearTimeout(timer) }
  }, [pages,sources,fields,settings,sheet,showMargin,layout.width,layout.margin])
  return <dialog className="dialog print-layout" ref={dialog} onClose={onClose}>
    <h2>Drucklayout</h2>
    <div className="print-grid">
      <div>
        <fieldset><legend>Papier</legend><div className="print-papers">
          {(Object.keys(papers) as PrintSettings['paper'][]).map(name => {
            const [w,h] = papers[name]
            return <button key={name} title={w+' × '+h+' mm'} aria-pressed={paper===name} onClick={() => patch({paper:name})}>
              <i style={{width: 9+w/30,aspectRatio:w/h}} />{name === '10 × 15 cm' ? '10×15' : name}
            </button>
          })}
        </div></fieldset>
        <fieldset><legend>Ausrichtung</legend><div className="print-papers">
          {(['auto','portrait','landscape'] as const).map((value,i) =>
            <button key={value} aria-pressed={orientation===value} onClick={() => patch({orientation:value})}>
              <i style={{width:[17,14,20][i],height:[17,20,14][i],borderStyle:i?'solid':'dashed'}}/>{['Auto','Hochformat','Querformat'][i]}
            </button>)}
        </div></fieldset>
        {pages.length > 1 && <fieldset><legend>Bilder pro Blatt</legend><div className="print-count">
          {Array.from({ length: Math.min(16,pages.length) }, (_,i) => <button key={i} aria-pressed={perSheet===i+1} onClick={() => patch({perSheet:i+1})}>{i+1}</button>)}
        </div></fieldset>}
        <fieldset><legend>Bildgröße</legend><div className="print-modes">
          {(['original','fit','fill','width'] as const).map((value,i) =>
            <button key={value} aria-pressed={mode===value} onClick={() => patch({mode:value})}>
              <i className={value}/>{[estimate?'Geschätzt':'Originalgröße','Einpassen','Füllen','Breite in cm'][i]}
            </button>)}
        </div></fieldset>
        {mode === 'width' && <label>Breite (cm)<input type="number" step=".1" value={width} onChange={(e) => patch({ width: Math.min(42,Math.max(0.1,Number(e.target.value))) })} /></label>}
        <label className="print-margin">Rand (mm)<input type="number" min="0" max="25" value={margin} onChange={(e) => patch({ margin: Math.min(25,Math.max(0,Number(e.target.value))) })} /></label>
        <label><input type="checkbox" checked={showMargin} onChange={e => setShowMargin(e.target.checked)} /> Rand in der Vorschau zeigen</label>
        <label><input type="checkbox" checked={marks} onChange={(e) => patch({ marks: e.target.checked })} /> Schnittmarken drucken</label>
        {mode === 'original' && estimate && <p>Maßangabe fehlt. Geschätzte lange Seite bis 14,8 cm.</p>}
        {layout.limited && <p>Auf den verfügbaren Platz verkleinert.</p>}
        {marks && margin < 5 && <p>Mit Schnittmarken beträgt der Rand mindestens 5 mm.</p>}
      </div>
      <div className="print-proof">
        <canvas ref={canvas} style={{ visibility: ready ? 'visible' : 'hidden' }} />
        {!ready && <span>{error ? 'Vorschau nicht möglich' : 'Vorschau wird erstellt …'}</span>}
        <div>{perSheet>1?'Erstes Bild':'Druckmaß'} · {cm(image.w)} × {cm(image.h)} cm<br/>Im Systemdruckdialog 100 % wählen.</div>
      </div>
    </div>
    <div className="dialog-actions">
      {count > 1 && <div>
        <button className="button" aria-label="Vorheriges Blatt" disabled={!sheet} onClick={() => setSheet(sheet-1)}>‹</button>
        {' '}Blatt {sheet+1} von {count}{' '}
        <button className="button" aria-label="Nächstes Blatt" disabled={sheet+1 >= count} onClick={() => setSheet(sheet+1)}>›</button>
      </div>}
      <span />
      <button className="button" disabled={!ready} onClick={() => onPrint(settings,true)}>Als PDF sichern …</button>
      <button className="button is-primary" disabled={!ready} onClick={() => onPrint(settings,false)}>Drucken …</button>
    </div>
  </dialog>
}

interface ProofProps {
  bytes: Uint8Array
  title: string
  onClose: () => void
  onConfirm: (save: boolean) => void
}

export function DocumentProof({bytes,title,onClose,onConfirm}: ProofProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [pdf,setPdf] = useState<Awaited<ReturnType<typeof loadPdfBytes>>>()
  const [page,setPage] = useState(1)
  const [rendered,setRendered] = useState(0)
  const [error,setError] = useState(false)
  useEffect(()=>{
    dialog.current?.showModal()
    let live = true
    // PDF.js transfers the input buffer. Keep the approved original for output.
    const task = loadPdfBytes(bytes.slice())
    void task.then(doc=>{ if (live) setPdf(doc) }).catch(()=>{ if (live) setError(true) })
    return ()=>{ live=false; void task.then(doc=>doc.loadingTask.destroy()).catch(()=>{}) }
  },[bytes])
  useEffect(()=>{
    if (!pdf) return
    let live = true
    let task: import('pdfjs-dist').RenderTask | undefined
    setRendered(0)
    const render = async () => {
      const sheet = await pdf.getPage(page)
      if (!live) return
      const size = sheet.getViewport({scale:1})
      const viewport = sheet.getViewport({scale:Math.min(3,1800/Math.max(size.width,size.height))})
      const el = canvas.current!
      el.width = Math.ceil(viewport.width)
      el.height = Math.ceil(viewport.height)
      task = sheet.render({canvas:el,viewport})
      await task.promise
      if (live) setRendered(page)
    }
    void render().catch(()=>{ if (live) setError(true) })
    return ()=>{ live=false; task?.cancel() }
  },[pdf,page])
  const ready = rendered===page && !error
  const count = pdf?.numPages || 1
  return <dialog className="dialog document-proof" ref={dialog} onClose={onClose} aria-label="Druckvorschau"
    onKeyDown={e=>{
      if (e.key==='ArrowLeft') setPage(n=>Math.max(1,n-1))
      if (e.key==='ArrowRight') setPage(n=>Math.min(count,n+1))
    }}>
    <header><h2>Druckvorschau</h2><span>{title}</span></header>
    <div className="print-proof">
      <canvas ref={canvas} style={{visibility: ready ? 'visible':'hidden'}}/>
      {!ready && <span role="status">{error ? 'Die Vorschau konnte nicht geladen werden.' : 'Vorschau wird erstellt …'}</span>}
    </div>
    <div className="dialog-actions">
      {count>1 && <button className="button" aria-label="Vorherige Druckseite" disabled={page===1} onClick={()=>setPage(page-1)}>‹</button>}
      {pdf && <div aria-live="polite">Seite {page} von {count}</div>}
      {count>1 && <button className="button" aria-label="Nächste Druckseite" disabled={page===count} onClick={()=>setPage(page+1)}>›</button>}
      <span/>
      <button className="button" onClick={onClose}>Abbrechen</button>
      <button className="button" onClick={()=>onConfirm(true)}>Als PDF sichern …</button>
      <button className="button is-primary" disabled={!ready} onClick={()=>onConfirm(false)}>Drucken …</button>
    </div>
  </dialog>
}
