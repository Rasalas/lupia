import { tr } from '../locale'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { decodeCodes } from './decodeCodes'
import { CodeTarget } from './CodeTarget'
import { CodePopover } from './CodePopover'
import type { Rotation, Source } from '../model/types'
import { renderPixels } from '../pdf/pdfjs'

interface Props { canvas: RefObject<HTMLCanvasElement | null>; source: Source; index: number; rotation: Rotation }
export function QrCodes({ canvas, source, index, rotation }: Props) {
  const [values,setValues] = useState<Codes>([])
  useEffect(() => {
    const ctrl = new AbortController()
    const scan = async () => {
      const shown = canvas.current
      if (!shown?.width || !shown.height) return
      let image: HTMLCanvasElement | ImageBitmap = shown
      if (source.kind === 'image' && !rotation && source.bytes) {
        image = await createImageBitmap(new Blob([source.bytes as BlobPart],{ type:source.mime || '' })).catch(() => shown)
      } else if (Math.max(shown.width,shown.height) < 2000) {
        image = await renderPixels(source,index,rotation,Math.round(2400*Math.min(1,shown.width/shown.height)),ctrl.signal)
      }
      try {
        if (ctrl.signal.aborted) return
        const result = await scanImage(image,ctrl.signal)
        if (!ctrl.signal.aborted) setValues(result)
      } finally { if ('close' in image) image.close() }
    }
    const timer = setTimeout(() => void scan().catch(() => {}), 340)
    return () => { ctrl.abort();clearTimeout(timer) }
  }, [canvas,index,rotation,source])
  return <CodeTargets values={values} scope={JSON.stringify([source.name,source.fingerprint ?? source.bytes?.length,index])}/>
}

export type Codes = Awaited<ReturnType<typeof decodeCodes>>

export async function scanImage(image: HTMLCanvasElement | ImageBitmap, signal: AbortSignal): Promise<Codes> {
  const scale = Math.min(1,3200 / Math.max(image.width,image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1,Math.round(image.width*scale))
  canvas.height = Math.max(1,Math.round(image.height*scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.drawImage(image,0,0,canvas.width,canvas.height)
  const data = ctx.getImageData(0,0,canvas.width,canvas.height)
  let worker: Worker | undefined
  let stop: (()=>void) | undefined
  try {
    worker = new Worker(new URL('./qr.worker.ts', import.meta.url), {type:'module'})
    const active = worker
    const result = await new Promise<Codes|null>((resolve,reject)=>{
      active.onmessage = e=>resolve(e.data)
      active.onerror = reject
      stop = ()=>resolve([])
      signal.addEventListener('abort',stop,{once:true})
      active.postMessage(data)
    })
    if (result) return result
  } catch { /* Some WebViews cannot load worker modules from local assets. */ }
  finally {
    worker?.terminate()
    if (stop) signal.removeEventListener('abort',stop)
  }
  if (signal.aborted) return []
  return (await import('./decodeCodes')).decodeCodes(data)
}

export function CodeTargets({values,scope}:{values:Codes;scope?:string}) {
  const [active,setActive] = useState<{index:number;anchor:HTMLElement; pinned:boolean}>()
  const timer = useRef<number>(0)
  const close = useCallback(()=>setActive(undefined),[])
  useEffect(()=>()=>clearTimeout(timer.current),[])
  useEffect(close,[values,close])
  if (!values.length) return null
  return <div className="qr-codes"
    onPointerEnter={()=>clearTimeout(timer.current)}
    onPointerLeave={()=>{timer.current=window.setTimeout(()=>setActive(a=>a?.pinned ? a : undefined),240)}}>
    {values.map(({text,format,style},i)=><CodeTarget key={i} hint={JSON.stringify([scope,format,text])} style={style}
      aria-label={tr("{0} anzeigen", /QR/i.test(format) ? tr("QR-Code") : 'Barcode')} aria-expanded={active?.index===i}
      onPointerEnter={e=>{
        const anchor=e.currentTarget
        setActive(a=>a?.pinned ? a : {anchor,index:i,pinned:false})
      }}
      onFocus={e=>{if(e.currentTarget.matches(':focus-visible')) setActive({anchor:e.currentTarget,index:i,pinned:false})}}
      onClick={e=>setActive(active?.index===i && active.pinned ? undefined : {anchor:e.currentTarget,index:i,pinned:true})}
    />)}
    {active && values[active.index] && <CodePopover key={active.index} anchor={active.anchor} close={close}
      label={/QR/i.test(values[active.index].format) ? tr("QR-Code") : 'Barcode'} value={values[active.index].text}/>}
  </div>
}
