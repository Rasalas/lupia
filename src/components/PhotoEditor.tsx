import { tr, translateLabel, language } from '../locale'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Check, Blend, Crop, Grid3X3, Lock, LockOpen, RotateCcw, ScanLine, SlidersHorizontal, SplitSquareHorizontal } from 'lucide-react'
import { fullRect, displayedSize } from '../model/crop'
import { centeredCrop, levelAngle, neutral, regionAt, type PhotoEdit, type PhotoSettings } from '../model/photo'
import { printSize } from '../model/print'
import type { Page, Point, Rect, Source, Sources } from '../model/types'
import type { FieldValues } from '../model/forms'
import { pagePng } from './AreaCopy'
import { CropOverlay } from './Crop'
import { adjustedImage, dimensions, drawPhoto, pixelCrop } from './photoPixels'

interface Props {
  page: Page
  sources: Sources
  fields: FieldValues
  onApply: (image: Source) => void
  onClose: () => void
}

const panels = [
  ['crop','Zuschneiden',Crop], ['light','Licht & Farbe',SlidersHorizontal], ['areas','Bereiche',Blend],
] as const
const ratios = [['1:1',1],['4:3',4/3],['3:2',1.5],['16:9',16/9]] as const

async function loadPhoto({page,sources,fields}: Props) {
  const source = sources[page.sourceId]
  const plain = !page.annotations?.length && !page.crop
  const previous = plain && !page.rotation ? source.photo : undefined
  const original: PhotoEdit['original'] = previous?.original ?? {
    bytes: plain ? source.bytes! : new Uint8Array(await (await pagePng(page,sources,fields)).arrayBuffer()),
    mime: plain ? source.mime! : 'image/png', rotation: plain ? page.rotation : 0,
    size:displayedSize(source.pages[page.index],page), printSize:printSize(page,source),
  }
  const image = await createImageBitmap(new Blob([original.bytes as BlobPart],{ type:original.mime }))
  const size = dimensions(image,original.rotation,8192)
  const initial: PhotoEdit = previous ?? {original,settings:neutral,crop:fullRect(size)}
  return {image,initial,size,preview:dimensions(image,original.rotation,1200)}
}

type Loaded = Awaited<ReturnType<typeof loadPhoto>>
type Tool = 'line' | 'pixel' | 'blur'
type Drag = {start: Point; end: Point; id: number}

