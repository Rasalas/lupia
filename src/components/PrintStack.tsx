import { tr } from '../locale'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { sheetMargins, type PrintSettings } from '../model/print'
import type { PageSize } from '../model/types'

export type Proof = {pdf:PDFDocumentProxy;bytes:Uint8Array;sizes:PageSize[]}

export function goToSheet(stage:HTMLDivElement|null, page:number) {
  const sheet=stage?.children[page-1] as HTMLElement|undefined
  if (!stage || !sheet) return
  stage.scrollTop=sheet.offsetTop-Math.max(18,(stage.clientHeight-sheet.offsetHeight)/2)
}

// Find the sheet at the midpoint without measuring every page on each scroll.
function activeSheet(stage:HTMLDivElement) {
  const items=stage.children
  const middle=stage.scrollTop+stage.clientHeight/2
  let lo=0, hi=items.length-1
  while (lo<hi) {
    const mid=(lo+hi)>>1
    const sheet=items[mid] as HTMLElement
    if (sheet.offsetTop+sheet.offsetHeight+9<middle) lo=mid+1
    else hi=mid
  }
  return lo+1
}

type Props = {
  stage:RefObject<HTMLDivElement|null>
  proof:Proof
  page:number
  setPage:(page:number)=>void
  zoom:boolean
  guides?:PrintSettings
  grayscale:boolean
  onReady:(pdf:PDFDocumentProxy)=>void
  onFailure:(pdf:PDFDocumentProxy)=>void
}

export function PrintStack({stage,proof,page,setPage,zoom,guides,grayscale,onReady,onFailure}:Props) {
  const {pdf,sizes}=proof
  const [visible,setVisible]=useState<Set<number>>(()=>new Set([page]))
  const current=useRef(page)
  const bounds=useRef({width:0,height:0})
  useLayoutEffect(()=>{current.current=page},[page])
  useLayoutEffect(()=>{
    const el=stage.current!
    const center=()=>{
      bounds.current={width:el.clientWidth,height:el.clientHeight}
      goToSheet(el,current.current)
      el.scrollLeft=(el.scrollWidth-el.clientWidth)/2
    }
    center()
    const resize=new ResizeObserver(()=>{
      if (el.clientWidth!==bounds.current.width || el.clientHeight!==bounds.current.height) center()
    })
    resize.observe(el)
    return ()=>resize.disconnect()
  },[pdf,zoom,stage])
  useEffect(()=>{
    const root=stage.current!
    const observer=new IntersectionObserver(entries=>{
      setVisible(previous=>{
        const next=new Set(previous)
        for (const entry of entries) {
          const n=Number((entry.target as HTMLElement).dataset.sheet)
          if (entry.isIntersecting) next.add(n)
          else next.delete(n)
        }
        return next
      })
    },{root,rootMargin:'360px 0px'})
    for (const child of root.children) observer.observe(child)
    return ()=>observer.disconnect()
  },[pdf,stage])
  return <div ref={stage} className={'print-stage'+(zoom?' zoomed':'')} tabIndex={0} role="region" aria-label={tr("Druckseiten")}
    onScroll={e=>{
      const el=e.currentTarget
      if (el.clientWidth===bounds.current.width && el.clientHeight===bounds.current.height) setPage(activeSheet(el))
    }}>
    {sizes.map(({width,height},i)=>{
      const ratio=width/height
      // Even very wide sheets must be able to reach the scroll midpoint.
      const fitWidth=`min(100cqw - 48px, (100cqh - ${sizes.length===1?48:88}px) * ${ratio})`
      const sheetWidth=zoom?'125cqw':fitWidth
      const endGap=`max(24px, (100cqh - ${sheetWidth} / ${ratio}) / 2)`
      const edges=guides && sheetMargins(guides,i)
      const horizontal=100*72/25.4/width
      const vertical=100*72/25.4/height
      return <div className="print-sheet" data-sheet={i+1} key={i} style={{aspectRatio:String(ratio),
        width:sheetWidth,marginTop:i===0?endGap:undefined,marginBottom:i===sizes.length-1?endGap:undefined}}>
        {visible.has(i+1) && <Sheet pdf={pdf} number={i+1} grayscale={grayscale} onReady={onReady} onFailure={onFailure}/>}
        {edges && Object.values(edges).some(Boolean) && <div className="print-margin" style={{
          top:edges.top*vertical+'%',right:edges.right*horizontal+'%',bottom:edges.bottom*vertical+'%',left:edges.left*horizontal+'%',
        }}/>}
      </div>
    })}
  </div>
}

function Sheet({pdf,number,grayscale,onReady,onFailure}:Pick<Props,'grayscale'|'onReady'|'onFailure'> & {pdf:PDFDocumentProxy;number:number}) {
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    let live=true
    let task:RenderTask|undefined
    const canvas=ref.current!
    async function paint() {
      const sheet=await pdf.getPage(number)
      if (!live) return
      const size=sheet.getViewport({scale:1})
      const viewport=sheet.getViewport({scale:Math.min(5,2000/Math.max(size.width,size.height))})
      canvas.width=Math.ceil(viewport.width)
      canvas.height=Math.ceil(viewport.height)
      task=sheet.render({canvas,viewport,intent:'print'})
      await task.promise
      if (live) {
        canvas.style.visibility='visible'
        onReady(pdf)
      }
    }
    void paint().catch(()=>{if (live) onFailure(pdf)})
    return ()=>{live=false;task?.cancel();canvas.width=canvas.height=0}
  },[pdf,number,onReady,onFailure])
  return <canvas ref={ref} aria-label={tr("Druckseite ")+number} style={{filter:grayscale?'grayscale(1)':undefined}}/>
}
