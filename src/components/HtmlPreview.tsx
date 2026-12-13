import { tr, usePreferences } from '../locale'
import { useEffect, useMemo, useState } from 'react'
import { staticHtml } from '../model/html'
import { CodeTargets, scanImage, type Codes } from './QrCodes'

export default function HtmlPreview({ text, embedded, originalColors }: { text: string; embedded?: ReadonlyMap<string, string>; originalColors?: boolean }) {
  const { theme } = usePreferences()
  const html = useMemo(() => {
    try { return staticHtml(text, embedded, originalColors, theme) } catch { return '' }
  }, [text, embedded, originalColors, theme])
  const [doc,setDoc] = useState<Document>()
  const [codes,setCodes] = useState<Codes>([])
  // Only for sanitized raster images, the parent needs read access to layout.
  // Never grant script execution, navigation, forms or network access.
  const images = /<img\b[^>]*\bsrc="data:image\//i.test(html)
  useEffect(()=>{
    const win = doc?.defaultView
    if (!doc || !win || !images) return
    const controller = new AbortController()
    const {signal} = controller
    const found = new Map<HTMLImageElement,Codes>()
    const position = () => {
      if (signal.aborted) return
      const targets: Codes = []
      for (const [image,values] of found) {
        const rect = image.getBoundingClientRect()
        if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > win.innerHeight) continue
        for (const {text,format,style} of values) {
          const px = (value:string,size:number,start=0)=>start+parseFloat(value)*size/100+'px'
          targets.push({text,format,style:{...style,
            left:px(style.left,rect.width,rect.left),top:px(style.top,rect.height,rect.top),
            width:px(style.width,rect.width),height:px(style.height,rect.height),
          }})
        }
      }
      setCodes(current=>current.length===targets.length && targets.every((t,i)=>
        t.text===current[i].text && t.style.left===current[i].style.left && t.style.top===current[i].style.top &&
        t.style.width===current[i].style.width && t.style.height===current[i].style.height
      ) ? current : targets)
    }
    const observer = new ResizeObserver(position)
    observer.observe(doc.body)
    doc.addEventListener('scroll',position,true)
    win.addEventListener('resize',position)
    const scan = async () => {
      for (const image of Array.from(doc.images).filter(img=>img.src.startsWith('data:image/')).slice(0,32)) {
        if (signal.aborted) return
        try {
          await image.decode()
          if (signal.aborted) return
          if (image.naturalWidth<24 || image.naturalHeight<16) continue
          const bitmap = await createImageBitmap(image)
          try {
            if (signal.aborted) return
            const values = await scanImage(bitmap,signal)
            if (signal.aborted) return
            if (values.length) {
              found.set(image,values)
              observer.observe(image)
              position()
            }
          } finally { bitmap.close() }
        } catch { /* A broken image does not prevent scanning the next one. */ }
      }
    }
    void scan()
    return ()=>{
      controller.abort()
      observer.disconnect()
      doc.removeEventListener('scroll',position,true)
      win.removeEventListener('resize',position)
    }
  },[doc,images])
  if (!html) return <p className="preview-message">{tr("HTML-Vorschau nicht möglich. Der Quelltext ist verfügbar.")}</p>
  return <div className="html-stage" onWheel={e=>{
    if ((e.target as Element).matches('.qr-codes > button')) doc?.defaultView?.scrollBy(e.deltaX,e.deltaY)
  }}>
    <iframe className="html-preview" sandbox={images ? 'allow-same-origin' : ''} referrerPolicy="no-referrer"
      title={tr("Isolierte HTML-Vorschau")} srcDoc={html} onLoad={e=>{
        setCodes([])
        setDoc(images ? e.currentTarget.contentDocument ?? undefined : undefined)
      }}/>
    <CodeTargets values={codes}/>
  </div>
}