export function PhotoEditor(props:Props) {
  const {page,sources,onApply,onClose} = props
  const source = sources[page.sourceId]
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [loaded,setLoaded] = useState<Loaded>()
  const [settings,setSettings] = useState<PhotoSettings>(neutral)
  const [crop,setCrop] = useState<Rect>()
  const [panel,setPanel] = useState<typeof panels[number][0]>('crop')
  const [tool,setTool] = useState<Tool>()
  const [drag,setDrag] = useState<Drag>()
  const [scale,setScale] = useState(1)
  const [compare,setCompare] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [portrait,setPortrait] = useState(false)
  const [locked,setLocked] = useState(false)
  useEffect(()=>{
    dialog.current!.showModal()
    let gone = false
    let bitmap:ImageBitmap | undefined
    loadPhoto(props).then(data=>{
      if (gone) return data.image.close()
      bitmap = data.image
      setPortrait(data.initial.crop.w<data.initial.crop.h)
      setLocked(!!data.initial.locked)
      setSettings(data.initial.settings)
      setCrop(data.initial.crop)
      setLoaded(data)
    }).catch(()=>{ if(!gone) setError(tr("Das Bild konnte nicht geladen werden.")) })
    return ()=>{ gone=true; bitmap?.close() }
    // A keyed editor always works on the snapshot from when it was opened.
  },[])
  useEffect(()=>{
    if (!loaded) return
    const resize = new ResizeObserver(([{contentRect:r}])=>{
      setScale(Math.max(.001,Math.min(r.width/loaded.size.width,r.height/loaded.size.height)))
    })
    resize.observe(stage.current!)
    return ()=>resize.disconnect()
  },[loaded])
  useEffect(()=>{
    if (!loaded) return
    const id = requestAnimationFrame(()=>{
      try { drawPhoto(canvas.current!,loaded.image,loaded.initial.original.rotation,compare ? neutral : settings,loaded.preview) }
      catch { setError(tr("Die Vorschau konnte nicht berechnet werden.")) }
    })
    return ()=>cancelAnimationFrame(id)
  },[loaded,settings,compare])
  const patch = (change:Partial<PhotoSettings>) => { setCompare(false); setSettings({...settings,...change}) }
  const size = loaded?.size
  const point = (e:PointerEvent):Point => {
    const b = e.currentTarget.getBoundingClientRect()
    return [Math.max(0,Math.min(size!.width,(e.clientX-b.left)/scale)),Math.max(0,Math.min(size!.height,(e.clientY-b.top)/scale))]
  }
  const endDrag = (e:PointerEvent) => {
    if (!drag || drag.id!==e.pointerId || !tool || !size) return
    setDrag(undefined)
    const [x,y] = drag.start, [u,v] = point(e)
    if (tool==='line') {
      if (Math.hypot(u-x,v-y)*scale<10) return
      const angle = settings.angle + levelAngle([x,y],[u,v])
      patch({angle: Math.max(-45,Math.min(45,Math.round(angle*10)/10))})
      setTool(undefined)
    } else {
      const area = {x:Math.min(x,u),y:Math.min(y,v),w:Math.abs(u-x),h:Math.abs(v-y)}
      if (Math.min(area.w,area.h)*scale<3) return
      patch({regions:[...settings.regions,regionAt(tool,area,size,settings)]})
    }
  }
  const slider = (key: Exclude<keyof PhotoSettings,'regions'>, label:string, max=100) =>
    <label className="photo-slider">{label}<output>{settings[key].toLocaleString(language())}{key==='angle'?'°':''}</output>
      <input type="range" aria-label={label} min={-max} max={max} value={settings[key]} step={key === 'angle' ? 0.1 : 1}
        onDoubleClick={()=>patch({[key]:0})} onChange={e=>patch({[key]:e.target.valueAsNumber})}/>
    </label>
  const pixels = size && crop && pixelCrop(crop,size)
  const changed = loaded && (JSON.stringify(settings)!==JSON.stringify(loaded.initial.settings) || JSON.stringify(crop)!==JSON.stringify(loaded.initial.crop))
  const apply = async () => {
    if (!loaded || !crop || !changed || busy) return
    setBusy(true)
    setError('')
    try {
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      const image = await adjustedImage(source.name,loaded.image,{original:loaded.initial.original,settings,crop,locked})
      if (dialog.current?.open) onApply(image)
    } catch { setError(tr("Das Bild konnte nicht verarbeitet werden. Versuche ein kleineres Bild.")); setBusy(false) }
  }
  return <dialog className="dialog photo-editor" ref={dialog} onClose={onClose} onCancel={e=>{
    if (busy) e.preventDefault()
  }} aria-label={tr("Bild anpassen")}>
    <header><h2>{tr("Bild anpassen")}</h2>
      <button className="button" aria-pressed={compare} disabled={!loaded || busy} onClick={()=>setCompare(!compare)}>
        <SplitSquareHorizontal size={16}/>{compare?tr("Bearbeitung"):tr("Original zeigen")}</button>
    </header>
    <div className="photo-body">
      <div className="photo-stage" ref={stage}>
        {size && crop ? <div className="photo-frame" style={{width:size.width*scale,height:size.height*scale}}>
          <canvas ref={canvas}/>
          {!compare && (tool ? <svg className="photo-draw" width="100%" height="100%"
            onPointerDown={e=>{
              if (!e.isPrimary || e.button!==0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              setDrag({start:point(e),end:point(e),id:e.pointerId})
            }} onPointerMove={e=>{ if (drag?.id===e.pointerId) setDrag({...drag,end:point(e)}) }}
            onPointerUp={endDrag} onPointerCancel={()=>setDrag(undefined)}>
            {drag && (tool==='line' ?
              <line x1={drag.start[0]*scale} y1={drag.start[1]*scale} x2={drag.end[0]*scale} y2={drag.end[1]*scale}/> :
              <rect x={Math.min(drag.start[0],drag.end[0])*scale} y={Math.min(drag.start[1],drag.end[1])*scale}
                width={Math.abs(drag.start[0]-drag.end[0])*scale} height={Math.abs(drag.start[1]-drag.end[1])*scale}/>)}
          </svg> : panel==='crop' ? <CropOverlay size={size} rotation={0} scale={scale} draft={crop} locked={locked} onChange={setCrop}/> :
            <div className="photo-clip" style={{left:crop.x*scale,top:crop.y*scale,width:crop.w*scale,height:crop.h*scale}}/>)}
        </div> : !error && tr("Bild wird geladen …")}
      </div>
      <aside>
        <div className="photo-tabs">{panels.map(([id,label,Icon])=><button key={id} aria-pressed={panel===id}
          onClick={()=>{setCompare(false);setPanel(id);setTool(id==='areas'?'blur':undefined)}}><Icon size={18}/>{translateLabel(label)}</button>)}</div>
        {size && pixels && <fieldset disabled={busy || compare}>
          {panel==='crop' && <>
            <h3>{tr("Ausschnitt")} <small>{pixels.w} × {pixels.h} px</small></h3>
            {loaded && Math.max(loaded.image.width,loaded.image.height)>Math.max(size.width,size.height) &&
              <p>{tr("Für die Bearbeitung wird das Bild auf")} {size.width} × {size.height} {tr("Pixel verkleinert.")}</p>}
            <div className="photo-presets">
              <button onClick={()=>{setCrop(fullRect(size));setLocked(false);setTool(undefined)}}>{tr("Ganz")}</button>
              {ratios.map(([label,ratio])=><button key={label} aria-pressed={locked && Math.abs(crop!.w/crop!.h-(portrait?1/ratio:ratio))<.001}
                onClick={()=>{setCrop(centeredCrop(size,portrait?1/ratio:ratio));setLocked(true);setTool(undefined)}}>
                {portrait?label.split(':').reverse().join(':'):label}</button>)}
              <button aria-label={tr("Hoch- und Querformat tauschen")} title={tr("Hoch- und Querformat tauschen")} onClick={()=>{
                setPortrait(!portrait); setCrop(centeredCrop(size,pixels.h/pixels.w))
              }}>⇄</button>
              <button title={tr("Seitenverhältnis fixieren")} aria-label={tr("Seitenverhältnis fixieren")} aria-pressed={locked}
                onClick={()=>setLocked(!locked)}>{locked?<Lock size={14}/>:<LockOpen size={14}/>}</button>
            </div>
            <h3>{tr("Begradigen")}</h3>
            <button className="button" aria-pressed={tool==='line'} onClick={()=>setTool(tool?undefined:'line')}>
              <ScanLine size={16}/>{tr("An Kante ausrichten")}</button>
            {tool==='line' && <p>{tr("Ziehe eine Linie entlang des Horizonts oder einer senkrechten Kante.")}</p>}
            {slider('angle',tr("Winkel"),45)}
            <h3>{tr("Perspektive")}</h3>
            {slider('vertical',tr("Vertikal"),40)}{slider('horizontal','Horizontal',40)}
          </>}
          {panel==='light' && <>{slider('brightness',tr("Helligkeit"))}{slider('contrast',tr("Kontrast"))}{slider('saturation',tr("Sättigung"))}{slider('warmth',tr("Farbtemperatur"))}</>}
          {panel==='areas' && <>
            <h3>{tr("Bereich aufziehen")}</h3>
            <div className="photo-presets">
              <button aria-pressed={tool==='blur'} onClick={()=>setTool('blur')}><Blend size={15}/>{tr("Weichzeichnen")}</button>
              <button aria-pressed={tool==='pixel'} onClick={()=>setTool('pixel')}><Grid3X3 size={15}/>{tr("Verpixeln")}</button>
            </div>
            <p>{tr("Ziehe ein Rechteck über die gewünschte Stelle. Nutze für vertrauliche Daten das Werkzeug „Schwärzen“.")}</p>
            <button className="button" disabled={!settings.regions.length} onClick={()=>patch({regions:settings.regions.slice(0,-1)})}>
              <RotateCcw size={14}/>{tr("Letzten Bereich entfernen")}</button>
          </>}
        </fieldset>}
        {error && <p role="alert">{error}</p>}
      </aside>
    </div>
    <div>
      {!!page.annotations?.length && <p className="photo-warning" role="status">
        {tr("Beim Übernehmen werden Markierungen Teil des Bildes. Kommentare entfallen. „Widerrufen“ stellt beides wieder her.")}
      </p>}
      <footer><button className="button is-quiet" aria-label={tr("Zurücksetzen")} disabled={!size || busy} onClick={()=>{
      setSettings(neutral);setCrop(fullRect(size!));setLocked(false);setCompare(false);setTool(panel==='areas'?'blur':undefined)
    }}><RotateCcw size={15}/>{tr("Zurücksetzen")}</button>
      <button className="button" disabled={busy} onClick={onClose}>{tr("Abbrechen")}</button>
      <button className="button is-primary" disabled={busy || !changed || compare} onClick={apply}><Check size={15}/>{busy?tr("Berechne …"):tr("Übernehmen")}</button>
      </footer>
    </div>
  </dialog>
}
